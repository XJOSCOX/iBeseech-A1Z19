package com.ibeseech.app.feature.entry

import androidx.compose.animation.core.LinearEasing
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
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.ibeseech.app.core.designsystem.tokens.DarkFeedback
import com.ibeseech.app.core.designsystem.tokens.DesignTokens

internal object MemberNavigationStyle {
    val sideGap = 12.dp
    val verticalGap = 6.dp
    val maxWidth = 420.dp
    val barInset = 4.dp
    val contentClearance = DesignTokens.touchTarget + (barInset + verticalGap) * 2
    val barShape = RoundedCornerShape(22.dp)
    val itemShape = RoundedCornerShape(17.dp)
    val borderWidth = 1.dp
    val elevation = 5.dp
    val indicatorGap = 3.dp
    val indicatorWidth = 14.dp
    val indicatorHeight = 2.dp
    val iconSize = 26.dp
    val placeholderIconSize = 32.dp
    const val BAR_ALPHA = 0.98f
    const val SYSTEM_NAV_ALPHA_TOP = 0.38f
    const val SYSTEM_NAV_ALPHA_BOTTOM = 0.64f
    const val ACTIVE_BACKGROUND_ALPHA = 0.12f
    val iconTravel = 18.dp
    val pressMotion = tween<Float>(durationMillis = 65)
    val releaseMotion = spring<Float>(dampingRatio = 0.55f, stiffness = Spring.StiffnessMedium)
    val artworkMotion = tween<Float>(durationMillis = DesignTokens.MOTION_MILLIS)
    const val ACTIVE_ICON_SCALE = 1.08f
    const val PRESSED_ICON_SCALE = 0.86f
}

internal object DiscoveryStyle {
    data class BurstHeart(
        val direction: Offset,
        val size: Dp,
        val delayFraction: Float,
    )

    val contentGap = 12.dp
    val settingsIconSize = 30.dp
    const val SETTINGS_DRAWER_WIDTH_FRACTION = 0.9f
    const val SETTINGS_DRAWER_MILLIS = 220
    const val SETTINGS_SCRIM_ALPHA = 0.25f
    const val SETTINGS_PICKER_HEIGHT_FRACTION = 0.30f
    val settingsPickerMinimumHeight = 156.dp
    val settingsThumbSize = 20.dp
    val settingsThumbCoreSize = 7.dp
    val settingsTrackHeight = 3.dp
    const val SETTINGS_ANY_SWITCH_SCALE = 0.78f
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
    const val PORTRAIT_SWIPE_COMMIT_FRACTION = 0.6f
    const val PORTRAIT_MAX_TILT_DEGREES = 8f
    val portraitReactionIconSize = 96.dp
    val portraitReactionSettle = tween<Float>(durationMillis = DesignTokens.MOTION_MILLIS)
    val badgeVerticalInset = 3.dp
    val activityDotSize = 6.dp
    val verificationBadgeSize = 24.dp
    val verificationLabelIconSize = 18.dp
    val profilePanelShape = RoundedCornerShape(10.dp)
    val profileChipVerticalInset = 6.dp
    val profileDetailIconSize = 20.dp
    val portraitInk = Color(0xFF1D1320)
    val onPortrait = Color(0xFFFFFAFC)
    val portraitBorder = onPortrait.copy(alpha = 0.18f)
    val activeOnPortrait = DarkFeedback.success
    val portraitControl = portraitInk.copy(alpha = 0.82f)
    val notLikeReactionColor = Color(0xFFD6C3F2)
    val superLikeReactionColor = Color(0xFFFFD77B)
    val likeReactionColor = Color(0xFFFF91B9)
    val likeBurstColor = Color(0xFFFF8F96)
    val likeBurstMotion = tween<Float>(durationMillis = 1400, easing = LinearEasing)
    const val LIKE_BURST_RADIUS_FRACTION = 0.34f
    const val LIKE_BURST_TILT_DEGREES = 25f
    val likeBurstHearts =
        listOf(
            BurstHeart(Offset(-0.87f, -0.33f), 18.dp, 0.06f),
            BurstHeart(Offset(-0.55f, -0.78f), 24.dp, 0.02f),
            BurstHeart(Offset(-0.11f, -1f), 16.dp, 0.13f),
            BurstHeart(Offset(0.39f, -0.85f), 26.dp, 0f),
            BurstHeart(Offset(0.8f, -0.49f), 18.dp, 0.10f),
            BurstHeart(Offset(0.89f, 0.12f), 21.dp, 0.04f),
            BurstHeart(Offset(0.48f, 0.58f), 16.dp, 0.16f),
            BurstHeart(Offset(-0.49f, 0.62f), 20.dp, 0.11f),
        )
    val portraitScrim = listOf(Color.Transparent, portraitInk.copy(alpha = 0.37f), portraitInk)

    fun likeBurstAlpha(phase: Float): Float = minOf(phase * 8f, (1f - phase) * 2f, 1f)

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
