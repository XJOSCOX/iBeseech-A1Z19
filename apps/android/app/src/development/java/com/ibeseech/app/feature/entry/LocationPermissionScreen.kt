package com.ibeseech.app.feature.entry

import android.os.Build
import androidx.annotation.StringRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens

@Composable
internal fun LocationPermissionScreen(
    optionalPrecision: Boolean,
    onContinue: () -> Unit,
    onApproximate: (() -> Unit)?,
    onDismiss: () -> Unit,
) {
    var detailsExpanded by rememberSaveable { mutableStateOf(false) }
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        val colors = MaterialTheme.colorScheme
        val typography = MaterialTheme.typography
        BoxWithConstraints(
            modifier = Modifier.fillMaxSize().background(colors.background).safeDrawingPadding(),
            contentAlignment = Alignment.TopCenter,
        ) {
            Column(
                modifier =
                    Modifier
                        .widthIn(max = DesignTokens.readableWidth)
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState())
                        .heightIn(min = maxHeight)
                        .padding(DesignTokens.inset),
                verticalArrangement = Arrangement.spacedBy(DesignTokens.inset, Alignment.CenterVertically),
            ) {
                LocationGlyph(R.drawable.discovery_attribute_location, Modifier.align(Alignment.CenterHorizontally), large = true)
                Text(
                    text = stringResource(R.string.location_permission_heading),
                    modifier = Modifier.fillMaxWidth().semantics { heading() },
                    style = loginHeadingStyle(compact = true),
                    textAlign = TextAlign.Center,
                    color = colors.onBackground,
                )
                LocationPermissionInvitation()
                Surface(
                    shape = DesignTokens.shapes.large,
                    color = colors.surfaceVariant,
                    contentColor = colors.onSurfaceVariant,
                ) {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(DesignTokens.gap),
                        verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                    ) {
                        Text(
                            text = stringResource(R.string.location_permission_explanation),
                            modifier = Modifier.semantics { heading() },
                            style = typography.titleMedium,
                        )
                        Text(
                            text =
                                stringResource(
                                    if (optionalPrecision) {
                                        R.string.location_permission_disclosure_precision
                                    } else {
                                        R.string.location_permission_disclosure
                                    },
                                ),
                            style = typography.bodyLarge,
                        )
                        if (detailsExpanded) {
                            Text(
                                text =
                                    stringResource(
                                        if (optionalPrecision) {
                                            R.string.location_permission_precision_details
                                        } else {
                                            R.string.location_permission_details
                                        },
                                    ),
                                modifier = Modifier.testTag("location-disclosure-details"),
                                style = typography.bodyLarge,
                            )
                        }
                        FoundationTextButton(
                            label =
                                stringResource(
                                    if (detailsExpanded) {
                                        R.string.location_permission_hide_details
                                    } else {
                                        R.string.location_permission_show_details
                                    },
                                ),
                            onClick = { detailsExpanded = !detailsExpanded },
                            modifier = Modifier.testTag("location-disclosure-toggle-details"),
                        )
                    }
                }
                Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                    PrimaryButton(
                        label = stringResource(R.string.location_permission_enable),
                        onClick = onContinue,
                        modifier = Modifier.fillMaxWidth().testTag("location-disclosure-continue"),
                    )
                    if (onApproximate != null) {
                        FoundationTextButton(
                            label = stringResource(R.string.location_permission_use_approximate),
                            onClick = onApproximate,
                            modifier = Modifier.testTag("location-disclosure-approximate"),
                        )
                    }
                    FoundationTextButton(
                        label = stringResource(R.string.location_permission_later),
                        onClick = onDismiss,
                        modifier = Modifier.testTag("location-disclosure-dismiss"),
                    )
                }
            }
        }
    }
}

@Composable
internal fun LocationAccessGate(
    actions: LocationPermissionActions,
    optionalPrecision: Boolean,
) {
    val explainsPrecision = optionalPrecision && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
    var notice by rememberSaveable(explainsPrecision) { mutableStateOf<LocationNotice?>(null) }
    var noticeRead by rememberSaveable(explainsPrecision) { mutableStateOf(false) }
    val action = if (actions.settingsRequired) R.string.dating_location_open_settings else R.string.location_permission_enable

    EntryPanel(
        modifier = Modifier.testTag("discovery-location-access-required"),
        header = { LocationPrivacyHelp { notice = LocationNotice.Help } },
        contentAlignment = Alignment.CenterVertically,
    ) { compact ->
        LocationGlyph(R.drawable.discovery_attribute_location, Modifier.align(Alignment.CenterHorizontally), large = true)
        Text(
            stringResource(R.string.location_permission_heading),
            Modifier.fillMaxWidth().semantics { heading() },
            style = loginHeadingStyle(compact),
            textAlign = TextAlign.Center,
        )
        LocationPermissionInvitation()
        PrimaryButton(
            stringResource(action),
            {
                if (noticeRead) actions.requestFromAccessPage() else notice = LocationNotice.Permission
            },
            Modifier.fillMaxWidth().testTag("discovery-location-enable"),
        )
    }

    val currentNotice = notice
    if (currentNotice != null) {
        LocationPrivacyNotice(
            explainsPrecision = explainsPrecision,
            action = action,
            notice = currentNotice,
            onClose = { notice = null },
            onConfirm = {
                noticeRead = true
                notice = null
                if (currentNotice == LocationNotice.Permission) actions.requestFromAccessPage()
            },
        )
    }
}

private enum class LocationNotice { Help, Permission }

@Composable
private fun LocationPrivacyHelp(onClick: () -> Unit) {
    val description = stringResource(R.string.location_permission_explanation)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
        IconButton(
            onClick = onClick,
            modifier =
                Modifier
                    .size(DesignTokens.touchTarget)
                    .semantics { contentDescription = description }
                    .testTag("location-privacy-help"),
        ) {
            Box(
                Modifier
                    .size(DesignTokens.iconSize + DesignTokens.compact)
                    .border(DesignTokens.borderWidth, MaterialTheme.colorScheme.primary, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    "?",
                    modifier = Modifier.clearAndSetSemantics {},
                    color = MaterialTheme.colorScheme.primary,
                    style = MaterialTheme.typography.labelLarge,
                )
            }
        }
    }
}

@Composable
private fun LocationPrivacyNotice(
    explainsPrecision: Boolean,
    @StringRes action: Int,
    notice: LocationNotice,
    onClose: () -> Unit,
    onConfirm: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val typography = MaterialTheme.typography
    val requiresPermission = notice == LocationNotice.Permission

    Dialog(onDismissRequest = onClose) {
        Surface(
            modifier = Modifier.fillMaxWidth().testTag("location-privacy-notice"),
            shape = DesignTokens.shapes.large,
            color = colors.surface,
            contentColor = colors.onSurface,
            border = BorderStroke(DesignTokens.borderWidth, colors.outlineVariant),
        ) {
            Column(
                Modifier.padding(DesignTokens.inset),
                verticalArrangement = Arrangement.spacedBy(DesignTokens.gap),
            ) {
                Column(
                    Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(DesignTokens.gap),
                ) {
                    LocationGlyph(R.drawable.discovery_attribute_location)
                    Text(
                        stringResource(R.string.location_permission_explanation),
                        Modifier.semantics { heading() },
                        style = typography.headlineSmall,
                    )
                    Text(
                        stringResource(
                            if (explainsPrecision) {
                                R.string.location_permission_disclosure_precision
                            } else {
                                R.string.location_permission_disclosure
                            },
                        ),
                        style = typography.bodyLarge,
                    )
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        shape = DesignTokens.shapes.medium,
                        color = colors.surfaceContainerHigh,
                        contentColor = colors.onSurfaceVariant,
                    ) {
                        Text(
                            stringResource(
                                if (explainsPrecision) {
                                    R.string.location_permission_precision_details
                                } else {
                                    R.string.location_permission_details
                                },
                            ),
                            modifier = Modifier.padding(DesignTokens.gap),
                            style = typography.bodyMedium,
                        )
                    }
                }
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    PrimaryButton(
                        stringResource(if (requiresPermission) action else R.string.discovery_done),
                        onConfirm,
                        Modifier.fillMaxWidth().testTag("location-privacy-confirm"),
                    )
                    if (requiresPermission) {
                        FoundationTextButton(stringResource(R.string.discovery_cancel), onClose)
                    }
                }
            }
        }
    }
}

@Composable
private fun LocationPermissionInvitation() {
    Text(
        stringResource(R.string.location_permission_invitation),
        modifier = Modifier.fillMaxWidth(),
        style = MaterialTheme.typography.bodyLarge,
        textAlign = TextAlign.Center,
    )
}
