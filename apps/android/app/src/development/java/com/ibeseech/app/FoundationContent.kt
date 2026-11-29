package com.ibeseech.app

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.feature.entry.EntryNavigation

@Composable
internal fun FoundationContent(
    modifier: Modifier,
    configuration: AppConfiguration,
) {
    EntryNavigation(modifier, configuration)
}
