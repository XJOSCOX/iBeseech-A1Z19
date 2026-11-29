package com.ibeseech.app

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.navigation.PreviewNavigation

@Composable
internal fun FoundationContent(
    modifier: Modifier,
    configuration: AppConfiguration,
) {
    PreviewNavigation(modifier, configuration)
}
