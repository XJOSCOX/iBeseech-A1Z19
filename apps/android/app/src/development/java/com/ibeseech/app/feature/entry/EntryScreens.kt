package com.ibeseech.app.feature.entry

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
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
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import com.ibeseech.app.AppearancePicker
import com.ibeseech.app.LocalLanguageControls
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationDivider
import com.ibeseech.app.core.designsystem.components.FoundationIconButton
import com.ibeseech.app.core.designsystem.components.FoundationPasswordField
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.FoundationTextField
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.feature.entry.legal.PolicyId
import com.ibeseech.app.labelResource
import java.util.Locale

@Composable
internal fun EntryPanel(
    modifier: Modifier = Modifier,
    reading: Boolean = false,
    header: @Composable () -> Unit = {},
    content: @Composable ColumnScope.() -> Unit,
) {
    MaterialTheme(typography = entryTypography) {
        val colors = MaterialTheme.colorScheme
        BoxWithConstraints(
            modifier.fillMaxSize().background(colors.surface).entryBackdrop(colors.primary),
            contentAlignment = Alignment.TopCenter,
        ) {
            val sidePadding = if (maxWidth < 360.dp) 16.dp else 28.dp
            val topPadding = if (maxHeight < 600.dp) DesignTokens.compact else DesignTokens.inset
            Column(Modifier.widthIn(max = if (reading) DesignTokens.readableWidth else 436.dp).fillMaxWidth()) {
                header()
                Column(
                    Modifier
                        .fillMaxWidth()
                        .weight(1f)
                        .verticalScroll(rememberScrollState())
                        .then(if (reading) Modifier.background(colors.surface) else Modifier)
                        .padding(start = sidePadding, end = sidePadding, top = topPadding, bottom = DesignTokens.inset),
                    verticalArrangement = Arrangement.spacedBy(DesignTokens.gap),
                    content = content,
                )
            }
        }
    }
}

@Composable
internal fun WelcomeScreen(
    documentsAvailable: Boolean,
    saving: Boolean,
    onPolicy: (PolicyId) -> Unit,
    onContinue: () -> Unit,
) {
    var terms by rememberSaveable { mutableStateOf(false) }
    var privacy by rememberSaveable { mutableStateOf(false) }
    EntryPanel(Modifier.testTag("entry-welcome"), header = { EntryToolbar() }) {
        EntryHeading(R.string.entry_welcome_title, R.string.entry_welcome_description)
        Text(
            stringResource(R.string.entry_age),
            modifier = Modifier.align(Alignment.CenterHorizontally),
            color = MaterialTheme.colorScheme.primary,
            style = MaterialTheme.typography.labelLarge,
            textAlign = TextAlign.Center,
        )
        PolicyLinks(onPolicy)
        Surface(color = MaterialTheme.colorScheme.surface, shape = MaterialTheme.shapes.medium) {
            Column {
                Agreement(stringResource(R.string.entry_agree_terms), terms, { terms = it }, "entry-agree-terms")
                Agreement(stringResource(R.string.entry_acknowledge_privacy), privacy, { privacy = it }, "entry-acknowledge-privacy")
            }
        }
        if (!documentsAvailable) {
            Text(stringResource(R.string.entry_documents_unavailable), color = MaterialTheme.colorScheme.error)
        }
        PrimaryButton(
            stringResource(R.string.entry_continue),
            onContinue,
            modifier = Modifier.fillMaxWidth().testTag("entry-continue"),
            enabled = terms && privacy && documentsAvailable,
            loading = saving,
        )
    }
}

@Composable
internal fun LoginPreview(
    documentsAvailable: Boolean,
    onPolicy: (PolicyId) -> Unit,
    onOpenPreview: () -> Unit,
) {
    EntryPanel(Modifier.testTag("entry-login"), header = { EntryToolbar() }) {
        EntryHeading(R.string.entry_login_title, R.string.entry_login_preview_notice)
        Column(
            Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface, MaterialTheme.shapes.medium),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            FoundationTextField("", {}, stringResource(R.string.entry_email), enabled = false)
            FoundationPasswordField("", {}, stringResource(R.string.entry_password), enabled = false)
            PrimaryButton(
                stringResource(R.string.entry_sign_in),
                {},
                modifier = Modifier.fillMaxWidth().testTag("entry-sign-in"),
                enabled = false,
            )
        }
        Text(
            stringResource(R.string.entry_login_policy_notice),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            style = MaterialTheme.typography.bodyMedium,
        )
        PolicyLinks(onPolicy)
        FoundationTextButton(
            stringResource(R.string.entry_open_preview),
            onOpenPreview,
            modifier = Modifier.align(Alignment.CenterHorizontally).testTag("entry-open-preview"),
            enabled = documentsAvailable,
        )
    }
}

@Composable
private fun EntryHeading(
    title: Int,
    description: Int,
) {
    Column(
        Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        Text(
            stringResource(title),
            modifier = Modifier.semantics { heading() },
            textAlign = TextAlign.Center,
            style = MaterialTheme.typography.headlineLarge,
        )
        Text(
            stringResource(description),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            style = MaterialTheme.typography.bodyMedium,
        )
    }
}

@Composable
private fun PolicyLinks(onPolicy: (PolicyId) -> Unit) {
    Surface(
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(DesignTokens.borderWidth, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(Modifier.fillMaxWidth().padding(horizontal = DesignTokens.compact)) {
            PolicyId.entries.forEachIndexed { index, id ->
                if (index > 0) FoundationDivider()
                FoundationTextButton(
                    stringResource(id.label),
                    { onPolicy(id) },
                    modifier = Modifier.testTag("entry-policy-" + id.identifier),
                )
            }
        }
    }
}

@Composable
private fun Agreement(
    label: String,
    checked: Boolean,
    onChange: (Boolean) -> Unit,
    tag: String,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = DesignTokens.touchTarget)
            .testTag(tag)
            .toggleable(checked, role = Role.Checkbox, onValueChange = onChange)
            .padding(horizontal = DesignTokens.compact),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        Checkbox(checked, onCheckedChange = null)
        Text(label, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun EntryToolbar() {
    var showAppearance by rememberSaveable { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth().padding(horizontal = DesignTokens.gap, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            stringResource(R.string.app_name),
            Modifier.weight(1f),
            color = MaterialTheme.colorScheme.primary,
            style = MaterialTheme.typography.titleMedium,
        )
        EntryLanguage()
        FoundationIconButton(
            painterResource(R.drawable.entry_appearance),
            stringResource(R.string.appearance_title),
            { showAppearance = true },
        )
    }
    if (showAppearance) {
        Dialog(onDismissRequest = { showAppearance = false }) {
            Surface(shape = MaterialTheme.shapes.large) {
                Column(Modifier.padding(DesignTokens.gap)) {
                    AppearancePicker()
                    FoundationTextButton(stringResource(R.string.foundation_close), { showAppearance = false })
                }
            }
        }
    }
}

@Composable
private fun EntryLanguage() {
    var expanded by rememberSaveable { mutableStateOf(false) }
    val controls = LocalLanguageControls.current
    val language = controls?.language ?: AppLanguage.SYSTEM
    val code = language.resolve(listOf(LocalConfiguration.current.locales[0] ?: Locale.ENGLISH)).language
    val description = stringResource(R.string.language_title)
    Box {
        Surface(
            color = MaterialTheme.colorScheme.surface,
            shape = MaterialTheme.shapes.small,
            border = BorderStroke(DesignTokens.borderWidth, MaterialTheme.colorScheme.outlineVariant),
        ) {
            FoundationTextButton(
                code.uppercase(Locale.ROOT) + " ▾",
                { expanded = true },
                modifier = Modifier.testTag("entry-language").semantics { contentDescription = description },
            )
        }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            AppLanguage.entries.forEach { option ->
                val active = language == option
                DropdownMenuItem(
                    text = { Text(stringResource(option.labelResource())) },
                    modifier =
                        Modifier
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

@Preview(name = "Light login", widthDp = 390, heightDp = 740)
@Preview(name = "Compact dark login", widthDp = 320, heightDp = 560, uiMode = android.content.res.Configuration.UI_MODE_NIGHT_YES)
@Composable
private fun LoginAppearancePreview() {
    IbeseechTheme { LoginPreview(documentsAvailable = true, onPolicy = {}, onOpenPreview = {}) }
}
