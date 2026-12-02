package com.ibeseech.app.feature.entry

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.ibeseech.app.core.designsystem.tokens.DesignTokens

internal object MemberNavigationStyle {
    val barInset = 2.dp
    val itemInset = 4.dp
    val labelGap = 2.dp
    val iconSize = 28.dp
    val placeholderIconSize = 32.dp
    val label = entryTypography.labelMedium.copy(fontSize = 9.sp, lineHeight = 13.sp)
    val iconTravel = 18.dp
    val pressMotion = tween<Float>(durationMillis = 65)
    val releaseMotion = spring<Float>(dampingRatio = 0.55f, stiffness = Spring.StiffnessMedium)
    val artworkMotion = tween<Float>(durationMillis = DesignTokens.MOTION_MILLIS)
    const val ACTIVE_ICON_SCALE = 1.08f
    const val PRESSED_ICON_SCALE = 0.86f
}

internal object DiscoveryStyle {
    val contentGap = 12.dp
    val settingsIconSize = 30.dp
    val cardElevation = 2.dp
    val filterSheetMaxHeight = 520.dp
    val savedFiltersSheetMaxHeight = 480.dp
    val placesSheetMaxHeight = 500.dp
    val photoMaxHeight = 430.dp
    val videoMinHeight = 180.dp
    val videoMaxHeight = 320.dp
    val portraitMaxHeight = 680.dp
    val portraitAspectRatio = 0.62f
    val photoViewerWidthFraction = 0.92f
    val photoViewerHeightFraction = 0.84f
    val photoViewerDimAmount = 0.85f
    val photoDotSize = 5.dp
    val activePhotoDotWidth = 14.dp
    val photoDotGap = 5.dp
    val portraitSwipeThreshold = 44.dp
    val portraitSwipeLimit = 96.dp
    val badgeVerticalInset = 3.dp
    val verificationBadgeSize = 24.dp
    val verificationLabelIconSize = 18.dp
    val profilePanelShape = RoundedCornerShape(10.dp)
    val profileChipVerticalInset = 6.dp
    val profileDetailIconSize = 20.dp
    val portraitInk = Color(0xFF1D1320)
    val onPortrait = Color(0xFFFFFAFC)
    val inactivePhotoDot = onPortrait.copy(alpha = 0.52f)
    val portraitControl = portraitInk.copy(alpha = 0.82f)
    val notLikeIconColor = Color(0xFFD6C3F2)
    val superLikeIconColor = Color(0xFFFFD77B)
    val likeIconColor = Color(0xFFFF91B9)
    val portraitActionIconSize = 38.dp
    val portraitActionGap = DesignTokens.inset
    val portraitActionLift = 14.dp
    val portraitActionRise = tween<Float>(durationMillis = 120)
    val portraitActionBounce = spring<Float>(dampingRatio = 0.44f, stiffness = Spring.StiffnessMedium)
    const val PORTRAIT_ACTION_SCALE_BOOST = 0.16f
    const val PORTRAIT_ACTION_TILT = 26f
    val portraitScrim = listOf(Color.Transparent, portraitInk.copy(alpha = 0.37f), portraitInk)

    fun profilePanelColor(
        colors: ColorScheme,
        highlighted: Boolean,
    ): Color =
        if (highlighted) {
            lerp(colors.surface, colors.tertiaryContainer, 0.15f)
        } else {
            lerp(colors.surface, colors.surfaceContainer, 0.25f)
        }

    fun profilePanelBorderColor(
        fill: Color,
        outline: Color,
    ): Color = lerp(fill, outline, 0.35f)

    fun profileHeadingShadow(
        tint: Color,
        density: Density,
    ): Shadow =
        with(density) {
            Shadow(tint.copy(alpha = 0.22f), Offset(0f, 1.dp.toPx()), blurRadius = 2.dp.toPx())
        }
}
