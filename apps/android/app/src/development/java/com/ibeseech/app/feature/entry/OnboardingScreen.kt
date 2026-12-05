package com.ibeseech.app.feature.entry

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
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
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import java.util.Locale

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
        "cannabis" to R.string.discovery_profile_cannabis,
        "pets" to R.string.discovery_profile_pets,
        "fitness" to R.string.discovery_profile_fitness,
        "diet" to R.string.discovery_profile_diet,
        "zodiac" to R.string.discovery_profile_zodiac,
        "loveLanguage" to R.string.discovery_profile_love_language,
        "communicationStyle" to R.string.discovery_profile_communication_style,
        "personalityType" to R.string.discovery_profile_personality_type,
        "occupationCategory" to R.string.discovery_profile_occupation_category,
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
        "never_smoke" to R.string.onboarding_choice_never_smoke,
        "smoke_sometimes" to R.string.onboarding_choice_smoke_sometimes,
        "smoke_regularly" to R.string.onboarding_choice_smoke_regularly,
        "quit_smoking" to R.string.onboarding_choice_quit_smoking,
        "never_drink" to R.string.onboarding_choice_never_drink,
        "drink_sometimes" to R.string.onboarding_choice_drink_sometimes,
        "drink_regularly" to R.string.onboarding_choice_drink_regularly,
        "have_children" to R.string.onboarding_choice_have_children,
        "no_children" to R.string.onboarding_choice_no_children,
        "want_children" to R.string.onboarding_choice_want_children,
        "dont_want_children" to R.string.onboarding_choice_dont_want_children,
        "open_to_children" to R.string.onboarding_choice_open_to_children,
        "music" to R.string.onboarding_choice_music,
        "movies_tv" to R.string.onboarding_choice_movies_tv,
        "reading" to R.string.onboarding_choice_reading,
        "cooking" to R.string.onboarding_choice_cooking,
        "travel" to R.string.onboarding_choice_travel,
        "sports" to R.string.onboarding_choice_sports,
        "fitness" to R.string.onboarding_choice_fitness,
        "outdoors" to R.string.onboarding_choice_outdoors,
        "gaming" to R.string.onboarding_choice_gaming,
        "arts" to R.string.onboarding_choice_arts,
        "photography" to R.string.onboarding_choice_photography,
        "volunteering" to R.string.onboarding_choice_volunteering,
        "pets" to R.string.onboarding_choice_pets,
        "dancing" to R.string.onboarding_choice_dancing,
        "christian" to R.string.onboarding_choice_christian,
        "muslim" to R.string.onboarding_choice_muslim,
        "jewish" to R.string.onboarding_choice_jewish,
        "hindu" to R.string.onboarding_choice_hindu,
        "buddhist" to R.string.onboarding_choice_buddhist,
        "sikh" to R.string.onboarding_choice_sikh,
        "jain" to R.string.onboarding_choice_jain,
        "bahai" to R.string.onboarding_choice_bahai,
        "shinto" to R.string.onboarding_choice_shinto,
        "taoist" to R.string.onboarding_choice_taoist,
        "traditional_faith" to R.string.onboarding_choice_traditional_faith,
        "spiritual" to R.string.onboarding_choice_spiritual,
        "agnostic" to R.string.onboarding_choice_agnostic,
        "atheist" to R.string.onboarding_choice_atheist,
        "no_religion" to R.string.onboarding_choice_no_religion,
        "other" to R.string.onboarding_choice_other,
        "no_formal_education" to R.string.onboarding_choice_no_formal_education,
        "ged" to R.string.onboarding_choice_ged,
        "high_school" to R.string.onboarding_choice_high_school,
        "vocational" to R.string.onboarding_choice_vocational,
        "some_college" to R.string.onboarding_choice_some_college,
        "associate" to R.string.onboarding_choice_associate,
        "bachelor" to R.string.onboarding_choice_bachelor,
        "master" to R.string.onboarding_choice_master,
        "doctorate" to R.string.onboarding_choice_doctorate,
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
internal fun onboardingChoiceLabel(option: String): String {
    onboardingChoiceLabels[option]?.let { return stringResource(it) }
    val code = onboardingLanguageCode(option)
    if (code == null) return option.replace('_', ' ').replaceFirstChar(Char::uppercaseChar)
    val locale = LocalConfiguration.current.locales[0]
    return Locale.forLanguageTag(code).getDisplayLanguage(locale).replaceFirstChar { it.titlecase(locale) }
}

@Composable
internal fun OnboardingScreen(
    editor: OnboardingEditor,
    onExit: () -> Unit,
    onRecheck: () -> Unit,
    scope: CoroutineScope = rememberCoroutineScope(),
    onPreferences: (() -> Unit)? = null,
    onPrivacy: (() -> Unit)? = null,
    onBackToPreferences: (() -> Unit)? = null,
    onLocation: (() -> Unit)? = null,
    locationAlreadySet: Boolean = false,
    onFieldSaved: (() -> Unit)? = null,
) {
    val draft = editor.draft
    val field = editor.field
    val failure = editor.failure
    val editable = !editor.busy && !editor.retryPending
    val canAdvance = editable && editor.validText && failure != AuthFailure.AgeRequired && failure != AuthFailure.Invalid
    LaunchedEffect(editor) { scope.launch { editor.resume() } }

    fun back() {
        if (editor.busy) return
        when {
            onFieldSaved != null -> onExit()
            editor.retryPending -> onExit()
            field?.key == "biography" && onBackToPreferences != null -> onBackToPreferences()
            editor.position == 0 || draft == null -> onExit()
            else -> editor.back()
        }
    }

    fun returnAfterSave() {
        if (editor.failure == null && !editor.retryPending) onFieldSaved?.invoke()
    }

    fun save(skip: Boolean = false) {
        val current = field ?: return
        scope.launch {
            if (editor.field == current && !editor.busy && !editor.retryPending) {
                editor.save(skip = skip, advance = onFieldSaved == null)
                returnAfterSave()
            }
        }
    }

    fun next() {
        if (canAdvance) save()
    }

    fun choose(option: String) {
        val fieldKey = field?.key ?: return
        scope.launch {
            if (editor.field?.key == fieldKey && !editor.busy && !editor.retryPending) {
                editor.choose(fieldKey, option, advance = onFieldSaved == null)
                returnAfterSave()
            }
        }
    }

    BackHandler(onBack = ::back)
    if (draft != null && field == null && failure == null && onLocation != null) {
        EntryPanel(
            header = { EntryBackToolbar(::back, "onboarding-back") },
            showBackdrop = false,
            contentAlignment = Alignment.CenterVertically,
        ) { compact ->
            Text(
                stringResource(R.string.onboarding_details_complete),
                Modifier.fillMaxWidth().semantics { heading() },
                textAlign = TextAlign.Center,
                style = loginHeadingStyle(compact),
            )
            Text(
                stringResource(
                    if (locationAlreadySet) R.string.onboarding_photos_next_intro else R.string.onboarding_location_photos_intro,
                ),
                Modifier.fillMaxWidth(),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
            PrimaryButton(
                stringResource(if (locationAlreadySet) R.string.entry_continue else R.string.onboarding_continue_to_location),
                onLocation,
                Modifier.fillMaxWidth().testTag("onboarding-continue-location"),
                enabled = editable,
            )
            if (onPrivacy != null) {
                FoundationTextButton(
                    stringResource(R.string.profile_privacy_title),
                    onPrivacy,
                    Modifier.align(Alignment.CenterHorizontally),
                    enabled = editable,
                )
            }
        }
        return
    }
    EntryPanel(
        modifier = Modifier.testTag("onboarding"),
        header = {
            EntryBackToolbar(::back, "onboarding-back")
            if (field != null && draft != null && onFieldSaved == null) {
                val section =
                    if (isOnboardingBiographyField(field.key)) R.string.onboarding_biography else R.string.onboarding_about_section
                val sectionTag = if (isOnboardingBiographyField(field.key)) "onboarding-biography" else "onboarding-about"
                Box(Modifier.testTag(sectionTag)) {
                    OnboardingProgressBar(draft.progress, section)
                }
            }
        },
        showBackdrop = false,
        contentAlignment = if (field != null) Alignment.CenterVertically else Alignment.Top,
        showLoading = draft == null && failure == null,
        footer =
            if (field != null && (field.multiple || !field.required)) {
                {
                    Column(
                        Modifier.fillMaxWidth(),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        if (field.multiple) {
                            OnboardingNext(canAdvance, ::next, Modifier.padding(top = DesignTokens.compact))
                        }
                        if (!field.required) {
                            FoundationTextButton(
                                stringResource(R.string.onboarding_skip),
                                { save(skip = true) },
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
            val selectedEducation = draft?.answers?.get("educationLevel")?.let(onboardingChoiceLabels::get)
            if (field.key == "school" && selectedEducation != null) {
                Text(
                    stringResource(R.string.onboarding_education),
                    Modifier.fillMaxWidth().semantics { heading() },
                    textAlign = TextAlign.Center,
                    style = loginHeadingStyle(compact),
                )
                FoundationTextButton(
                    stringResource(selectedEducation),
                    ::back,
                    Modifier.align(Alignment.CenterHorizontally).testTag("onboarding-change-education"),
                    enabled = editable,
                )
                OnboardingTextAnswer(
                    field,
                    stringResource(R.string.onboarding_school),
                    editor.text,
                    editor.canEditText,
                    canAdvance,
                    multiline = false,
                    onEdit = editor::edit,
                    onNext = ::next,
                )
            } else {
                OnboardingQuestion(
                    field,
                    editor.text,
                    enabled = if (field.options.isEmpty() || field.multiple) editor.canEditText else editable,
                    canAdvance = canAdvance,
                    compact = compact,
                    onEdit = editor::edit,
                    onNext = ::next,
                    onChoice = ::choose,
                )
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
                        scope.launch {
                            val retryingAnswer = editor.retryPending
                            editor.retry()
                            if (retryingAnswer) returnAfterSave()
                        }
                    }
                })
            }
        }
        if (draft != null && field == null) {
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
internal fun OnboardingProgressBar(
    progress: OnboardingProgress,
    section: Int? = null,
) {
    Column(
        Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.End,
        verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact, Alignment.End)) {
            if (section != null) {
                Text(stringResource(section), Modifier.weight(1f), style = MaterialTheme.typography.labelLarge)
            }
            Text(
                stringResource(R.string.onboarding_progress, progress.answered, progress.total),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.labelMedium,
            )
        }
        LinearProgressIndicator(
            progress = { progress.answered.toFloat() / progress.total.coerceAtLeast(1) },
            modifier = Modifier.fillMaxWidth().height(4.dp),
            trackColor = MaterialTheme.colorScheme.surfaceVariant,
            gapSize = 0.dp,
            drawStopIndicator = {},
        )
    }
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
internal fun onboardingFieldLabel(key: String): String {
    val resource = checkNotNull(onboardingFieldLabels[key])
    val promptNumber = key.removePrefix("prompt").toIntOrNull()
    return if (promptNumber == null) stringResource(resource) else stringResource(resource, promptNumber)
}

@Composable
private fun OnboardingQuestion(
    field: OnboardingField,
    text: String,
    enabled: Boolean,
    canAdvance: Boolean,
    compact: Boolean,
    onEdit: (String) -> Unit,
    onNext: () -> Unit,
    onChoice: (String) -> Unit,
) {
    val label = onboardingFieldLabel(field.key)
    val title =
        when (field.key) {
            "firstName" -> stringResource(R.string.onboarding_first_name_statement)
            "birthDate" -> stringResource(R.string.onboarding_birthday_statement)
            else -> label
        }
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
        if (field.multiple || !field.required) {
            Text(
                stringResource(if (field.multiple) R.string.onboarding_select_many else R.string.onboarding_optional),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.labelMedium,
            )
        }
        if (field.key == "preferredAgeRange") OnboardingNote(R.string.onboarding_age_range_help)
    }
    if (field.multiple && (field.minSelections != null || field.maxSelections != null)) {
        Text(
            if (field.selectionMinimum == field.selectionMaximum) {
                stringResource(R.string.onboarding_select_exact, field.selectionMaximum)
            } else {
                stringResource(R.string.onboarding_select_range, field.selectionMinimum, field.selectionMaximum)
            },
            modifier = Modifier.fillMaxWidth(),
            textAlign = TextAlign.Center,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            style = MaterialTheme.typography.labelMedium,
        )
    }
    if (field.key == "height") {
        OnboardingHeightAnswer(text, enabled, canAdvance, onEdit, onNext)
    } else if (field.options.isEmpty()) {
        OnboardingTextAnswer(
            field,
            label,
            text,
            enabled,
            canAdvance,
            multiline = isOnboardingBiographyField(field.key),
            onEdit = onEdit,
            onNext = onNext,
        )
    } else {
        val selections = if (field.multiple) text.split(',').filter { it in field.options }.toSet() else setOf(text)
        OnboardingChoices(field, selections, enabled) { option ->
            if (field.multiple) {
                val updated = if (option in selections) selections - option else selections + option
                onEdit(field.options.filter { it in updated }.joinToString(","))
            } else {
                onChoice(option)
            }
        }
    }
    when (field.key) {
        "firstName" -> OnboardingNote(R.string.onboarding_first_name_note)
        "birthDate" -> OnboardingNote(R.string.onboarding_birthday_note)
        "sex" -> OnboardingNote(R.string.onboarding_sex_help)
    }
}

@Composable
private fun OnboardingChoices(
    field: OnboardingField,
    selections: Set<String>,
    enabled: Boolean,
    onChoice: (String) -> Unit,
) {
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val compactList = field.key == "religion" || field.multiple
        val gridFits = maxWidth >= 320.dp * LocalDensity.current.fontScale.coerceAtLeast(1f)
        val columns = if (compactList && gridFits) 2 else 1
        Column(verticalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
            for (row in field.options.chunked(columns)) {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                ) {
                    for (option in row) {
                        OnboardingChoiceChip(
                            label = onboardingChoiceLabel(option),
                            selected = option in selections,
                            onClick = { onChoice(option) },
                            modifier = Modifier.weight(1f),
                            enabled = enabled && (!field.multiple || option in selections || selections.size < field.selectionMaximum),
                        )
                    }
                }
            }
        }
    }
}

@Composable
internal fun OnboardingChoiceChip(
    label: String,
    selected: Boolean,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MaterialTheme.colorScheme
    FilterChip(
        selected = selected,
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.heightIn(min = DesignTokens.touchTarget),
        shape = MaterialTheme.shapes.small,
        colors =
            FilterChipDefaults.filterChipColors(
                selectedContainerColor = Color.Transparent,
                disabledSelectedContainerColor = Color.Transparent,
                selectedLabelColor = colors.primary,
                selectedLeadingIconColor = colors.primary,
            ),
        border =
            FilterChipDefaults.filterChipBorder(
                enabled = enabled,
                selected = selected,
                selectedBorderColor = colors.primary,
                selectedBorderWidth = 1.dp,
            ),
        leadingIcon = {
            Box(Modifier.size(DesignTokens.iconSize), contentAlignment = Alignment.Center) {
                if (selected) Text("\u2713", Modifier.clearAndSetSemantics {})
            }
        },
        label = { Text(label) },
    )
}

@Composable
private fun OnboardingTextAnswer(
    field: OnboardingField,
    label: String,
    text: String,
    enabled: Boolean,
    canAdvance: Boolean,
    multiline: Boolean,
    onEdit: (String) -> Unit,
    onNext: () -> Unit,
) {
    val birthday = field.key == "birthDate"
    val birthdayFormat = if (birthday) BirthdayInputFormat.forAnswer(LocalConfiguration.current.locales[0], text) else null
    Column(
        Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        FoundationTextField(
            birthdayFormat?.digits(text) ?: text,
            { onEdit(birthdayFormat?.edit(it) ?: it) },
            birthdayFormat?.hint() ?: label,
            enabled = enabled,
            error = if (!birthday && text.codePointCount(0, text.length) > field.max) stringResource(R.string.onboarding_invalid) else null,
            shape = entryControlShape,
            keyboardOptions =
                KeyboardOptions(
                    keyboardType = if (birthday) KeyboardType.Number else KeyboardType.Text,
                    imeAction = if (multiline) ImeAction.Done else ImeAction.Next,
                ),
            keyboardActions = KeyboardActions(onNext = { onNext() }, onDone = { onNext() }),
            multiline = multiline,
            modifier = if (birthday) Modifier.testTag("onboarding-birthday-input") else Modifier,
            visualTransformation = birthdayFormat?.visualTransformation() ?: VisualTransformation.None,
        )
        OnboardingNext(canAdvance, onNext)
    }
}

@Composable
internal fun OnboardingNext(
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    PrimaryButton(
        stringResource(R.string.entry_login_next),
        onClick,
        modifier.fillMaxWidth().testTag("onboarding-next"),
        enabled = enabled,
        shape = MaterialTheme.shapes.small,
    )
}
