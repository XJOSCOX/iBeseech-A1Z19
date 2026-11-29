package com.ibeseech.app.feature.entry

import android.util.Patterns
import androidx.activity.compose.BackHandler
import androidx.annotation.DrawableRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationDivider
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.FoundationTextField
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import com.ibeseech.app.feature.entry.legal.PolicyId

@Composable
internal fun EntryPanel(
    modifier: Modifier = Modifier,
    reading: Boolean = false,
    loginLayout: Boolean = false,
    header: @Composable () -> Unit = {},
    footer: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.(compact: Boolean) -> Unit,
) {
    MaterialTheme(typography = entryTypography, shapes = entryShapes) {
        val colors = MaterialTheme.colorScheme
        Column(
            modifier
                .fillMaxSize()
                .background(colors.surface)
                .entryBackdrop(colors.primary)
                .imePadding(),
        ) {
            Box(Modifier.fillMaxWidth()) { header() }
            BoxWithConstraints(
                Modifier.fillMaxWidth().weight(1f),
                contentAlignment = Alignment.TopCenter,
            ) {
                val compact = maxWidth < 360.dp || maxHeight < 500.dp || LocalDensity.current.fontScale >= 1.3f
                val sidePadding =
                    if (compact) {
                        (maxWidth * 0.045f).coerceIn(12.dp, 20.dp)
                    } else {
                        (maxWidth * 0.065f).coerceIn(20.dp, 36.dp)
                    }
                val minGap = if (compact) 12.dp else DesignTokens.gap
                val contentWidth = if (reading) DesignTokens.readableWidth else 540.dp
                val top = if (reading || compact) DesignTokens.compact else minGap
                val spacing =
                    if (loginLayout && !compact) {
                        LoginContentSpacing(
                            minimumGap = minGap,
                            topSpace = (maxHeight * 0.10f).coerceAtMost(80.dp),
                            formSpace = (maxHeight * 0.055f).coerceAtMost(44.dp),
                        )
                    } else {
                        Arrangement.spacedBy(minGap)
                    }
                Column(Modifier.widthIn(max = contentWidth).fillMaxSize()) {
                    BoxWithConstraints(Modifier.fillMaxWidth().weight(1f)) {
                        Column(
                            Modifier
                                .fillMaxWidth()
                                .verticalScroll(rememberScrollState())
                                .heightIn(min = maxHeight)
                                .then(if (reading) Modifier.background(colors.surface) else Modifier)
                                .padding(start = sidePadding, end = sidePadding, top = top, bottom = DesignTokens.inset),
                            verticalArrangement = spacing,
                        ) {
                            content(compact)
                        }
                    }
                    if (footer != null) {
                        Box(Modifier.fillMaxWidth().padding(horizontal = sidePadding).padding(bottom = DesignTokens.inset)) {
                            footer()
                        }
                    }
                }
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
    EntryPanel(Modifier.testTag("entry-welcome"), header = { EntryToolbar() }) { compact ->
        EntryHeading(
            R.string.entry_welcome_title,
            R.string.entry_welcome_description,
            if (compact) MaterialTheme.typography.headlineMedium else MaterialTheme.typography.headlineLarge,
        )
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
            shape = entryControlShape,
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
    var step by remember { mutableStateOf(LoginStep.Method) }
    var email by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var showHelp by rememberSaveable { mutableStateOf(false) }
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val goBack: () -> Unit = {
        focus.clearFocus()
        keyboard?.hide()
        code = ""
        if (step == LoginStep.Email) email = ""
        step = if (step == LoginStep.Code) LoginStep.Email else LoginStep.Method
    }
    BackHandler(enabled = step != LoginStep.Method, onBack = goBack)

    when (step) {
        LoginStep.Method -> {
            EntryPanel(
                Modifier.testTag("entry-login"),
                loginLayout = true,
                header = { EntryToolbar(onOpenPreview = onOpenPreview.takeIf { documentsAvailable }) },
            ) { compact ->
                EntryHeading(R.string.entry_login_title, R.string.entry_login_intro, loginHeadingStyle(compact))
                Column(
                    Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface, entryControlShape),
                    verticalArrangement = Arrangement.spacedBy(if (compact) DesignTokens.compact else 12.dp),
                ) {
                    LoginAction(R.string.entry_login_email, "entry-login-email", R.drawable.entry_email) { step = LoginStep.Email }
                    LoginAction(R.string.entry_login_facebook, "entry-login-facebook", R.drawable.entry_facebook, brandIcon = true)
                    LoginAction(R.string.entry_login_google, "entry-login-google", R.drawable.entry_google, brandIcon = true)
                    LoginAction(R.string.entry_login_phone, "entry-login-phone", R.drawable.entry_phone)
                }
                LoginPolicyNotice(onPolicy)
                FoundationTextButton(
                    stringResource(R.string.entry_login_help),
                    { showHelp = true },
                    modifier = Modifier.align(Alignment.CenterHorizontally).testTag("entry-login-help"),
                )
            }
        }

        LoginStep.Email -> {
            EntryPanel(
                Modifier.testTag("entry-email-page"),
                header = { LoginStepHeader(goBack) },
                footer = {
                    LoginAction(
                        R.string.entry_login_next,
                        "entry-login-next",
                        onClick =
                            if (Patterns.EMAIL_ADDRESS.matcher(email.trim()).matches()) {
                                {
                                    focus.clearFocus()
                                    keyboard?.hide()
                                    step = LoginStep.Code
                                }
                            } else {
                                null
                            },
                    )
                },
            ) {
                EntryHeading(
                    R.string.entry_email_page_title,
                    R.string.entry_email_page_intro,
                    MaterialTheme.typography.headlineMedium,
                )
                FoundationTextField(
                    email,
                    { email = it },
                    stringResource(R.string.entry_email),
                    shape = entryControlShape,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                )
            }
        }

        LoginStep.Code -> {
            EntryPanel(Modifier.testTag("entry-code-page"), header = { LoginStepHeader(goBack) }) {
                EntryHeading(
                    R.string.entry_login_code,
                    R.string.entry_code_preview_notice,
                    MaterialTheme.typography.headlineMedium,
                )
                FoundationTextField(
                    code,
                    { code = it.filter { digit -> digit in '0'..'9' }.take(6) },
                    stringResource(R.string.entry_login_code),
                    shape = entryControlShape,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                )
            }
        }
    }
    if (showHelp) {
        AlertDialog(
            onDismissRequest = { showHelp = false },
            title = { Text(stringResource(R.string.entry_login_help)) },
            text = { Text(stringResource(R.string.entry_login_help_message)) },
            confirmButton = {
                FoundationTextButton(stringResource(R.string.foundation_close), { showHelp = false })
            },
        )
    }
}

private enum class LoginStep {
    Method,
    Email,
    Code,
}

@Composable
private fun LoginStepHeader(onBack: () -> Unit) {
    Box(Modifier.padding(horizontal = DesignTokens.compact).padding(top = DesignTokens.compact)) {
        OutlinedButton(
            onClick = onBack,
            modifier = Modifier.heightIn(min = DesignTokens.touchTarget).testTag("entry-login-back"),
            shape = entryControlShape,
            contentPadding = PaddingValues(horizontal = 12.dp, vertical = DesignTokens.compact),
        ) {
            Icon(
                painterResource(R.drawable.entry_chevron_end),
                contentDescription = null,
                modifier = Modifier.size(18.dp).scale(scaleX = -1f, scaleY = 1f),
            )
            Text(stringResource(R.string.entry_back), Modifier.padding(start = DesignTokens.compact))
        }
    }
}

@Composable
private fun LoginAction(
    label: Int,
    tag: String,
    @DrawableRes icon: Int? = null,
    brandIcon: Boolean = false,
    onClick: (() -> Unit)? = null,
) {
    PrimaryButton(
        stringResource(label),
        onClick = onClick ?: {},
        modifier = Modifier.fillMaxWidth().testTag(tag),
        enabled = onClick != null,
        shape = entryControlShape,
        leadingIcon =
            icon?.let { resource ->
                {
                    Icon(
                        painterResource(resource),
                        contentDescription = null,
                        modifier = Modifier.size(20.dp),
                        tint = if (brandIcon) Color.Unspecified else LocalContentColor.current,
                    )
                }
            },
    )
}

@Composable
private fun EntryHeading(
    title: Int,
    description: Int,
    titleStyle: TextStyle,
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
            style = titleStyle,
        )
        Text(
            stringResource(description),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            style = MaterialTheme.typography.bodyMedium.copy(lineBreak = LineBreak.Heading),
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
        Column(Modifier.fillMaxWidth()) {
            PolicyId.entries.forEachIndexed { index, id ->
                if (index > 0) FoundationDivider()
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = DesignTokens.touchTarget)
                        .testTag("entry-policy-" + id.identifier)
                        .clickable(role = Role.Button) { onPolicy(id) }
                        .padding(horizontal = DesignTokens.gap, vertical = DesignTokens.compact),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                ) {
                    Text(
                        stringResource(id.label),
                        modifier = Modifier.weight(1f),
                        color = MaterialTheme.colorScheme.primary,
                        style = MaterialTheme.typography.labelLarge,
                    )
                    Icon(
                        painterResource(R.drawable.entry_chevron_end),
                        contentDescription = null,
                        modifier = Modifier.size(18.dp),
                        tint = MaterialTheme.colorScheme.primary,
                    )
                }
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

@Preview(name = "Light login", widthDp = 390, heightDp = 740)
@Preview(
    name = "Compact dark login",
    widthDp = 320,
    heightDp = 460,
    fontScale = 1.6f,
    uiMode = android.content.res.Configuration.UI_MODE_NIGHT_YES,
)
@Preview(name = "Wide login", widthDp = 768, heightDp = 850)
@Composable
private fun LoginAppearancePreview() {
    IbeseechTheme { LoginPreview(documentsAvailable = true, onPolicy = {}, onOpenPreview = {}) }
}
