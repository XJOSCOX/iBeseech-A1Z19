package com.ibeseech.app

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme

@Composable
internal fun IbeseechApp(
    configuration: AppConfiguration = AppConfiguration.current,
    dark: Boolean,
    saveFailed: Boolean,
) {
    IbeseechTheme(dark = dark) {
        val safe = WindowInsets.safeDrawing
        val errorInsets = if (saveFailed) safe.only(WindowInsetsSides.Top) else WindowInsets(0, 0, 0, 0)
        Scaffold(contentWindowInsets = safe.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom)) { padding ->
            Column(Modifier.padding(padding).consumeWindowInsets(padding).windowInsetsPadding(errorInsets)) {
                if (saveFailed) Text(stringResource(R.string.preference_save_error), color = MaterialTheme.colorScheme.error)
                FoundationContent(Modifier.weight(1f), configuration)
            }
        }
    }
}
