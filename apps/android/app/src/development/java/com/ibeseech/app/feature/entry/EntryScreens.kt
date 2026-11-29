package com.ibeseech.app.feature.entry

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import com.ibeseech.app.LanguagePicker
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationDivider
import com.ibeseech.app.core.designsystem.components.FoundationPasswordField
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.FoundationTextField
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import com.ibeseech.app.feature.entry.legal.PolicyId

@Composable
internal fun EntryPanel(
    modifier: Modifier = Modifier,
    header: @Composable () -> Unit = {},
    content: @Composable ColumnScope.() -> Unit,
) {
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
        Column(Modifier.widthIn(max = DesignTokens.readableWidth).fillMaxWidth()) {
            header()
            Column(
                Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .verticalScroll(rememberScrollState())
                    .padding(DesignTokens.inset),
                verticalArrangement = Arrangement.spacedBy(DesignTokens.gap),
                content = content,
            )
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
    EntryPanel(Modifier.testTag("entry-welcome"), header = { EntryLanguage() }) {
        EntryHeading(R.string.entry_welcome_title)
        Text(stringResource(R.string.entry_welcome_description))
        Text(stringResource(R.string.entry_age), style = MaterialTheme.typography.labelLarge)
        FoundationDivider()
        PolicyLinks(onPolicy)
        Agreement(stringResource(R.string.entry_agree_terms), terms, { terms = it }, "entry-agree-terms")
        Agreement(stringResource(R.string.entry_acknowledge_privacy), privacy, { privacy = it }, "entry-acknowledge-privacy")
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
    EntryPanel(Modifier.testTag("entry-login"), header = { EntryLanguage() }) {
        EntryHeading(R.string.entry_login_title)
        Text(stringResource(R.string.entry_login_preview_notice))
        FoundationTextField("", {}, stringResource(R.string.entry_email), enabled = false)
        FoundationPasswordField("", {}, stringResource(R.string.entry_password), enabled = false)
        PrimaryButton(
            stringResource(R.string.entry_sign_in),
            {},
            modifier = Modifier.fillMaxWidth().testTag("entry-sign-in"),
            enabled = false,
        )
        Text(stringResource(R.string.entry_login_policy_notice), color = MaterialTheme.colorScheme.onSurfaceVariant)
        PolicyLinks(onPolicy)
        FoundationDivider()
        FoundationTextButton(
            stringResource(R.string.entry_open_preview),
            onOpenPreview,
            modifier = Modifier.testTag("entry-open-preview"),
            enabled = documentsAvailable,
        )
    }
}

@Composable
private fun EntryHeading(title: Int) {
    Text(stringResource(R.string.app_name), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.titleLarge)
    Text(
        stringResource(title),
        modifier = Modifier.semantics { heading() },
        style = MaterialTheme.typography.headlineLarge,
    )
}

@Composable
private fun PolicyLinks(onPolicy: (PolicyId) -> Unit) {
    Column {
        PolicyId.entries.forEach { id ->
            FoundationTextButton(
                stringResource(id.label),
                { onPolicy(id) },
                modifier = Modifier.testTag("entry-policy-" + id.identifier),
            )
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
            .toggleable(checked, role = Role.Checkbox, onValueChange = onChange),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        Checkbox(checked, onCheckedChange = null)
        Text(label)
    }
}

@Composable
private fun EntryLanguage() {
    var open by rememberSaveable { mutableStateOf(false) }
    Box(Modifier.fillMaxWidth().padding(horizontal = DesignTokens.gap), Alignment.CenterEnd) {
        FoundationTextButton(stringResource(R.string.language_title), { open = true }, modifier = Modifier.testTag("entry-language"))
    }
    if (open) {
        Dialog(onDismissRequest = { open = false }) {
            Surface(shape = MaterialTheme.shapes.large) {
                Column(Modifier.padding(DesignTokens.gap)) {
                    Box(Modifier.weight(1f, fill = false).heightIn(max = 400.dp).verticalScroll(rememberScrollState())) { LanguagePicker() }
                    FoundationTextButton(stringResource(R.string.foundation_close), { open = false })
                }
            }
        }
    }
}
