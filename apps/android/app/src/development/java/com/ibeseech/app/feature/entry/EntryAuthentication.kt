package com.ibeseech.app.feature.entry

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationPasswordField
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.FoundationTextField
import com.ibeseech.app.core.designsystem.components.LoadingIndicator
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import com.ibeseech.app.feature.entry.legal.PolicyId
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private enum class LoginStep { Methods, Email, Choices, Password, Create, Verified }

@Composable
internal fun LoginPreview(
    documentsAvailable: Boolean,
    onPolicy: (PolicyId) -> Unit,
    onOpenPreview: () -> Unit,
    api: EntryAuthApi?,
    sessions: EntrySessions? = null,
) {
    var step by remember { mutableStateOf(LoginStep.Methods) }
    var availability by remember { mutableStateOf<Availability?>(null) }
    var availabilityFailure by remember { mutableStateOf<AuthFailure?>(null) }
    var restoring by remember { mutableStateOf(sessions != null) }
    var restoreAttempt by remember { mutableStateOf(0) }
    var restoreFailure by remember { mutableStateOf<Int?>(null) }
    var reload by remember { mutableStateOf(0) }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirmation by remember { mutableStateOf("") }
    var registration by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<Int?>(null) }
    var logoutError by remember { mutableStateOf(false) }
    var showHelp by rememberSaveable { mutableStateOf(false) }
    var confirmAll by remember { mutableStateOf(false) }
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val scope = rememberCoroutineScope()

    LaunchedEffect(sessions, restoreAttempt) {
        if (sessions != null) restoring = true
        restoreFailure = null
        try {
            if (sessions?.restore() != null) step = LoginStep.Verified
        } catch (failure: AuthException) {
            restoreFailure = failure.reason.message()
        } finally {
            restoring = false
        }
    }
    LaunchedEffect(reload) {
        availability = null
        availabilityFailure = null
        try {
            availability = withContext(Dispatchers.IO) { api?.availability() ?: throw AuthException(AuthFailure.Unavailable) }
        } catch (failure: AuthException) {
            availabilityFailure = failure.reason
        }
    }

    fun clearInput() {
        password = ""
        confirmation = ""
        focus.clearFocus()
        keyboard?.hide()
    }

    fun back() {
        if (busy) return
        clearInput()
        error = null
        step =
            when (step) {
                LoginStep.Email -> {
                    LoginStep.Methods.also {
                        email = ""
                        reload++
                    }
                }

                LoginStep.Choices -> {
                    LoginStep.Email
                }

                LoginStep.Password, LoginStep.Create -> {
                    if (registration) LoginStep.Choices else LoginStep.Email
                }

                else -> {
                    step
                }
            }
    }

    fun submit(operation: suspend () -> Unit) {
        if (busy) return
        error = null
        busy = true
        focus.clearFocus()
        keyboard?.hide()
        scope.launch {
            try {
                operation()
            } catch (failure: AuthException) {
                error = failure.reason.message()
            } finally {
                busy = false
            }
        }
    }

    fun signOut(all: Boolean) {
        submit {
            val confirmed = sessions?.signOut(all) == true
            logoutError = !confirmed
            clearInput()
            email = ""
            step = LoginStep.Methods
            reload++
        }
    }

    BackHandler(step != LoginStep.Methods && step != LoginStep.Verified, onBack = ::back)
    if (restoring) {
        EntryPanel(Modifier.testTag("entry-restoring")) { LoadingIndicator() }
        return
    }
    when (step) {
        LoginStep.Methods -> {
            EntryPanel(
                Modifier.testTag("entry-login"),
                loginLayout = true,
                header = { EntryToolbar(onOpenPreview = onOpenPreview.takeIf { documentsAvailable }) },
                footer = { EntryVersionFooter() },
            ) { compact ->
                EntryHeading(R.string.entry_login_title, R.string.entry_login_intro, loginHeadingStyle(compact)) {
                    EntryLogo(compact, Modifier.testTag("entry-login-logo"))
                }
                when {
                    availability?.email == true -> {
                        Column(
                            Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface, entryControlShape),
                            verticalArrangement = Arrangement.spacedBy(if (compact) DesignTokens.compact else 12.dp),
                        ) {
                            LoginAction(R.string.entry_login_email, "entry-login-email", R.drawable.entry_email) {
                                error = null
                                step = LoginStep.Email
                            }
                        }
                    }

                    availability != null -> {
                        AuthMessage(R.string.auth_no_methods)
                    }

                    availabilityFailure != null -> {
                        AuthMessage(availabilityFailure?.message() ?: R.string.auth_unavailable)
                        FoundationTextButton(stringResource(R.string.auth_retry), { reload++ })
                    }

                    else -> {
                        LoadingIndicator()
                    }
                }
                if (logoutError) AuthMessage(R.string.auth_signout_uncertain)
                restoreFailure?.let {
                    AuthMessage(it)
                    FoundationTextButton(stringResource(R.string.auth_retry), { restoreAttempt++ })
                }
                error?.let { AuthMessage(it) }
                LoginPolicyNotice(onPolicy)
                FoundationTextButton(
                    stringResource(R.string.entry_login_help),
                    { showHelp = true },
                    modifier = Modifier.align(Alignment.CenterHorizontally).testTag("entry-login-help"),
                )
            }
        }

        LoginStep.Email -> {
            AuthPage("entry-email-page", ::back, busy, R.string.entry_login_next, validEntryEmail(email), {
                submit {
                    val result = withContext(Dispatchers.IO) { requireNotNull(api).email(email.trim()) }
                    registration = result.registrationAvailable
                    step = if (registration) LoginStep.Choices else LoginStep.Password
                }
            }) {
                EntryHeading(R.string.entry_email_page_title, R.string.auth_email_intro, MaterialTheme.typography.headlineMedium)
                FoundationTextField(
                    email,
                    { email = it },
                    stringResource(R.string.entry_email),
                    enabled = !busy,
                    shape = entryControlShape,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                    autofill = ContentType.EmailAddress,
                )
                error?.let { AuthMessage(it) }
            }
        }

        LoginStep.Choices -> {
            EntryPanel(Modifier.testTag("entry-auth-choices"), header = { EntryBackToolbar(::back, "entry-login-back") }) {
                EntryHeading(R.string.auth_continue, R.string.auth_choose, MaterialTheme.typography.headlineMedium)
                LoginAction(R.string.auth_sign_in, "entry-sign-in") { step = LoginStep.Password }
                LoginAction(R.string.auth_create, "entry-create") { step = LoginStep.Create }
            }
        }

        LoginStep.Password -> {
            AuthPage(
                "entry-password-page",
                ::back,
                busy,
                R.string.auth_sign_in,
                password.isNotEmpty() &&
                    password.toByteArray().size <= 4096 && sessions != null,
                {
                    submit {
                        try {
                            requireNotNull(sessions).signIn(email.trim(), password)
                            step = LoginStep.Verified
                        } finally {
                            clearInput()
                        }
                    }
                },
            ) {
                Text(stringResource(R.string.auth_password_title), style = MaterialTheme.typography.headlineMedium)
                Text(email)
                FoundationPasswordField(
                    password,
                    { password = it },
                    stringResource(R.string.auth_password),
                    enabled = !busy,
                    shape = entryControlShape,
                )
                error?.let { AuthMessage(it) }
            }
        }

        LoginStep.Create -> {
            val unmet = unmetPasswordRequirements(password, confirmation)
            AuthPage("entry-create-page", ::back, false, R.string.entry_continue, unmet.isEmpty(), {
                error = R.string.auth_legal_required
                clearInput()
            }) {
                Text(stringResource(R.string.auth_create_title), style = MaterialTheme.typography.headlineMedium)
                AuthMessage(R.string.auth_legal_required)
                FoundationPasswordField(
                    password,
                    { password = it },
                    stringResource(R.string.auth_password),
                    shape = entryControlShape,
                    autofill = ContentType.NewPassword,
                )
                FoundationPasswordField(
                    confirmation,
                    { confirmation = it },
                    stringResource(R.string.auth_confirm_password),
                    shape = entryControlShape,
                    autofill = ContentType.NewPassword,
                )
                val labels =
                    listOf(
                        R.string.auth_rule_length,
                        R.string.auth_rule_bytes,
                        R.string.auth_rule_upper,
                        R.string.auth_rule_lower,
                        R.string.auth_rule_number,
                        R.string.auth_rule_symbol,
                        R.string.auth_rule_match,
                    )
                PasswordRequirement.entries.zip(labels).forEach { (rule, label) ->
                    Text(stringResource(if (rule in unmet) R.string.auth_rule_pending else R.string.auth_rule_met, stringResource(label)))
                }
            }
        }

        LoginStep.Verified -> {
            EntryPanel(Modifier.testTag("entry-verified-session")) {
                Text(stringResource(R.string.auth_verified), style = MaterialTheme.typography.headlineMedium)
                AuthMessage(R.string.auth_member_limited)
                FoundationTextButton(stringResource(R.string.auth_sign_out), { signOut(false) }, enabled = !busy)
                FoundationTextButton(stringResource(R.string.auth_sign_out_all), { confirmAll = true }, enabled = !busy)
                error?.let { AuthMessage(it) }
            }
        }
    }
    if (showHelp || confirmAll) {
        AlertDialog(
            onDismissRequest = {
                showHelp = false
                confirmAll = false
            },
            title = { Text(stringResource(if (confirmAll) R.string.auth_sign_out_all else R.string.entry_login_help)) },
            text = { Text(stringResource(if (confirmAll) R.string.auth_sign_out_confirm else R.string.entry_login_help_message)) },
            confirmButton = {
                val label = if (confirmAll) R.string.auth_sign_out else R.string.foundation_close
                FoundationTextButton(stringResource(label), {
                    if (confirmAll) signOut(true)
                    showHelp = false
                    confirmAll = false
                })
            },
            dismissButton = {
                if (confirmAll) FoundationTextButton(stringResource(R.string.foundation_close), { confirmAll = false })
            },
        )
    }
}

@Composable
private fun AuthPage(
    tag: String,
    back: () -> Unit,
    busy: Boolean,
    action: Int,
    enabled: Boolean,
    submit: () -> Unit,
    content: @Composable () -> Unit,
) {
    EntryPanel(
        Modifier.testTag(tag),
        header = { EntryBackToolbar(back, "entry-login-back") },
        footer = {
            PrimaryButton(
                stringResource(action),
                submit,
                Modifier.fillMaxWidth().testTag("entry-login-next"),
                enabled = enabled,
                loading = busy,
                shape = entryControlShape,
            )
        },
    ) { content() }
}

@Composable
private fun AuthMessage(label: Int) {
    Text(stringResource(label), Modifier.semantics { liveRegion = LiveRegionMode.Polite })
}

private fun AuthFailure.message(): Int =
    when (this) {
        AuthFailure.Timeout -> R.string.auth_timeout
        AuthFailure.Network -> R.string.auth_network
        AuthFailure.Invalid -> R.string.auth_invalid
        AuthFailure.Denied -> R.string.auth_denied
        AuthFailure.RateLimited -> R.string.auth_rate_limited
        else -> R.string.auth_unavailable
    }
