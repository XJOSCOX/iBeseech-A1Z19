package com.ibeseech.app.feature.entry

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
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
    val videoCount: Int = 0,
    val minVideos: Int = 0,
    val locationManagement: LocationSnapshot? = null,
) {
    fun valid(): Boolean =
        draft.valid() && minPhotos in 1..10 && photoCount in 0..10 && minVideos in 0..1 && videoCount in 0..1 &&
            missingRequired.distinct() == missingRequired &&
            missingRequired.all { key -> draft.fields.any { it.key == key && it.required } } &&
            ready == (missingRequired.isEmpty() && locationReady && photoCount >= minPhotos && videoCount >= minVideos) &&
            locationReady == (datingCity != null) &&
            (datingRegionCode == null || datingRegionCode.matches(Regex("[A-Z]{2}(-[A-Z0-9-]{1,40})?"))) &&
            (datingCity == null || (datingCity.isNotBlank() && datingCity.length <= 160)) &&
            reviewToken.matches(Regex("[0-9a-f]{64}"))

    override fun toString() = "ProfileReview(redacted)"
}

internal enum class MemberPage {
    Dashboard,
    Discover,
    Search,
    Events,
    Likes,
    Chat,
    Details,
    Field,
    ReviewField,
    Photos,
    Preferences,
    Location,
    Privacy,
    Account,
}

@Composable
internal fun ProfileReviewScreen(
    access: suspend (String?) -> ProfileReview,
    onBack: () -> Unit,
    onEditField: (OnboardingDraft, String) -> Unit,
    onLocation: () -> Unit,
    onRecoverLocation: () -> Unit = onLocation,
    onCompleted: () -> Unit,
    onRecheck: () -> Unit,
    location: LocationCoordinator? = null,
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

    LaunchedEffect(location?.snapshot?.revisions?.choice, location?.snapshot?.revisions?.trip, location?.usable) {
        if (!busy ||
            review == null
        ) {
            load(null)
        }
    }
    val permissionMissing = location?.permission == LocationPermission.None
    val leave = { if (!busy) onBack() }
    BackHandler(onBack = leave)
    EntryPanel(
        modifier = Modifier.testTag("member-profile-review"),
        header = { EntryBackToolbar(leave, "profile-review-back") },
        showBackdrop = false,
        showLoading = busy && review == null,
        footer =
            if (permissionMissing) {
                {
                    PrimaryButton(
                        stringResource(R.string.location_permission_enable),
                        onRecoverLocation,
                        Modifier.fillMaxWidth(),
                        enabled = !busy,
                    )
                }
            } else if (review?.ready == true && failure == null && (location?.usable != false)) {
                {
                    PrimaryButton(
                        stringResource(R.string.member_profile_complete),
                        {
                            if (!busy && location?.permission != LocationPermission.None) {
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
        Text(
            stringResource(R.string.member_profile_review),
            Modifier.fillMaxWidth().semantics { heading() },
            style = loginHeadingStyle(compact),
            textAlign = TextAlign.Center,
        )
        review?.let { snapshot ->
            val draft = snapshot.draft
            val fields = draft.fields.visibleDetails(draft)
            if (snapshot.missingRequired.isNotEmpty()) {
                ProfileReviewGroup {
                    Text(
                        stringResource(R.string.member_profile_missing),
                        Modifier.padding(DesignTokens.gap).semantics { heading() },
                        style = MaterialTheme.typography.titleSmall,
                    )
                    snapshot.missingRequired.forEach { key ->
                        FoundationDivider()
                        ProfileReviewRow(
                            onboardingFieldLabel(key),
                            stringResource(R.string.onboarding_required),
                            { onEditField(draft, key) },
                            enabled = !busy,
                            needsAttention = true,
                        )
                    }
                }
            }

            val hasPhotos = snapshot.photoCount >= snapshot.minPhotos
            val hasVideo = snapshot.videoCount >= snapshot.minVideos
            val city = snapshot.datingCity
            ProfileReviewGroup {
                ProfileReviewRow(
                    stringResource(R.string.onboarding_photos_section),
                    when {
                        !hasPhotos -> stringResource(R.string.profile_media_photo_minimum, snapshot.minPhotos)
                        !hasVideo -> stringResource(R.string.profile_media_video_required)
                        else -> pluralStringResource(R.plurals.member_profile_photos, snapshot.photoCount, snapshot.photoCount)
                    },
                    leave,
                    Modifier.testTag("member-review-photos"),
                    enabled = !busy,
                    needsAttention = !hasPhotos || !hasVideo,
                )
                FoundationDivider()
                ProfileReviewRow(
                    stringResource(
                        if (snapshot.locationManagement != null) R.string.location_current else R.string.dating_location_title,
                    ),
                    if (snapshot.locationManagement != null) {
                        LocationCurrentLabel(snapshot.locationManagement, location?.quality ?: snapshot.locationManagement.current.state)
                    } else if (city != null) {
                        deviceLocationLabel(city, snapshot.datingRegionCode)
                    } else {
                        stringResource(R.string.member_profile_missing_location)
                    },
                    if (city == null || permissionMissing) onRecoverLocation else onLocation,
                    Modifier.testTag(if (city == null) "member-fix-dating-location" else "member-edit-dating-location"),
                    enabled = !busy,
                    needsAttention = city == null,
                )
                snapshot.locationManagement?.let { summary ->
                    FoundationDivider()
                    ProfileReviewRow(
                        stringResource(R.string.location_home),
                        summary.home?.area
                            ?: stringResource(if (summary.homeDeferred) R.string.location_home_deferred else R.string.location_home_unset),
                        onLocation,
                        enabled = !busy,
                    )
                    FoundationDivider()
                    ProfileReviewRow(
                        stringResource(R.string.location_dating),
                        DatingOriginLabel(
                            summary,
                            location?.quality ?: summary.current.state,
                        ),
                        onLocation,
                        enabled = !busy,
                    )
                    FoundationDivider()
                    ProfileReviewRow(
                        stringResource(summary.dating.mode.label()),
                        stringResource(
                            if (summary.radius.unit == "km") R.string.dating_radius_km else R.string.dating_radius_mi,
                            summary.radius.displayDistance(),
                        ),
                        onLocation,
                        enabled = !busy,
                    )
                }
            }

            val biography = fields.filter { isOnboardingBiographyField(it.key) && it.key !in snapshot.missingRequired }
            if (biography.isNotEmpty()) {
                ProfileReviewGroup {
                    biography.forEachIndexed { index, field ->
                        if (index > 0) FoundationDivider()
                        ProfileReviewRow(
                            onboardingFieldLabel(field.key),
                            draft.answers[field.key],
                            { onEditField(draft, field.key) },
                            enabled = !busy,
                        )
                    }
                }
            }

            val about = fields.filterNot { isOnboardingBiographyField(it.key) || it.key in snapshot.missingRequired }
            if (about.isNotEmpty()) {
                Column(verticalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
                    Text(
                        stringResource(R.string.onboarding_about_section),
                        Modifier.semantics { heading() },
                        style = MaterialTheme.typography.titleMedium,
                    )
                    ProfileReviewGroup {
                        about.forEachIndexed { index, field ->
                            if (index > 0) FoundationDivider()
                            ProfileReviewRow(
                                onboardingFieldLabel(field.key),
                                draft.answers[field.key]?.let { profileAnswer(field, it) },
                                { onEditField(draft, field.key) },
                                Modifier.testTag("member-review-field-" + field.key),
                                enabled = !busy,
                            )
                        }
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
private fun ProfileReviewGroup(content: @Composable () -> Unit) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        border = BorderStroke(DesignTokens.borderWidth, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column { content() }
    }
}

@Composable
private fun ProfileReviewRow(
    title: String,
    detail: String?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean,
    needsAttention: Boolean = false,
) {
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = DesignTokens.touchTarget)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(horizontal = DesignTokens.gap, vertical = DesignTokens.compact),
        horizontalArrangement = Arrangement.spacedBy(DesignTokens.gap),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(title, style = MaterialTheme.typography.titleSmall)
            if (detail != null) {
                Text(
                    detail,
                    color = if (needsAttention) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
        }
        Icon(
            painterResource(R.drawable.entry_chevron_end),
            contentDescription = null,
            modifier = Modifier.size(18.dp),
            tint = MaterialTheme.colorScheme.primary,
        )
    }
}

@Composable
internal fun MemberDashboard(onOpen: (MemberPage) -> Unit) {
    val recorded = remember { booleanArrayOf(false) }
    EntryPanel(
        Modifier.testTag("member-dashboard").drawWithContent {
            drawContent()
            if (!recorded[0]) {
                recorded[0] = true
                markStartupTrace("IB Profile first draw")
            }
        },
        showBackdrop = false,
        behindMemberNavigation = true,
    ) { compact ->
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
                ProfileReviewRow(
                    onboardingFieldLabel(field.key),
                    draft.answers[field.key]?.let { profileAnswer(field, it) },
                    {
                        editor.openField(field.key)
                        if (editor.field?.key == field.key) onSelect()
                    },
                    Modifier.testTag("member-profile-field-" + field.key),
                    enabled = !editor.busy && !editor.retryPending,
                )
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
    onLocation: (() -> Unit)? = null,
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
        onLocation?.let { FoundationTextButton(stringResource(R.string.location_manage), it, enabled = !busy) }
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
            (draft.configurationRevision != null || !isOnboardingPromptField(field.key)) &&
            field.key !in setOf("preferredAgeRange", "preferredDistance") &&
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
