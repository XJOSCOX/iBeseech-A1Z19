package com.ibeseech.app.feature.entry

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RangeSlider
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.components.SecondaryButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import java.util.Locale
import kotlin.math.roundToInt

@Composable
internal fun DatingPreferencesScreen(
    editor: DatingPreferenceEditor,
    scope: CoroutineScope,
    onBack: () -> Unit,
    onRecheck: () -> Unit,
    onNext: (() -> Unit)? = null,
    progress: OnboardingProgress? = null,
    locationOnly: Boolean = false,
    continueWhenLocated: Boolean = false,
) {
    val snapshot = editor.snapshot
    val error = editor.failure
    val context = LocalContext.current
    val readyToContinue = snapshot?.hasUsableDeviceLocation(context) == true
    var distanceStep by rememberSaveable(editor) { mutableStateOf(false) }
    val canClearAge =
        snapshot != null && snapshot.preferences["ageRange"] is JsonArray &&
            snapshot.modes["ageRange"] != JsonPrimitive("required")
    val back = { if (distanceStep) distanceStep = false else onBack() }
    BackHandler(onBack = back)
    LaunchedEffect(editor) { scope.launch { editor.resume() } }
    EntryPanel(
        header = {
            EntryBackToolbar(back, "dating-preferences-back")
            if (progress != null) {
                val section = if (locationOnly) R.string.dating_location_title else R.string.onboarding_preferences_section
                OnboardingProgressBar(progress, section)
            }
        },
        footer =
            if (locationOnly && readyToContinue && onNext != null) {
                { OnboardingNext(editor.canEdit && !editor.locating && error == null, onNext) }
            } else if (!locationOnly && !distanceStep && canClearAge) {
                {
                    FoundationTextButton(
                        stringResource(R.string.onboarding_skip),
                        { scope.launch { editor.update("ageRange", JsonNull) } },
                        Modifier.fillMaxWidth(),
                        enabled = editor.canEdit,
                    )
                }
            } else {
                null
            },
        contentAlignment = Alignment.CenterVertically,
        showBackdrop = false,
        showLoading = (snapshot == null && editor.busy) || (locationOnly && editor.locating),
    ) { compact ->
        if (error != null) {
            val message =
                when (error) {
                    AuthFailure.Invalid -> R.string.onboarding_invalid
                    AuthFailure.Conflict -> R.string.onboarding_conflict
                    AuthFailure.SessionEnded, AuthFailure.Denied -> R.string.onboarding_recheck
                    AuthFailure.Timeout -> R.string.auth_timeout
                    AuthFailure.Network -> R.string.auth_network
                    AuthFailure.RateLimited -> R.string.auth_rate_limited
                    else -> R.string.auth_unavailable
                }
            Text(stringResource(message), Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            FoundationTextButton(stringResource(R.string.auth_retry), {
                if (error == AuthFailure.SessionEnded || error == AuthFailure.Denied) {
                    onRecheck()
                } else {
                    scope.launch { editor.retry() }
                }
            }, enabled = !editor.busy)
        }
        if (snapshot != null) {
            val update: (String, JsonElement) -> Unit = { field, value -> scope.launch { editor.update(field, value) } }
            if (locationOnly) {
                DatingLocationFields(snapshot, editor, compact, onNext.takeIf { continueWhenLocated })
            } else {
                val title = if (distanceStep) R.string.onboarding_distance else R.string.onboarding_age_range
                Text(
                    stringResource(title),
                    Modifier.fillMaxWidth().semantics { heading() },
                    textAlign = TextAlign.Center,
                    style = loginHeadingStyle(compact),
                )
                Column(
                    Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    if (distanceStep) {
                        DatingRadiusFields(snapshot, editor.canEdit, update)
                    } else {
                        DatingAgeFields(snapshot, editor.canEdit, update)
                    }
                }
                if (!distanceStep) {
                    OnboardingNext(editor.canEdit && error == null, { distanceStep = true })
                } else if (onNext != null) {
                    OnboardingNext(editor.canEdit && error == null, onNext)
                }
            }
        }
    }
}

@Composable
private fun DatingLocationFields(
    snapshot: DatingPreferences,
    editor: DatingPreferenceEditor,
    compact: Boolean,
    onConfirmed: (() -> Unit)?,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    Text(
        stringResource(R.string.dating_location_title),
        Modifier.fillMaxWidth().semantics { heading() },
        textAlign = TextAlign.Center,
        style = loginHeadingStyle(compact),
    )
    if (!snapshot.realLocation) {
        Text(stringResource(R.string.dating_location_pending))
        FoundationTextButton(
            stringResource(R.string.auth_retry),
            { scope.launch { editor.retry() } },
            enabled = editor.canEdit,
        )
        return
    }
    Text(
        stringResource(R.string.onboarding_device_location_intro),
        Modifier.fillMaxWidth(),
        textAlign = TextAlign.Center,
    )
    var authorized by remember { mutableStateOf(hasDatingLocationPermission(context)) }
    var acquiring by remember { mutableStateOf(false) }
    var refreshResult by remember { mutableStateOf<DeviceLocationRefresh?>(null) }
    var acquisition by remember { mutableStateOf<Job?>(null) }
    LifecycleEventEffect(Lifecycle.Event.ON_PAUSE) { acquisition?.cancel() }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        authorized = hasDatingLocationPermission(context)
        if (authorized && refreshResult == DeviceLocationRefresh.PermissionDenied) refreshResult = null
    }
    val location = snapshot.deviceCity.takeIf { authorized && snapshot.hasUsableDeviceLocation(context) }
    if (location != null) {
        Text(
            stringResource(R.string.dating_location_selected, deviceLocationLabel(location.label, location.regionCode)),
            Modifier.fillMaxWidth(),
            textAlign = TextAlign.Center,
        )
        DatingRadiusDiagram(snapshot)
    }
    val acquire = {
        acquisition =
            scope.launch {
                acquiring = true
                refreshResult = null
                try {
                    val result = editor.refreshDevice(context, explicit = true)
                    refreshResult = result
                    if ((result == DeviceLocationRefresh.Updated || result == DeviceLocationRefresh.Cooldown) &&
                        editor.snapshot?.hasUsableDeviceLocation(context) == true
                    ) {
                        onConfirmed?.invoke()
                    }
                } finally {
                    acquiring = false
                }
            }
        Unit
    }
    val permission =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            authorized = hasDatingLocationPermission(context)
            if (authorized) acquire() else refreshResult = DeviceLocationRefresh.PermissionDenied
        }
    val askForLocation = {
        refreshResult = null
        permission.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
    }
    val useDeviceLocation = { if (hasDatingLocationPermission(context)) acquire() else askForLocation() }
    val enabled = editor.canEdit && !acquiring && !editor.locating
    val deviceAction = stringResource(if (location == null) R.string.dating_location_device else R.string.dating_location_refresh)
    if (location == null) {
        PrimaryButton(deviceAction, useDeviceLocation, Modifier.fillMaxWidth(), enabled = enabled)
    } else {
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            SecondaryButton(deviceAction, useDeviceLocation, enabled = enabled)
        }
    }
    if (!authorized) {
        FoundationTextButton(
            stringResource(R.string.dating_location_open_settings),
            {
                val uri = Uri.fromParts("package", context.packageName, null)
                context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, uri))
            },
            Modifier.fillMaxWidth().testTag("dating-location-permission-settings"),
            enabled = enabled,
        )
    } else if (snapshot.preciseLocation && !hasPreciseDatingLocationPermission(context)) {
        FoundationTextButton(stringResource(R.string.dating_location_precise_action), askForLocation, enabled = enabled)
    }
    val refreshMessage =
        when (refreshResult) {
            DeviceLocationRefresh.Cooldown -> {
                if (location == null) R.string.onboarding_device_location_wait else R.string.onboarding_device_location_saved
            }

            DeviceLocationRefresh.PermissionDenied -> {
                R.string.onboarding_device_location_permission
            }

            DeviceLocationRefresh.NoFix -> {
                R.string.onboarding_device_location_unavailable
            }

            else -> {
                null
            }
        }
    if (refreshMessage != null && editor.failure == null) {
        Text(
            stringResource(refreshMessage),
            Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
            textAlign = TextAlign.Center,
        )
    }
}

@Composable
internal fun deviceLocationLabel(
    label: String,
    regionCode: String?,
): String {
    if (regionCode == null) return label
    val language = LocalConfiguration.current.locales[0]
    return Locale.forLanguageTag("und-${regionCode.substringBefore('-')}").getDisplayCountry(language).ifBlank { label }
}

@Composable
private fun DatingRadiusDiagram(snapshot: DatingPreferences) {
    val policy = snapshot.policy
    val kilometers = snapshot.unit == "km"
    val distance = if (kilometers) (snapshot.miles * policy.kilometresPerMile).roundToInt() else snapshot.miles
    val colors = MaterialTheme.colorScheme
    Column(
        Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        Text(stringResource(R.string.dating_radius_title), style = MaterialTheme.typography.titleMedium)
        Canvas(Modifier.size(104.dp)) {
            val outer = size.minDimension / 2 - 2.dp.toPx()
            val radius = (outer * snapshot.miles / policy.maxMiles).coerceAtLeast(6.dp.toPx()).coerceAtMost(outer)
            drawCircle(colors.outlineVariant, outer, style = Stroke(1.dp.toPx()))
            drawCircle(colors.primary.copy(alpha = 0.12f), radius)
            drawCircle(colors.primary, radius, style = Stroke(1.dp.toPx()))
            drawCircle(colors.primary, 3.dp.toPx())
        }
        Text(stringResource(if (kilometers) R.string.dating_radius_km else R.string.dating_radius_mi, distance))
    }
}

@Composable
@OptIn(ExperimentalMaterial3Api::class)
private fun DatingRadiusFields(
    snapshot: DatingPreferences,
    enabled: Boolean,
    update: (String, JsonElement) -> Unit,
) {
    val policy = snapshot.policy
    val increments = (policy.maxMiles - policy.minMiles) / policy.stepMiles
    val upperMiles = policy.minMiles + increments * policy.stepMiles
    var miles by remember(snapshot.miles, policy) { mutableStateOf(snapshot.miles.toFloat()) }
    val distance = if (snapshot.unit == "km") (miles * policy.kilometresPerMile).roundToInt() else miles.roundToInt()
    Text(
        stringResource(if (snapshot.unit == "km") R.string.dating_radius_km else R.string.dating_radius_mi, distance),
        style = MaterialTheme.typography.headlineMedium,
    )
    if (increments > 0) {
        val colors = preferenceSliderColors()
        Slider(
            value = miles.coerceIn(policy.minMiles.toFloat(), upperMiles.toFloat()),
            onValueChange = { value ->
                val index = ((value - policy.minMiles) / policy.stepMiles).roundToInt().coerceIn(0, increments)
                miles = (policy.minMiles + index * policy.stepMiles).toFloat()
            },
            valueRange = policy.minMiles.toFloat()..upperMiles.toFloat(),
            steps = increments - 1,
            enabled = enabled,
            onValueChangeFinished = {
                if (miles.roundToInt() != snapshot.miles) update("radius", JsonPrimitive(miles.roundToInt()))
            },
            thumb = { PreferenceSliderThumb(enabled) },
            track = {
                SliderDefaults.Track(
                    sliderState = it,
                    modifier = Modifier.height(4.dp),
                    enabled = enabled,
                    colors = colors,
                    drawTick = { _, _ -> },
                    drawStopIndicator = null,
                    thumbTrackGapSize = 0.dp,
                )
            },
        )
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
        for ((unit, label) in listOf("mi" to R.string.dating_unit_mi, "km" to R.string.dating_unit_km)) {
            OnboardingChoiceChip(
                label = stringResource(label),
                selected = snapshot.unit == unit,
                onClick = { update("unit", JsonPrimitive(unit)) },
                modifier = Modifier.weight(1f),
                enabled = enabled,
            )
        }
    }
}

@Composable
@OptIn(ExperimentalMaterial3Api::class)
private fun DatingAgeFields(
    snapshot: DatingPreferences,
    enabled: Boolean,
    update: (String, JsonElement) -> Unit,
) {
    val age = snapshot.preferences["ageRange"] as? JsonArray
    val savedLower = (age?.getOrNull(0) as? JsonPrimitive)?.contentOrNull?.toIntOrNull() ?: 18
    val savedUpper = (age?.getOrNull(1) as? JsonPrimitive)?.contentOrNull?.toIntOrNull() ?: 100
    var limit by remember(age) { mutableStateOf(maxOf(100, savedUpper)) }
    var range by remember(age) { mutableStateOf(savedLower.toFloat()..savedUpper.toFloat()) }
    val colors = preferenceSliderColors()
    Text(
        "${range.start.roundToInt()}–${range.endInclusive.roundToInt()}",
        style = MaterialTheme.typography.headlineMedium,
    )
    RangeSlider(
        value = range,
        onValueChange = { range = it },
        valueRange = 18f..limit.toFloat(),
        steps = limit - 19,
        enabled = enabled,
        onValueChangeFinished = {
            update("ageRange", JsonArray(listOf(JsonPrimitive(range.start.roundToInt()), JsonPrimitive(range.endInclusive.roundToInt()))))
        },
        startThumb = { PreferenceSliderThumb(enabled) },
        endThumb = { PreferenceSliderThumb(enabled) },
        track = {
            SliderDefaults.Track(
                rangeSliderState = it,
                modifier = Modifier.height(4.dp),
                enabled = enabled,
                colors = colors,
                drawTick = { _, _ -> },
                drawStopIndicator = null,
                thumbTrackGapSize = 0.dp,
            )
        },
    )
    if (age != null && range.endInclusive.roundToInt() == limit && limit < 9999) {
        FoundationTextButton(
            stringResource(R.string.onboarding_age_show_higher),
            { limit = (limit + 25).coerceAtMost(9999) },
            enabled = enabled,
        )
    }
}

@Composable
internal fun preferenceSliderColors() =
    SliderDefaults.colors(
        activeTrackColor = MaterialTheme.colorScheme.primary,
        inactiveTrackColor = MaterialTheme.colorScheme.surfaceVariant,
    )

@Composable
internal fun PreferenceSliderThumb(enabled: Boolean) {
    val colors = MaterialTheme.colorScheme
    Box(Modifier.size(20.dp).background(if (enabled) colors.primary else colors.outline, CircleShape))
}
