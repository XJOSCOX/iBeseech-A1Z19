package com.ibeseech.app.feature.entry

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material3.Icon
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
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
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
                Box(
                    modifier =
                        Modifier
                            .size(DesignTokens.touchTarget * 2)
                            .border(DesignTokens.borderWidth, colors.outlineVariant, CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(
                        modifier =
                            Modifier
                                .size(DesignTokens.touchTarget + DesignTokens.gap)
                                .background(colors.primaryContainer, CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            painter = painterResource(R.drawable.discovery_attribute_location),
                            contentDescription = null,
                            modifier = Modifier.size(DesignTokens.iconSize),
                            tint = colors.onPrimaryContainer,
                        )
                    }
                }
                Text(
                    text = stringResource(R.string.location_permission_heading),
                    modifier = Modifier.semantics { heading() },
                    style = loginHeadingStyle(compact = true),
                    color = colors.onBackground,
                )
                Surface(
                    shape = MaterialTheme.shapes.large,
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
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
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
