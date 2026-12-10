package com.ibeseech.app

import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.EntrySessions
import com.ibeseech.app.feature.entry.HttpEntryAuthApi
import com.ibeseech.app.feature.entry.LocationCommand
import com.ibeseech.app.feature.entry.LocationPermission
import com.ibeseech.app.feature.entry.SessionCredentials
import com.ibeseech.app.feature.entry.SessionStorage
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.Call
import okhttp3.Dns
import okhttp3.EventListener
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.UnknownHostException
import java.time.Instant
import java.util.UUID
import java.util.concurrent.TimeUnit

class EntryAuthTransportTest {
    private val origin = "https://fixture.example.test/".toHttpUrl()
    private val allOff = """{"email":false,"facebook":false,"google":false,"phone":false,"publicRegistrationAvailable":false}"""

    @Test
    fun startupUsesVersionedContextAndFallsBackOnlyForAnUnsupportedRoute() =
        runBlocking<Unit> {
            MockWebServer().use { server ->
                val sid = UUID.randomUUID().toString()
                val expires = Instant.now().plusSeconds(300).toString()
                val active =
                    """{"state":"active","accountId":"${UUID.randomUUID()}","sessionId":"$sid","sessionExpiresAt":"$expires","routing":"member_eligible"}"""
                val initial = SessionCredentials("fixture-access", "fixture-refresh", sid, expires, expires)
                val store =
                    object : SessionStorage {
                        override fun read() = initial

                        override fun replace(credentials: SessionCredentials) = error("Unexpected rotation")

                        override fun clear() = error("Unexpected sign-out")
                    }
                val sessions = EntrySessions(HttpEntryAuthApi(server.url("/"), OkHttpClient()), store)

                fun respond(
                    status: Int,
                    payload: String,
                ) {
                    server.enqueue(
                        MockResponse().setResponseCode(status).setHeader("Content-Type", "application/json").setBody(payload),
                    )
                }
                respond(200, """{"version":1,"session":$active}""")
                assertEquals(sid, sessions.restoreStartup(LocationPermission.Approximate)?.session?.sessionId)
                val startup = server.takeRequest()
                assertEquals("/auth/startup/v1", startup.path)
                assertEquals("Bearer fixture-access", startup.getHeader("Authorization"))
                assertEquals("""{"locationPermission":"approximate"}""", startup.body.readUtf8())

                respond(404, """{"statusCode":404,"code":"RESOURCE_NOT_FOUND","messageKey":"error.resource_not_found"}""")
                respond(200, active)
                assertEquals(sid, sessions.restoreStartup(LocationPermission.Precise)?.session?.sessionId)
                assertEquals("/auth/startup/v1", server.takeRequest().path)
                assertEquals("/auth/session/restore", server.takeRequest().path)
                respond(200, active)
                assertEquals(sid, sessions.restoreStartup(LocationPermission.Precise)?.session?.sessionId)
                assertEquals("/auth/session/restore", server.takeRequest().path)
                assertEquals(4, server.requestCount)
            }
        }

    @Test
    fun availabilityRequiresAllRealBooleans() =
        runBlocking<Unit> {
            val valid =
                transport(allOff) {
                    assertEquals("GET", it.method)
                    assertEquals("/auth/availability", it.url.encodedPath)
                }
            assertFalse(valid.availability().email)
            assertTrue(transport(allOff.replace("\"email\":false", "\"email\":true")).availability().email)
            for (payload in listOf("{}", "{", allOff.replace("false", "\"false\""), allOff.replace("false", "null"))) {
                val failure = expectAuthFailure { transport(payload).availability() }
                assertEquals(AuthFailure.Invalid, failure.reason)
            }
        }

    @Test
    fun emailUsesSameContinuationForDifferentAddressesAndSendsNoOtherField() =
        runBlocking<Unit> {
            val addresses = mutableListOf<String>()
            val api =
                transport(
                    """{"next":"credentials","messageKey":"auth.continue_with_email","signInAvailable":true,"registrationAvailable":true}""",
                ) {
                    assertEquals("POST", it.method)
                    assertEquals("/auth/email", it.url.encodedPath)
                    val body = Buffer()
                    requireNotNull(it.body).writeTo(body)
                    addresses.add(body.readUtf8())
                }
            assertEquals(api.email("one@example.test"), api.email("two@example.test"))
            assertEquals(listOf("""{"email":"one@example.test"}""", """{"email":"two@example.test"}"""), addresses)
        }

    @Test
    fun registrationPreflightMapsOnlyTheCapacityCodeToCapacity() =
        runBlocking<Unit> {
            val full =
                transport(envelope(409, "REGISTRATION_CAPACITY_REACHED"), 409) {
                    assertEquals("GET", it.method)
                    assertEquals("/auth/legal-requirements", it.url.encodedPath)
                    assertEquals("en", it.header("Accept-Language"))
                    assertEquals(null, it.body)
                }
            val denied = expectAuthFailure { full.legalRequirements("en") }
            assertEquals(AuthFailure.Capacity, denied.reason)

            val other = transport("""{"code":"CONFLICT"}""", 409)
            assertEquals(AuthFailure.Conflict, expectAuthFailure { other.legalRequirements("en") }.reason)
            val closed = transport(envelope(403, "REGISTRATION_UNAVAILABLE"), 403)
            assertEquals(AuthFailure.Closed, expectAuthFailure { closed.legalRequirements("en") }.reason)
        }

    @Test
    fun safeResponsesDistinguishCredentialDenialDependencyTimeoutAndProxyFailure() =
        runBlocking<Unit> {
            val denied = transport(envelope(401, "AUTHENTICATION_REQUIRED"), 401)
            for (address in listOf("known@example.test", "unknown@example.test")) {
                assertEquals(
                    AuthFailure.InvalidCredentials,
                    expectAuthFailure { denied.signIn(address, "synthetic-password") }.reason,
                )
            }
            assertEquals(AuthFailure.Denied, expectAuthFailure { denied.restore("synthetic") }.reason)
            val timeout = transport(envelope(503, "DEPENDENCY_TIMEOUT"), 503)
            assertEquals(AuthFailure.Timeout, expectAuthFailure { timeout.restore("synthetic") }.reason)
            val proxy = transport("<html>Service starting</html>", 503)
            assertEquals(AuthFailure.Unavailable, expectAuthFailure { proxy.restore("synthetic") }.reason)
            val foreignDenial = transport("""{"code":"AUTHENTICATION_REQUIRED"}""", 401)
            assertEquals(AuthFailure.Unavailable, expectAuthFailure { foreignDenial.restore("synthetic") }.reason)
        }

    @Test
    fun readinessIsCredentialFreeAndAnUnsentRefreshCanBeRetried() =
        runBlocking<Unit> {
            transport("""{"status":"ready"}""") {
                assertEquals("/health/ready", it.url.encodedPath)
                assertEquals("GET", it.method)
                assertEquals(null, it.header("Authorization"))
                assertEquals(null, it.body)
            }.checkRefreshReadiness()
            val unreachable =
                OkHttpClient
                    .Builder()
                    .dns(
                        object : Dns {
                            override fun lookup(hostname: String): Nothing = throw UnknownHostException()
                        },
                    ).retryOnConnectionFailure(false)
                    .build()
            val unsent =
                expectAuthFailure {
                    HttpEntryAuthApi(origin, unreachable).refresh("synthetic")
                }
            assertEquals(AuthFailure.Network, unsent.reason)
            assertTrue(unsent.safeToRetryRefresh)
            MockWebServer().use { server ->
                server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST))
                val noRetry = OkHttpClient.Builder().retryOnConnectionFailure(false).build()
                val ambiguous =
                    expectAuthFailure {
                        HttpEntryAuthApi(server.url("/"), noRetry).refresh("synthetic")
                    }
                assertFalse(ambiguous.safeToRetryRefresh)
                assertEquals(1, server.requestCount)
            }
        }

    @Test
    fun aDroppedReadConnectionRetriesOnceWithoutChangingTheRequest() =
        runBlocking {
            MockWebServer().use { server ->
                server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST))
                server.enqueue(MockResponse().setBody(allOff).setHeader("Content-Type", "application/json"))
                val noRetry = OkHttpClient.Builder().retryOnConnectionFailure(false).build()
                assertFalse(HttpEntryAuthApi(server.url("/"), noRetry).availability().email)
                assertEquals(2, server.requestCount)
                repeat(2) {
                    val request = checkNotNull(server.takeRequest(1, TimeUnit.SECONDS))
                    assertEquals("GET", request.method)
                    assertEquals("/auth/availability", request.path)
                }
            }
        }

    @Test
    fun repeatedDroppedReadConnectionsReturnTheFailureAfterOneRetry() =
        runBlocking {
            MockWebServer().use { server ->
                repeat(2) { server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST)) }
                val noRetry = OkHttpClient.Builder().retryOnConnectionFailure(false).build()
                val api = HttpEntryAuthApi(server.url("/"), noRetry)
                assertEquals(AuthFailure.Network, expectAuthFailure { withTimeout(5_000) { api.availability() } }.reason)
                assertEquals(2, server.requestCount)
            }
        }

    @Test
    fun signOutSendsCredentialsOnlyInAuthorizationHeader() =
        runBlocking<Unit> {
            val calls = mutableListOf<String>()
            val api =
                transport("", 204) {
                    calls.add(it.url.encodedPath)
                    assertEquals("Bearer synthetic-access", it.header("Authorization"))
                    assertEquals(null, it.url.query)
                }
            api.signOut("synthetic-access", false)
            api.signOut("synthetic-access", true)
            assertEquals(listOf("/auth/session/sign-out", "/auth/session/sign-out-all"), calls)
        }

    @Test
    fun memberLocationUsesTheProtectedRouteAndKeepsProtocolOutcomes() =
        runBlocking {
            val api =
                transport("""{"outcome":"rate_limited","retryAfterSeconds":20}""") {
                    assertEquals("/auth/member/location", it.url.encodedPath)
                    assertEquals("POST", it.method)
                    assertEquals("Bearer synthetic-access", it.header("Authorization"))
                    assertEquals("2", it.header("X-iBeseech-Location-Management"))
                    val body = Buffer()
                    requireNotNull(it.body).writeTo(body)
                    assertEquals(
                        """{"action":"challenge","operationId":"fixture-op","value":{"precision":"approximate","renew":false}}""",
                        body.readUtf8(),
                    )
                }
            val reply =
                api.location(
                    "synthetic-access",
                    LocationCommand(
                        "challenge",
                        "fixture-op",
                        buildJsonObject {
                            put("precision", "approximate")
                            put("renew", false)
                        },
                    ),
                )
            assertEquals("rate_limited", reply.outcome)
            assertEquals(20L, reply.retryAfterSeconds)
        }

    @Test
    fun queuedLocationProofCannotWriteCoordinatesAfterPermissionChanges() =
        runBlocking {
            val allowed =
                java.util.concurrent.atomic
                    .AtomicBoolean(true)
            val client =
                OkHttpClient
                    .Builder()
                    .addInterceptor { chain ->
                        val sink = Buffer()
                        allowed.set(false)
                        try {
                            requireNotNull(chain.request().body).writeTo(sink)
                            throw AssertionError("A queued location proof wrote after permission changed")
                        } catch (error: java.io.IOException) {
                            assertEquals(0L, sink.size)
                            throw error
                        }
                    }.build()
            val api = HttpEntryAuthApi(origin, client)
            val proof =
                LocationCommand(
                    "submit",
                    "fixture-op",
                    buildJsonObject { put("latitudeE5", 3_000_000) },
                    allowed::get,
                )
            val failure = runCatching { api.location("synthetic-access", proof) }.exceptionOrNull()
            assertTrue(failure is kotlinx.coroutines.CancellationException)
        }

    @Test
    fun interruptingLocationTransportCancelsItsHttpCall() =
        runBlocking {
            MockWebServer().use { server ->
                server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE))
                server.start()
                val observed = kotlinx.coroutines.CompletableDeferred<okhttp3.Call>()
                val client =
                    OkHttpClient
                        .Builder()
                        .addInterceptor { chain ->
                            observed.complete(chain.call())
                            chain.proceed(chain.request())
                        }.build()
                val api = HttpEntryAuthApi(server.url("/"), client)
                val pending = launch { api.location("synthetic-access", null) }
                val request =
                    kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                        server.takeRequest(5, java.util.concurrent.TimeUnit.SECONDS)
                    }
                assertEquals("/auth/member/location", request?.path)
                pending.cancelAndJoin()
                assertTrue(kotlinx.coroutines.withTimeout(5_000) { observed.await() }.isCanceled())
            }
        }

    @Test
    fun protectedPhotoReusesTheConnectionThatAuthorizedIt() =
        runBlocking<Unit> {
            MockWebServer().use { server ->
                server.enqueue(
                    MockResponse()
                        .setHeader("Content-Type", "application/json")
                        .setBody("""{"url":"/auth/discovery/content/synthetic","expiresInSeconds":60}"""),
                )
                server.enqueue(MockResponse().setBody(Buffer().write(ByteArray(32_768))))
                val api = HttpEntryAuthApi(server.url("/"), OkHttpClient())
                assertEquals(32_768, api.discoveryPhoto("fixture-access", "member", "media", null)?.bytes?.size)
                val grant = server.takeRequest()
                val download = server.takeRequest()
                assertEquals(0, grant.sequenceNumber)
                assertEquals(1, download.sequenceNumber)
                assertEquals("/auth/discovery/content/synthetic", download.path)
                assertEquals("Bearer fixture-access", download.getHeader("Authorization"))
            }
        }

    @Test
    fun signOutCancelsAnActivePhotoBodyAndRevokesWhileItIsBlocked() =
        runBlocking<Unit> {
            MockWebServer().use { server ->
                server.enqueue(
                    MockResponse()
                        .setHeader("Content-Type", "application/json")
                        .setBody("""{"url":"/auth/discovery/content/synthetic","expiresInSeconds":60}"""),
                )
                server.enqueue(MockResponse().setBody("fixture").setBodyDelay(4, TimeUnit.SECONDS))
                server.enqueue(MockResponse().setResponseCode(204))
                val reading = CompletableDeferred<Call>()
                val storageClient =
                    OkHttpClient
                        .Builder()
                        .eventListener(
                            object : EventListener() {
                                override fun responseHeadersEnd(
                                    call: Call,
                                    response: Response,
                                ) {
                                    val path = call.request().url.encodedPath
                                    if (path == "/auth/discovery/content/synthetic") reading.complete(call)
                                }
                            },
                        ).build()
                val api = HttpEntryAuthApi(server.url("/"), storageClient)
                val expiry = Instant.now().plusSeconds(300).toString()
                val initial = SessionCredentials("fixture-access", "fixture-refresh", UUID.randomUUID().toString(), expiry, expiry)
                val storage =
                    object : SessionStorage {
                        @Volatile
                        var saved: SessionCredentials? = initial

                        override fun read() = saved

                        override fun replace(credentials: SessionCredentials) {
                            saved = credentials
                        }

                        override fun clear() {
                            saved = null
                        }
                    }
                val sessions = EntrySessions(api, storage)
                val fetching = launch { sessions.discoveryPhoto(initial.sessionId, "member", "media", null) }
                val call = withTimeout(2_000) { reading.await() }
                assertTrue(withTimeout(2_000) { sessions.signOut(false) })
                withTimeout(2_000) { fetching.join() }
                assertTrue(fetching.isCancelled)
                assertTrue(call.isCanceled())
                assertEquals(null, storage.read())
                assertEquals("/auth/session/sign-out", List(3) { server.takeRequest().path }.last())
            }
        }

    @Test
    fun cancelingProtectedProfileReadCancelsItsHttpCall() =
        runBlocking<Unit> {
            MockWebServer().use { server ->
                server.enqueue(
                    MockResponse()
                        .setHeader("Content-Type", "application/json")
                        .setBody("{}")
                        .setBodyDelay(4, TimeUnit.SECONDS),
                )
                val headers = CompletableDeferred<Call>()
                val client =
                    OkHttpClient
                        .Builder()
                        .addNetworkInterceptor { chain ->
                            chain.proceed(chain.request()).also { headers.complete(chain.call()) }
                        }.build()
                val api = HttpEntryAuthApi(server.url("/"), client)
                val fetching = launch { api.profilePrivacy("fixture-access", null) }
                val call = withTimeout(2_000) { headers.await() }
                withTimeout(2_000) { fetching.cancelAndJoin() }
                assertTrue(call.isCanceled())
                assertEquals("/auth/onboarding/privacy", server.takeRequest().path)
            }
        }

    @Test
    fun passwordRetryAfterRequiresStructuredThrottleAndSupportedDelaySeconds() =
        runBlocking<Unit> {
            for ((header, expected) in listOf("60" to 60L, null to null, "bad" to null, "+20" to null, "0" to null, "86401" to null)) {
                val api = transport(envelope(429, "RATE_LIMIT_EXCEEDED"), 429, retryAfter = header)
                val failure = expectAuthFailure { api.signIn("fixture@example.test", "password") }
                assertEquals(AuthFailure.RateLimited, failure.reason)
                assertEquals(expected, failure.retryAfterSeconds)
            }
            val unverified = transport("Too many requests", 429, retryAfter = "60")
            assertEquals(null, expectAuthFailure { unverified.signIn("fixture@example.test", "password") }.retryAfterSeconds)
        }

    private fun transport(
        payload: String,
        status: Int = 200,
        retryAfter: String? = null,
        inspect: (Request) -> Unit = {},
    ): HttpEntryAuthApi =
        HttpEntryAuthApi(
            origin,
            OkHttpClient
                .Builder()
                .addInterceptor { chain ->
                    inspect(chain.request())
                    Response
                        .Builder()
                        .request(chain.request())
                        .protocol(Protocol.HTTP_1_1)
                        .code(status)
                        .message("Synthetic")
                        .apply { if (retryAfter != null) header("Retry-After", retryAfter) }
                        .body(payload.toResponseBody("application/json".toMediaType()))
                        .build()
                }.build(),
        )

    private fun envelope(
        status: Int,
        code: String,
    ) = """{"statusCode":$status,"code":"$code","messageKey":"error.${code.lowercase()}"}"""
}

internal inline fun expectAuthFailure(action: () -> Unit): AuthException {
    try {
        action()
    } catch (failure: AuthException) {
        return failure
    }
    throw AssertionError("Expected AuthException")
}
