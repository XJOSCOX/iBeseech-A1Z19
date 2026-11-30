package com.ibeseech.app.feature.entry

internal fun validEntryEmail(email: String): Boolean =
    email.toByteArray().size <= 254 &&
        Regex("[^\\s\\p{Z}\\uFEFF@]+@[A-Za-z0-9.-]+\\.[A-Za-z0-9]+").matches(email.trim())

internal enum class PasswordRequirement {
    Length,
    Bytes,
    Uppercase,
    Lowercase,
    Number,
    Symbol,
    Match,
}

internal fun unmetPasswordRequirements(
    password: String,
    confirmation: String,
): Set<PasswordRequirement> =
    buildSet {
        val points = password.codePoints().toArray()
        if (points.size < 8) add(PasswordRequirement.Length)
        if (password.toByteArray().size > 72) add(PasswordRequirement.Bytes)
        if (points.none { Character.getType(it) == Character.UPPERCASE_LETTER.toInt() }) add(PasswordRequirement.Uppercase)
        if (points.none { Character.getType(it) == Character.LOWERCASE_LETTER.toInt() }) add(PasswordRequirement.Lowercase)
        if (points.none { Character.getType(it) in numberCategories }) add(PasswordRequirement.Number)
        if (points.none { Character.getType(it) in symbolCategories }) add(PasswordRequirement.Symbol)
        if (password != confirmation) add(PasswordRequirement.Match)
    }

private val numberCategories =
    setOf(Character.DECIMAL_DIGIT_NUMBER, Character.LETTER_NUMBER, Character.OTHER_NUMBER).map(Byte::toInt)

private val symbolCategories =
    setOf(
        Character.CONNECTOR_PUNCTUATION,
        Character.DASH_PUNCTUATION,
        Character.START_PUNCTUATION,
        Character.END_PUNCTUATION,
        Character.INITIAL_QUOTE_PUNCTUATION,
        Character.FINAL_QUOTE_PUNCTUATION,
        Character.OTHER_PUNCTUATION,
        Character.MATH_SYMBOL,
        Character.CURRENCY_SYMBOL,
        Character.MODIFIER_SYMBOL,
        Character.OTHER_SYMBOL,
    ).map(Byte::toInt)
