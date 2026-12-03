package com.ibeseech.app.feature.entry

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationTextField
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import com.ibeseech.app.core.preferences.FoundationPreferences
import com.ibeseech.app.core.preferences.HeightDisplayUnit
import kotlinx.coroutines.launch
import java.io.IOException
import kotlin.math.roundToInt

private const val CENTIMETERS_PER_INCH = 2.54
private const val INCHES_PER_FOOT = 12
private val canonicalHeight = Regex("([1-9][0-9]{0,2}) cm")

internal fun heightCentimeters(value: String): Int? =
    canonicalHeight
        .matchEntire(value)
        ?.groupValues
        ?.get(1)
        ?.toInt()

internal fun imperialHeight(
    feet: String,
    inches: String,
): Int? {
    val feetCount = feet.toIntOrNull()?.takeIf { it in 0..99 } ?: return null
    val inchCount = inches.toIntOrNull()?.takeIf { it in 0 until INCHES_PER_FOOT } ?: return null
    return ((feetCount * INCHES_PER_FOOT + inchCount) * CENTIMETERS_PER_INCH).roundToInt().takeIf { it in 1..999 }
}

internal fun heightInFeetAndInches(centimeters: Int): Pair<Int, Int> {
    val total = (centimeters / CENTIMETERS_PER_INCH).roundToInt()
    return total / INCHES_PER_FOOT to total % INCHES_PER_FOOT
}

@Composable
internal fun preferredHeightDisplayUnit(): HeightDisplayUnit? {
    val context = LocalContext.current
    val preferences = remember(context) { FoundationPreferences(context) }
    val unit by preferences.heightUnit.collectAsStateWithLifecycle(initialValue = null)
    return unit
}

@Composable
internal fun OnboardingHeightAnswer(
    text: String,
    enabled: Boolean,
    canAdvance: Boolean,
    onEdit: (String) -> Unit,
    onNext: () -> Unit,
) {
    val centimeters = heightCentimeters(text)
    val imperialValue = centimeters?.let(::heightInFeetAndInches)
    val useImperialByDefault = LocalConfiguration.current.locales[0].country == "US"
    val savedUnit = preferredHeightDisplayUnit()
    var selectedImperial by rememberSaveable { mutableStateOf<Boolean?>(null) }
    val imperial = selectedImperial ?: (savedUnit?.let { it == HeightDisplayUnit.FeetAndInches } ?: useImperialByDefault)
    val context = LocalContext.current
    val preferences = remember(context) { FoundationPreferences(context) }
    val scope = rememberCoroutineScope()
    var feet by rememberSaveable { mutableStateOf(imperialValue?.first?.toString().orEmpty()) }
    var inches by rememberSaveable { mutableStateOf(imperialValue?.second?.toString().orEmpty()) }
    var metric by rememberSaveable { mutableStateOf(centimeters?.toString().orEmpty()) }

    fun changeUnit(useImperial: Boolean) {
        selectedImperial = useImperial
        scope.launch {
            try {
                preferences.setHeightUnit(if (useImperial) HeightDisplayUnit.FeetAndInches else HeightDisplayUnit.Centimetres)
            } catch (_: IOException) {
                // Keep using the selected unit while editing this answer.
            }
        }
        if (useImperial == imperial) return
        if (centimeters != null) {
            feet = checkNotNull(imperialValue).first.toString()
            inches = imperialValue.second.toString()
            metric = centimeters.toString()
        } else {
            val converted = if (useImperial) imperialHeight(feet, inches) else metric.toIntOrNull()?.takeIf { it in 1..999 }
            onEdit(converted?.let { "$it cm" }.orEmpty())
        }
    }

    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact, Alignment.CenterHorizontally)) {
            OnboardingChoiceChip(
                selected = imperial,
                onClick = { changeUnit(true) },
                label = stringResource(R.string.onboarding_height_imperial),
                enabled = enabled,
                modifier = Modifier.weight(1f),
            )
            OnboardingChoiceChip(
                selected = !imperial,
                onClick = { changeUnit(false) },
                label = stringResource(R.string.onboarding_height_metric),
                enabled = enabled,
                modifier = Modifier.weight(1f),
            )
        }
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (imperial) {
                HeightNumberField(feet, R.string.onboarding_height_feet, enabled, Modifier.weight(1f)) { value ->
                    feet = value.take(2)
                    onEdit(imperialHeight(feet, inches)?.let { "$it cm" }.orEmpty())
                }
                HeightNumberField(inches, R.string.onboarding_height_inches, enabled, Modifier.weight(1f), onNext) { value ->
                    inches = value.take(2)
                    onEdit(imperialHeight(feet, inches)?.let { "$it cm" }.orEmpty())
                }
            } else {
                HeightNumberField(metric, R.string.onboarding_height_metric, enabled, Modifier.weight(1f), onNext) { value ->
                    metric = value.take(3)
                    val centimetersEntered = metric.toIntOrNull()?.takeIf { it > 0 }
                    onEdit(centimetersEntered?.let { "$it cm" }.orEmpty())
                }
            }
        }
        OnboardingNext(canAdvance, onNext, Modifier.align(Alignment.CenterHorizontally))
    }
}

@Composable
private fun HeightNumberField(
    value: String,
    label: Int,
    enabled: Boolean,
    modifier: Modifier,
    onNext: (() -> Unit)? = null,
    onEdit: (String) -> Unit,
) {
    FoundationTextField(
        value,
        { input -> onEdit(input.mapNotNull { it.digitToIntOrNull() }.joinToString("")) },
        stringResource(label),
        enabled = enabled,
        shape = entryControlShape,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
        keyboardActions = if (onNext == null) KeyboardActions.Default else KeyboardActions(onNext = { onNext() }),
        modifier = modifier,
    )
}
