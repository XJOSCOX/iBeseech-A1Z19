package com.ibeseech.app.core.error

internal sealed interface AppFailure {
    data class Transport(
        val kind: TransportFailure,
    ) : AppFailure

    data class Http(
        val status: Int,
    ) : AppFailure

    data class Backend(
        val code: BackendErrorCode,
        val retryable: Boolean,
        val fields: List<ValidationSection>,
    ) : AppFailure

    data object Serialization : AppFailure

    data object Unexpected : AppFailure

    data object SessionExpired : AppFailure
}

internal enum class TransportFailure {
    OFFLINE,
    CONNECTION,
    DNS,
    TLS,
    TIMEOUT,
}

internal enum class ValidationSection {
    BODY,
    QUERY,
    PARAMS,
    HEADERS,
}

internal fun AppFailure.healthRetryAllowed(): Boolean =
    when (this) {
        is AppFailure.Transport -> {
            kind != TransportFailure.TLS
        }

        is AppFailure.Http -> {
            status in listOf(408, 429, 500, 502, 503, 504)
        }

        is AppFailure.Backend -> {
            retryable ||
                code in
                setOf(
                    BackendErrorCode.RATE_LIMIT_EXCEEDED,
                    BackendErrorCode.SERVICE_UNAVAILABLE,
                    BackendErrorCode.DEPENDENCY_UNAVAILABLE,
                    BackendErrorCode.DEPENDENCY_TIMEOUT,
                )
        }

        AppFailure.Serialization, AppFailure.Unexpected -> {
            true
        }

        AppFailure.SessionExpired -> {
            false
        }
    }
