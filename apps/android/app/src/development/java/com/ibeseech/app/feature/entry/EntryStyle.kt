package com.ibeseech.app.feature.entry

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.ibeseech.app.R

private val headingFont = FontFamily(Font(R.font.dm_serif_text_regular))

@OptIn(ExperimentalTextApi::class)
private val interfaceFont =
    FontFamily(
        Font(R.font.nunito_variable, weight = FontWeight.Normal, variationSettings = FontVariation.Settings(FontVariation.weight(400))),
        Font(R.font.nunito_variable, weight = FontWeight.Bold, variationSettings = FontVariation.Settings(FontVariation.weight(700))),
    )
private val defaultType = Typography()
internal val entryControlShape = RoundedCornerShape(4.dp)
internal val entryShapes =
    Shapes(
        extraSmall = entryControlShape,
        small = RoundedCornerShape(10.dp),
        medium = RoundedCornerShape(12.dp),
        large = RoundedCornerShape(18.dp),
    )

internal val entryTypography =
    defaultType.copy(
        headlineLarge =
            defaultType.headlineLarge.copy(
                fontFamily = headingFont,
                fontWeight = FontWeight.Normal,
                fontSize = 34.sp,
                lineHeight = 38.sp,
            ),
        headlineMedium =
            defaultType.headlineMedium.copy(
                fontFamily = headingFont,
                fontWeight = FontWeight.Normal,
                fontSize = 28.sp,
                lineHeight = 34.sp,
            ),
        titleLarge = defaultType.titleLarge.copy(fontFamily = interfaceFont, fontWeight = FontWeight.Bold),
        titleMedium = defaultType.titleMedium.copy(fontFamily = interfaceFont, fontWeight = FontWeight.Bold),
        bodyLarge = defaultType.bodyLarge.copy(fontFamily = interfaceFont, fontSize = 16.sp, lineHeight = 24.sp),
        bodyMedium = defaultType.bodyMedium.copy(fontFamily = interfaceFont, fontSize = 15.sp, lineHeight = 22.sp),
        labelLarge = defaultType.labelLarge.copy(fontFamily = interfaceFont, fontWeight = FontWeight.Bold),
        labelMedium = defaultType.labelMedium.copy(fontFamily = interfaceFont, fontWeight = FontWeight.Bold),
    )

internal fun Modifier.entryBackdrop(primary: Color): Modifier =
    drawWithCache {
        val spacing = 24.dp.toPx()
        val arm = 1.25.dp.toPx()
        val marks = Path()
        var y = spacing / 2
        while (y < size.height) {
            var x = spacing / 2
            while (x < size.width) {
                marks.moveTo(x - arm, y)
                marks.lineTo(x + arm, y)
                marks.moveTo(x, y - arm)
                marks.lineTo(x, y + arm)
                x += spacing
            }
            y += spacing
        }
        val stroke = Stroke(1.dp.toPx())
        onDrawBehind { drawPath(marks, primary.copy(alpha = 0.14f), style = stroke) }
    }
