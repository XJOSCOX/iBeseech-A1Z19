package com.ibeseech.app.feature.entry

import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.core.network.client.HealthHttpClient
import com.ibeseech.app.core.network.client.UnexpectedPayload
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.io.InterruptedIOException
import java.time.Instant
import java.util.UUID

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
) {
    fun verifies(credentials: SessionCredentials): Boolean =
        runCatching {
            UUID.fromString(accountId)
            state == "active" && sessionId == credentials.sessionId && Instant.parse(sessionExpiresAt) > Instant.now()
        }.getOrDefault(false)
}

internal enum class AuthFailure {
    Unavailable,
    Timeout,
    Network,
    Invalid,
    Denied,
    Closed,
    Capacity,
    Legal,
    Conflict,
    RateLimited,
}

internal class AuthException(
    val reason: AuthFailure,
) : IOException()

internal interface EntryAuthApi {
    fun availability(): Availability

    fun email(address: String): EmailContinuation

    fun signIn(
        address: String,
        password: String,
    ): SessionCredentials

    fun restore(access: String): ActiveSession

    fun refresh(refresh: String): SessionCredentials

    fun signOut(
        access: String,
        all: Boolean,
    )
}

internal class HttpEntryAuthApi(
    private val origin: HttpUrl,
    private val client: OkHttpClient = HealthHttpClient.builder(origin).build(),
) : EntryAuthApi {
    override fun availability(): Availability {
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

    override fun email(address: String): EmailContinuation {
        val value = decode<EmailContinuation>(request("email", mapOf("email" to address)))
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

    override fun signIn(
        address: String,
        password: String,
    ): SessionCredentials = decode(request("password", mapOf("email" to address, "password" to password)))

    override fun restore(access: String): ActiveSession = decode(request("session/restore", emptyMap(), access))

    override fun refresh(refresh: String): SessionCredentials = decode(request("session/refresh", mapOf("refreshToken" to refresh)))

    override fun signOut(
        access: String,
        all: Boolean,
    ) {
        request(if (all) "session/sign-out-all" else "session/sign-out", emptyMap(), access, 204)
    }

    private inline fun <reified T> decode(payload: String): T =
        try {
            json.decodeFromString<T>(payload)
        } catch (_: IllegalArgumentException) {
            throw AuthException(AuthFailure.Invalid)
        }

    private fun request(
        path: String,
        body: Map<String, String>? = null,
        access: String? = null,
        expectedStatus: Int = 200,
    ): String {
        val target =
            origin
                .newBuilder()
                .addPathSegment("auth")
                .addPathSegments(path)
                .build()
        val request =
            Request
                .Builder()
                .url(target)
                .header("Accept", "application/json")
                .header("Cache-Control", "no-store")
                .apply {
                    if (access != null) header("Authorization", "Bearer $access")
                    if (body != null) post(json.encodeToString(body).toRequestBody("application/json".toMediaType()))
                }.build()
        try {
            return client.newCall(request).execute().use { response ->
                if (response.code != expectedStatus) {
                    throw AuthException(
                        when (response.code) {
                            400 -> AuthFailure.Invalid
                            401, 403 -> AuthFailure.Denied
                            409 -> AuthFailure.Conflict
                            429 -> AuthFailure.RateLimited
                            else -> AuthFailure.Unavailable
                        },
                    )
                }
                if (expectedStatus == 204) return@use ""
                val payload = response.body ?: throw AuthException(AuthFailure.Invalid)
                val type = payload.contentType()
                if (type?.type != "application" || type.subtype != "json") throw AuthException(AuthFailure.Invalid)
                payload.string()
            }
        } catch (failure: AuthException) {
            throw failure
        } catch (_: UnexpectedPayload) {
            throw AuthException(AuthFailure.Invalid)
        } catch (_: InterruptedIOException) {
            throw AuthException(AuthFailure.Timeout)
        } catch (_: IOException) {
            throw AuthException(AuthFailure.Network)
        }
    }

    companion object {
        private val json = Json { ignoreUnknownKeys = true }
        private val availabilityFields = listOf("email", "facebook", "google", "phone", "publicRegistrationAvailable")

        fun create(configuration: AppConfiguration): EntryAuthApi = HttpEntryAuthApi(configuration.apiBaseUrl.toString().toHttpUrl())
    }
}
