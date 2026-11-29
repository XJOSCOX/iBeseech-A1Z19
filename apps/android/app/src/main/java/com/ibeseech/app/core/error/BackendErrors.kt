package com.ibeseech.app.core.error

import com.ibeseech.app.core.network.diagnostics.retryAfterSeconds
import com.ibeseech.app.core.network.diagnostics.safeRequestId
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull

internal data class HttpFailure(
    val failure: AppFailure,
    val requestId: String?,
    val retrySeconds: Long?,
)

internal object BackendErrors {
    fun interpret(
        status: Int,
        jsonBody: String?,
        headerId: String?,
        retryHeader: String?,
    ): HttpFailure {
        val correlation = safeRequestId(headerId)
        val envelope = jsonBody?.let(::parseObject)
        val code = envelope?.text("code")?.let { name -> BackendErrorCode.entries.firstOrNull { it.name == name } }
        val bodyId = safeRequestId(envelope?.text("requestId"))
        val retryable = envelope?.primitive("retryable")?.takeUnless(JsonPrimitive::isString)?.booleanOrNull
        val fields = envelope?.readFields()
        val valid =
            envelope != null && code != null && envelope.number("statusCode") == status && code.status == status &&
                envelope.text("messageKey") == code.key && envelope.text("message") != null &&
                bodyId != null && (correlation == null || correlation == bodyId) && retryable != null && fields != null
        val backend =
            if (valid) {
                AppFailure.Backend(checkNotNull(code), checkNotNull(retryable), checkNotNull(fields))
            } else {
                AppFailure.Http(status)
            }

        val retrySeconds =
            if (status == 429 || status == 503) {
                val headerSeconds = retryAfterSeconds(retryHeader)
                val bodySeconds =
                    if (valid) {
                        envelope
                            ?.primitive("retryAfterSeconds")
                            ?.takeUnless(JsonPrimitive::isString)
                            ?.content
                            ?.takeIf { it.isNotEmpty() && it.all { digit -> digit in '0'..'9' } }
                            ?.let(::retryAfterSeconds)
                    } else {
                        null
                    }
                listOfNotNull(headerSeconds, bodySeconds).maxOrNull()
            } else {
                null
            }

        return HttpFailure(backend, correlation ?: bodyId.takeIf { valid }, retrySeconds)
    }

    private fun parseObject(value: String): JsonObject? =
        try {
            Json.parseToJsonElement(value) as? JsonObject
        } catch (_: SerializationException) {
            null
        }

    private fun JsonObject.primitive(key: String): JsonPrimitive? = get(key) as? JsonPrimitive

    private fun JsonObject.text(key: String): String? = primitive(key)?.takeIf(JsonPrimitive::isString)?.content

    private fun JsonObject.number(key: String): Int? = primitive(key)?.takeUnless(JsonPrimitive::isString)?.intOrNull

    private fun JsonObject.readFields(): List<ValidationSection>? {
        val value = get("fields") ?: return emptyList()
        if (value !is JsonArray || value.size > ValidationSection.entries.size) return null
        return value
            .map { item ->
                val field = item as? JsonObject ?: return null
                if (field.text("code") != "INVALID") return null
                ValidationSection.entries.firstOrNull { it.name.lowercase() == field.text("field") } ?: return null
            }.distinct()
    }
}
