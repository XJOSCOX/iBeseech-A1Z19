package com.ibeseech.app.feature.entry

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationDivider
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

@Serializable
internal data class ProfileReview(
    val draft: OnboardingDraft,
    val missingRequired: List<String>,
    val photoCount: Int,
    val minPhotos: Int,
    val datingCity: String?,
    val datingRegionCode: String?,
    val locationReady: Boolean,
    val ready: Boolean,
    val completed: Boolean,
    val reviewToken: String,
) {
    fun valid(): Boolean =
        draft.valid() && minPhotos in 1..10 && photoCount in 0..10 &&
            missingRequired.distinct() == missingRequired &&
            missingRequired.all { key -> draft.fields.any { it.key == key && it.required } } &&
            ready == (missingRequired.isEmpty() && locationReady && photoCount >= minPhotos) &&
            locationReady == (datingCity != null) &&
            (datingRegionCode == null || datingRegionCode.matches(Regex("[A-Z]{2}(-[A-Z0-9-]{1,40})?"))) &&
            (datingCity == null || (datingCity.isNotBlank() && datingCity.length <= 160)) &&
            reviewToken.matches(Regex("[0-9a-f]{64}"))

    override fun toString() = "ProfileReview(redacted)"
}

internal enum class MemberPage { Dashboard, Details, Field, Photos, Preferences, Location, Privacy, Account }

@Composable
internal fun ProfileReviewScreen(
    access: suspend (String?) -> ProfileReview,
    onBack: () -> Unit,
    onEdit: () -> Unit,
    onEditRequired: (OnboardingDraft, String) -> Unit,
    onLocation: () -> Unit,
    onCompleted: () -> Unit,
    onRecheck: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var review by remember { mutableStateOf<ProfileReview?>(null) }
    var busy by remember { mutableStateOf(true) }
    var failure by remember { mutableStateOf<AuthFailure?>(null) }

    suspend fun load(token: String?) {
        busy = true
        failure = null
        try {
            val snapshot = access(token)
            review = snapshot
            if (snapshot.completed) onCompleted()
        } catch (error: AuthException) {
            failure = error.reason
            if (token != null && error.reason == AuthFailure.Conflict) {
                try {
                    review = access(null)
                } catch (refreshError: AuthException) {
                    failure = refreshError.reason
                }
            }
        } finally {
            busy = false
        }
    }

    LaunchedEffect(Unit) { load(null) }
    val leave = { if (!busy) onBack() }
    BackHandler(onBack = leave)
    EntryPanel(
        modifier = Modifier.testTag("member-profile-review"),
        header = { EntryBackToolbar(leave, "profile-review-back") },
        showBackdrop = false,
        showLoading = busy,
        footer =
            if (review?.ready == true && failure == null) {
                {
                    PrimaryButton(
                        stringResource(R.string.member_profile_complete),
                        {
                            if (!busy) {
                                val token = review?.reviewToken
                                if (token != null) scope.launch { load(token) }
                            }
                        },
                        Modifier.fillMaxWidth().testTag("member-complete-profile"),
                        enabled = !busy,
                    )
                }
            } else {
                null
            },
    ) { compact ->
        MemberHeading(R.string.member_profile_review, compact)
        review?.let { snapshot ->
            Text(stringResource(R.string.member_profile_photos, snapshot.photoCount, snapshot.minPhotos))
            snapshot.datingCity?.let { city ->
                Text(stringResource(R.string.dating_location_title), style = MaterialTheme.typography.titleSmall)
                Text(deviceLocationLabel(city, snapshot.datingRegionCode))
            }
            if (!snapshot.locationReady) {
                Text(stringResource(R.string.member_profile_missing_location))
                FoundationTextButton(
                    stringResource(R.string.dating_location_title),
                    onLocation,
                    Modifier.testTag("member-fix-dating-location"),
                    enabled = !busy,
                )
            }
            if (snapshot.missingRequired.isNotEmpty()) {
                Text(stringResource(R.string.member_profile_missing))
                snapshot.missingRequired.forEach { key ->
                    FoundationTextButton(
                        stringResource(checkNotNull(onboardingFieldLabels[key])),
                        { onEditRequired(snapshot.draft, key) },
                        enabled = !busy,
                    )
                }
            }
            if (snapshot.photoCount < snapshot.minPhotos) {
                Text(stringResource(R.string.profile_media_photo_minimum, snapshot.minPhotos))
                FoundationTextButton(stringResource(R.string.onboarding_photos_section), leave, enabled = !busy)
            }
            FoundationTextButton(stringResource(R.string.member_profile_edit), onEdit, enabled = !busy)
            FoundationDivider()
            snapshot.draft.fields.visibleDetails(snapshot.draft).forEach { field ->
                val answer = snapshot.draft.answers[field.key]
                if (answer != null || field.required) {
                    Column(verticalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
                        Text(stringResource(checkNotNull(onboardingFieldLabels[field.key])), style = MaterialTheme.typography.titleSmall)
                        Text(answer?.let { profileAnswer(field, it) } ?: stringResource(R.string.onboarding_required))
                    }
                }
            }
        }
        failure?.let { error ->
            MemberProfileError(error)
            FoundationTextButton(stringResource(R.string.auth_retry), {
                if (error == AuthFailure.Denied || error == AuthFailure.SessionEnded) onRecheck() else scope.launch { load(null) }
            }, enabled = !busy)
        }
    }
}

@Composable
internal fun MemberDashboard(onOpen: (MemberPage) -> Unit) {
    EntryPanel(Modifier.testTag("member-dashboard"), showBackdrop = false) { compact ->
        MemberHeading(R.string.member_dashboard, compact)
        Text(stringResource(R.string.member_dashboard_ready))
        val actions =
            listOf(
                MemberPage.Details to R.string.member_profile_edit,
                MemberPage.Photos to R.string.onboarding_photos_section,
                MemberPage.Preferences to R.string.onboarding_preferences_section,
                MemberPage.Location to R.string.dating_location_title,
                MemberPage.Privacy to R.string.profile_privacy_title,
                MemberPage.Account to R.string.member_account_settings,
            )
        actions.forEach { (page, label) ->
            FoundationDivider()
            FoundationTextButton(stringResource(label), { onOpen(page) })
        }
    }
}

@Composable
internal fun MemberProfileDetails(
    editor: OnboardingEditor,
    onBack: () -> Unit,
    onSelect: () -> Unit,
    onRecheck: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    LaunchedEffect(editor) { editor.resume() }
    BackHandler(onBack = onBack)
    EntryPanel(
        header = { EntryBackToolbar(onBack, "member-profile-details-back") },
        showBackdrop = false,
        showLoading = editor.draft == null && editor.failure == null,
    ) { compact ->
        MemberHeading(R.string.member_profile_edit, compact)
        editor.draft?.let { draft ->
            draft.fields.visibleDetails(draft).forEach { field ->
                Column {
                    FoundationTextButton(stringResource(checkNotNull(onboardingFieldLabels[field.key])), {
                        editor.openField(field.key)
                        if (editor.field?.key == field.key) onSelect()
                    }, enabled = !editor.busy && !editor.retryPending)
                    draft.answers[field.key]?.let { Text(profileAnswer(field, it)) }
                }
                FoundationDivider()
            }
        }
        editor.failure?.let { error ->
            MemberProfileError(error)
            FoundationTextButton(stringResource(R.string.auth_retry), {
                if (error == AuthFailure.Denied || error == AuthFailure.SessionEnded) onRecheck() else scope.launch { editor.retry() }
            }, enabled = !editor.busy)
        }
    }
}

@Composable
internal fun MemberAccountSettings(
    onBack: () -> Unit,
    onSignOut: (Boolean) -> Unit,
    busy: Boolean,
    error: Int?,
) {
    var confirmAll by remember { mutableStateOf(false) }
    BackHandler { if (!busy) onBack() }
    EntryPanel(
        header = { EntryBackToolbar({ if (!busy) onBack() }, "member-account-back") },
        showBackdrop = false,
        showLoading = busy,
    ) { compact ->
        MemberHeading(R.string.member_account_settings, compact)
        EntryToolbar()
        FoundationDivider()
        FoundationTextButton(stringResource(R.string.auth_sign_out), { onSignOut(false) }, enabled = !busy)
        FoundationTextButton(stringResource(R.string.auth_sign_out_all), { confirmAll = true }, enabled = !busy)
        if (error != null) Text(stringResource(error), color = MaterialTheme.colorScheme.error)
    }
    if (confirmAll) {
        AlertDialog(
            onDismissRequest = { confirmAll = false },
            title = { Text(stringResource(R.string.auth_sign_out_all)) },
            text = { Text(stringResource(R.string.auth_sign_out_confirm)) },
            confirmButton = {
                FoundationTextButton(stringResource(R.string.auth_sign_out), {
                    confirmAll = false
                    onSignOut(true)
                })
            },
            dismissButton = { FoundationTextButton(stringResource(R.string.foundation_close), { confirmAll = false }) },
        )
    }
}

@Composable
private fun MemberHeading(
    title: Int,
    compact: Boolean,
) {
    Text(stringResource(title), Modifier.semantics { heading() }, style = loginHeadingStyle(compact))
}

@Composable
private fun MemberProfileError(error: AuthFailure) {
    val label =
        when (error) {
            AuthFailure.Conflict -> R.string.onboarding_conflict
            AuthFailure.Denied, AuthFailure.SessionEnded -> R.string.onboarding_recheck
            AuthFailure.Network -> R.string.auth_network
            AuthFailure.Timeout -> R.string.auth_timeout
            AuthFailure.RateLimited -> R.string.auth_rate_limited
            else -> R.string.auth_unavailable
        }
    Text(
        stringResource(label),
        Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        color = MaterialTheme.colorScheme.error,
    )
}

private fun List<OnboardingField>.visibleDetails(draft: OnboardingDraft) =
    filter { field ->
        field.key in onboardingFieldLabels &&
            !field.key.startsWith("prompt") && field.key !in setOf("preferredAgeRange", "preferredDistance") &&
            (field.key != "school" || draft.answers["educationLevel"] in field.educationLevels.orEmpty())
    }

@Composable
private fun profileAnswer(
    field: OnboardingField,
    value: String,
): String {
    if (field.key == "birthDate") {
        val locale = LocalConfiguration.current.locales[0]
        return runCatching { LocalDate.parse(value).format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(locale)) }
            .getOrDefault(value)
    }
    if (field.options.isEmpty()) return value
    val parts = if (field.multiple) value.split(',') else listOf(value)
    return parts.map { if (supportedOnboardingChoice(it)) onboardingChoiceLabel(it) else it }.joinToString(", ")
}
