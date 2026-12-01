package com.ibeseech.app.feature.entry

import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.text.input.VisualTransformation

internal fun birthdayInputDigits(answer: String): String =
    if (answer.length == 10 && answer[4] == '-' && answer[7] == '-') {
        answer.substring(5, 7) + answer.substring(8, 10) + answer.take(4)
    } else {
        answer
    }

internal fun birthdayEditorAnswer(input: String): String {
    val digits = input.mapNotNull(Char::digitToIntOrNull).take(8).joinToString("")
    return if (digits.length == 8) {
        "${digits.takeLast(4)}-${digits.take(2)}-${digits.substring(2, 4)}"
    } else {
        digits
    }
}

internal val birthdayDateFormat =
    VisualTransformation { input ->
        val segments = listOf(input.text.take(2), input.text.drop(2).take(2), input.text.drop(4))
        val formatted = segments.filter(String::isNotEmpty).joinToString("/")
        val hasMonthSeparator = input.length > 2
        val hasDaySeparator = input.length > 4
        TransformedText(
            AnnotatedString(formatted),
            object : OffsetMapping {
                override fun originalToTransformed(offset: Int): Int =
                    offset + (if (hasMonthSeparator && offset >= 2) 1 else 0) + (if (hasDaySeparator && offset >= 4) 1 else 0)

                override fun transformedToOriginal(offset: Int): Int =
                    offset - (if (hasMonthSeparator && offset > 2) 1 else 0) - (if (hasDaySeparator && offset > 5) 1 else 0)
            },
        )
    }
