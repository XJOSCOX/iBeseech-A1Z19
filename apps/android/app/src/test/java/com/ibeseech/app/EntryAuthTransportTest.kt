package com.ibeseech.app

import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.HttpEntryAuthApi
import com.ibeseech.app.feature.entry.LocationCommand
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.Dns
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
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.UnknownHostException

class EntryAuthTransportTest {
    private val origin = "https://fixture.example.test/".toHttpUrl()
    private val allOff = """{"email":false,"facebook":false,"google":false,"phone":false,"publicRegistrationAvailable":false}"""

    @Test
    fun availabilityRequiresAllRealBooleans() {
        val valid =
            transport(allOff) {
                assertEquals("GET", it.method)
                assertEquals("/auth/availability", it.url.encodedPath)
            }
        assertFalse(valid.availability().email)
        assertTrue(transport(allOff.replace("\"email\":false", "\"email\":true")).availability().email)
        for (payload in listOf("{}", "{", allOff.replace("false", "\"false\""), allOff.replace("false", "null"))) {
            val failure = assertThrows(AuthException::class.java) { transport(payload).availability() }
            assertEquals(AuthFailure.Invalid, failure.reason)
        }
    }

    @Test
    fun emailUsesSameContinuationForDifferentAddressesAndSendsNoOtherField() {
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
    fun registrationPreflightMapsOnlyTheCapacityCodeToCapacity() {
        val full =
            transport(envelope(409, "REGISTRATION_CAPACITY_REACHED"), 409) {
                assertEquals("GET", it.method)
                assertEquals("/auth/legal-requirements", it.url.encodedPath)
                assertEquals("en", it.header("Accept-Language"))
                assertEquals(null, it.body)
            }
        val denied = assertThrows(AuthException::class.java) { full.legalRequirements("en") }
        assertEquals(AuthFailure.Capacity, denied.reason)

        val other = transport("""{"code":"CONFLICT"}""", 409)
        assertEquals(AuthFailure.Conflict, assertThrows(AuthException::class.java) { other.legalRequirements("en") }.reason)
        val closed = transport(envelope(403, "REGISTRATION_UNAVAILABLE"), 403)
        assertEquals(AuthFailure.Closed, assertThrows(AuthException::class.java) { closed.legalRequirements("en") }.reason)
    }

    @Test
    fun safeResponsesDistinguishCredentialDenialDependencyTimeoutAndProxyFailure() {
        val denied = transport(envelope(401, "AUTHENTICATION_REQUIRED"), 401)
        for (address in listOf("known@example.test", "unknown@example.test")) {
            assertEquals(
                AuthFailure.InvalidCredentials,
                assertThrows(AuthException::class.java) { denied.signIn(address, "synthetic-password") }.reason,
            )
        }
        assertEquals(AuthFailure.Denied, assertThrows(AuthException::class.java) { denied.restore("synthetic") }.reason)
        val timeout = transport(envelope(503, "DEPENDENCY_TIMEOUT"), 503)
        assertEquals(AuthFailure.Timeout, assertThrows(AuthException::class.java) { timeout.restore("synthetic") }.reason)
        val proxy = transport("<html>Service starting</html>", 503)
        assertEquals(AuthFailure.Unavailable, assertThrows(AuthException::class.java) { proxy.restore("synthetic") }.reason)
        val foreignDenial = transport("""{"code":"AUTHENTICATION_REQUIRED"}""", 401)
        assertEquals(AuthFailure.Unavailable, assertThrows(AuthException::class.java) { foreignDenial.restore("synthetic") }.reason)
    }

    @Test
    fun readinessIsCredentialFreeAndAnUnsentRefreshCanBeRetried() {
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
            assertThrows(AuthException::class.java) {
                HttpEntryAuthApi(origin, unreachable).refresh("synthetic")
            }
        assertEquals(AuthFailure.Network, unsent.reason)
        assertTrue(unsent.safeToRetryRefresh)
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST))
            val noRetry = OkHttpClient.Builder().retryOnConnectionFailure(false).build()
            val ambiguous =
                assertThrows(AuthException::class.java) {
                    HttpEntryAuthApi(server.url("/"), noRetry).refresh("synthetic")
                }
            assertFalse(ambiguous.safeToRetryRefresh)
            assertEquals(1, server.requestCount)
        }
    }

    @Test
    fun signOutSendsCredentialsOnlyInAuthorizationHeader() {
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

    private fun transport(
        payload: String,
        status: Int = 200,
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
                        .body(payload.toResponseBody("application/json".toMediaType()))
                        .build()
                }.build(),
        )

    private fun envelope(
        status: Int,
        code: String,
    ) = """{"statusCode":$status,"code":"$code","messageKey":"error.${code.lowercase()}"}"""
}
