package com.ibeseech.app.feature.entry

import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.tokens.DesignTokens

@Composable
internal fun LocationGlyph(
    @DrawableRes icon: Int,
    modifier: Modifier = Modifier,
    large: Boolean = false,
) {
    val colors = MaterialTheme.colorScheme
    Box(
        modifier
            .size(if (large) DesignTokens.touchTarget * 2 else DesignTokens.touchTarget)
            .background(colors.primaryContainer, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            painter = painterResource(icon),
            contentDescription = null,
            modifier = Modifier.size(if (large) DesignTokens.iconSize * 2 else DesignTokens.iconSize),
            tint = colors.onPrimaryContainer,
        )
    }
}

@Composable
internal fun LocationPanel(
    @StringRes title: Int,
    @DrawableRes icon: Int,
    featured: Boolean = false,
    body: @Composable () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = DesignTokens.shapes.large,
        color = if (featured) colors.surfaceContainerHigh else colors.surface,
        border = BorderStroke(DesignTokens.borderWidth, colors.outlineVariant),
    ) {
        Column(
            modifier = Modifier.padding(DesignTokens.gap),
            verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                LocationGlyph(icon)
                Text(
                    text = stringResource(title),
                    modifier = Modifier.semantics { heading() },
                    style = MaterialTheme.typography.titleMedium,
                )
            }
            body()
        }
    }
}

@Composable
internal fun LocationModeControl(
    mode: DatingMode,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        enabled = enabled,
        modifier = Modifier.fillMaxWidth().testTag("location-dating-mode"),
        shape = DesignTokens.shapes.medium,
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        contentColor = if (enabled) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
    ) {
        Row(
            modifier = Modifier.sizeIn(minHeight = DesignTokens.touchTarget).padding(DesignTokens.compact),
            horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                stringResource(mode.label()),
                modifier = Modifier.weight(1f),
                style = MaterialTheme.typography.labelLarge,
            )
            Icon(painterResource(R.drawable.entry_chevron_down), contentDescription = null)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun LocationModeSheet(
    selected: DatingMode,
    enabled: Boolean,
    onDismiss: () -> Unit,
    onSelect: (DatingMode) -> Unit,
) {
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    ) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(DesignTokens.inset),
            verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
        ) {
            Text(
                stringResource(R.string.location_dating),
                Modifier.semantics { heading() },
                style = MaterialTheme.typography.titleLarge,
            )
            Column(
                Modifier.selectableGroup(),
                verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
            ) {
                DatingMode.entries.forEach { mode ->
                    Surface(
                        shape = DesignTokens.shapes.medium,
                        color = if (selected == mode) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surface,
                        contentColor =
                            if (selected == mode) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurface,
                    ) {
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .testTag("location-mode-" + mode.name)
                                .selectable(
                                    selected = selected == mode,
                                    enabled = enabled,
                                    role = Role.RadioButton,
                                    onClick = { onSelect(mode) },
                                ).sizeIn(minHeight = DesignTokens.touchTarget)
                                .padding(DesignTokens.gap),
                            horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            RadioButton(selected = selected == mode, onClick = null, enabled = enabled)
                            Text(stringResource(mode.label()), style = MaterialTheme.typography.bodyLarge)
                        }
                    }
                }
            }
        }
    }
}
