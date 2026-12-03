package com.ibeseech.app.feature.entry

import android.content.Intent
import android.icu.text.RelativeDateTimeFormatter
import android.icu.util.ULocale
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

@StringRes
internal fun DatingMode.label(): Int =
    when (this) {
        DatingMode.Ask -> R.string.location_mode_ask
        DatingMode.Current -> R.string.location_mode_current
        DatingMode.Home -> R.string.location_mode_home
    }

@StringRes
internal fun LocationKind.label(): Int =
    when (this) {
        LocationKind.Current -> R.string.location_current
        LocationKind.Home -> R.string.location_home
        LocationKind.Remote -> R.string.discovery_places
    }

@Composable
internal fun LocationCurrentLabel(
    snapshot: LocationSnapshot,
    quality: LocationQuality,
): String {
    val label = snapshot.current.label
    return when {
        label == null || quality == LocationQuality.Unavailable -> stringResource(R.string.member_profile_missing_location)
        quality == LocationQuality.Fresh -> stringResource(R.string.location_current_area, label)
        else -> stringResource(R.string.location_saved_area, label)
    }
}

@Composable
internal fun DatingOriginLabel(
    snapshot: LocationSnapshot,
    quality: LocationQuality = snapshot.current.state,
): String {
    val kind = snapshot.dating.kind ?: return stringResource(R.string.location_no_dating_origin)
    val area = snapshot.dating.area ?: return stringResource(R.string.location_no_dating_origin)
    if (quality == LocationQuality.Unavailable) return stringResource(R.string.location_no_dating_origin)
    if (kind == LocationKind.Current && quality == LocationQuality.Saved) return stringResource(R.string.location_saved_area, area)
    return stringResource(R.string.location_origin_area, stringResource(kind.label()), area)
}

@Composable
internal fun LocationManagementScreen(
    coordinator: LocationCoordinator,
    preferences: DatingPreferenceEditor,
    onBack: () -> Unit,
    onNext: (() -> Unit)? = null,
    onRemotePlaces: (() -> Unit)? = null,
    onRecheck: () -> Unit,
    permissionActions: LocationPermissionActions? = null,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snapshot = coordinator.snapshot
    var confirmation by remember { mutableStateOf<HomeConfirmation?>(null) }

    fun confirm(choice: LocationChoice) {
        val captured = snapshot ?: return
        confirmation = HomeConfirmation(choice, captured.current.label, captured.revisions)
    }
    var modesOpen by remember { mutableStateOf(false) }
    val changeReady = snapshot != null && !coordinator.busy
    val radius = preferences.snapshot
    val canContinue = coordinator.usable && !coordinator.busy && !preferences.busy && preferences.failure == null

    LaunchedEffect(coordinator, preferences) {
        if (coordinator.snapshot == null) coordinator.sync()
        preferences.resume()
    }
    LaunchedEffect(snapshot?.radius?.revision) {
        val previous = preferences.snapshot
        if (snapshot != null && previous != null && snapshot.radius.revision != previous.revision && preferences.canEdit) {
            preferences.retry()
        }
    }
    BackHandler(onBack = onBack)
    EntryPanel(
        modifier = Modifier.testTag("location-management"),
        header = { EntryBackToolbar(onBack, "dating-preferences-back") },
        showBackdrop = false,
        showLoading = coordinator.busy || preferences.busy,
        footer =
            onNext?.let { next ->
                {
                    PrimaryButton(
                        stringResource(R.string.onboarding_continue),
                        next,
                        Modifier.fillMaxWidth().testTag("dating-preferences-next"),
                        enabled = canContinue,
                    )
                }
            },
    ) { compact ->
        Text(
            stringResource(R.string.location_manage),
            Modifier.semantics { heading() },
            style = loginHeadingStyle(compact),
        )
        LocationGroup(R.string.location_current) {
            Text(
                snapshot?.let { LocationCurrentLabel(it, coordinator.quality) }
                    ?: stringResource(R.string.member_profile_missing_location),
                Modifier.semantics { liveRegion = LiveRegionMode.Polite }.testTag("location-current-state"),
            )
            val locale = LocalConfiguration.current.locales[0]
            if (coordinator.usable && snapshot?.current?.precision != null) {
                Text(
                    text =
                        stringResource(
                            if (snapshot.current.precision == "precise") {
                                R.string.location_status_precise
                            } else {
                                R.string.location_status_approximate
                            },
                        ),
                    style = MaterialTheme.typography.bodySmall,
                )
                snapshot.current.accuracyMetres?.let { metres ->
                    Text(
                        text = stringResource(R.string.location_status_accuracy, NumberFormat.getIntegerInstance(locale).format(metres)),
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
            }
            coordinator.lastSuccessfulAt?.let { updatedAt ->
                val timestamp =
                    remember(locale, updatedAt) {
                        DateTimeFormatter
                            .ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)
                            .withLocale(locale)
                            .withZone(ZoneId.systemDefault())
                            .format(updatedAt)
                    }
                Text(
                    text = stringResource(R.string.location_last_updated, timestamp),
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.testTag("location-last-updated"),
                )
            }
            coordinator.observationAgeMinutes?.takeIf { coordinator.usable }?.let { ageMinutes ->
                val relativeAge =
                    remember(locale, ageMinutes) {
                        RelativeDateTimeFormatter
                            .getInstance(ULocale.forLocale(locale))
                            .format(-ageMinutes.toDouble(), RelativeDateTimeFormatter.RelativeDateTimeUnit.MINUTE)
                    }
                Text(
                    text = stringResource(R.string.location_observed_age, relativeAge),
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.testTag("location-observation-age"),
                )
            }
            val currentPermission = coordinator.permission
            val enabled = coordinator.manualRefreshEnabled
            if (coordinator.refreshing) {
                Text(
                    text = stringResource(R.string.location_refreshing),
                    modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                )
            }
            coordinator.nextManualRefresh?.takeIf { coordinator.usable }?.let { next ->
                val timestamp =
                    remember(locale, next) {
                        DateTimeFormatter
                            .ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)
                            .withLocale(locale)
                            .withZone(ZoneId.systemDefault())
                            .format(next)
                    }
                Text(text = stringResource(R.string.location_refresh_next, timestamp), modifier = Modifier.testTag("location-next-refresh"))
            }
            if (currentPermission == LocationPermission.None && permissionActions != null) {
                if (permissionActions.settingsRequired) {
                    Text(stringResource(R.string.location_permission_disclosure))
                    FoundationTextButton(
                        stringResource(R.string.dating_location_open_settings),
                        permissionActions.openSettings,
                        Modifier.testTag("location-open-settings"),
                    )
                } else {
                    FoundationTextButton(
                        stringResource(R.string.dating_location_device),
                        { permissionActions.request() },
                        Modifier.testTag("location-allow"),
                    )
                }
            } else if (currentPermission != LocationPermission.None) {
                FoundationTextButton(
                    stringResource(R.string.dating_location_refresh),
                    coordinator::refresh,
                    Modifier.testTag("location-refresh"),
                    enabled = enabled,
                )
                if (currentPermission == LocationPermission.Approximate && coordinator.supportsOptionalPrecision &&
                    permissionActions != null
                ) {
                    FoundationTextButton(stringResource(R.string.location_permission_use_precise), permissionActions.requestPrecision)
                } else if (currentPermission == LocationPermission.Precise && permissionActions != null) {
                    FoundationTextButton(stringResource(R.string.dating_location_open_settings), permissionActions.openSettings)
                }
                if (coordinator.usable && snapshot?.refresh?.manual?.outcome == "refresh_disabled" &&
                    coordinator.issue != LocationIssue.RefreshDisabled
                ) {
                    Text(stringResource(R.string.location_refresh_disabled))
                }
            }
            coordinator.issue?.let { issue ->
                LocationIssueMessage(issue, coordinator.retrySeconds)
                if (issue == LocationIssue.Services) {
                    FoundationTextButton(stringResource(R.string.location_open_services), {
                        context.startActivity(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
                    })
                }
                if (issue == LocationIssue.SessionEnded) FoundationTextButton(stringResource(R.string.auth_retry), onRecheck)
            }
        }
        if (snapshot != null) {
            LocationGroup(R.string.location_home) {
                Text(
                    snapshot.home?.area ?: stringResource(
                        if (snapshot.homeDeferred) R.string.location_home_deferred else R.string.location_home_unset,
                    ),
                )
                if (snapshot.home == null) {
                    if (!snapshot.homeDeferred) Text(stringResource(R.string.location_home_question))
                    FoundationTextButton(
                        stringResource(R.string.location_confirm_home),
                        { confirm(LocationChoice.ConfirmHome) },
                        Modifier.testTag("location-confirm-home"),
                        enabled = changeReady && coordinator.quality == LocationQuality.Fresh,
                    )
                    if (!snapshot.homeDeferred && onNext != null) {
                        FoundationTextButton(
                            stringResource(R.string.location_defer_home),
                            { coordinator.select(LocationChoice.DeferHome) },
                            Modifier.testTag("location-defer-home"),
                            enabled = changeReady,
                        )
                    }
                } else {
                    FoundationTextButton(
                        stringResource(R.string.location_relocate),
                        { confirm(LocationChoice.RelocateHome) },
                        enabled = changeReady && coordinator.quality == LocationQuality.Fresh,
                    )
                    FoundationTextButton(
                        stringResource(R.string.location_clear_home),
                        { confirm(LocationChoice.ClearHome) },
                        enabled = changeReady,
                    )
                }
            }
            LocationGroup(R.string.location_dating) {
                Text(DatingOriginLabel(snapshot, coordinator.quality), Modifier.testTag("location-dating-origin"))
                if (snapshot.dating.reason == "home_unavailable") {
                    Text(stringResource(R.string.location_home_fallback), style = MaterialTheme.typography.bodySmall)
                }
                FoundationTextButton(
                    stringResource(snapshot.dating.mode.label()),
                    { modesOpen = true },
                    Modifier.testTag("location-dating-mode"),
                    enabled = changeReady,
                )
                snapshot.trip?.let { trip ->
                    val choice = trip.choice
                    if (choice != null) Text(stringResource(R.string.location_trip_choice, stringResource(choice.label())))
                    LocationTripActions(coordinator, { confirm(LocationChoice.RelocateHome) }, enabled = changeReady)
                }
                if (onRemotePlaces != null && snapshot.remoteSlots > 0) {
                    FoundationTextButton(stringResource(R.string.discovery_places), onRemotePlaces, enabled = changeReady)
                }
            }
        }
        if (radius != null) {
            LocationGroup(R.string.dating_radius_title) {
                DatingRadiusFields(radius, preferences.canEdit && !coordinator.busy) { field, value ->
                    scope.launch {
                        preferences.update(field, value)
                        if (preferences.failure == null) coordinator.sync()
                    }
                }
            }
        }
        if (preferences.failure != null) {
            Text(stringResource(R.string.location_radius_failure), color = MaterialTheme.colorScheme.error)
            FoundationTextButton(stringResource(R.string.auth_retry), { scope.launch { preferences.retry() } })
        }
    }

    if (modesOpen) {
        AlertDialog(
            onDismissRequest = { modesOpen = false },
            title = { Text(stringResource(R.string.location_dating)) },
            text = {
                Column {
                    DatingMode.entries.forEach { mode ->
                        FoundationTextButton(stringResource(mode.label()), {
                            modesOpen = false
                            coordinator.select(LocationChoice.Mode, mode)
                        }, Modifier.fillMaxWidth().testTag("location-mode-${mode.name}"))
                    }
                }
            },
            confirmButton = { TextButton(onClick = { modesOpen = false }) { Text(stringResource(R.string.discovery_done)) } },
        )
    }
    confirmation?.let { pending ->
        LocationHomeConfirmation(pending.choice, pending.area, { confirmation = null }) {
            confirmation = null
            coordinator.select(pending.choice, expected = pending.revisions)
        }
    }
}

@Composable
private fun LocationGroup(
    @StringRes title: Int,
    body: @Composable () -> Unit,
) {
    Column(
        Modifier.fillMaxWidth().padding(vertical = DesignTokens.compact),
        verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        Text(stringResource(title), Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium)
        body()
    }
}

@Composable
private fun LocationIssueMessage(
    issue: LocationIssue,
    retrySeconds: Long?,
) {
    val label =
        when (issue) {
            LocationIssue.Permission -> {
                stringResource(R.string.location_permission_help)
            }

            LocationIssue.Services -> {
                stringResource(R.string.location_services_help)
            }

            LocationIssue.NoFix -> {
                stringResource(R.string.location_fix_help)
            }

            LocationIssue.Network -> {
                stringResource(R.string.location_network_help)
            }

            LocationIssue.Challenge -> {
                stringResource(R.string.location_challenge_help)
            }

            LocationIssue.RateLimited -> {
                retrySeconds?.let { stringResource(R.string.location_rate_wait, it) }
                    ?: stringResource(R.string.auth_rate_limited)
            }

            LocationIssue.RefreshLimited -> {
                stringResource(R.string.location_refresh_membership_limited)
            }

            LocationIssue.RefreshDisabled -> {
                stringResource(R.string.location_refresh_disabled)
            }

            LocationIssue.Changed -> {
                stringResource(R.string.location_changed_help)
            }

            LocationIssue.Unavailable -> {
                stringResource(R.string.location_unavailable_help)
            }

            LocationIssue.SessionEnded -> {
                stringResource(R.string.auth_session_check)
            }
        }
    Text(label, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, style = MaterialTheme.typography.bodySmall)
}

@Composable
private fun LocationTripActions(
    coordinator: LocationCoordinator,
    relocate: () -> Unit,
    enabled: Boolean,
) {
    FoundationTextButton(stringResource(R.string.location_trip_current), {
        coordinator.select(LocationChoice.Trip, DatingMode.Current)
    }, Modifier.testTag("location-trip-current"), enabled = enabled)
    FoundationTextButton(stringResource(R.string.location_trip_home), {
        coordinator.select(LocationChoice.Trip, DatingMode.Home)
    }, Modifier.testTag("location-trip-home"), enabled = enabled)
    FoundationTextButton(stringResource(R.string.location_relocate), relocate, enabled = enabled)
}

private class HomeConfirmation(
    val choice: LocationChoice,
    val area: String?,
    val revisions: LocationRevisions,
)

@Composable
private fun LocationHomeConfirmation(
    action: LocationChoice,
    area: String?,
    onDismiss: () -> Unit,
    onConfirm: () -> Unit,
) {
    val label =
        when (action) {
            LocationChoice.ClearHome -> R.string.location_clear_home
            LocationChoice.RelocateHome -> R.string.location_relocate
            else -> R.string.location_confirm_home
        }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(label)) },
        text = {
            Text(
                if (action == LocationChoice.ClearHome) {
                    stringResource(R.string.location_clear_question)
                } else {
                    stringResource(R.string.location_confirm_question, area.orEmpty())
                },
            )
        },
        confirmButton = { TextButton(onClick = onConfirm) { Text(stringResource(label)) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.discovery_cancel)) } },
    )
}

@Composable
internal fun LocationTripPrompt(coordinator: LocationCoordinator) {
    val snapshot = coordinator.snapshot ?: return
    val trip = snapshot.trip ?: return
    val revision = snapshot.revisions.trip
    var dismissed by remember(coordinator, revision) { mutableStateOf(false) }
    var relocate by remember(coordinator, revision) { mutableStateOf<HomeConfirmation?>(null) }
    if (snapshot.dating.mode != DatingMode.Ask || trip.choice != null || dismissed || coordinator.quality != LocationQuality.Fresh) return
    val pending = relocate
    if (pending != null) {
        LocationHomeConfirmation(pending.choice, pending.area, { relocate = null }) {
            relocate = null
            coordinator.select(pending.choice, expected = pending.revisions)
        }
    } else {
        AlertDialog(
            onDismissRequest = { dismissed = true },
            title = { Text(stringResource(R.string.location_trip_prompt)) },
            text = {
                Column {
                    Text(stringResource(R.string.location_trip_help))
                    LocationTripActions(coordinator, {
                        relocate =
                            HomeConfirmation(LocationChoice.RelocateHome, snapshot.current.label, snapshot.revisions)
                    }, !coordinator.busy)
                }
            },
            confirmButton = { TextButton(onClick = { dismissed = true }) { Text(stringResource(R.string.discovery_done)) } },
        )
    }
}
