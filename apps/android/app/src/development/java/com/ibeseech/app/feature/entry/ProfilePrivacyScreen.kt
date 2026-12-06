package com.ibeseech.app.feature.entry

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationDivider
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import java.util.UUID

private val privacyModeLabels =
    mapOf(
        "standard" to (R.string.profile_privacy_standard to R.string.profile_privacy_standard_detail),
        "incognito" to (R.string.profile_privacy_incognito to R.string.profile_privacy_incognito_detail),
        "matches" to (R.string.profile_privacy_matches to R.string.profile_privacy_matches_detail),
        "event" to (R.string.profile_privacy_event to R.string.profile_privacy_event_detail),
    )

private val privacyFieldLabels =
    onboardingFieldLabels +
        mapOf(
            "city" to R.string.dating_location_title,
            "online" to R.string.discovery_profile_online,
            "recentlyActive" to R.string.discovery_profile_recently_active,
            "approximateDistance" to R.string.profile_privacy_approximate_distance,
        )

private val activityVisibilityDetails =
    mapOf(
        "online" to R.string.profile_privacy_online_detail,
        "recentlyActive" to R.string.profile_privacy_recently_active_detail,
    )

private val privacyPreviewFieldOrder =
    listOf("firstName", "height", "languages", "occupation", "educationLevel", "school", "relationshipIntentions", "interests", "biography")

@Serializable
internal data class ProfilePrivacy(
    val version: Int,
    val revision: Int,
    val mode: String,
    val verifiedOnly: Boolean,
    val paused: Boolean,
    val shown: Set<String>,
    val optionalFields: List<String>,
    val preview: Map<String, String?>,
    val publicationAvailable: Boolean,
    val resultsIdentityOnly: Boolean? = null,
) {
    fun valid() =
        version == 1 && revision >= 0 && mode in privacyModeLabels &&
            shown.all(optionalFields::contains) &&
            optionalFields.all(privacyFieldLabels::containsKey) &&
            preview.keys.all { it == "firstName" || it in shown } && !publicationAvailable

    override fun toString() = "ProfilePrivacy(redacted)"
}

@Serializable
internal data class PrivacyChange(
    val version: Int,
    val revision: Int,
    val operationId: String,
    val mode: String,
    val verifiedOnly: Boolean,
    val paused: Boolean,
    val shown: Set<String>,
    val resultsIdentityOnly: Boolean? = null,
) {
    override fun toString() = "PrivacyChange(redacted)"
}

internal class ProfilePrivacyEditor(
    private val transport: suspend (PrivacyChange?) -> ProfilePrivacy,
) {
    var snapshot by mutableStateOf<ProfilePrivacy?>(null)
        private set
    var failure by mutableStateOf<AuthFailure?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    private var pending: PrivacyChange? = null

    suspend fun reconcile() {
        if (busy) return
        busy = true
        failure = null
        try {
            val request = pending
            snapshot =
                try {
                    transport(request)
                } catch (error: AuthException) {
                    if (request == null || (error.reason != AuthFailure.Network && error.reason != AuthFailure.Timeout)) throw error
                    // The same operation ID and revision make a lost save response safe to retry.
                    transport(request)
                }
            pending = null
        } catch (error: AuthException) {
            failure = error.reason
            if (error.reason == AuthFailure.Conflict) {
                pending = null
                try {
                    snapshot = transport(null)
                } catch (read: AuthException) {
                    failure = read.reason
                }
            } else if (!error.reason.recoverableSessionCheck && error.reason != AuthFailure.RateLimited) {
                pending = null
            }
        } finally {
            busy = false
        }
    }

    suspend fun setResultsIdentityOnly(checked: Boolean): Boolean {
        reconcile()
        val previous = snapshot?.resultsIdentityOnly ?: return false
        if (failure != null) return false
        if (previous == checked) return true
        change { it.copy(resultsIdentityOnly = checked) }
        return failure == null && snapshot?.resultsIdentityOnly == checked
    }

    suspend fun change(update: (PrivacyChange) -> PrivacyChange) {
        val current = snapshot ?: return
        if (busy || pending != null) return
        pending =
            update(
                PrivacyChange(
                    current.version,
                    current.revision,
                    UUID.randomUUID().toString(),
                    current.mode,
                    current.verifiedOnly,
                    current.paused,
                    current.shown,
                ),
            )
        reconcile()
    }
}

@Composable
internal fun ProfilePrivacyScreen(
    editor: ProfilePrivacyEditor,
    verificationStatus: (suspend () -> GenuineVerification?)? = null,
    onBack: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val snapshot = editor.snapshot
    var preview by remember { mutableStateOf(false) }
    var verification by remember { mutableStateOf<GenuineVerification?>(null) }
    var statusReady by remember { mutableStateOf(verificationStatus == null) }
    val back: () -> Unit = { if (preview) preview = false else onBack() }
    BackHandler(onBack = back)
    LaunchedEffect(editor, lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            editor.reconcile()
            try {
                verification = verificationStatus?.invoke()
                statusReady = true
            } catch (_: AuthException) {
                statusReady = false
            }
        }
    }
    ObserveSessionConnection(enabled = true, checkOnResume = false) {
        scope.launch { editor.reconcile() }
    }
    EntryPanel(
        header = {
            Box(Modifier.fillMaxWidth()) {
                EntryBackToolbar(back, "profile-privacy-back")
                if (preview) {
                    FoundationTextButton(
                        stringResource(R.string.profile_privacy_done),
                        onBack,
                        Modifier.align(Alignment.CenterEnd),
                    )
                }
            }
        },
        showBackdrop = false,
        showLoading = snapshot == null && editor.busy,
    ) { compact ->
        Text(
            stringResource(if (preview) R.string.profile_privacy_preview else R.string.profile_privacy_title),
            Modifier.fillMaxWidth().semantics { heading() },
            textAlign = TextAlign.Center,
            style = loginHeadingStyle(compact),
        )
        if (snapshot != null) {
            if (preview) {
                Text(stringResource(R.string.profile_privacy_preview_notice), style = MaterialTheme.typography.bodyMedium)
                val visible =
                    privacyPreviewFieldOrder.mapNotNull { key ->
                        snapshot.preview[key]?.takeIf { it.isNotBlank() }?.let { key to it }
                    }
                if (visible.isNotEmpty()) {
                    PrivacyCard {
                        visible.forEachIndexed { index, (key, value) ->
                            if (index > 0) FoundationDivider()
                            val choices =
                                when (key) {
                                    "languages", "interests", "relationshipIntentions" -> value.split(',').map(String::trim)
                                    else -> listOf(value)
                                }
                            val displayValue =
                                if (key in onboardingChoiceFieldKeys && choices.all { supportedOnboardingFieldChoice(key, it) }) {
                                    choices.map { onboardingChoiceLabel(it) }.joinToString(", ")
                                } else {
                                    value
                                }
                            val label =
                                if (key == "relationshipIntentions") {
                                    R.string.discovery_looking
                                } else {
                                    onboardingFieldLabels.getValue(key)
                                }
                            Text(stringResource(label), style = MaterialTheme.typography.labelLarge)
                            Text(displayValue, style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
            } else {
                Text(stringResource(R.string.profile_privacy_explanation), style = MaterialTheme.typography.bodyMedium)
                Column(
                    Modifier.selectableGroup(),
                    verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                ) {
                    for ((mode, labels) in privacyModeLabels) {
                        val selected = snapshot.mode == mode
                        val colors = MaterialTheme.colorScheme
                        Surface(
                            Modifier
                                .fillMaxWidth()
                                .selectable(selected, !editor.busy, Role.RadioButton) {
                                    if (!selected) scope.launch { editor.change { it.copy(mode = mode) } }
                                },
                            shape = MaterialTheme.shapes.medium,
                            color = if (selected) colors.primaryContainer else colors.surfaceContainerLow,
                            border =
                                BorderStroke(
                                    DesignTokens.borderWidth,
                                    if (selected) colors.primary else colors.outlineVariant,
                                ),
                        ) {
                            Row(
                                Modifier
                                    .heightIn(
                                        min = DesignTokens.touchTarget,
                                    ).padding(horizontal = DesignTokens.gap, vertical = DesignTokens.compact),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                            ) {
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(DesignTokens.compact / 2)) {
                                    Text(stringResource(labels.first), style = MaterialTheme.typography.titleSmall)
                                    Text(stringResource(labels.second), style = MaterialTheme.typography.bodyMedium)
                                }
                                RadioButton(selected, onClick = null, enabled = !editor.busy)
                            }
                        }
                    }
                }
                PrivacyCard {
                    verification?.let { DiscoveryVerificationStatus(it) }
                    val levelTwoVisibilityLabel =
                        if (verification == null) R.string.profile_privacy_verified else R.string.verification_visibility_label
                    val recoveryNeeded = verification == GenuineVerification.Unverified && snapshot.verifiedOnly
                    val levelTwoVisibilityDetail =
                        when {
                            recoveryNeeded -> R.string.verification_clear_visibility
                            verification != null -> R.string.verification_visibility_detail
                            else -> R.string.profile_privacy_verified_detail
                        }
                    PrivacySwitch(
                        label = stringResource(levelTwoVisibilityLabel),
                        detail = stringResource(levelTwoVisibilityDetail),
                        checked = snapshot.verifiedOnly,
                        enabled = !editor.busy && (snapshot.verifiedOnly || (statusReady && verification.canEditIdentityOnly(false))),
                    ) { checked ->
                        scope.launch { editor.change { it.copy(verifiedOnly = checked) } }
                    }
                    for ((field, detail) in activityVisibilityDetails) {
                        if (field !in snapshot.optionalFields) continue
                        FoundationDivider()
                        PrivacySwitch(
                            label = stringResource(privacyFieldLabels.getValue(field)),
                            detail = stringResource(detail),
                            checked = field in snapshot.shown,
                            enabled = !editor.busy,
                        ) { checked ->
                            scope.launch {
                                editor.change { it.copy(shown = if (checked) it.shown + field else it.shown - field) }
                            }
                        }
                    }
                    if (snapshot.paused) Text(stringResource(R.string.profile_privacy_paused_detail))
                    FoundationTextButton(
                        stringResource(if (snapshot.paused) R.string.profile_privacy_resume else R.string.profile_privacy_pause),
                        { scope.launch { editor.change { it.copy(paused = !it.paused) } } },
                        enabled = !editor.busy,
                    )
                }
                PrivacyCard {
                    Text(
                        stringResource(R.string.profile_privacy_optional),
                        Modifier.semantics { heading() },
                        style = MaterialTheme.typography.titleSmall,
                    )
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
                        for (field in snapshot.optionalFields) {
                            if (field in activityVisibilityDetails || isOnboardingPromptField(field)) continue
                            val label = privacyFieldLabels[field] ?: continue
                            FilterChip(
                                selected = field in snapshot.shown,
                                enabled = !editor.busy,
                                onClick = {
                                    scope.launch {
                                        editor.change { it.copy(shown = if (field in it.shown) it.shown - field else it.shown + field) }
                                    }
                                },
                                label = { Text(stringResource(label)) },
                            )
                        }
                    }
                }
                PrimaryButton(
                    stringResource(R.string.profile_privacy_preview),
                    { preview = true },
                    Modifier.fillMaxWidth(),
                    enabled = !editor.busy,
                )
            }
        }
        editor.failure?.let { failure ->
            val message =
                when (failure) {
                    AuthFailure.Conflict -> R.string.onboarding_conflict
                    AuthFailure.SessionEnded, AuthFailure.Denied -> R.string.onboarding_recheck
                    AuthFailure.Network, AuthFailure.Timeout -> R.string.auth_network
                    AuthFailure.RateLimited -> R.string.auth_rate_limited
                    else -> R.string.auth_unavailable
                }
            Text(stringResource(message), Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            FoundationTextButton(stringResource(R.string.auth_retry), { scope.launch { editor.reconcile() } }, enabled = !editor.busy)
        }
    }
}

@Composable
private fun PrivacySwitch(
    label: String,
    checked: Boolean,
    enabled: Boolean,
    detail: String? = null,
    onCheckedChange: (Boolean) -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = DesignTokens.touchTarget)
            .toggleable(checked, enabled, Role.Switch, onValueChange = onCheckedChange),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(DesignTokens.compact / 2)) {
            Text(label, style = MaterialTheme.typography.titleSmall)
            detail?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
        }
        Switch(checked, onCheckedChange = null, enabled = enabled)
    }
}

@Composable
private fun PrivacyCard(content: @Composable ColumnScope.() -> Unit) {
    Surface(
        Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        border = BorderStroke(DesignTokens.borderWidth, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(
            Modifier.padding(horizontal = DesignTokens.gap, vertical = DesignTokens.compact),
            verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
            content = content,
        )
    }
}
