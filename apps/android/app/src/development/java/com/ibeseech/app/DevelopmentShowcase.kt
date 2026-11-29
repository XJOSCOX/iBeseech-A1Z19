package com.ibeseech.app

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.core.designsystem.components.EmptyState
import com.ibeseech.app.core.designsystem.components.ErrorState
import com.ibeseech.app.core.designsystem.components.FoundationCard
import com.ibeseech.app.core.designsystem.components.FoundationDialog
import com.ibeseech.app.core.designsystem.components.FoundationDivider
import com.ibeseech.app.core.designsystem.components.FoundationPasswordField
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.FoundationTextField
import com.ibeseech.app.core.designsystem.components.LoadingIndicator
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.components.SecondaryButton
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.designsystem.theme.LocalFeedbackColors
import com.ibeseech.app.core.designsystem.tokens.DesignTokens

@Composable
internal fun DevelopmentShowcase(
    modifier: Modifier,
    configuration: AppConfiguration,
    resetWelcome: (() -> Unit)? = null,
) {
    var input by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var dialog by remember { mutableStateOf(false) }
    Box(modifier.fillMaxSize().imePadding(), contentAlignment = Alignment.TopCenter) {
        Column(
            Modifier
                .widthIn(max = DesignTokens.readableWidth)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(DesignTokens.inset),
            verticalArrangement = Arrangement.spacedBy(DesignTokens.gap),
        ) {
            Text(stringResource(R.string.app_name))
            Text(stringResource(R.string.showcase_title), style = MaterialTheme.typography.headlineMedium)
            Text(stringResource(R.string.showcase_detail), color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(stringResource(R.string.app_build_version, configuration.versionName, configuration.versionCode))
            FoundationDivider()
            if (resetWelcome != null) {
                FoundationTextButton(stringResource(R.string.entry_reset), resetWelcome, modifier = Modifier.testTag("entry-reset"))
            }
            AppearancePicker()
            LanguagePicker()
            if (!LocalInspectionMode.current) ConnectivityShowcase(configuration)
            FoundationCard {
                Text(stringResource(R.string.showcase_feedback), style = MaterialTheme.typography.titleMedium)
                val colors = LocalFeedbackColors.current
                Text(stringResource(R.string.showcase_success), color = colors.success)
                Text(stringResource(R.string.showcase_warning), color = colors.warning)
                Text(stringResource(R.string.showcase_info), color = colors.info)
            }
            PrimaryButton(stringResource(R.string.showcase_dialog_action), { dialog = true })
            SecondaryButton(stringResource(R.string.showcase_disabled), {}, enabled = false)
            FoundationTextButton(stringResource(R.string.showcase_clear), {
                input = ""
                password = ""
            })
            FoundationTextField(input, { input = it }, stringResource(R.string.showcase_input))
            FoundationPasswordField(password, { password = it }, stringResource(R.string.showcase_password))
            FoundationTextField("", {}, stringResource(R.string.showcase_error_field), error = stringResource(R.string.showcase_error_help))
            LoadingIndicator()
            EmptyState(stringResource(R.string.showcase_empty), stringResource(R.string.showcase_empty_detail))
            ErrorState(stringResource(R.string.showcase_error), stringResource(R.string.showcase_error_detail))
        }
    }
    if (dialog) {
        FoundationDialog(stringResource(R.string.showcase_dialog_title), stringResource(R.string.showcase_dialog_detail)) {
            dialog = false
        }
    }
}

@Preview(name = "Default", showBackground = true, widthDp = 360)
@Preview(
    name = "Dark Haitian Creole with larger text",
    showBackground = true,
    widthDp = 320,
    locale = "ht",
    fontScale = 1.4f,
    uiMode = android.content.res.Configuration.UI_MODE_NIGHT_YES,
)
@Composable
private fun ShowcasePreview() {
    IbeseechTheme { DevelopmentShowcase(Modifier, AppConfiguration.current) }
}
