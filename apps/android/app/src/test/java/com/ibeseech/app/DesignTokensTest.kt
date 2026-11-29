package com.ibeseech.app

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.unit.dp
import com.ibeseech.app.core.designsystem.tokens.DarkColors
import com.ibeseech.app.core.designsystem.tokens.DarkFeedback
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import com.ibeseech.app.core.designsystem.tokens.LightColors
import com.ibeseech.app.core.designsystem.tokens.LightFeedback
import org.junit.Assert.assertTrue
import org.junit.Test

class DesignTokensTest {
    @Test
    fun lightTextAndFeedbackAreReadable() {
        assertReadable(
            LightColors.primary to LightColors.onPrimary,
            LightColors.background to LightColors.onBackground,
            LightColors.surfaceContainer to LightColors.onSurfaceVariant,
            LightColors.errorContainer to LightColors.onErrorContainer,
            LightColors.surfaceVariant to LightFeedback.disabledText,
            LightColors.surfaceContainer to LightFeedback.success,
            LightColors.surfaceContainer to LightFeedback.warning,
            LightColors.surfaceContainer to LightFeedback.info,
        )
    }

    @Test
    fun darkTextAndFeedbackAreReadable() {
        assertReadable(
            DarkColors.primary to DarkColors.onPrimary,
            DarkColors.background to DarkColors.onBackground,
            DarkColors.surfaceContainer to DarkColors.onSurfaceVariant,
            DarkColors.errorContainer to DarkColors.onErrorContainer,
            DarkColors.surfaceVariant to DarkFeedback.disabledText,
            DarkColors.surfaceContainer to DarkFeedback.success,
            DarkColors.surfaceContainer to DarkFeedback.warning,
            DarkColors.surfaceContainer to DarkFeedback.info,
        )
    }

    @Test
    fun touchTargetIsAtLeast48Dp() {
        assertTrue(DesignTokens.touchTarget >= 48.dp)
    }

    private fun assertReadable(vararg pairs: Pair<Color, Color>) {
        for ((background, foreground) in pairs) {
            val colors = listOf(background.luminance(), foreground.luminance()).sorted()
            val contrast = (colors.last() + 0.05f) / (colors.first() + 0.05f)
            assertTrue("Contrast $contrast for $foreground over $background", contrast >= 4.5f)
        }
    }
}
