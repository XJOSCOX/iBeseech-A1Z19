package com.ibeseech.app

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme

@Composable
internal fun IbeseechApp(configuration: AppConfiguration = AppConfiguration.current) {
    IbeseechTheme {
        Scaffold { padding ->
            FoundationContent(Modifier.padding(padding), configuration)
        }
    }
}
