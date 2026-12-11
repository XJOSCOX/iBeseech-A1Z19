package com.ibeseech.app.feature.entry

import com.ibeseech.app.BuildConfig
import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.core.network.client.HealthHttpClient
import com.ibeseech.app.core.network.client.UnexpectedPayload
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Connection
import okhttp3.EventListener
import okhttp3.Handshake
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okio.BufferedSink
import java.io.EOFException
import java.io.IOException
import java.io.InterruptedIOException
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.SocketException
import java.time.Instant
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

@Serializable
internal data class Availability(
    val email: Boolean,
    val facebook: Boolean,
    val google: Boolean,
    val phone: Boolean,
    val publicRegistrationAvailable: Boolean,
)

@Serializable
internal data class EmailContinuation(
    val next: String,
    val messageKey: String,
    val signInAvailable: Boolean = false,
    val registrationAvailable: Boolean = false,
)

@Serializable
internal data class SessionCredentials(
    val accessToken: String,
    val refreshToken: String,
    val sessionId: String,
    val accessExpiresAt: String,
    val sessionExpiresAt: String,
) {
    fun valid(): Boolean =
        runCatching {
            UUID.fromString(sessionId)
            val token = Regex("[A-Za-z0-9._~-]{1,4096}")
            token.matches(accessToken) && token.matches(refreshToken) &&
                accessToken != refreshToken && Instant.parse(accessExpiresAt) <= Instant.parse(sessionExpiresAt)
        }.getOrDefault(false)

    override fun toString(): String = "SessionCredentials(redacted)"
}

@Serializable
internal data class ActiveSession(
    val state: String,
    val accountId: String,
    val sessionId: String,
    val sessionExpiresAt: String,
    val routing: AccountRouting,
) {
    fun verifies(credentials: SessionCredentials): Boolean =
        runCatching {
            UUID.fromString(accountId)
            state == "active" && sessionId == credentials.sessionId && Instant.parse(sessionExpiresAt) > Instant.now()
        }.getOrDefault(false)
}

@Serializable
internal data class StartupContext(
    val version: Int,
    val session: ActiveSession,
    val location: LocationResult? = null,
    val capabilities: DiscoveryCapabilities? = null,
    val observedAt: String? = null,
    @kotlinx.serialization.Transient val full: FullStartup? = null,
) {
    override fun toString(): String = "StartupContext(redacted)"
}

@Serializable
internal enum class AccountRouting {
    @kotlinx.serialization.SerialName("legal_required")
    Legal,

    @kotlinx.serialization.SerialName("onboarding_required")
    Onboarding,

    @kotlinx.serialization.SerialName("ineligible")
    Ineligible,

    @kotlinx.serialization.SerialName("dashboard_ready")
    Dashboard,

    @kotlinx.serialization.SerialName("member_eligible")
    Member,
}

@Serializable
internal data class LegalRequirement(
    val policyId: String,
    val referenceId: String,
    val version: String,
    val language: String,
    val digest: String,
    val kind: String,
    val required: Boolean,
)

@Serializable
internal data class LegalRequirements(
    val language: String,
    val policies: List<LegalRequirement>,
)

@Serializable
internal data class LegalEvidence(
    val referenceId: String,
    val digest: String,
    val kind: String,
)

@Serializable
internal data class RegistrationSubmission(
    val operationId: String,
    val email: String,
    val password: String,
    val confirmation: String,
    val language: String,
    val evidence: List<LegalEvidence>,
) {
    override fun toString(): String = "RegistrationSubmission(redacted)"
}

internal enum class AuthFailure {
    Unavailable,
    Timeout,
    Network,
    Invalid,
    Denied,
    InvalidCredentials,
    AgeRequired,
    SessionEnded,
    Closed,
    Capacity,
    Legal,
    Conflict,
    RateLimited,
    DiscoveryMediaUnavailable,
}

internal class AuthException(
    val reason: AuthFailure,
    val safeToRetryRefresh: Boolean = false,
    val retryAfterSeconds: Long? = null,
) : IOException()

internal val AuthFailure.recoverableSessionCheck: Boolean
    get() = this in setOf(AuthFailure.Network, AuthFailure.Timeout, AuthFailure.Unavailable)

internal interface EntryAuthApi {
    suspend fun availability(): Availability

    suspend fun legalRequirements(language: String): LegalRequirements = throw AuthException(AuthFailure.Closed)

    suspend fun register(submission: RegistrationSubmission): Unit = throw AuthException(AuthFailure.Closed)

    suspend fun email(address: String): EmailContinuation

    suspend fun signIn(
        address: String,
        password: String,
    ): SessionCredentials

    suspend fun fullStartup(
        access: String,
        intent: StartupIntent,
        recovering: Boolean,
    ): FullStartup? = null

    suspend fun redeemStartupPortrait(
        access: String,
        grant: StartupPortraitGrant,
    ): DiscoveryPhotoDownload? = null

    suspend fun startupContext(
        access: String,
        permission: LocationPermission,
    ): StartupContext? = null

    suspend fun restore(access: String): ActiveSession

    suspend fun onboarding(access: String): OnboardingDraft = throw AuthException(AuthFailure.Unavailable)

    suspend fun profileReview(
        access: String,
        reviewToken: String?,
    ): ProfileReview = throw AuthException(AuthFailure.Unavailable)

    suspend fun location(
        access: String,
        command: LocationCommand?,
    ): LocationResult = throw AuthException(AuthFailure.Unavailable)

    suspend fun datingPreferences(
        access: String,
        mutation: DatingPreferenceMutation?,
    ): DatingPreferences = throw AuthException(AuthFailure.Unavailable)

    suspend fun profileMedia(
        access: String,
        mutation: MediaMutation?,
    ): ProfileMediaSnapshot = throw AuthException(AuthFailure.Unavailable)

    suspend fun profilePrivacy(
        access: String,
        change: PrivacyChange?,
    ): ProfilePrivacy = throw AuthException(AuthFailure.Unavailable)

    suspend fun updatePresence(
        access: String,
        foreground: Boolean,
    ): PresenceSettings = throw AuthException(AuthFailure.Unavailable)

    suspend fun discoveryCapabilities(access: String): DiscoveryCapabilities = throw AuthException(AuthFailure.Unavailable)

    suspend fun discoveryCities(
        access: String,
        query: String,
    ): DiscoveryCityResults = throw AuthException(AuthFailure.Unavailable)

    suspend fun discoveryLocations(
        access: String,
        change: DiscoveryLocationChange,
    ): DiscoveryCapabilities = throw AuthException(AuthFailure.Unavailable)

    suspend fun discoverySavedFilters(
        access: String,
        command: JsonObject,
    ): DiscoverySavedFilters = throw AuthException(AuthFailure.Unavailable)

    suspend fun discoveryQuery(
        access: String,
        query: DiscoveryQuery,
    ): DiscoveryPage = throw AuthException(AuthFailure.Unavailable)

    suspend fun discoveryPhoto(
        access: String,
        memberId: String,
        mediaId: String,
        selectedSlot: Int?,
    ): DiscoveryPhotoDownload? = throw AuthException(AuthFailure.Unavailable)

    suspend fun discoveryMediaGrant(
        access: String,
        memberId: String,
        mediaId: String,
        selectedSlot: Int?,
    ): DiscoveryPhotoGrant = throw AuthException(AuthFailure.Unavailable)

    suspend fun saveOnboarding(
        access: String,
        mutation: OnboardingMutation,
    ): OnboardingDraft = throw AuthException(AuthFailure.Unavailable)

    suspend fun checkRefreshReadiness()

    suspend fun refresh(refresh: String): SessionCredentials

    suspend fun signOut(
        access: String,
        all: Boolean,
    )
}

private class PermissionBoundLocationBody(
    private val body: RequestBody,
    private val stillAuthorized: () -> Boolean,
) : RequestBody() {
    override fun contentType() = body.contentType()

    override fun contentLength() = body.contentLength()

    override fun isOneShot() = true

    override fun writeTo(sink: BufferedSink) {
        if (!stillAuthorized()) throw IOException("Location permission changed")
        body.writeTo(sink)
    }
}

internal class HttpEntryAuthApi(
    private val origin: HttpUrl,
    client: OkHttpClient = HealthHttpClient.builder(origin).build(),
    private val storageClient: OkHttpClient = profileMediaClient,
    private val traceStartupRequests: Boolean = false,
) : EntryAuthApi {
    private class RequestProgress(
        val operation: String?,
    ) {
        @Volatile
        var sending = false

        @Volatile
        var connectionTrace: StartupHttpTrace? = null
    }

    private val requestProgressListener =
        object : EventListener() {
            override fun requestHeadersStart(call: Call) {
                call.request().tag(RequestProgress::class.java)?.sending = true
            }
        }

    private val protectedMediaClient =
        HealthHttpClient
            .mediaStreamBuilder(client)
            .dispatcher(storageClient.dispatcher)
            .connectTimeout(storageClient.connectTimeoutMillis.toLong(), TimeUnit.MILLISECONDS)
            .readTimeout(storageClient.readTimeoutMillis.toLong(), TimeUnit.MILLISECONDS)
            .writeTimeout(storageClient.writeTimeoutMillis.toLong(), TimeUnit.MILLISECONDS)
            .callTimeout(storageClient.callTimeoutMillis.toLong(), TimeUnit.MILLISECONDS)
            .retryOnConnectionFailure(storageClient.retryOnConnectionFailure)
            .followRedirects(false)
            .followSslRedirects(false)
            .build()

    private val client =
        client
            .newBuilder()
            .addInterceptor { chain ->
                val request = chain.request()
                val progress = request.tag(RequestProgress::class.java)
                progress?.connectionTrace?.stage("route setup")
                chain.proceed(request)
            }.eventListenerFactory { call ->
                val progress = call.request().tag(RequestProgress::class.java)
                val trace =
                    progress?.operation?.takeIf { traceStartupRequests && android.os.Trace.isEnabled() }?.let(::StartupHttpTrace)
                        ?: return@eventListenerFactory requestProgressListener
                val connection = StartupHttpTrace(checkNotNull(progress.operation))
                progress.connectionTrace = connection
                object : EventListener() {
                    override fun callStart(call: Call) {
                        trace.stage("dispatch")
                        connection.stage("enqueue to interceptor")
                    }

                    override fun dnsStart(
                        call: Call,
                        domainName: String,
                    ) {
                        connection.stage("dns")
                    }

                    override fun dnsEnd(
                        call: Call,
                        domainName: String,
                        inetAddressList: List<java.net.InetAddress>,
                    ) {
                        connection.stage("dns handoff")
                    }

                    override fun connectStart(
                        call: Call,
                        inetSocketAddress: InetSocketAddress,
                        proxy: Proxy,
                    ) {
                        connection.stage("tcp")
                    }

                    override fun secureConnectStart(call: Call) {
                        connection.stage("tls")
                    }

                    override fun secureConnectEnd(
                        call: Call,
                        handshake: Handshake?,
                    ) {
                        connection.stage("tls handoff")
                    }

                    override fun connectEnd(
                        call: Call,
                        inetSocketAddress: InetSocketAddress,
                        proxy: Proxy,
                        protocol: Protocol?,
                    ) {
                        connection.stage("connection acquisition")
                    }

                    override fun connectionAcquired(
                        call: Call,
                        acquiredConnection: Connection,
                    ) {
                        connection.stage("acquired to headers")
                    }

                    override fun requestHeadersStart(call: Call) {
                        progress.sending = true
                        connection.end()
                        trace.stage("headers wait")
                    }

                    override fun responseHeadersEnd(
                        call: Call,
                        response: Response,
                    ) {
                        trace.stage("body delivery")
                    }

                    override fun callEnd(call: Call) {
                        connection.end()
                        trace.end()
                    }

                    override fun callFailed(
                        call: Call,
                        ioe: IOException,
                    ) {
                        connection.end()
                        trace.end()
                    }
                }
            }.build()

    override suspend fun availability(): Availability {
        val payload = request("availability")
        val fields = decode<JsonObject>(payload)
        for (name in availabilityFields) {
            val value = fields[name] as? JsonPrimitive
            if (value == null || value.isString || value.content !in setOf("true", "false")) {
                throw AuthException(AuthFailure.Invalid)
            }
        }
        return decode(payload)
    }

    override suspend fun legalRequirements(language: String): LegalRequirements = decode(request("legal-requirements", language = language))

    override suspend fun register(submission: RegistrationSubmission) {
        val result = decode<JsonObject>(request("register", json.encodeToString(submission), expectedStatus = 202))
        if (result["messageKey"] != JsonPrimitive("auth.registration_received")) throw AuthException(AuthFailure.Invalid)
    }

    override suspend fun email(address: String): EmailContinuation {
        val value = decode<EmailContinuation>(request("email", json.encodeToString(mapOf("email" to address))))
        return when {
            value.next == "unavailable" && !value.signInAvailable && !value.registrationAvailable -> {
                throw AuthException(AuthFailure.Unavailable)
            }

            value.next == "credentials" && value.signInAvailable && value.messageKey == "auth.continue_with_email" -> {
                value
            }

            else -> {
                throw AuthException(AuthFailure.Invalid)
            }
        }
    }

    override suspend fun signIn(
        address: String,
        password: String,
    ): SessionCredentials = decode(request("password", json.encodeToString(mapOf("email" to address, "password" to password))))

    @Volatile private var startupAvailable = true

    @Volatile private var fullStartupAvailable = true

    override suspend fun fullStartup(
        access: String,
        intent: StartupIntent,
        recovering: Boolean,
    ): FullStartup? {
        if (!fullStartupAvailable && !recovering) return null
        val dispatch = android.os.SystemClock.elapsedRealtime()
        return try {
            decode<FullStartup>(request("startup/v2", body = json.encodeToString(intent), access = access)).copy(requestedAt = dispatch)
        } catch (failure: AuthException) {
            if (failure.reason != AuthFailure.Closed) throw failure
            if (!recovering) fullStartupAvailable = false
            null
        }
    }

    override suspend fun startupContext(
        access: String,
        permission: LocationPermission,
    ): StartupContext? {
        if (!startupAvailable || permission == LocationPermission.None) return null
        return try {
            val body = json.encodeToString(mapOf("locationPermission" to permission.name.lowercase(java.util.Locale.ROOT)))
            decode(request("startup/v1", body = body, access = access))
        } catch (failure: AuthException) {
            if (failure.reason != AuthFailure.Closed) throw failure
            startupAvailable = false
            null
        }
    }

    override suspend fun restore(access: String): ActiveSession = decode(request("session/restore", access = access, emptyPost = true))

    override suspend fun onboarding(access: String): OnboardingDraft = decode(request("onboarding", access = access))

    override suspend fun profileReview(
        access: String,
        reviewToken: String?,
    ): ProfileReview =
        decode(
            request(
                "onboarding/review",
                body = reviewToken?.let { json.encodeToString(mapOf("reviewToken" to it)) },
                access = access,
            ),
        )

    override suspend fun location(
        access: String,
        command: LocationCommand?,
    ): LocationResult =
        suspendCancellableCoroutine { continuation ->
            command?.requireAuthorization()
            val path = "member/location"
            val progress = RequestProgress("location".takeIf { command == null })
            val request = authRequest(path, command?.let { json.encodeToString(it) }, access, null, false, true, progress)
            val proofPermission = command?.stillAuthorized
            val body = request.body
            val guardedRequest =
                if (body != null && proofPermission != null) {
                    request.newBuilder().post(PermissionBoundLocationBody(body, proofPermission)).build()
                } else {
                    request
                }
            val call = client.newCall(guardedRequest)
            continuation.invokeOnCancellation { call.cancel() }
            if (!continuation.isActive) return@suspendCancellableCoroutine
            command?.requireAuthorization()
            call.enqueue(
                object : Callback {
                    override fun onFailure(
                        call: Call,
                        e: IOException,
                    ) {
                        if (proofPermission?.invoke() == false) {
                            continuation.cancel()
                        } else if (continuation.isActive) {
                            continuation.resumeWithException(transportFailure(e, progress))
                        }
                    }

                    override fun onResponse(
                        call: Call,
                        response: Response,
                    ) {
                        response.use {
                            if (continuation.isActive) {
                                try {
                                    val body = decode<LocationResult>(readResponse(path, response, 200))
                                    val serverTime =
                                        response.header("Date")?.let { date ->
                                            runCatching {
                                                java.time.ZonedDateTime
                                                    .parse(
                                                        date,
                                                        java.time.format.DateTimeFormatter.RFC_1123_DATE_TIME,
                                                    ).toInstant()
                                            }.getOrNull()
                                        }
                                    continuation.resume(body.copy(serverTime = serverTime))
                                } catch (error: IOException) {
                                    continuation.resumeWithException(
                                        if (error is AuthException) error else transportFailure(error, progress),
                                    )
                                }
                            }
                        }
                    }
                },
            )
        }

    override suspend fun datingPreferences(
        access: String,
        mutation: DatingPreferenceMutation?,
    ): DatingPreferences = decode(request("onboarding/preferences", body = mutation?.let { json.encodeToString(it) }, access = access))

    override suspend fun profileMedia(
        access: String,
        mutation: MediaMutation?,
    ): ProfileMediaSnapshot = decode(request("onboarding/media", body = mutation?.let { json.encodeToString(it) }, access = access))

    override suspend fun profilePrivacy(
        access: String,
        change: PrivacyChange?,
    ): ProfilePrivacy = decode(request("onboarding/privacy", body = change?.let { json.encodeToString(it) }, access = access))

    override suspend fun updatePresence(
        access: String,
        foreground: Boolean,
    ): PresenceSettings =
        decode(
            request(
                "presence/foreground",
                body = json.encodeToString(ForegroundPresence(foreground)),
                access = access,
            ),
        )

    override suspend fun discoveryCapabilities(access: String): DiscoveryCapabilities =
        decodeStartup("IB Capabilities decode", request("discovery/capabilities", access = access))

    override suspend fun discoveryCities(
        access: String,
        query: String,
    ): DiscoveryCityResults = decode(request("discovery/cities", body = json.encodeToString(DiscoveryCitySearch(query)), access = access))

    override suspend fun discoveryLocations(
        access: String,
        change: DiscoveryLocationChange,
    ): DiscoveryCapabilities = decode(request("discovery/locations", body = json.encodeToString(change), access = access))

    override suspend fun discoverySavedFilters(
        access: String,
        command: JsonObject,
    ): DiscoverySavedFilters = decode(request("discovery/saved-filters", body = json.encodeToString(command), access = access))

    override suspend fun discoveryQuery(
        access: String,
        query: DiscoveryQuery,
    ): DiscoveryPage {
        val body =
            if (query.live) {
                val payload = json.parseToJsonElement(json.encodeToString(query)).jsonObject
                JsonObject(
                    buildMap {
                        putAll(payload)
                        put("live", JsonPrimitive(true))
                        if (query.omit.isNotEmpty()) put("omit", kotlinx.serialization.json.JsonArray(query.omit.map(::JsonPrimitive)))
                    },
                ).toString()
            } else {
                json.encodeToString(query)
            }
        return decodeStartup("IB Discovery page decode", request("discovery/query", body = body, access = access))
    }

    override suspend fun discoveryPhoto(
        access: String,
        memberId: String,
        mediaId: String,
        selectedSlot: Int?,
    ): DiscoveryPhotoDownload? {
        val grant =
            traceMediaDelivery("IB Discovery portrait authorization") {
                discoveryMediaGrant(access, memberId, mediaId, selectedSlot)
            }
        return downloadDiscoveryGrant(grant)
    }

    override suspend fun redeemStartupPortrait(
        access: String,
        grant: StartupPortraitGrant,
    ): DiscoveryPhotoDownload? {
        val url = origin.resolve(grant.url)?.takeIf(::isDiscoveryContent) ?: throw AuthException(AuthFailure.Invalid)
        if (grant.expiresInSeconds !in 1..60) throw AuthException(AuthFailure.Invalid)
        return downloadDiscoveryGrant(DiscoveryPhotoGrant(url.toString(), grant.expiresInSeconds, DiscoveryDownloadAuthorization(access)))
    }

    private suspend fun downloadDiscoveryGrant(grant: DiscoveryPhotoGrant): DiscoveryPhotoDownload? {
        val url = discoveryDownloadUrl(grant.url)
        return try {
            traceMediaDelivery("IB Discovery portrait download") {
                val transport = if (grant.downloadAuthorization != null) protectedMediaClient else storageClient
                transport
                    .newCall(
                        Request
                            .Builder()
                            .url(url)
                            .header("Cache-Control", "no-store")
                            .apply {
                                grant.downloadAuthorization?.let { authorization ->
                                    header("X-iBeseech-Android-Build", BuildConfig.VERSION_NAME)
                                    authorization.headers().forEach { (key, value) -> header(key, value) }
                                }
                            }.build(),
                    ).consumeCancellable { response ->
                        if (grant.downloadAuthorization != null) traceHostedResponse("portrait", response)
                        if ((response.code == 401 || response.code == 404) && grant.downloadAuthorization != null) {
                            val failure = classifyResponse("discovery/content", response.code, response.peekBody(16_384).string(), null)
                            if (response.code == 401 || failure.reason == AuthFailure.DiscoveryMediaUnavailable) throw failure
                        }
                        when (response.code) {
                            408, 504 -> throw AuthException(AuthFailure.Timeout)
                            500, 502, 503 -> throw AuthException(AuthFailure.Unavailable)
                        }
                        if (!response.isSuccessful) return@consumeCancellable null
                        val payload = response.body ?: return@consumeCancellable null
                        val maxBytes = 8_388_608L
                        if (payload.contentLength() > maxBytes) return@consumeCancellable null
                        val source = payload.source()
                        if (source.request(maxBytes + 1)) null else DiscoveryPhotoDownload(source.readByteArray(), grant.expiresInSeconds)
                    }
            }
        } catch (failure: AuthException) {
            throw failure
        } catch (failure: IOException) {
            throw AuthException(if (failure is InterruptedIOException) AuthFailure.Timeout else AuthFailure.Network)
        }
    }

    private fun traceHostedResponse(
        operation: String?,
        response: Response,
    ) {
        if (operation == null || !traceStartupRequests || !android.os.Trace.isEnabled()) return
        val id = response.header("x-request-id") ?: return
        if (requestIdPattern.matches(id)) markStartupTrace("IB response $operation ${response.code} $id")
    }

    private suspend fun <T> traceMediaDelivery(
        section: String,
        block: suspend () -> T,
    ): T = if (traceStartupRequests) traceStartup(section, block) else block()

    override suspend fun discoveryMediaGrant(
        access: String,
        memberId: String,
        mediaId: String,
        selectedSlot: Int?,
    ): DiscoveryPhotoGrant {
        val grant =
            decode<DiscoveryPhotoGrant>(
                request("discovery/media", json.encodeToString(DiscoveryPhotoRequest(memberId, mediaId, selectedSlot)), access),
            )
        val downloadUrl = discoveryDownloadUrl(grant.url)
        if (grant.expiresInSeconds !in 1..120) throw AuthException(AuthFailure.Invalid)
        return if (isDiscoveryContent(downloadUrl)) {
            grant.copy(url = downloadUrl.toString(), downloadAuthorization = DiscoveryDownloadAuthorization(access))
        } else {
            grant
        }
    }

    private fun isDiscoveryContent(url: HttpUrl): Boolean =
        url.scheme == origin.scheme && url.host == origin.host && url.port == origin.port &&
            url.username.isEmpty() && url.password.isEmpty() && url.query == null && url.fragment == null &&
            url.pathSegments.size == 4 && url.pathSegments.take(3) == listOf("auth", "discovery", "content")

    private fun discoveryDownloadUrl(raw: String): HttpUrl =
        origin.resolve(raw)?.takeIf { isDiscoveryContent(it) } ?: trustedStorageUrl(raw)

    override suspend fun saveOnboarding(
        access: String,
        mutation: OnboardingMutation,
    ): OnboardingDraft = decode(request("onboarding", body = json.encodeToString(mutation), access = access))

    override suspend fun checkRefreshReadiness() {
        try {
            val payload = request("health/ready", authRoute = false)
            if (decode<JsonObject>(payload)["status"] == JsonPrimitive("ready")) return
        } catch (failure: AuthException) {
            if (failure.reason != AuthFailure.Invalid) throw failure
        }
        throw AuthException(AuthFailure.Unavailable)
    }

    override suspend fun refresh(refresh: String): SessionCredentials =
        decode(
            request(
                "session/refresh",
                json.encodeToString(
                    mapOf("refreshToken" to refresh),
                ),
            ),
        )

    override suspend fun signOut(
        access: String,
        all: Boolean,
    ) {
        request(if (all) "session/sign-out-all" else "session/sign-out", access = access, expectedStatus = 204, emptyPost = true)
    }

    private inline fun <reified T> decode(payload: String): T =
        try {
            json.decodeFromString<T>(payload)
        } catch (_: IllegalArgumentException) {
            throw AuthException(AuthFailure.Invalid)
        }

    private suspend inline fun <reified T> decodeStartup(
        section: String,
        payload: String,
    ): T = if (traceStartupRequests) traceStartup(section) { decode<T>(payload) } else decode(payload)

    private suspend fun request(
        path: String,
        body: String? = null,
        access: String? = null,
        expectedStatus: Int = 200,
        language: String? = null,
        emptyPost: Boolean = false,
        authRoute: Boolean = true,
    ): String {
        val operation =
            when (path) {
                "availability" -> "availability"
                "session/restore" -> "restore"
                "startup/v1" -> "startup"
                "startup/v2" -> "startup-full"
                "discovery/capabilities" -> "capabilities"
                "onboarding/preferences" -> if (body == null) "preferences" else null
                "discovery/query" -> "page"
                "discovery/media" -> "grant"
                else -> null
            }
        val progress = RequestProgress(operation)
        val request = authRequest(path, body, access, language, emptyPost, authRoute, progress)
        try {
            return try {
                client.newCall(request).consumeCancellable { response ->
                    traceHostedResponse(operation, response)
                    readResponse(path, response, expectedStatus)
                }
            } catch (failure: IOException) {
                // Recover from a dropped transport connection for reads only.
                // Credential rotation and other writes retain their own replay rules.
                val connectionDropped =
                    generateSequence<Throwable>(failure) { it.cause }
                        .take(4)
                        .any { it is SocketException || it is EOFException }
                if (request.method != "GET" || !connectionDropped) throw failure
                client.newCall(request).consumeCancellable { response ->
                    traceHostedResponse(operation, response)
                    readResponse(path, response, expectedStatus)
                }
            }
        } catch (failure: AuthException) {
            throw failure
        } catch (_: UnexpectedPayload) {
            throw AuthException(AuthFailure.Invalid)
        } catch (failure: IOException) {
            throw transportFailure(failure, progress)
        }
    }

    private fun authRequest(
        path: String,
        body: String?,
        access: String?,
        language: String?,
        emptyPost: Boolean,
        authRoute: Boolean,
        progress: RequestProgress,
    ): Request {
        val target =
            origin
                .newBuilder()
                .apply { if (authRoute) addPathSegment("auth") }
                .addPathSegments(path)
                .build()
        return Request
            .Builder()
            .url(target)
            .tag(RequestProgress::class.java, progress)
            .header("Accept", "application/json")
            .header("X-iBeseech-Profile-Catalog", "2")
            .header("X-iBeseech-Android-Build", BuildConfig.VERSION_NAME)
            .header("X-iBeseech-Activity-Privacy", "1")
            .header("X-iBeseech-Location-Management", "2")
            .header("Cache-Control", "no-store")
            .apply {
                if (access != null) header("Authorization", "Bearer $access")
                if (language != null) header("Accept-Language", language)
                if (body != null) post(body.toRequestBody("application/json".toMediaType()))
                if (emptyPost) post(byteArrayOf().toRequestBody())
            }.build()
    }

    private fun readResponse(
        path: String,
        response: Response,
        expectedStatus: Int,
    ): String {
        if (response.code != expectedStatus) {
            val error = response.body?.takeIf { it.contentType()?.subtype == "json" }?.string()
            throw classifyResponse(path, response.code, error, response.header("Retry-After"))
        }
        if (expectedStatus == 204) return ""
        val payload = response.body ?: throw AuthException(AuthFailure.Invalid)
        val type = payload.contentType()
        if (type?.type != "application" || type.subtype != "json") throw AuthException(AuthFailure.Invalid)
        return payload.string()
    }

    private fun transportFailure(
        error: IOException,
        progress: RequestProgress,
    ): AuthException =
        AuthException(
            if (error is InterruptedIOException) AuthFailure.Timeout else AuthFailure.Network,
            safeToRetryRefresh = !progress.sending,
        )

    private fun classifyResponse(
        path: String,
        status: Int,
        payload: String?,
        retryAfter: String?,
    ): AuthException {
        val error = payload?.let { runCatching { decode<JsonObject>(it) }.getOrNull() }
        val code = (error?.get("code") as? JsonPrimitive)?.takeIf(JsonPrimitive::isString)?.content
        val reportedStatus = (error?.get("statusCode") as? JsonPrimitive)?.takeUnless(JsonPrimitive::isString)?.intOrNull

        fun matches(expected: String): Boolean =
            code == expected && reportedStatus == status && error?.get("messageKey") == JsonPrimitive("error.${expected.lowercase()}")
        val registration = path in setOf("register", "legal-requirements")
        val rateLimited = status == 429 && matches("RATE_LIMIT_EXCEEDED")
        val mediaNotFound =
            status == 404 && (path == "discovery/media" || path == "discovery/content") && matches("RESOURCE_NOT_FOUND")
        val reason =
            when {
                path == "onboarding" && status == 400 && matches("ONBOARDING_AGE_REQUIRED") -> AuthFailure.AgeRequired
                path == "onboarding" && status == 400 && matches("VALIDATION_FAILED") -> AuthFailure.Invalid
                status == 401 && matches("AUTHENTICATION_REQUIRED") && path == "password" -> AuthFailure.InvalidCredentials
                status == 401 && matches("AUTHENTICATION_REQUIRED") -> AuthFailure.Denied
                registration && status == 403 && matches("REGISTRATION_UNAVAILABLE") -> AuthFailure.Closed
                registration && status == 409 && matches("REGISTRATION_CAPACITY_REACHED") -> AuthFailure.Capacity
                status == 409 -> AuthFailure.Conflict
                status == 400 && matches("INVALID_REQUEST") -> if (registration) AuthFailure.Legal else AuthFailure.Invalid
                status == 503 && matches("DEPENDENCY_TIMEOUT") -> AuthFailure.Timeout
                status == 429 -> AuthFailure.RateLimited
                path in setOf("startup/v1", "startup/v2") && status == 404 && matches("RESOURCE_NOT_FOUND") -> AuthFailure.Closed
                mediaNotFound -> AuthFailure.DiscoveryMediaUnavailable
                path == "discovery/media" && status in 400..499 -> AuthFailure.Invalid
                else -> AuthFailure.Unavailable
            }
        return AuthException(
            reason,
            safeToRetryRefresh = rateLimited,
            retryAfterSeconds = retryAfter?.takeIf { rateLimited }?.let(::parseRetryAfterSeconds),
        )
    }

    companion object {
        private val json = Json { ignoreUnknownKeys = true }
        private val requestIdPattern = Regex("[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
        private val availabilityFields = listOf("email", "facebook", "google", "phone", "publicRegistrationAvailable")

        fun create(configuration: AppConfiguration): EntryAuthApi =
            HttpEntryAuthApi(configuration.apiBaseUrl.toString().toHttpUrl(), traceStartupRequests = true)
    }
}

// The callback owns the response and any value it creates until the continuation
// receives it. Cancellation can resume the caller before the callback finishes.
internal suspend fun <T> Call.consumeCancellable(
    discard: (T) -> Unit = {},
    read: (Response) -> T,
): T =
    suspendCancellableCoroutine { continuation ->
        continuation.invokeOnCancellation { cancel() }
        if (!continuation.isActive) return@suspendCancellableCoroutine
        enqueue(
            object : Callback {
                override fun onFailure(
                    call: Call,
                    e: IOException,
                ) {
                    if (continuation.isActive) continuation.resumeWithException(e)
                }

                override fun onResponse(
                    call: Call,
                    response: Response,
                ) {
                    var produced: Result<T>? = null
                    try {
                        response.use {
                            if (!continuation.isActive) return
                            produced = Result.success(read(it))
                        }
                    } catch (failure: Exception) {
                        produced?.onSuccess(discard)
                        if (continuation.isActive) continuation.resumeWithException(failure)
                        return
                    }
                    continuation.resume(checkNotNull(produced).getOrThrow()) { _, undelivered, _ ->
                        discard(undelivered)
                    }
                }
            },
        )
    }
