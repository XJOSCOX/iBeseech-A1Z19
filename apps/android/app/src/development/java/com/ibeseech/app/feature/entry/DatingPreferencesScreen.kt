package com.ibeseech.app.feature.entry

import android.Manifest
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
import androidx.compose.material3.FilterChip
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
import androidx.compose.ui.platform.LocalContext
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
import com.ibeseech.app.core.designsystem.components.FoundationTextField
import com.ibeseech.app.core.designsystem.components.LoadingIndicator
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.components.SecondaryButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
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
    deviceOnly: Boolean = false,
    continueWhenLocated: Boolean = false,
) {
    val snapshot = editor.snapshot
    val error = editor.failure
    val context = LocalContext.current
    val readyToContinue =
        snapshot?.usableDatingLocation == true &&
            when {
                continueWhenLocated -> snapshot.hasUsableDeviceLocation(context)
                deviceOnly -> snapshot.deviceCity != null
                else -> true
            }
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
        contentAlignment = if (locationOnly && !deviceOnly) Alignment.Top else Alignment.CenterVertically,
        showBackdrop = false,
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
        if (snapshot == null && editor.busy) LoadingIndicator()
        if (snapshot != null) {
            val update: (String, JsonElement) -> Unit = { field, value -> scope.launch { editor.update(field, value) } }
            if (locationOnly) {
                DatingLocationFields(snapshot, editor, update, deviceOnly, compact, onNext.takeIf { continueWhenLocated })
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
    update: (String, JsonElement) -> Unit,
    deviceOnly: Boolean,
    compact: Boolean,
    onConfirmed: (() -> Unit)?,
) {
    val scope = rememberCoroutineScope()
    Text(
        stringResource(R.string.dating_location_title),
        Modifier.fillMaxWidth().semantics { heading() },
        textAlign = if (deviceOnly) TextAlign.Center else TextAlign.Start,
        style = if (deviceOnly) loginHeadingStyle(compact) else MaterialTheme.typography.titleMedium,
    )
    if (!snapshot.syntheticLocation && !snapshot.realLocation) {
        Text(stringResource(R.string.dating_location_pending))
        FoundationTextButton(
            stringResource(R.string.auth_retry),
            { scope.launch { editor.retry() } },
            enabled = !editor.busy,
        )
        snapshot.manualCity?.takeUnless { deviceOnly }?.let { city ->
            Text(stringResource(R.string.dating_location_selected, city.label))
            FoundationTextButton(
                stringResource(R.string.dating_location_clear_manual),
                { update("manualCity", JsonNull) },
                enabled = editor.canEdit,
            )
        }
        return
    }
    Text(
        stringResource(
            when {
                deviceOnly -> R.string.onboarding_device_location_intro
                snapshot.preciseLocation -> R.string.dating_location_precise_explanation
                snapshot.realLocation -> R.string.dating_location_real_explanation
                else -> R.string.dating_location_explanation
            },
        ),
        Modifier.fillMaxWidth(),
        textAlign = if (deviceOnly) TextAlign.Center else TextAlign.Start,
    )
    val context = LocalContext.current
    val enabled = editor.canEdit
    val location = snapshot.location.takeIf { !deviceOnly || snapshot.deviceCity != null }
    val selectedCity = if (snapshot.realLocation) snapshot.manualCity else location
    if (location != null || !deviceOnly) {
        Text(
            if (location ==
                null
            ) {
                stringResource(R.string.dating_location_empty)
            } else {
                stringResource(R.string.dating_location_selected, location.label)
            },
            Modifier.fillMaxWidth(),
            textAlign = if (deviceOnly) TextAlign.Center else TextAlign.Start,
        )
    }
    if (location != null && snapshot.usableDatingLocation) DatingRadiusDiagram(snapshot)
    var acquiring by remember { mutableStateOf(false) }
    var refreshResult by remember { mutableStateOf<DeviceLocationRefresh?>(null) }
    var acquisition by remember { mutableStateOf<Job?>(null) }
    LifecycleEventEffect(Lifecycle.Event.ON_PAUSE) { acquisition?.cancel() }
    val acquire = {
        acquisition =
            scope.launch {
                acquiring = true
                refreshResult = null
                try {
                    if (snapshot.realLocation) {
                        val result = editor.refreshDevice(context, explicit = true, replaceManual = deviceOnly)
                        refreshResult = result
                        if ((result == DeviceLocationRefresh.Updated || result == DeviceLocationRefresh.Cooldown) &&
                            editor.snapshot?.hasUsableDeviceLocation(context) == true
                        ) {
                            onConfirmed?.invoke()
                        }
                    } else {
                        val fix = foregroundDatingFix(context)
                        if (fix == null) refreshResult = DeviceLocationRefresh.NoFix else update("foreground", fix)
                    }
                } finally {
                    acquiring = false
                }
            }
        Unit
    }
    val permission =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            if (hasDatingLocationPermission(context)) acquire() else refreshResult = DeviceLocationRefresh.PermissionDenied
        }
    val askForLocation = {
        refreshResult = null
        val coarse = Manifest.permission.ACCESS_COARSE_LOCATION
        permission.launch(if (snapshot.preciseLocation) arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, coarse) else arrayOf(coarse))
    }
    val useDeviceLocation = {
        if (hasDatingLocationPermission(context)) acquire() else askForLocation()
    }
    val deviceAction = stringResource(if (location == null) R.string.dating_location_device else R.string.dating_location_refresh)
    if (deviceOnly && location == null) {
        PrimaryButton(deviceAction, useDeviceLocation, Modifier.fillMaxWidth(), enabled = enabled && !acquiring)
    } else if (deviceOnly) {
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            SecondaryButton(deviceAction, useDeviceLocation, enabled = enabled && !acquiring)
        }
    } else {
        FoundationTextButton(deviceAction, useDeviceLocation, enabled = enabled && !acquiring)
    }
    if (snapshot.preciseLocation && hasDatingLocationPermission(context) && !hasPreciseDatingLocationPermission(context)) {
        FoundationTextButton(stringResource(R.string.dating_location_precise_action), askForLocation, enabled = enabled && !acquiring)
    }
    if (acquiring) LoadingIndicator()
    val refreshMessage =
        when (refreshResult) {
            DeviceLocationRefresh.Cooldown -> {
                if (snapshot.deviceCity == null) R.string.onboarding_device_location_wait else R.string.onboarding_device_location_saved
            }

            DeviceLocationRefresh.PermissionDenied -> {
                R.string.onboarding_device_location_permission
            }

            DeviceLocationRefresh.NoFix -> {
                when {
                    deviceOnly -> R.string.onboarding_device_location_unavailable
                    snapshot.realLocation -> R.string.dating_location_real_unavailable
                    else -> R.string.dating_location_unavailable
                }
            }

            else -> {
                null
            }
        }
    if (refreshMessage != null && editor.failure == null) {
        Text(
            stringResource(refreshMessage),
            Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
            textAlign = if (deviceOnly) TextAlign.Center else TextAlign.Start,
        )
    }
    if (deviceOnly) {
        snapshot.deviceCity?.takeIf { it.code != location?.code }?.let {
            Text(stringResource(R.string.dating_location_device_city, it.label), Modifier.fillMaxWidth(), textAlign = TextAlign.Center)
        }
        return
    }
    Text(stringResource(if (snapshot.realLocation) R.string.dating_location_real_manual else R.string.dating_location_manual))
    if (snapshot.realLocation && snapshot.manualCity != null) {
        FoundationTextButton(
            stringResource(R.string.dating_location_clear_manual),
            { update("manualCity", JsonNull) },
            enabled = enabled && !acquiring,
        )
    }
    if (snapshot.realLocation) {
        snapshot.deviceCity?.let { Text(stringResource(R.string.dating_location_device_city, it.label)) }
        var search by remember { mutableStateOf("") }
        var lastSearch by remember { mutableStateOf("") }
        FoundationTextField(
            search,
            { search = it.take(80) },
            stringResource(R.string.dating_location_real_manual),
            enabled = enabled && !acquiring,
        )
        LaunchedEffect(search) {
            val query = search.trim()
            if (enabled && query != lastSearch) {
                delay(500)
                editor.update("citySearch", JsonPrimitive(query))
                if (editor.failure == null) lastSearch = query
            }
        }
    }
    snapshot.cities.forEach { city ->
        FilterChip(
            selected = selectedCity?.code == city.code,
            enabled = enabled && !acquiring,
            onClick = {
                if (snapshot.realLocation) {
                    city.code.toIntOrNull()?.let { update("manualCity", JsonPrimitive(it)) }
                } else {
                    update("city", JsonPrimitive(city.code))
                }
            },
            label = { Text(city.label) },
        )
    }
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
            val radius = (outer * snapshot.miles / policy.maxMiles).coerceAtLeast(6.dp.toPx())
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
    var miles by remember(snapshot.miles) { mutableStateOf(snapshot.miles.toFloat()) }
    val distance = if (snapshot.unit == "km") (miles * policy.kilometresPerMile).roundToInt() else miles.roundToInt()
    Text(
        stringResource(if (snapshot.unit == "km") R.string.dating_radius_km else R.string.dating_radius_mi, distance),
        style = MaterialTheme.typography.headlineMedium,
    )
    if (increments > 0) {
        val colors = preferenceSliderColors()
        Slider(
            value = miles,
            onValueChange = { value ->
                val index = ((value - policy.minMiles) / policy.stepMiles).roundToInt().coerceIn(0, increments)
                miles = (policy.minMiles + index * policy.stepMiles).toFloat()
            },
            valueRange = policy.minMiles.toFloat()..upperMiles.toFloat(),
            steps = increments - 1,
            enabled = enabled,
            onValueChangeFinished = { update("radius", JsonPrimitive(miles.roundToInt())) },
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
private fun preferenceSliderColors() =
    SliderDefaults.colors(
        activeTrackColor = MaterialTheme.colorScheme.primary,
        inactiveTrackColor = MaterialTheme.colorScheme.surfaceVariant,
    )

@Composable
private fun PreferenceSliderThumb(enabled: Boolean) {
    val colors = MaterialTheme.colorScheme
    Box(Modifier.size(20.dp).background(if (enabled) colors.primary else colors.outline, CircleShape))
}
