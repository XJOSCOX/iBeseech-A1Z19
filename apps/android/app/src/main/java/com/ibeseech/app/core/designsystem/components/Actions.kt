package com.ibeseech.app.core.designsystem.components

import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.Dp
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.theme.LocalFeedbackColors
import com.ibeseech.app.core.designsystem.tokens.DesignTokens

@Composable
internal fun PrimaryButton(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    loading: Boolean = false,
    shape: Shape = ButtonDefaults.shape,
    leadingIcon: (@Composable () -> Unit)? = null,
) {
    Button(
        onClick = onClick,
        enabled = enabled && !loading,
        shape = shape,
        modifier = modifier.sizeIn(minHeight = DesignTokens.touchTarget),
        colors =
            ButtonDefaults.buttonColors(
                disabledContentColor = LocalFeedbackColors.current.disabledText,
                disabledContainerColor = MaterialTheme.colorScheme.surfaceVariant,
            ),
    ) {
        leadingIcon?.invoke()
        Text(
            if (loading) stringResource(R.string.foundation_loading) else label,
            modifier = if (leadingIcon == null) Modifier else Modifier.weight(1f).padding(start = DesignTokens.compact),
        )
    }
}

@Composable
internal fun SecondaryButton(
    label: String,
    onClick: () -> Unit,
    enabled: Boolean = true,
) {
    OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        modifier = Modifier.sizeIn(minHeight = DesignTokens.touchTarget),
        colors = ButtonDefaults.outlinedButtonColors(disabledContentColor = LocalFeedbackColors.current.disabledText),
    ) { Text(label) }
}

@Composable
internal fun FoundationTextButton(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    TextButton(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.sizeIn(minHeight = DesignTokens.touchTarget),
        colors = ButtonDefaults.textButtonColors(disabledContentColor = LocalFeedbackColors.current.disabledText),
    ) { Text(label) }
}

@Composable
internal fun FoundationIconButton(
    icon: Painter,
    description: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    iconSize: Dp = DesignTokens.iconSize,
) {
    IconButton(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.sizeIn(minWidth = DesignTokens.touchTarget, minHeight = DesignTokens.touchTarget),
    ) {
        Icon(icon, contentDescription = description, modifier = Modifier.size(iconSize))
    }
}
