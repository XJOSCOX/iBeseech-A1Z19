package com.ibeseech.app

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.core.designsystem.tokens.DesignTokens

@Composable
internal fun FoundationContent(
    modifier: Modifier,
    configuration: AppConfiguration,
) {
    Column(
        modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(DesignTokens.inset),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(stringResource(R.string.app_name), style = MaterialTheme.typography.headlineMedium)
        Text(stringResource(R.string.app_build_version, configuration.versionName, configuration.versionCode))
    }
}
