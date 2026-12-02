package com.ibeseech.app.feature.entry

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
    const val SELECTION_MOTION_MILLIS = DesignTokens.MOTION_MILLIS
    const val ACTIVE_ICON_SCALE = 1.08f
}

internal object DiscoveryStyle {
    val contentGap = 12.dp
    val cardElevation = 2.dp
    val filterSheetMaxHeight = 520.dp
    val savedFiltersSheetMaxHeight = 480.dp
    val placesSheetMaxHeight = 500.dp
    val photoMaxHeight = 430.dp
    val videoMinHeight = 180.dp
    val videoMaxHeight = 320.dp
}
