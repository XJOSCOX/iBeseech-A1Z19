package com.ibeseech.app.core.network.diagnostics

import java.time.Instant
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import kotlin.time.Duration.Companion.minutes

private val requestIdPattern = Regex("[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")

internal fun safeRequestId(value: String?): String? = value?.takeIf(requestIdPattern::matches)

internal fun retryAfterSeconds(
    raw: String?,
    now: Instant = Instant.now(),
): Long? {
    val value = raw?.trim()?.takeIf { it.isNotEmpty() && it.length <= 40 } ?: return null
    val seconds =
        if (value.all { it in '0'..'9' }) {
            value.toLongOrNull() ?: Long.MAX_VALUE
        } else {
            try {
                ZonedDateTime.parse(value, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant().epochSecond - now.epochSecond
            } catch (_: DateTimeParseException) {
                return null
            }
        }
    return seconds.coerceIn(0, 5.minutes.inWholeSeconds)
}
