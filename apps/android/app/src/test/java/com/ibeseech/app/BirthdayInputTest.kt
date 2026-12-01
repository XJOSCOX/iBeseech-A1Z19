package com.ibeseech.app

import androidx.compose.ui.text.AnnotatedString
import com.ibeseech.app.feature.entry.birthdayDateFormat
import com.ibeseech.app.feature.entry.birthdayEditorAnswer
import com.ibeseech.app.feature.entry.birthdayInputDigits
import org.junit.Assert.assertEquals
import org.junit.Test

class BirthdayInputTest {
    @Test
    fun partialInputRemainsEditableAndCompleteInputRoundTripsToTheSavedFormat() {
        assertEquals("0229", birthdayEditorAnswer("02 / 29"))
        assertEquals("2000-02-29", birthdayEditorAnswer("02/29/2000"))
        assertEquals("02292000", birthdayInputDigits("2000-02-29"))
        assertEquals("0229", birthdayInputDigits("0229"))
    }

    @Test
    fun separatorsPreserveCursorPositionsAsDigitsAreAddedOrRemoved() {
        val digits = "02292000"
        val expected = listOf("", "0", "02", "02/2", "02/29", "02/29/2", "02/29/20", "02/29/200", "02/29/2000")
        for ((length, formatted) in expected.withIndex()) {
            val result = birthdayDateFormat.filter(AnnotatedString(digits.take(length)))
            assertEquals(formatted, result.text.text)
            for (cursor in 0..length) {
                val displayed = result.offsetMapping.originalToTransformed(cursor)
                assertEquals(cursor, result.offsetMapping.transformedToOriginal(displayed))
            }
        }
        val offsets = birthdayDateFormat.filter(AnnotatedString(digits)).offsetMapping
        assertEquals(2, offsets.transformedToOriginal(2))
        assertEquals(2, offsets.transformedToOriginal(3))
        assertEquals(4, offsets.transformedToOriginal(5))
        assertEquals(4, offsets.transformedToOriginal(6))
    }
}
