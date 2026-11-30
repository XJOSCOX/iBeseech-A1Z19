package com.ibeseech.app.core.designsystem.tokens

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

internal object DesignTokens {
    val compact = 8.dp
    val gap = 16.dp
    val inset = 24.dp
    val readableWidth = 600.dp
    val pageToolbarHeight = 56.dp
    val pageMinInset = 9.6.dp
    val pageMaxInset = 21.6.dp
    const val PAGE_INSET_FRACTION = 0.039f
    val touchTarget = 48.dp
    val iconSize = 24.dp
    val borderWidth = 1.dp
    val cardElevation = 1.dp
    const val MOTION_MILLIS = 180

    val shapes =
        Shapes(
            small = RoundedCornerShape(8.dp),
            medium = RoundedCornerShape(16.dp),
            large = RoundedCornerShape(24.dp),
        )
    private val systemTypography = Typography()
    val typography =
        Typography(
            headlineMedium = systemTypography.headlineMedium.copy(fontWeight = FontWeight.SemiBold),
            titleMedium = systemTypography.titleMedium.copy(fontWeight = FontWeight.SemiBold),
        )
}
