package com.ibeseech.app

import com.ibeseech.app.core.error.AppFailure
import com.ibeseech.app.core.error.BackendErrors
import com.ibeseech.app.core.error.labelResource
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.Parameterized

@RunWith(Parameterized::class)
class BackendErrorMappingTest(
    private val status: Int,
    private val code: String,
    private val key: String,
    private val resource: Int,
) {
    @Test
    fun catalogTupleSelectsOnlyApprovedLocalCopy() {
        val result = BackendErrors.interpret(status, testEnvelope(status, code, key), null, null)
        assertEquals(code, (result.failure as AppFailure.Backend).code.name)
        assertEquals(resource, result.failure.labelResource())
        assertEquals(TEST_REQUEST_ID, result.requestId)
        assertFalse(result.toString().contains("untrusted-message"))
    }

    companion object {
        @JvmStatic
        @Parameterized.Parameters(name = "{1}")
        fun catalog(): List<Array<Any>> =
            listOf(
                arrayOf(400, "INVALID_REQUEST", "invalid_request", R.string.error_invalid_request),
                arrayOf(400, "VALIDATION_FAILED", "validation_failed", R.string.error_validation_failed),
                arrayOf(401, "AUTHENTICATION_REQUIRED", "authentication_required", R.string.error_authentication_required),
                arrayOf(403, "FORBIDDEN_OPERATION", "forbidden_operation", R.string.error_forbidden_operation),
                arrayOf(404, "RESOURCE_NOT_FOUND", "resource_not_found", R.string.error_resource_not_found),
                arrayOf(409, "CONFLICT", "conflict", R.string.error_conflict),
                arrayOf(409, "CONSTRAINT_CONFLICT", "constraint_conflict", R.string.error_constraint_conflict),
                arrayOf(409, "TRANSACTION_CONFLICT", "transaction_conflict", R.string.error_transaction_conflict),
                arrayOf(413, "PAYLOAD_TOO_LARGE", "payload_too_large", R.string.error_payload_too_large),
                arrayOf(414, "URI_TOO_LONG", "uri_too_long", R.string.error_uri_too_long),
                arrayOf(415, "UNSUPPORTED_MEDIA_TYPE", "unsupported_media_type", R.string.error_unsupported_media_type),
                arrayOf(429, "RATE_LIMIT_EXCEEDED", "rate_limit_exceeded", R.string.error_rate_limit_exceeded),
                arrayOf(500, "INTERNAL_SERVER_ERROR", "internal_server_error", R.string.error_internal_server_error),
                arrayOf(503, "SERVICE_UNAVAILABLE", "service_unavailable", R.string.error_service_unavailable),
                arrayOf(503, "DEPENDENCY_UNAVAILABLE", "dependency_unavailable", R.string.error_dependency_unavailable),
                arrayOf(503, "DEPENDENCY_TIMEOUT", "dependency_timeout", R.string.error_dependency_timeout),
            )
    }
}

internal const val TEST_REQUEST_ID = "db5e7d14-a659-4504-a48b-b99b0ecff2a1"

internal fun testEnvelope(
    status: Int,
    code: String,
    key: String,
    optional: String = "",
): String =
    """{"statusCode":$status,"code":"$code","messageKey":"$key","message":"untrusted-message","requestId":"$TEST_REQUEST_ID","retryable":false$optional}"""
