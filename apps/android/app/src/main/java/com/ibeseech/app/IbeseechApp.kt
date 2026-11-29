package com.ibeseech.app

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.ui.theme.IBeseechTheme

@Composable
internal fun IbeseechApp(configuration: AppConfiguration = AppConfiguration.current) {
    IBeseechTheme {
        Scaffold { padding ->
            Box(
                modifier = Modifier.fillMaxSize().padding(padding),
                contentAlignment = Alignment.Center,
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(stringResource(R.string.app_name))
                    Text(stringResource(R.string.app_build_version, configuration.versionName, configuration.versionCode))
                }
            }
        }
    }
}
