package com.ibeseech.app.core.designsystem.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import com.ibeseech.app.core.designsystem.tokens.DarkColors
import com.ibeseech.app.core.designsystem.tokens.DarkFeedback
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import com.ibeseech.app.core.designsystem.tokens.LightColors
import com.ibeseech.app.core.designsystem.tokens.LightFeedback

internal val LocalFeedbackColors = staticCompositionLocalOf { LightFeedback }
internal val LocalIbeseechDarkTheme = staticCompositionLocalOf { false }

@Composable
internal fun IbeseechTheme(
    dark: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    CompositionLocalProvider(
        LocalFeedbackColors provides if (dark) DarkFeedback else LightFeedback,
        LocalIbeseechDarkTheme provides dark,
    ) {
        MaterialTheme(
            colorScheme = if (dark) DarkColors else LightColors,
            typography = DesignTokens.typography,
            shapes = DesignTokens.shapes,
            content = content,
        )
    }
}
