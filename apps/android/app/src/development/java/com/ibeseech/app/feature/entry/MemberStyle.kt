package com.ibeseech.app.feature.entry

import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

internal object MemberNavigationStyle {
    val barVerticalInset = 2.dp
    val itemInset = 4.dp
    val labelGap = 2.dp
    val iconSize = 28.dp
    val placeholderIconSize = 32.dp
    val label = entryTypography.labelMedium.copy(fontSize = 10.sp, lineHeight = 14.sp)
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
