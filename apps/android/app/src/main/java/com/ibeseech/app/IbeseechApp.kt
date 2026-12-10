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
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme

internal val LocalMemberSystemNavigation = staticCompositionLocalOf<(Boolean) -> Unit> { {} }

@Composable
internal fun IbeseechApp(
    configuration: AppConfiguration = AppConfiguration.current,
    dark: Boolean,
    saveFailed: Boolean,
    onSystemBars: (memberEdgeToEdge: Boolean) -> Unit = {},
) {
    var memberEdgeToEdge by remember { mutableStateOf(false) }
    val setMemberEdgeToEdge = remember { { enabled: Boolean -> memberEdgeToEdge = enabled } }
    SideEffect { onSystemBars(memberEdgeToEdge) }
    IbeseechTheme(dark = dark) {
        val safe = WindowInsets.safeDrawing
        val errorInsets = if (saveFailed) safe.only(WindowInsetsSides.Top) else WindowInsets(0, 0, 0, 0)
        val contentSides =
            if (memberEdgeToEdge) WindowInsetsSides.Horizontal else WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom
        Scaffold(contentWindowInsets = safe.only(contentSides)) { padding ->
            Column(Modifier.padding(padding).consumeWindowInsets(padding).windowInsetsPadding(errorInsets)) {
                if (saveFailed) Text(stringResource(R.string.preference_save_error), color = MaterialTheme.colorScheme.error)
                CompositionLocalProvider(LocalMemberSystemNavigation provides setMemberEdgeToEdge) {
                    FoundationContent(Modifier.weight(1f), configuration)
                }
            }
        }
    }
}
