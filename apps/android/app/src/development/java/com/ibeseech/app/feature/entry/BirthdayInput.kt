package com.ibeseech.app.feature.entry

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.text.input.VisualTransformation
import com.ibeseech.app.R
import java.time.LocalDate
import java.time.chrono.IsoChronology
import java.time.format.DateTimeFormatterBuilder
import java.time.format.FormatStyle
import java.util.Locale

private val birthdayIso = Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}")
private val birthdayDraft = Regex("([dMy]{3})([/.-]):([0-9]{1,7})")
private val dateParts =
    mapOf(
        'd' to R.string.onboarding_date_day_token,
        'M' to R.string.onboarding_date_month_token,
        'y' to R.string.onboarding_date_year_token,
    )

private fun birthdayPartLength(part: Char) = if (part == 'y') 4 else 2

internal data class BirthdayInputFormat(
    val order: String,
    val separator: Char,
) {
    @Composable
    fun hint(): String = order.map { stringResource(dateParts.getValue(it)) }.joinToString(" $separator ")

    fun digits(answer: String): String =
        if (birthdayIso.matches(answer)) {
            val parts = mapOf('y' to answer.take(4), 'M' to answer.substring(5, 7), 'd' to answer.takeLast(2))
            order.map(parts::getValue).joinToString("")
        } else {
            birthdayDraft.matchEntire(answer)?.groupValues?.get(3) ?: answer
        }

    fun edit(input: String): String {
        val value = input.trim()
        // Explicit ISO pasted dates carry their own order.
        if (birthdayIso.matches(value)) return value
        val digits = value.mapNotNull(Char::digitToIntOrNull).take(8).joinToString("")
        if (digits.isEmpty()) return ""
        if (digits.length < 8) return "$order$separator:$digits"
        var offset = 0
        val parts =
            order.associateWith { part ->
                val next = offset + birthdayPartLength(part)
                digits.substring(offset, next).also { offset = next }
            }
        return "${parts.getValue('y')}-${parts.getValue('M')}-${parts.getValue('d')}"
    }

    fun visualTransformation(): VisualTransformation =
        VisualTransformation { input ->
            val boundaries =
                order
                    .map(::birthdayPartLength)
                    .runningReduce(Int::plus)
                    .dropLast(1)
                    .filter { it < input.length }
            val formatted =
                buildString {
                    input.text.forEachIndexed { index, char ->
                        if (index in boundaries) append(separator)
                        append(char)
                    }
                }
            TransformedText(
                AnnotatedString(formatted),
                object : OffsetMapping {
                    override fun originalToTransformed(offset: Int) = offset + boundaries.count { it <= offset }

                    override fun transformedToOriginal(offset: Int) =
                        offset - boundaries.filterIndexed { index, boundary -> boundary + index < offset }.size
                },
            )
        }

    companion object {
        fun forAnswer(
            locale: Locale,
            answer: String = "",
        ): BirthdayInputFormat {
            // A partial entry keeps its original order across locale changes. The
            // draft marker is local only, and a complete answer is always ISO.
            birthdayDraft.matchEntire(answer)?.destructured?.let { (order, separator) ->
                if (order.toSet() == dateParts.keys) return BirthdayInputFormat(order, separator.single())
            }
            if (answer.isNotEmpty() && answer.all { it in '0'..'9' }) return BirthdayInputFormat("Mdy", '/')
            val pattern = DateTimeFormatterBuilder.getLocalizedDateTimePattern(FormatStyle.SHORT, null, IsoChronology.INSTANCE, locale)
            val fields = pattern.filter { it in dateParts }.toSet().joinToString("")
            return if (fields.length == 3) {
                BirthdayInputFormat(fields, pattern.firstOrNull { it in "/.-" } ?: '/')
            } else {
                BirthdayInputFormat("yMd", '-')
            }
        }
    }
}

internal fun validBirthdayAnswer(answer: String): Boolean = birthdayIso.matches(answer) && runCatching { LocalDate.parse(answer) }.isSuccess
