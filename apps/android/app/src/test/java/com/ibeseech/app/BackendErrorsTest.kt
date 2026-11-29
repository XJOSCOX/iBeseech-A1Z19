package com.ibeseech.app

import com.ibeseech.app.core.error.AppFailure
import com.ibeseech.app.core.error.BackendErrors
import com.ibeseech.app.core.error.TransportFailure
import com.ibeseech.app.core.error.ValidationSection
import com.ibeseech.app.core.error.classifyFailure
import com.ibeseech.app.core.error.healthRetryAllowed
import com.ibeseech.app.core.error.labelResource
import com.ibeseech.app.core.network.diagnostics.retryAfterSeconds
import kotlinx.coroutines.CancellationException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.IOException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.time.Instant
import javax.net.ssl.SSLHandshakeException

class BackendErrorsTest {
    @Test
    fun unknownAndReservedCodesDoNotActivateBehavior() {
        val codes = listOf("NEW_CODE", "REGISTRATION_CAPACITY_REACHED")
        for (code in codes) {
            val result = BackendErrors.interpret(409, testEnvelope(409, code, code.lowercase()), null, null)
            assertEquals(R.string.error_unexpected_response, result.failure.labelResource())
            assertNull(result.requestId)
        }
    }

    @Test
    fun rejectsIncorrectMessageKeyOrInconsistentHttpStatus() {
        val mismatchedKey = testEnvelope(409, "CONFLICT", "constraint_conflict")
        assertEquals(AppFailure.Http(409), BackendErrors.interpret(409, mismatchedKey, null, null).failure)
        assertEquals(AppFailure.Http(400), BackendErrors.interpret(400, testEnvelope(409, "CONFLICT", "conflict"), null, null).failure)
    }

    @Test
    fun rejectsInvalidJsonMissingValuesAndWrongFieldTypes() {
        val valid = testEnvelope(409, "CONFLICT", "conflict")
        for (body in listOf(
            "{",
            "[]",
            "{}",
            valid.replace(",\"retryable\":false", ""),
            valid.replace("409", "\"409\""),
            valid.replace("false", "\"false\""),
        )) {
            assertEquals(AppFailure.Http(409), BackendErrors.interpret(409, body, null, null).failure)
        }
    }

    @Test
    fun keepsOnlyApprovedValidationSections() {
        val safe =
            testEnvelope(
                400,
                "VALIDATION_FAILED",
                "validation_failed",
                ""","fields":[{"field":"body","code":"INVALID","detail":"untrusted-value"}]""",
            )
        val accepted = BackendErrors.interpret(400, safe, TEST_REQUEST_ID, null)
        assertEquals(listOf(ValidationSection.BODY), (accepted.failure as AppFailure.Backend).fields)
        assertFalse(accepted.toString().contains("untrusted-value"))
        val unsafe = safe.replace("\"body\"", "\"profile.password\"")
        assertEquals(AppFailure.Http(400), BackendErrors.interpret(400, unsafe, null, null).failure)
    }

    @Test
    fun conflictingCorrelationDiscardsBodyAndKeepsTrustedShapeHeader() {
        val header = "f693df11-50b2-4ebb-b263-7010d7a0f2bc"
        val result = BackendErrors.interpret(409, testEnvelope(409, "CONFLICT", "conflict"), header, null)
        assertEquals(AppFailure.Http(409), result.failure)
        assertEquals(header, result.requestId)
    }

    @Test
    fun rateLimitUsesLongerValidDelayAndCapsIt() {
        val body = testEnvelope(429, "RATE_LIMIT_EXCEEDED", "rate_limit_exceeded", ""","retryAfterSeconds":40""")
        assertEquals(40L, BackendErrors.interpret(429, body, null, "8").retrySeconds)
        assertEquals(60L, BackendErrors.interpret(429, body, null, "60").retrySeconds)
        assertEquals(300L, BackendErrors.interpret(429, body, null, "9999999999999999999999").retrySeconds)
        assertEquals(40L, BackendErrors.interpret(429, body, null, "bad").retrySeconds)
    }

    @Test
    fun invalidRetryBodyDoesNotControlWaitingAndOtherStatusesDoNotWait() {
        val body = testEnvelope(429, "RATE_LIMIT_EXCEEDED", "rate_limit_exceeded", ""","retryAfterSeconds":"3600"""")
        assertNull(BackendErrors.interpret(429, body, null, null).retrySeconds)
        assertEquals(9L, BackendErrors.interpret(429, "{", null, "9").retrySeconds)
        assertNull(BackendErrors.interpret(409, body, null, "12").retrySeconds)
    }

    @Test
    fun retryParserSupportsHttpDateAndRejectsInvalidValues() {
        val now = Instant.parse("2026-11-29T12:00:00Z")
        assertEquals(15L, retryAfterSeconds("Sun, 29 Nov 2026 12:00:15 GMT", now))
        assertEquals(0L, retryAfterSeconds("Sun, 29 Nov 2026 11:59:00 GMT", now))
        for (value in listOf("-1", "3.5", "bogus", "9".repeat(41))) assertNull(retryAfterSeconds(value, now))
    }

    @Test
    fun offlineDnsConnectionTlsAndTimeoutHaveSeparateMessages() {
        val cases =
            listOf(
                Triple(UnknownHostException(), false, TransportFailure.OFFLINE),
                Triple(UnknownHostException(), true, TransportFailure.DNS),
                Triple(IOException(), true, TransportFailure.CONNECTION),
                Triple(SSLHandshakeException("private-marker"), true, TransportFailure.TLS),
                Triple(SocketTimeoutException(), true, TransportFailure.TIMEOUT),
            )
        val labels =
            cases.map { (error, network, kind) ->
                val expected = AppFailure.Transport(kind)
                assertEquals(expected, classifyFailure(error) { network })
                expected.labelResource()
            }
        assertEquals(5, labels.distinct().size)
        assertFalse(AppFailure.Transport(TransportFailure.TLS).healthRetryAllowed())
    }

    @Test
    fun cancellationIsPropagatedAndUnknownExceptionsUseSafeCopy() {
        val cancellation = CancellationException()
        assertSame(cancellation, assertThrows(CancellationException::class.java) { classifyFailure(cancellation) { true } })
        val failure = classifyFailure(IllegalStateException("private-marker")) { true }
        assertEquals(R.string.error_unknown, failure.labelResource())
        assertFalse(failure.toString().contains("private-marker"))
    }

    @Test
    fun a401DoesNotImplySessionExpiry() {
        val result = BackendErrors.interpret(401, testEnvelope(401, "AUTHENTICATION_REQUIRED", "authentication_required"), null, null)
        assertEquals(R.string.error_authentication_required, result.failure.labelResource())
        assertFalse(result.failure.healthRetryAllowed())
        assertEquals(R.string.error_session_expired, AppFailure.SessionExpired.labelResource())
    }
}
