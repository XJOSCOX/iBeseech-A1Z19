package com.ibeseech.app.feature.entry

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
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

@OptIn(ExperimentalTextApi::class)
private val loginHeadline =
    FontFamily(
        Font(
            R.font.cormorant_garamond_italic,
            weight = FontWeight.SemiBold,
            style = FontStyle.Italic,
            variationSettings = FontVariation.Settings(FontVariation.weight(600)),
        ),
    )

internal fun loginHeadingStyle(compact: Boolean): TextStyle =
    TextStyle(
        fontFamily = loginHeadline,
        fontWeight = FontWeight.SemiBold,
        fontStyle = FontStyle.Italic,
        fontSize = if (compact) 34.sp else 42.sp,
        lineHeight = if (compact) 36.sp else 44.sp,
        lineBreak = LineBreak.Heading,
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
        bodySmall = defaultType.bodySmall.copy(fontFamily = interfaceFont),
        labelLarge = defaultType.labelLarge.copy(fontFamily = interfaceFont, fontWeight = FontWeight.Bold),
        labelMedium = defaultType.labelMedium.copy(fontFamily = interfaceFont, fontWeight = FontWeight.Bold),
        labelSmall = defaultType.labelSmall.copy(fontFamily = interfaceFont, fontStyle = FontStyle.Italic),
    )

internal fun Modifier.readerHeaderScrim(surface: Color): Modifier =
    background(
        Brush.verticalGradient(
            0f to surface.copy(alpha = 0.94f),
            0.78f to surface.copy(alpha = 0.86f),
            1f to surface.copy(alpha = 0f),
        ),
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

internal class LoginContentSpacing(
    minimumGap: Dp,
    viewportHeight: Dp,
) : Arrangement.Vertical {
    override val spacing = minimumGap
    private val topSpace = (viewportHeight * 0.085f).coerceAtMost(68.dp)
    private val formSpace = (viewportHeight * 0.055f).coerceAtMost(44.dp)

    override fun Density.arrange(
        totalSize: Int,
        sizes: IntArray,
        outPositions: IntArray,
    ) {
        if (sizes.isEmpty()) return
        val gap = spacing.roundToPx()
        val free = (totalSize - sizes.sum() - gap * (sizes.size - 1)).coerceAtLeast(0)
        val leading = topSpace.roundToPx()
        val afterHeading = formSpace.roundToPx()
        val scale = (free.toFloat() / (leading + afterHeading).coerceAtLeast(1)).coerceAtMost(1f)
        var y = (leading * scale).toInt()
        sizes.forEachIndexed { index, size ->
            if (index == 1) y += (afterHeading * scale).toInt()
            outPositions[index] = y
            y += size + gap
        }
    }
}
