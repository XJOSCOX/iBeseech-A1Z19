package com.ibeseech.app.feature.entry

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.FoundationTextField
import com.ibeseech.app.core.designsystem.components.LoadingIndicator
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

internal val onboardingFieldLabels =
    mapOf(
        "firstName" to R.string.onboarding_first_name,
        "sex" to R.string.onboarding_sex,
        "birthDate" to R.string.onboarding_birth_date,
        "datingPreference" to R.string.onboarding_dating_preference,
        "religion" to R.string.onboarding_religion,
        "relationshipIntentions" to R.string.onboarding_intentions,
        "educationLevel" to R.string.onboarding_education,
        "school" to R.string.onboarding_school,
        "occupation" to R.string.onboarding_occupation,
        "smoking" to R.string.onboarding_smoking,
        "drinking" to R.string.onboarding_drinking,
        "relationshipStructure" to R.string.onboarding_structure,
        "height" to R.string.onboarding_height,
        "children" to R.string.onboarding_children,
        "familyPlans" to R.string.onboarding_family_plans,
        "languages" to R.string.onboarding_languages,
        "interests" to R.string.onboarding_interests,
        "biography" to R.string.onboarding_biography,
        "prompt1" to R.string.onboarding_prompt,
        "prompt2" to R.string.onboarding_prompt,
        "prompt3" to R.string.onboarding_prompt,
        "prompt4" to R.string.onboarding_prompt,
        "prompt5" to R.string.onboarding_prompt,
        "preferredAgeRange" to R.string.onboarding_age_range,
        "preferredDistance" to R.string.onboarding_distance,
    )

internal val onboardingChoiceLabels =
    mapOf(
        "man" to R.string.onboarding_man,
        "woman" to R.string.onboarding_woman,
        "men" to R.string.onboarding_men,
        "women" to R.string.onboarding_women,
        "both" to R.string.onboarding_both,
        "marriage" to R.string.onboarding_marriage,
        "life_partner" to R.string.onboarding_life_partner,
        "long_term" to R.string.onboarding_long_term,
        "short_term" to R.string.onboarding_short_term,
        "casual" to R.string.onboarding_casual,
        "friendship" to R.string.onboarding_friendship,
        "exploring" to R.string.onboarding_exploring,
        "undecided" to R.string.onboarding_undecided,
        "monogamous" to R.string.onboarding_monogamous,
        "non_monogamous" to R.string.onboarding_non_monogamous,
        "open" to R.string.onboarding_open,
        "polyamorous" to R.string.onboarding_polyamorous,
    )

@Composable
internal fun OnboardingScreen(
    editor: OnboardingEditor,
    onExit: () -> Unit,
    onRecheck: () -> Unit,
    scope: CoroutineScope = rememberCoroutineScope(),
    onPreferences: (() -> Unit)? = null,
    onPrivacy: (() -> Unit)? = null,
) {
    val draft = editor.draft
    val field = editor.field
    val inlineEntry = field?.key == "firstName" || field?.key == "birthDate"
    val failure = editor.failure
    val editable = !editor.busy && !editor.retryPending
    val canAdvance = editable && editor.validText && failure != AuthFailure.AgeRequired && failure != AuthFailure.Invalid
    LaunchedEffect(editor) { scope.launch { editor.resume() } }
    LaunchedEffect(editor, field, editor.text, editable, failure) {
        if (field != null && editable && failure == null && editor.validText && editor.dirty) {
            delay(900)
            scope.launch { editor.save() }
        }
    }

    fun back() {
        if (editor.busy) return
        when {
            editor.position == 0 || draft == null -> onExit()
            editor.retryPending -> onExit()
            editor.dirty && editor.validText && editor.failure == null -> scope.launch { editor.save(move = -1) }
            else -> editor.back()
        }
    }

    fun next() {
        if (canAdvance) scope.launch { editor.save(move = 1) }
    }

    BackHandler(onBack = ::back)
    EntryPanel(
        modifier = Modifier.testTag("onboarding"),
        header = {
            EntryBackToolbar(::back, "onboarding-back")
            if (field != null && draft != null) OnboardingProgressBar(draft.progress)
        },
        showBackdrop = false,
        contentAlignment = if (field != null) Alignment.CenterVertically else Alignment.Top,
        footer =
            if (field != null && !inlineEntry) {
                {
                    Column(verticalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
                        PrimaryButton(
                            stringResource(R.string.entry_login_next),
                            ::next,
                            Modifier.fillMaxWidth().testTag("onboarding-next"),
                            enabled = canAdvance,
                            loading = editor.busy,
                            shape = entryControlShape,
                        )
                        if (!field.required) {
                            FoundationTextButton(
                                stringResource(R.string.onboarding_skip),
                                { scope.launch { editor.save(move = 1, skip = true) } },
                                Modifier.fillMaxWidth().testTag("onboarding-skip"),
                                enabled = editable,
                            )
                        }
                    }
                }
            } else {
                null
            },
    ) { compact ->
        if (field == null) {
            Text(
                stringResource(R.string.onboarding_title),
                Modifier.semantics { heading() },
                style = MaterialTheme.typography.headlineMedium,
            )
        }
        if (draft != null && field == null) OnboardingProgressBar(draft.progress)
        if (field != null) {
            if (inlineEntry) {
                OnboardingTextStep(
                    field,
                    editor.text,
                    editable,
                    canAdvance,
                    compact,
                    editor::edit,
                    ::next,
                )
            } else {
                OnboardingQuestion(field, editor.text, editable, compact, editor::edit)
            }
        }
        if (failure != null) {
            val message =
                when (failure) {
                    AuthFailure.AgeRequired -> R.string.onboarding_age_required
                    AuthFailure.Invalid -> R.string.onboarding_invalid
                    AuthFailure.Conflict -> R.string.onboarding_conflict
                    AuthFailure.Denied, AuthFailure.SessionEnded -> R.string.onboarding_recheck
                    AuthFailure.Timeout -> R.string.auth_timeout
                    AuthFailure.Network -> R.string.auth_network
                    AuthFailure.RateLimited -> R.string.auth_rate_limited
                    else -> R.string.auth_unavailable
                }
            Text(
                stringResource(message),
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                color = MaterialTheme.colorScheme.error,
            )
            if (draft == null || editor.retryPending || failure == AuthFailure.Denied || failure == AuthFailure.SessionEnded) {
                FoundationTextButton(stringResource(R.string.auth_retry), {
                    if (failure == AuthFailure.Denied || failure == AuthFailure.SessionEnded) {
                        onRecheck()
                    } else {
                        scope.launch { editor.retry() }
                    }
                })
            }
        } else if (editor.retryPending) {
            Text(stringResource(R.string.onboarding_saving), Modifier.semantics { liveRegion = LiveRegionMode.Polite })
        }
        if (draft == null) {
            if (failure == null) LoadingIndicator()
        } else if (field == null) {
            Text(stringResource(R.string.onboarding_pending_title), style = MaterialTheme.typography.titleLarge)
            Text(stringResource(R.string.onboarding_pending_steps))
            if (onPreferences != null) {
                FoundationTextButton(stringResource(R.string.dating_preferences_title), onPreferences)
            }
            if (onPrivacy != null) {
                FoundationTextButton(stringResource(R.string.profile_privacy_title), onPrivacy)
            }
            FoundationTextButton(stringResource(R.string.onboarding_account), onExit)
        }
    }
}

@Composable
private fun OnboardingProgressBar(progress: OnboardingProgress) {
    Column(
        Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.End,
        verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        Text(
            stringResource(R.string.onboarding_progress, progress.answered, progress.total),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            style = MaterialTheme.typography.labelMedium,
        )
        LinearProgressIndicator(
            progress = { progress.answered.toFloat() / progress.total },
            modifier = Modifier.fillMaxWidth().height(4.dp),
            trackColor = MaterialTheme.colorScheme.surfaceVariant,
            gapSize = 0.dp,
            drawStopIndicator = {},
        )
    }
}

@Composable
private fun OnboardingTextStep(
    field: OnboardingField,
    text: String,
    enabled: Boolean,
    canAdvance: Boolean,
    compact: Boolean,
    onEdit: (String) -> Unit,
    onNext: () -> Unit,
) {
    val birthday = field.key == "birthDate"
    val title = if (birthday) R.string.onboarding_birthday_statement else R.string.onboarding_first_name_statement
    val label = if (birthday) R.string.onboarding_date_format else R.string.onboarding_first_name
    Text(
        stringResource(title),
        Modifier.fillMaxWidth().semantics { heading() },
        textAlign = TextAlign.Center,
        style = loginHeadingStyle(compact),
    )
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        FoundationTextField(
            if (birthday) birthdayInputDigits(text) else text,
            { onEdit(if (birthday) birthdayEditorAnswer(it) else it) },
            stringResource(label),
            enabled = enabled,
            error = if (text.codePointCount(0, text.length) > field.max) stringResource(R.string.onboarding_invalid) else null,
            shape = entryControlShape,
            keyboardOptions =
                KeyboardOptions(
                    keyboardType = if (birthday) KeyboardType.Number else KeyboardType.Text,
                    imeAction = ImeAction.Next,
                ),
            keyboardActions = KeyboardActions(onNext = { onNext() }),
            modifier = Modifier.weight(1f),
            visualTransformation = if (birthday) birthdayDateFormat else VisualTransformation.None,
        )
        IconButton(
            onClick = onNext,
            enabled = canAdvance,
            colors = IconButtonDefaults.iconButtonColors(contentColor = MaterialTheme.colorScheme.primary),
            modifier = Modifier.size(DesignTokens.touchTarget).testTag("onboarding-next"),
        ) {
            Icon(
                painterResource(R.drawable.entry_chevron_end),
                contentDescription = stringResource(R.string.entry_login_next),
                modifier = Modifier.size(DesignTokens.iconSize),
            )
        }
    }
    OnboardingNote(if (birthday) R.string.onboarding_birthday_note else R.string.onboarding_first_name_note)
}

@Composable
private fun OnboardingNote(message: Int) {
    Text(
        stringResource(message),
        Modifier.fillMaxWidth(),
        textAlign = TextAlign.Center,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        style = MaterialTheme.typography.bodyMedium,
    )
}

@Composable
private fun OnboardingQuestion(
    field: OnboardingField,
    text: String,
    enabled: Boolean,
    compact: Boolean,
    onEdit: (String) -> Unit,
) {
    val label = checkNotNull(onboardingFieldLabels[field.key])
    val promptNumber = field.key.removePrefix("prompt").toIntOrNull()
    val title = if (promptNumber == null) stringResource(label) else stringResource(label, promptNumber)
    Column(
        Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        Text(
            title,
            Modifier.fillMaxWidth().semantics { heading() },
            textAlign = TextAlign.Center,
            style = loginHeadingStyle(compact),
        )
        if (!field.required) {
            Text(
                stringResource(R.string.onboarding_optional),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.labelMedium,
            )
        }
        if (field.key == "preferredAgeRange") OnboardingNote(R.string.onboarding_age_range_help)
    }
    if (field.options.isEmpty()) {
        FoundationTextField(
            text,
            onEdit,
            title,
            enabled = enabled,
            shape = entryControlShape,
            error = if (text.codePointCount(0, text.length) > field.max) stringResource(R.string.onboarding_invalid) else null,
            multiline = field.key == "biography" || promptNumber != null,
        )
    } else {
        Column(
            Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
        ) {
            for (option in field.options) {
                FilterChip(
                    selected = text == option,
                    onClick = { onEdit(option) },
                    label = { Text(stringResource(checkNotNull(onboardingChoiceLabels[option]))) },
                    enabled = enabled,
                )
            }
        }
    }
    if (field.key == "sex") OnboardingNote(R.string.onboarding_sex_help)
}
