package com.ibeseech.app.feature.entry

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.FilterChip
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.LoadingIndicator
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
            "approximateDistance" to R.string.profile_privacy_approximate_distance,
        )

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
            snapshot = transport(pending)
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
    onBack: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val snapshot = editor.snapshot
    var preview by remember { mutableStateOf(false) }
    val back: () -> Unit = { if (preview) preview = false else onBack() }
    BackHandler(onBack = back)
    LaunchedEffect(editor, lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) { editor.reconcile() }
    }
    ObserveSessionConnection(enabled = true, checkOnResume = false) {
        scope.launch { editor.reconcile() }
    }
    EntryPanel(header = { EntryBackToolbar(back, "profile-privacy-back") }, showBackdrop = false) {
        Text(
            stringResource(if (preview) R.string.profile_privacy_preview else R.string.profile_privacy_title),
            Modifier.semantics { heading() },
            style = MaterialTheme.typography.headlineMedium,
        )
        if (snapshot != null) {
            if (preview) {
                Text(stringResource(R.string.profile_privacy_preview_notice))
                snapshot.preview.forEach { (key, value) ->
                    val label = onboardingFieldLabels[key]
                    if (label != null && !value.isNullOrBlank()) {
                        Text(stringResource(label), style = MaterialTheme.typography.titleMedium)
                        val choices = if (key == "languages" || key == "interests") value.split(',') else listOf(value)
                        val displayValue =
                            if (key in onboardingChoiceFieldKeys && choices.all(::supportedOnboardingChoice)) {
                                choices.map { onboardingChoiceLabel(it) }.joinToString(", ")
                            } else {
                                value
                            }
                        Text(displayValue)
                    }
                }
            } else {
                Text(stringResource(R.string.profile_privacy_explanation))
                Column(verticalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
                    for ((mode, labels) in privacyModeLabels) {
                        FilterChip(
                            selected = snapshot.mode == mode,
                            enabled = !editor.busy,
                            onClick = { scope.launch { editor.change { it.copy(mode = mode) } } },
                            label = { Text(stringResource(labels.first)) },
                        )
                    }
                    FilterChip(
                        selected = snapshot.verifiedOnly,
                        enabled = !editor.busy,
                        onClick = { scope.launch { editor.change { it.copy(verifiedOnly = !it.verifiedOnly) } } },
                        label = { Text(stringResource(R.string.profile_privacy_verified)) },
                    )
                }
                Text(stringResource(checkNotNull(privacyModeLabels[snapshot.mode]).second))
                if (snapshot.verifiedOnly) Text(stringResource(R.string.profile_privacy_verified_detail))
                if (snapshot.paused) Text(stringResource(R.string.profile_privacy_paused_detail))
                FoundationTextButton(
                    stringResource(if (snapshot.paused) R.string.profile_privacy_resume else R.string.profile_privacy_pause),
                    { scope.launch { editor.change { it.copy(paused = !it.paused) } } },
                    enabled = !editor.busy,
                )
                Text(stringResource(R.string.profile_privacy_optional), style = MaterialTheme.typography.titleMedium)
                for (field in snapshot.optionalFields) {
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
                FoundationTextButton(stringResource(R.string.profile_privacy_preview), { preview = true })
            }
        }
        if (editor.busy) LoadingIndicator()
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
