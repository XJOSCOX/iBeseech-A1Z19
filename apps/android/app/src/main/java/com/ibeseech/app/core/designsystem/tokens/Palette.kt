package com.ibeseech.app.core.designsystem.tokens

import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.graphics.Color

internal val LightColors =
    lightColorScheme(
        primary = Color(0xFF673A61),
        onPrimary = Color(0xFFFFFFFF),
        primaryContainer = Color(0xFFF3DCEF),
        onPrimaryContainer = Color(0xFF371433),
        secondary = Color(0xFF545D73),
        onSecondary = Color(0xFFFFFFFF),
        secondaryContainer = Color(0xFFE0E6F8),
        onSecondaryContainer = Color(0xFF283147),
        tertiary = Color(0xFF226052),
        onTertiary = Color(0xFFFFFFFF),
        tertiaryContainer = Color(0xFFDAF4E9),
        onTertiaryContainer = Color(0xFF17483E),
        background = Color(0xFFFFF9F9),
        onBackground = Color(0xFF241D23),
        surface = Color(0xFFFFF9F9),
        onSurface = Color(0xFF241D23),
        surfaceVariant = Color(0xFFEDE3EB),
        onSurfaceVariant = Color(0xFF514650),
        surfaceContainerLowest = Color(0xFFFFFFFF),
        surfaceContainerLow = Color(0xFFFCF2F7),
        surfaceContainer = Color(0xFFF7EDF2),
        surfaceContainerHigh = Color(0xFFF1E6EC),
        surfaceContainerHighest = Color(0xFFEDE3EB),
        surfaceBright = Color(0xFFFFF9F9),
        surfaceDim = Color(0xFFE5D9E0),
        outline = Color(0xFF756675),
        outlineVariant = Color(0xFFCCBDCA),
        inverseSurface = Color(0xFF392E37),
        inverseOnSurface = Color(0xFFF9EDF5),
        inversePrimary = Color(0xFFF0B8E5),
        surfaceTint = Color(0xFF673A61),
        error = Color(0xFF9A2637),
        onError = Color(0xFFFFFFFF),
        errorContainer = Color(0xFFFCE1E5),
        onErrorContainer = Color(0xFF711525),
    )

internal val DarkColors =
    darkColorScheme(
        primary = Color(0xFFF0B8E5),
        onPrimary = Color(0xFF47203F),
        primaryContainer = Color(0xFF57304F),
        onPrimaryContainer = Color(0xFFFFDBF5),
        secondary = Color(0xFFC0C8E4),
        onSecondary = Color(0xFF2B344C),
        secondaryContainer = Color(0xFF3B455E),
        onSecondaryContainer = Color(0xFFE0E6F8),
        tertiary = Color(0xFF9BDACA),
        onTertiary = Color(0xFF113B33),
        tertiaryContainer = Color(0xFF214F45),
        onTertiaryContainer = Color(0xFFBCEDE0),
        background = Color(0xFF1C161B),
        onBackground = Color(0xFFF4E9F0),
        surface = Color(0xFF1C161B),
        onSurface = Color(0xFFF4E9F0),
        surfaceVariant = Color(0xFF463D46),
        onSurfaceVariant = Color(0xFFDBCDDA),
        surfaceContainerLowest = Color(0xFF160F15),
        surfaceContainerLow = Color(0xFF251D24),
        surfaceContainer = Color(0xFF2D242C),
        surfaceContainerHigh = Color(0xFF382E37),
        surfaceContainerHighest = Color(0xFF463D46),
        surfaceBright = Color(0xFF463D46),
        surfaceDim = Color(0xFF1C161B),
        outline = Color(0xFFAA99A8),
        outlineVariant = Color(0xFF665866),
        inverseSurface = Color(0xFFF4E9F0),
        inverseOnSurface = Color(0xFF302630),
        inversePrimary = Color(0xFF673A61),
        surfaceTint = Color(0xFFF0B8E5),
        error = Color(0xFFFFB4BD),
        onError = Color(0xFF59091C),
        errorContainer = Color(0xFF602133),
        onErrorContainer = Color(0xFFFFDADF),
    )

internal data class FeedbackColors(
    val success: Color,
    val warning: Color,
    val info: Color,
    val disabledText: Color,
)

internal val LightFeedback =
    FeedbackColors(
        success = Color(0xFF226052),
        warning = Color(0xFF795006),
        info = Color(0xFF3A5281),
        disabledText = Color(0xFF615961),
    )
internal val DarkFeedback =
    FeedbackColors(
        success = Color(0xFF9BDACA),
        warning = Color(0xFFFFCA76),
        info = Color(0xFFBACBFA),
        disabledText = Color(0xFFC8BCC7),
    )
