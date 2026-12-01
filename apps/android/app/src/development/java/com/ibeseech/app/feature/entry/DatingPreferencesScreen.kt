package com.ibeseech.app.feature.entry

import android.Manifest
import android.content.Context
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RangeSlider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.core.content.edit
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.FoundationTextField
import com.ibeseech.app.core.designsystem.components.LoadingIndicator
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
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
) {
    val snapshot = editor.snapshot
    val error = editor.failure
    BackHandler(onBack = onBack)
    LaunchedEffect(editor) { scope.launch { editor.resume() } }
    EntryPanel(
        header = {
            EntryBackToolbar(onBack, "dating-preferences-back")
            if (progress != null) OnboardingProgressBar(progress, R.string.onboarding_preferences_section)
        },
        footer =
            if (onNext != null && snapshot?.usableDatingLocation == true) {
                { OnboardingNext(editor.canEdit, onNext) }
            } else {
                null
            },
        showBackdrop = false,
    ) {
        Text(
            stringResource(R.string.dating_preferences_title),
            Modifier.semantics { heading() },
            style = MaterialTheme.typography.headlineMedium,
        )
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
        if (editor.busy) LoadingIndicator()
        if (snapshot != null) {
            val update: (String, JsonElement) -> Unit = { field, value -> scope.launch { editor.update(field, value) } }
            DatingAgeFields(snapshot, editor.canEdit, update)
            DatingRadiusFields(snapshot, editor.canEdit, update)
            DatingLocationFields(snapshot, editor, update)
            snapshot.answers.forEach { (key, value) ->
                val label = onboardingFieldLabels[key]
                val choice = onboardingChoiceLabels[value]
                if (label != null && choice != null) {
                    Text(stringResource(label), style = MaterialTheme.typography.titleMedium)
                    Text(stringResource(choice))
                    PreferenceMode(snapshot, key, editor.canEdit, true, update)
                }
            }
            for (field in snapshot.policy.lifestyleFields) {
                val label = onboardingFieldLabels[field] ?: continue
                Text(stringResource(label), style = MaterialTheme.typography.titleMedium)
                val saved = (snapshot.preferences[field] as? JsonPrimitive)?.contentOrNull
                if (field == "relationshipStructure") {
                    for (option in snapshot.policy.structureOptions.filter(onboardingChoiceLabels::containsKey)) {
                        FilterChip(
                            selected = saved == option,
                            enabled = editor.canEdit,
                            onClick = { update(field, JsonPrimitive(option)) },
                            label = { Text(stringResource(checkNotNull(onboardingChoiceLabels[option]))) },
                        )
                    }
                    FoundationTextButton(
                        stringResource(R.string.onboarding_skip),
                        { update(field, JsonNull) },
                        enabled = editor.canEdit && snapshot.modes[field] != JsonPrimitive("required"),
                    )
                } else {
                    var text by remember(field, saved) { mutableStateOf(saved.orEmpty()) }
                    LaunchedEffect(field, text, editor.canEdit) {
                        if (text.trim() != saved.orEmpty() && editor.canEdit) {
                            delay(900)
                            update(field, text.trim().takeIf(String::isNotEmpty)?.let(::JsonPrimitive) ?: JsonNull)
                        }
                    }
                    FoundationTextField(text, { text = it.take(80) }, stringResource(label), enabled = editor.canEdit)
                }
                PreferenceMode(snapshot, field, editor.canEdit, saved != null, update)
            }
        }
    }
}

@Composable
private fun DatingLocationFields(
    snapshot: DatingPreferences,
    editor: DatingPreferenceEditor,
    update: (String, JsonElement) -> Unit,
) {
    Text(stringResource(R.string.dating_location_title), style = MaterialTheme.typography.titleMedium)
    if (!snapshot.syntheticLocation && !snapshot.realLocation) {
        Text(stringResource(R.string.dating_location_pending))
        snapshot.manualCity?.let { city ->
            Text(stringResource(R.string.dating_location_selected, city.label))
            FoundationTextButton(
                stringResource(R.string.dating_location_clear_manual),
                { update("manualCity", JsonNull) },
                enabled = editor.canEdit,
            )
        }
        return
    }
    Text(stringResource(if (snapshot.realLocation) R.string.dating_location_real_explanation else R.string.dating_location_explanation))
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val enabled = editor.canEdit
    val permissionHistory =
        remember(context) { context.getSharedPreferences("dating-location-permission", Context.MODE_PRIVATE) }
    val location = snapshot.location
    val selectedCity = if (snapshot.realLocation) snapshot.manualCity else location
    Text(
        if (location ==
            null
        ) {
            stringResource(R.string.dating_location_empty)
        } else {
            stringResource(R.string.dating_location_selected, location.label)
        },
    )
    var acquiring by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf(false) }
    var acquisition by remember { mutableStateOf<Job?>(null) }
    LifecycleEventEffect(Lifecycle.Event.ON_PAUSE) { acquisition?.cancel() }
    val acquire = {
        acquisition =
            scope.launch {
                acquiring = true
                problem = false
                try {
                    if (snapshot.realLocation) {
                        problem = !editor.refreshDevice(context, explicit = true)
                    } else {
                        val fix = foregroundDatingFix(context)
                        if (fix == null) problem = true else update("foreground", fix)
                    }
                } finally {
                    acquiring = false
                }
            }
        Unit
    }
    val permission =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) acquire() else problem = true
        }
    FoundationTextButton(
        stringResource(if (location == null) R.string.dating_location_device else R.string.dating_location_refresh),
        {
            if (hasDatingLocationPermission(context)) {
                acquire()
            } else if (!permissionHistory.getBoolean("requested", false)) {
                permissionHistory.edit { putBoolean("requested", true) }
                permission.launch(Manifest.permission.ACCESS_COARSE_LOCATION)
            } else {
                problem = true
            }
        },
        enabled = enabled && !acquiring,
    )
    if (acquiring) LoadingIndicator()
    if (problem) {
        Text(
            stringResource(if (snapshot.realLocation) R.string.dating_location_real_unavailable else R.string.dating_location_unavailable),
            Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        )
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
private fun DatingRadiusFields(
    snapshot: DatingPreferences,
    enabled: Boolean,
    update: (String, JsonElement) -> Unit,
) {
    val policy = snapshot.policy
    val distance = if (snapshot.unit == "km") (snapshot.miles * policy.kilometresPerMile).roundToInt() else snapshot.miles
    Text(stringResource(R.string.dating_radius_title), style = MaterialTheme.typography.titleMedium)
    Text(stringResource(if (snapshot.unit == "km") R.string.dating_radius_km else R.string.dating_radius_mi, distance))
    Row(horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
        FoundationTextButton(
            stringResource(R.string.dating_radius_less),
            { update("radius", JsonPrimitive(snapshot.miles - policy.stepMiles)) },
            enabled = enabled && snapshot.miles - policy.stepMiles >= policy.minMiles,
        )
        FoundationTextButton(
            stringResource(R.string.dating_radius_more),
            { update("radius", JsonPrimitive(snapshot.miles + policy.stepMiles)) },
            enabled = enabled && snapshot.miles + policy.stepMiles <= policy.maxMiles,
        )
    }
    Row(horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
        for ((unit, label) in listOf("mi" to R.string.dating_unit_mi, "km" to R.string.dating_unit_km)) {
            FilterChip(
                snapshot.unit == unit,
                { update("unit", JsonPrimitive(unit)) },
                label = { Text(stringResource(label)) },
                enabled = enabled,
            )
        }
    }
    PreferenceMode(snapshot, "radius", enabled, true, update)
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
    Text(stringResource(R.string.onboarding_age_range), style = MaterialTheme.typography.titleMedium)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
        Text("${stringResource(R.string.dating_age_min)} ${range.start.roundToInt()}", Modifier.weight(1f))
        Text(
            "${stringResource(R.string.dating_age_max)} ${range.endInclusive.roundToInt()}",
            Modifier.weight(1f),
            textAlign = TextAlign.End,
        )
    }
    RangeSlider(
        value = range,
        onValueChange = { range = it },
        valueRange = 18f..limit.toFloat(),
        steps = limit - 19,
        enabled = enabled,
        onValueChangeFinished = {
            update("ageRange", JsonArray(listOf(JsonPrimitive(range.start.roundToInt()), JsonPrimitive(range.endInclusive.roundToInt()))))
        },
    )
    if (range.endInclusive.roundToInt() == limit && limit < 9999) {
        FoundationTextButton(
            stringResource(R.string.onboarding_age_show_higher),
            { limit = (limit + 25).coerceAtMost(9999) },
            enabled = enabled,
        )
    }
    FoundationTextButton(
        stringResource(R.string.onboarding_skip),
        { if (age != null) update("ageRange", JsonNull) },
        enabled = enabled && age != null && snapshot.modes["ageRange"] != JsonPrimitive("required"),
    )
    PreferenceMode(snapshot, "ageRange", enabled, age != null, update)
}

@Composable
private fun PreferenceMode(
    snapshot: DatingPreferences,
    field: String,
    enabled: Boolean,
    hasValue: Boolean,
    update: (String, JsonElement) -> Unit,
) {
    if (field !in snapshot.policy.requiredModes) return
    val required = snapshot.modes[field] == JsonPrimitive("required")
    Row(horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
        FilterChip(
            !required,
            { update("modes", JsonObject(snapshot.modes + (field to JsonPrimitive("flexible")))) },
            label = { Text(stringResource(R.string.dating_preference_flexible)) },
            enabled = enabled,
        )
        FilterChip(
            required,
            { update("modes", JsonObject(snapshot.modes + (field to JsonPrimitive("required")))) },
            label = { Text(stringResource(R.string.onboarding_required)) },
            enabled = enabled && hasValue,
        )
    }
}
