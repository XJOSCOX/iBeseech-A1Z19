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
    val routing: AccountRouting,
) {
    fun verifies(credentials: SessionCredentials): Boolean =
        runCatching {
            UUID.fromString(accountId)
            state == "active" && sessionId == credentials.sessionId && Instant.parse(sessionExpiresAt) > Instant.now()
        }.getOrDefault(false)
}

@Serializable
internal enum class AccountRouting {
    @kotlinx.serialization.SerialName("legal_required")
    Legal,

    @kotlinx.serialization.SerialName("onboarding_required")
    Onboarding,

    @kotlinx.serialization.SerialName("ineligible")
    Ineligible,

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

    fun legalRequirements(language: String): LegalRequirements = throw AuthException(AuthFailure.Closed)

    fun register(submission: RegistrationSubmission): Unit = throw AuthException(AuthFailure.Closed)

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

    override fun legalRequirements(language: String): LegalRequirements = decode(request("legal-requirements", language = language))

    override fun register(submission: RegistrationSubmission) {
        val result = decode<JsonObject>(request("register", json.encodeToString(submission), expectedStatus = 202))
        if (result["messageKey"] != JsonPrimitive("auth.registration_received")) throw AuthException(AuthFailure.Invalid)
    }

    override fun email(address: String): EmailContinuation {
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

    override fun signIn(
        address: String,
        password: String,
    ): SessionCredentials = decode(request("password", json.encodeToString(mapOf("email" to address, "password" to password))))

    override fun restore(access: String): ActiveSession = decode(request("session/restore", access = access, emptyPost = true))

    override fun refresh(refresh: String): SessionCredentials =
        decode(
            request(
                "session/refresh",
                json.encodeToString(
                    mapOf("refreshToken" to refresh),
                ),
            ),
        )

    override fun signOut(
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

    private fun request(
        path: String,
        body: String? = null,
        access: String? = null,
        expectedStatus: Int = 200,
        language: String? = null,
        emptyPost: Boolean = false,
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
                    if (language != null) header("Accept-Language", language)
                    if (body != null) post(body.toRequestBody("application/json".toMediaType()))
                    if (emptyPost) post(byteArrayOf().toRequestBody())
                }.build()
        try {
            return client.newCall(request).execute().use { response ->
                if (response.code != expectedStatus) {
                    throw AuthException(
                        when (response.code) {
                            400 -> {
                                if (path == "register") AuthFailure.Legal else AuthFailure.Invalid
                            }

                            401 -> {
                                AuthFailure.Denied
                            }

                            403 -> {
                                if (path in setOf("legal-requirements", "register")) AuthFailure.Closed else AuthFailure.Denied
                            }

                            409 -> {
                                if (
                                    (path == "register" || path == "legal-requirements") &&
                                    decode<JsonObject>(response.body?.string().orEmpty())["code"] ==
                                    JsonPrimitive("REGISTRATION_CAPACITY_REACHED")
                                ) {
                                    AuthFailure.Capacity
                                } else {
                                    AuthFailure.Conflict
                                }
                            }

                            429 -> {
                                AuthFailure.RateLimited
                            }

                            else -> {
                                AuthFailure.Unavailable
                            }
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
