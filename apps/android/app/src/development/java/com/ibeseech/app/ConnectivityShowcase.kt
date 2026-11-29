package com.ibeseech.app

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.core.designsystem.components.FoundationCard
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.network.client.HealthHttpClient
import com.ibeseech.app.core.network.model.HealthEndpoint
import com.ibeseech.app.core.network.model.HealthState
import com.ibeseech.app.data.repository.HealthRepository
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.time.Duration.Companion.nanoseconds

internal class ConnectivityViewModel : ViewModel() {
    private val repository = HealthRepository(HealthHttpClient.api)
    val state = repository.state

    fun check() {
        viewModelScope.launch { repository.check() }
    }
}

@Composable
internal fun ConnectivityShowcase(configuration: AppConfiguration) {
    val model: ConnectivityViewModel = viewModel()
    val snapshot by model.state.collectAsStateWithLifecycle()
    val retryAt = snapshot.retryAtNanos
    var waiting by remember(retryAt) { mutableStateOf(retryAt?.let { it - System.nanoTime() > 0 } ?: false) }
    LaunchedEffect(retryAt) {
        if (retryAt != null) delay((retryAt - System.nanoTime()).coerceAtLeast(0).nanoseconds)
        waiting = false
    }
    FoundationCard {
        Text(stringResource(R.string.connection_title), style = MaterialTheme.typography.titleMedium)
        Text(stringResource(R.string.connection_environment))
        Text(stringResource(R.string.connection_origin, configuration.apiBaseUrl.toString()))
        Text(stringResource(snapshot.state.label()))
        Text(stringResource(R.string.connection_liveness, checkLabel(snapshot.live)))
        Text(stringResource(R.string.connection_readiness, checkLabel(snapshot.ready)))
        snapshot.diagnostic?.let { last ->
            val endpoint =
                stringResource(
                    when (last.endpoint) {
                        HealthEndpoint.GENERAL -> R.string.connection_general
                        HealthEndpoint.LIVENESS -> R.string.connection_live_endpoint
                        HealthEndpoint.READINESS -> R.string.connection_ready_endpoint
                    },
                )
            Text(stringResource(R.string.connection_request, endpoint, last.durationMillis))
            last.status?.let { Text(stringResource(R.string.connection_http, it)) }
            last.requestId?.let { Text(stringResource(R.string.connection_request_id, it)) }
        }
        if (waiting) Text(stringResource(R.string.connection_wait))
        val initial = snapshot.state == HealthState.IDLE || snapshot.state == HealthState.AVAILABLE
        PrimaryButton(
            label = stringResource(if (initial) R.string.connection_check else R.string.connection_retry),
            onClick = model::check,
            enabled = !waiting,
            loading = snapshot.state == HealthState.CONNECTING,
        )
    }
}

@Composable
private fun checkLabel(passed: Boolean?): String =
    stringResource(
        when (passed) {
            true -> R.string.connection_passed
            false -> R.string.connection_failed_check
            null -> R.string.connection_not_checked
        },
    )

private fun HealthState.label(): Int =
    when (this) {
        HealthState.IDLE -> R.string.connection_idle
        HealthState.CONNECTING -> R.string.connection_connecting
        HealthState.AVAILABLE -> R.string.connection_available
        HealthState.NOT_READY -> R.string.connection_not_ready
        HealthState.CONNECTION_FAILED -> R.string.connection_failed
        HealthState.TIMED_OUT -> R.string.connection_timeout
        HealthState.UNEXPECTED_RESPONSE -> R.string.connection_unexpected
    }
