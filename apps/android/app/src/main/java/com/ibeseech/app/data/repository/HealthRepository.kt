package com.ibeseech.app.data.repository

import com.ibeseech.app.core.network.api.HealthApi
import com.ibeseech.app.core.network.client.UnexpectedPayload
import com.ibeseech.app.core.network.diagnostics.retryAfterSeconds
import com.ibeseech.app.core.network.diagnostics.safeRequestId
import com.ibeseech.app.core.network.model.DiagnosticCategory
import com.ibeseech.app.core.network.model.HealthEndpoint
import com.ibeseech.app.core.network.model.HealthPayload
import com.ibeseech.app.core.network.model.HealthSnapshot
import com.ibeseech.app.core.network.model.HealthState
import com.ibeseech.app.core.network.model.NotReadyPayload
import com.ibeseech.app.core.network.model.RequestDiagnostic
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import okhttp3.ResponseBody
import retrofit2.Response
import java.io.IOException
import java.io.InterruptedIOException
import java.util.concurrent.TimeUnit

internal class HealthRepository(
    private val api: HealthApi,
    private val nanoTime: () -> Long = System::nanoTime,
) {
    private val mutableState = MutableStateFlow(HealthSnapshot())
    val state = mutableState.asStateFlow()
    private val inFlight = Mutex()
    private val json = Json { ignoreUnknownKeys = true }

    suspend fun check() {
        if (!inFlight.tryLock()) return
        try {
            val previous = state.value
            if (previous.retryAtNanos?.let { it - nanoTime() > 0 } == true) return
            mutableState.value = HealthSnapshot(state = HealthState.CONNECTING)
            for (endpoint in HealthEndpoint.entries) {
                val result = probe(endpoint, state.value)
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
        } catch (_: InterruptedIOException) {
            failure(endpoint, snapshot, started, HealthState.TIMED_OUT, DiagnosticCategory.TIMEOUT)
        } catch (_: UnexpectedPayload) {
            failure(endpoint, snapshot, started, HealthState.UNEXPECTED_RESPONSE, DiagnosticCategory.PAYLOAD)
        } catch (_: IOException) {
            failure(endpoint, snapshot, started, HealthState.CONNECTION_FAILED, DiagnosticCategory.CONNECTION)
        }
    }

    private fun interpret(
        endpoint: HealthEndpoint,
        response: Response<ResponseBody>,
        snapshot: HealthSnapshot,
        started: Long,
    ): HealthSnapshot {
        val status = response.code()
        val responseBody = response.body() ?: response.errorBody()
        val value = responseBody?.use { if (it.contentType()?.subtype == "json") it.string() else null }
        val expected = if (endpoint == HealthEndpoint.READINESS) "ready" else "alive"
        val ok = status == 200 && decode<HealthPayload>(value)?.status == expected
        val notReady =
            status == 503 && endpoint == HealthEndpoint.READINESS &&
                decode<NotReadyPayload>(value) == NotReadyPayload(503, "SERVICE_UNAVAILABLE", "service_unavailable")
        val category =
            when {
                ok -> DiagnosticCategory.SUCCESS
                notReady -> DiagnosticCategory.NOT_READY
                status == 200 -> DiagnosticCategory.PAYLOAD
                else -> DiagnosticCategory.HTTP
            }
        val delaySeconds =
            if (status == 429 || status == 503) retryAfterSeconds(response.headers()["Retry-After"]) else null
        return snapshot.copy(
            state =
                when {
                    notReady -> HealthState.NOT_READY
                    !ok -> HealthState.UNEXPECTED_RESPONSE
                    endpoint == HealthEndpoint.READINESS -> HealthState.AVAILABLE
                    else -> HealthState.CONNECTING
                },
            reachable = true,
            live = if (endpoint == HealthEndpoint.LIVENESS && ok) true else snapshot.live,
            ready = if (endpoint == HealthEndpoint.READINESS && (ok || notReady)) ok else snapshot.ready,
            diagnostic =
                RequestDiagnostic(
                    endpoint,
                    status,
                    TimeUnit.NANOSECONDS.toMillis(nanoTime() - started),
                    safeRequestId(response.headers()["X-Request-Id"]),
                    category,
                ),
            retryAtNanos = delaySeconds?.let { nanoTime() + TimeUnit.SECONDS.toNanos(it) },
        )
    }

    private inline fun <reified T> decode(value: String?): T? =
        try {
            value?.let { json.decodeFromString<T>(it) }
        } catch (_: SerializationException) {
            null
        }

    private fun failure(
        endpoint: HealthEndpoint,
        snapshot: HealthSnapshot,
        started: Long,
        state: HealthState,
        category: DiagnosticCategory,
    ): HealthSnapshot =
        snapshot.copy(
            state = state,
            diagnostic = RequestDiagnostic(endpoint, null, TimeUnit.NANOSECONDS.toMillis(nanoTime() - started), null, category),
        )
}
