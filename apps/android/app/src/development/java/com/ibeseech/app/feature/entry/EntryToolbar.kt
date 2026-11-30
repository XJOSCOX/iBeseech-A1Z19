package com.ibeseech.app.feature.entry

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.indication
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.offset
import androidx.compose.ui.window.Dialog
import com.ibeseech.app.AppearancePicker
import com.ibeseech.app.LocalLanguageControls
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.labelResource
import java.util.Locale

@Composable
internal fun EntryBackToolbar(
    onBack: () -> Unit,
    tag: String,
) {
    Box(
        Modifier.fillMaxWidth().heightIn(min = DesignTokens.pageToolbarHeight),
        contentAlignment = Alignment.CenterStart,
    ) {
        EntryToolbarControl(
            stringResource(R.string.entry_back),
            onBack,
            modifier = Modifier.testTag(tag),
            contentAlignment = Alignment.CenterStart,
        ) {
            Icon(painterResource(R.drawable.entry_arrow_back), null, Modifier.size(DesignTokens.iconSize).testTag("$tag-icon"))
        }
    }
}

@Composable
internal fun EntryToolbar(onOpenPreview: (() -> Unit)? = null) {
    var showAppearance by rememberSaveable { mutableStateOf(false) }

    Row(
        Modifier.fillMaxWidth().heightIn(min = DesignTokens.pageToolbarHeight).testTag("entry-toolbar"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.weight(1f).heightIn(min = DesignTokens.touchTarget),
            contentAlignment = Alignment.CenterStart,
        ) {
            Text(
                stringResource(R.string.app_name),
                Modifier.padding(end = DesignTokens.compact),
                color = MaterialTheme.colorScheme.primary,
                style = MaterialTheme.typography.titleMedium,
            )
        }
        EntryLanguage()
        EntryToolbarControl(
            stringResource(R.string.appearance_title),
            { showAppearance = true },
            modifier =
                Modifier
                    .layout { measurable, constraints ->
                        val overhang = DesignTokens.pageMinInset.roundToPx()
                        val touchTarget = measurable.measure(constraints.offset(horizontal = overhang))
                        layout(touchTarget.width - overhang, touchTarget.height) { touchTarget.placeRelative(0, 0) }
                    }.testTag("entry-settings"),
            contentAlignment = Alignment.CenterEnd,
            contentOffset = -DesignTokens.pageMinInset,
        ) {
            Icon(
                painterResource(R.drawable.entry_appearance),
                null,
                Modifier.size(DesignTokens.iconSize).testTag("entry-appearance-icon"),
            )
        }
    }
    if (showAppearance) {
        Dialog(onDismissRequest = { showAppearance = false }) {
            Surface(shape = MaterialTheme.shapes.large) {
                Column(Modifier.verticalScroll(rememberScrollState()).padding(DesignTokens.gap)) {
                    AppearancePicker()
                    if (onOpenPreview != null) {
                        FoundationTextButton(
                            stringResource(R.string.entry_open_preview),
                            {
                                showAppearance = false
                                onOpenPreview()
                            },
                            modifier = Modifier.testTag("entry-open-preview"),
                        )
                    }
                    FoundationTextButton(stringResource(R.string.foundation_close), { showAppearance = false })
                }
            }
        }
    }
}

@Composable
private fun EntryToolbarControl(
    description: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    outlined: Boolean = false,
    contentAlignment: Alignment = Alignment.Center,
    contentOffset: Dp = 0.dp,
    content: @Composable RowScope.() -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val interactions = remember { MutableInteractionSource() }
    Box(
        modifier
            .sizeIn(minWidth = DesignTokens.touchTarget, minHeight = DesignTokens.touchTarget)
            .clickable(interactionSource = interactions, indication = null, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = description },
        contentAlignment = contentAlignment,
    ) {
        Surface(
            modifier =
                Modifier
                    .offset(x = contentOffset)
                    .clip(entryControlShape)
                    .indication(interactions, ripple(bounded = false))
                    .then(if (outlined) Modifier.testTag("entry-language-badge") else Modifier),
            shape = entryControlShape,
            color = if (outlined) colors.surface else androidx.compose.ui.graphics.Color.Transparent,
            contentColor = colors.onSurfaceVariant,
            border = if (outlined) BorderStroke(DesignTokens.borderWidth, colors.outlineVariant) else null,
        ) {
            Row(
                Modifier
                    .heightIn(min = if (outlined) 24.dp else 0.dp)
                    .padding(horizontal = if (outlined) 4.dp else 0.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                content = content,
            )
        }
    }
}

@Composable
private fun EntryLanguage() {
    var expanded by rememberSaveable { mutableStateOf(false) }
    val controls = LocalLanguageControls.current
    val language = controls?.language ?: AppLanguage.SYSTEM
    val code = LocalConfiguration.current.locales[0]?.language ?: "en"
    val description = stringResource(R.string.language_title)

    Box {
        EntryToolbarControl(
            description,
            { expanded = true },
            modifier = Modifier.testTag("entry-language"),
            outlined = true,
            contentAlignment = Alignment.CenterEnd,
        ) {
            Text(code.uppercase(Locale.ROOT), style = MaterialTheme.typography.labelMedium)
            Icon(painterResource(R.drawable.entry_chevron_down), null, Modifier.size(12.dp))
        }
        DropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
            modifier = Modifier.widthIn(min = 184.dp),
        ) {
            AppLanguage.entries.forEach { option ->
                val active = language == option
                DropdownMenuItem(
                    text = { Text(stringResource(option.labelResource())) },
                    modifier =
                        Modifier
                            .clip(entryControlShape)
                            .semantics { selected = active }
                            .then(if (active) Modifier.background(MaterialTheme.colorScheme.primaryContainer) else Modifier),
                    onClick = {
                        expanded = false
                        controls?.select?.invoke(option)
                    },
                )
            }
        }
    }
}
