package com.ibeseech.app

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.padding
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
        Scaffold { padding ->
            Column(Modifier.padding(padding).consumeWindowInsets(padding)) {
                if (saveFailed) Text(stringResource(R.string.preference_save_error), color = MaterialTheme.colorScheme.error)
                FoundationContent(Modifier.weight(1f), configuration)
            }
        }
    }
}
