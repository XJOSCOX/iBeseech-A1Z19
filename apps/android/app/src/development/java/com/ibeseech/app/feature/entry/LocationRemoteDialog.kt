package com.ibeseech.app.feature.entry

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.launch
import java.util.UUID

@Composable
internal fun LocationRemoteDialog(
    sessions: EntrySessions,
    sessionId: String,
    coordinator: LocationCoordinator,
    close: () -> Unit,
    onSaved: (DiscoveryCapabilities) -> Unit = {},
) {
    val scope = rememberCoroutineScope()
    var available by remember(sessionId) { mutableStateOf<DiscoveryCapabilities?>(null) }
    var query by remember(sessionId) { mutableStateOf("") }
    var results by remember(sessionId) { mutableStateOf<List<DiscoveryCity>>(emptyList()) }
    var selected by remember(sessionId) { mutableStateOf<List<Int>>(emptyList()) }
    var failure by remember { mutableStateOf(false) }
    var working by remember { mutableStateOf(false) }
    LaunchedEffect(sessionId) {
        try {
            available = sessions.discoveryCapabilities(sessionId).also { selected = it.selectedLocations.map { city -> city.cityId } }
        } catch (_: AuthException) {
            failure = true
        }
    }
    val saved = available?.selectedLocations.orEmpty()
    val edited = selected != saved.map { it.cityId }
    val limit = coordinator.snapshot?.remoteSlots ?: 0
    val active =
        coordinator.snapshot
            ?.dating
            ?.savedRemoteSlot
            .takeIf { coordinator.snapshot?.dating?.kind == LocationKind.Remote }
    AlertDialog(
        onDismissRequest = close,
        title = { Text(stringResource(R.string.discovery_places)) },
        text = {
            Column(
                Modifier.heightIn(max = DiscoveryStyle.placesSheetMaxHeight).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
            ) {
                Text(stringResource(R.string.discovery_places_help))
                FilterChip(
                    selected = active == null,
                    enabled = active != null && !coordinator.busy && !working && !edited,
                    onClick = {
                        coordinator.select(LocationChoice.Ordinary)
                        close()
                    },
                    label = { Text(stringResource(R.string.location_ordinary)) },
                )
                saved.forEach { city ->
                    FilterChip(
                        selected = active == city.slot,
                        enabled = active != city.slot && !coordinator.busy && !working && !edited,
                        onClick = {
                            coordinator.select(LocationChoice.Remote, slot = city.slot)
                            close()
                        },
                        label = { Text(city.label) },
                    )
                }
                if (available != null && limit > 0) {
                    OutlinedTextField(query, { query = it }, label = { Text(stringResource(R.string.discovery_city_search)) })
                    TextButton(enabled = !working && query.trim().length in 2..80, onClick = {
                        working = true
                        failure = false
                        val search = query.trim()
                        scope.launch {
                            try {
                                results = sessions.discoveryCities(sessionId, search).cities
                            } catch (_: AuthException) {
                                failure = true
                            } finally {
                                working = false
                            }
                        }
                    }) { Text(stringResource(R.string.discovery_city_search)) }
                    val options = (saved.map { DiscoveryCity(it.cityId, it.label) } + results).distinctBy { it.cityId }
                    options.forEach { city ->
                        FilterChip(
                            selected = city.cityId in selected,
                            enabled = !working && (city.cityId in selected || selected.size < limit),
                            onClick = { selected = if (city.cityId in selected) selected - city.cityId else selected + city.cityId },
                            label = { Text(city.label) },
                        )
                    }
                }
                if (failure) Text(stringResource(R.string.discovery_city_error))
            }
        },
        confirmButton = {
            TextButton(enabled = edited && !working && available != null, onClick = {
                working = true
                failure = false
                scope.launch {
                    try {
                        val updated =
                            sessions.discoveryLocations(
                                sessionId,
                                DiscoveryLocationChange(UUID.randomUUID().toString(), selected),
                            )
                        available = updated
                        selected = updated.selectedLocations.map { it.cityId }
                        coordinator.sync()
                        onSaved(updated)
                    } catch (_: AuthException) {
                        failure = true
                    } finally {
                        working = false
                    }
                }
            }) { Text(stringResource(R.string.discovery_apply)) }
        },
        dismissButton = { TextButton(onClick = close) { Text(stringResource(R.string.discovery_done)) } },
    )
}
