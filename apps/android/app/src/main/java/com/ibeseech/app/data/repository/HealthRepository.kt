package com.ibeseech.app.data.repository

import com.ibeseech.app.core.error.AppFailure
import com.ibeseech.app.core.error.BackendErrorCode
import com.ibeseech.app.core.error.BackendErrors
import com.ibeseech.app.core.error.TransportFailure
import com.ibeseech.app.core.error.classifyFailure
import com.ibeseech.app.core.error.healthRetryAllowed
import com.ibeseech.app.core.network.api.HealthApi
import com.ibeseech.app.core.network.diagnostics.safeRequestId
import com.ibeseech.app.core.network.model.DiagnosticCategory
import com.ibeseech.app.core.network.model.HealthEndpoint
import com.ibeseech.app.core.network.model.HealthPayload
import com.ibeseech.app.core.network.model.HealthSnapshot
import com.ibeseech.app.core.network.model.HealthState
import com.ibeseech.app.core.network.model.RequestDiagnostic
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import okhttp3.ResponseBody
import retrofit2.Response
import java.util.concurrent.TimeUnit
import kotlin.coroutines.coroutineContext

internal class HealthRepository(
    private val api: HealthApi,
    private val nanoTime: () -> Long = System::nanoTime,
    private val hasNetwork: () -> Boolean = { true },
) {
    private val mutableState = MutableStateFlow(HealthSnapshot())
    val state = mutableState.asStateFlow()
    private val inFlight = Mutex()
    private val json = Json { ignoreUnknownKeys = true }

    suspend fun check() {
        if (!inFlight.tryLock()) return
        try {
            val previous = state.value
            if (previous.retryAtNanos?.let { it - nanoTime() > 0 } == true ||
                previous.failure?.healthRetryAllowed() == false
            ) {
                return
            }
            mutableState.value = HealthSnapshot(state = HealthState.CONNECTING)
            for (endpoint in HealthEndpoint.entries) {
                val result = probe(endpoint, state.value)
                coroutineContext.ensureActive()
                mutableState.value = result
                if (result.state != HealthState.CONNECTING) break
            }
        } catch (cancelled: CancellationException) {
            mutableState.value = HealthSnapshot()
            throw cancelled
        } finally {
            inFlight.unlock()
        }
    }

    private suspend fun probe(
        endpoint: HealthEndpoint,
        snapshot: HealthSnapshot,
    ): HealthSnapshot {
        val started = nanoTime()
        return try {
            val response =
                when (endpoint) {
                    HealthEndpoint.GENERAL -> api.health()
                    HealthEndpoint.LIVENESS -> api.live()
                    HealthEndpoint.READINESS -> api.ready()
                }
            interpret(endpoint, response, snapshot, started)
        } catch (error: Exception) {
            val failure = classifyFailure(error, hasNetwork)
            val state =
                when (failure) {
                    AppFailure.Transport(TransportFailure.TIMEOUT) -> HealthState.TIMED_OUT
                    is AppFailure.Transport -> HealthState.CONNECTION_FAILED
                    else -> HealthState.UNEXPECTED_RESPONSE
                }
            val category =
                when (state) {
                    HealthState.TIMED_OUT -> DiagnosticCategory.TIMEOUT
                    HealthState.CONNECTION_FAILED -> DiagnosticCategory.CONNECTION
                    else -> if (failure == AppFailure.Serialization) DiagnosticCategory.PAYLOAD else DiagnosticCategory.INTERNAL
                }
            snapshot.copy(
                state = state,
                failure = failure,
                diagnostic = RequestDiagnostic(endpoint, null, elapsed(started), null, category),
            )
        }
    }

    private fun interpret(
        endpoint: HealthEndpoint,
        response: Response<ResponseBody>,
        snapshot: HealthSnapshot,
        started: Long,
    ): HealthSnapshot {
        val status = response.code()
        val body =
            (response.body() ?: response.errorBody())?.use { source ->
                if (source.contentType()?.subtype == "json") source.string() else null
            }
        val requestId = response.headers()["X-Request-Id"]
        if (status != 200) {
            val error = BackendErrors.interpret(status, body, requestId, response.headers()["Retry-After"])
            val notReady =
                endpoint == HealthEndpoint.READINESS &&
                    (error.failure as? AppFailure.Backend)?.code == BackendErrorCode.SERVICE_UNAVAILABLE
            return snapshot.copy(
                state = if (notReady) HealthState.NOT_READY else HealthState.UNEXPECTED_RESPONSE,
                reachable = true,
                ready = if (notReady) false else snapshot.ready,
                diagnostic =
                    RequestDiagnostic(
                        endpoint,
                        status,
                        elapsed(started),
                        error.requestId,
                        if (notReady) DiagnosticCategory.NOT_READY else DiagnosticCategory.HTTP,
                    ),
                failure = error.failure,
                retryAtNanos = error.retrySeconds?.let { nanoTime() + TimeUnit.SECONDS.toNanos(it) },
            )
        }
        val expected = if (endpoint == HealthEndpoint.READINESS) "ready" else "alive"
        val valid = parseStatus(body) == expected
        return snapshot.copy(
            state =
                when {
                    !valid -> HealthState.UNEXPECTED_RESPONSE
                    endpoint == HealthEndpoint.READINESS -> HealthState.AVAILABLE
                    else -> HealthState.CONNECTING
                },
            reachable = true,
            live = if (endpoint == HealthEndpoint.LIVENESS && valid) true else snapshot.live,
            ready = if (endpoint == HealthEndpoint.READINESS && valid) true else snapshot.ready,
            diagnostic =
                RequestDiagnostic(
                    endpoint,
                    status,
                    elapsed(started),
                    safeRequestId(requestId),
                    if (valid) DiagnosticCategory.SUCCESS else DiagnosticCategory.PAYLOAD,
                ),
            failure = if (valid) null else AppFailure.Serialization,
        )
    }

    private fun parseStatus(value: String?): String? =
        try {
            value?.let { json.decodeFromString<HealthPayload>(it).status }
        } catch (_: SerializationException) {
            null
        }

    private fun elapsed(started: Long): Long = TimeUnit.NANOSECONDS.toMillis(nanoTime() - started)
}
