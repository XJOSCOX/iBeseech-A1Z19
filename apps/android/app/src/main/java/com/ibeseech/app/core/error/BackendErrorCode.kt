package com.ibeseech.app.core.error

import com.ibeseech.app.R

internal enum class BackendErrorCode(
    val status: Int,
    val key: String,
    val label: Int,
) {
    INVALID_REQUEST(400, "invalid_request", R.string.error_invalid_request),
    VALIDATION_FAILED(400, "validation_failed", R.string.error_validation_failed),
    AUTHENTICATION_REQUIRED(401, "authentication_required", R.string.error_authentication_required),
    FORBIDDEN_OPERATION(403, "forbidden_operation", R.string.error_forbidden_operation),
    RESOURCE_NOT_FOUND(404, "resource_not_found", R.string.error_resource_not_found),
    CONFLICT(409, "conflict", R.string.error_conflict),
    CONSTRAINT_CONFLICT(409, "constraint_conflict", R.string.error_constraint_conflict),
    TRANSACTION_CONFLICT(409, "transaction_conflict", R.string.error_transaction_conflict),
    PAYLOAD_TOO_LARGE(413, "payload_too_large", R.string.error_payload_too_large),
    URI_TOO_LONG(414, "uri_too_long", R.string.error_uri_too_long),
    UNSUPPORTED_MEDIA_TYPE(415, "unsupported_media_type", R.string.error_unsupported_media_type),
    RATE_LIMIT_EXCEEDED(429, "rate_limit_exceeded", R.string.error_rate_limit_exceeded),
    INTERNAL_SERVER_ERROR(500, "internal_server_error", R.string.error_internal_server_error),
    SERVICE_UNAVAILABLE(503, "service_unavailable", R.string.error_service_unavailable),
    DEPENDENCY_UNAVAILABLE(503, "dependency_unavailable", R.string.error_dependency_unavailable),
    DEPENDENCY_TIMEOUT(503, "dependency_timeout", R.string.error_dependency_timeout),
}
