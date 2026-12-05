package com.ibeseech.app

import androidx.compose.ui.text.AnnotatedString
import com.ibeseech.app.feature.entry.BirthdayInputFormat
import com.ibeseech.app.feature.entry.validBirthdayAnswer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Locale

class BirthdayInputTest {
    @Test
    fun regionalOrderRoundTripsToStrictIsoInEverySupportedLanguage() {
        val dates =
            mapOf(
                "en-US" to "04052000",
                "en-GB" to "05042000",
                "fr-FR" to "05042000",
                "fr-CA" to "20000405",
                "ht-HT" to "05042000",
                "es-ES" to "05042000",
                "pt-PT" to "05042000",
                "de-DE" to "05042000",
                "it-IT" to "05042000",
                "nl-NL" to "05042000",
            )
        for ((tag, digits) in dates) {
            val format = BirthdayInputFormat.forAnswer(Locale.forLanguageTag(tag))
            assertEquals(tag, digits, format.digits("2000-04-05"))
            assertEquals(tag, "2000-04-05", format.edit(digits))
            assertEquals(tag, "2000-04-05", format.edit("2000-04-05"))
            assertTrue(validBirthdayAnswer(format.edit(digits)))
        }
    }

    @Test
    fun partialDraftRetainsItsOriginalOrderAcrossLocaleChanges() {
        val us = BirthdayInputFormat.forAnswer(Locale.US)
        val partial = us.edit("02 / 29")
        assertEquals("0229", us.digits(partial))
        val restored = BirthdayInputFormat.forAnswer(Locale.FRANCE, partial)
        assertEquals(us, restored)
        assertEquals("2000-02-29", restored.edit("02/29/2000"))
        assertEquals("0229", BirthdayInputFormat.forAnswer(Locale.FRANCE, "0229").digits("0229"))
        assertFalse(validBirthdayAnswer(partial))
        assertFalse(validBirthdayAnswer(us.edit("02/29/1900")))
        assertFalse(validBirthdayAnswer(us.edit("13/02/2000")))
        assertEquals("2000-02-29", us.edit("０２２９２０００"))
    }

    @Test
    fun allDateOrdersPreserveCursorOffsetsAcrossSeparators() {
        for (locale in listOf(Locale.US, Locale.GERMANY, Locale.CANADA_FRENCH)) {
            val format = BirthdayInputFormat.forAnswer(locale)
            val digits = format.digits("2000-02-29")
            for (length in 0..8) {
                val result = format.visualTransformation().filter(AnnotatedString(digits.take(length)))
                assertEquals(digits.take(length), result.text.text.filter(Char::isDigit))
                for (cursor in 0..length) {
                    val displayed = result.offsetMapping.originalToTransformed(cursor)
                    assertEquals(cursor, result.offsetMapping.transformedToOriginal(displayed))
                }
            }
        }
    }
}
