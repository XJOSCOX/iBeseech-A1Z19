package com.ibeseech.app.core.designsystem.components

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.unit.offset
import com.ibeseech.app.core.designsystem.tokens.DesignTokens

internal fun Modifier.pageFrame(): Modifier =
    wrapContentWidth()
        .widthIn(max = DesignTokens.readableWidth)
        .fillMaxWidth()
        .layout { measurable, constraints ->
            val width = constraints.maxWidth
            val inset =
                (width.toDp() * DesignTokens.PAGE_INSET_FRACTION)
                    .coerceIn(DesignTokens.pageMinInset, DesignTokens.pageMaxInset)
                    .roundToPx()
            val content = measurable.measure(constraints.offset(horizontal = -2 * inset))
            layout(width, content.height) { content.placeRelative(inset, 0) }
        }
