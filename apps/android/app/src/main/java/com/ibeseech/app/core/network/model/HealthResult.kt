package com.ibeseech.app.core.network.model

import kotlinx.serialization.Serializable

internal enum class HealthEndpoint {
    GENERAL,
    LIVENESS,
    READINESS,
}

internal enum class HealthState {
    IDLE,
    CONNECTING,
    AVAILABLE,
    NOT_READY,
    CONNECTION_FAILED,
    TIMED_OUT,
    UNEXPECTED_RESPONSE,
}

internal enum class DiagnosticCategory {
    SUCCESS,
    NOT_READY,
    HTTP,
    CONNECTION,
    TIMEOUT,
    PAYLOAD,
}

internal data class RequestDiagnostic(
    val endpoint: HealthEndpoint,
    val status: Int?,
    val durationMillis: Long,
    val requestId: String?,
    val category: DiagnosticCategory,
)

internal data class HealthSnapshot(
    val state: HealthState = HealthState.IDLE,
    val reachable: Boolean = false,
    val live: Boolean? = null,
    val ready: Boolean? = null,
    val diagnostic: RequestDiagnostic? = null,
    val retryAtNanos: Long? = null,
)

@Serializable
internal data class HealthPayload(
    val status: String,
)

@Serializable
internal data class NotReadyPayload(
    val statusCode: Int,
    val code: String,
    val messageKey: String,
)
