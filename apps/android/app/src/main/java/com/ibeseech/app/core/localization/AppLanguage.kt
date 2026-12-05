package com.ibeseech.app.core.localization

import java.util.Locale

internal enum class AppLanguage(
    val preferenceValue: String,
) {
    SYSTEM("system"),
    ENGLISH("en"),
    FRENCH("fr"),
    HAITIAN_CREOLE("ht"),
    SPANISH("es"),
    PORTUGUESE("pt"),
    GERMAN("de"),
    ITALIAN("it"),
    DUTCH("nl"),
    ;

    fun resolve(deviceLocales: List<Locale>): Locale {
        if (this != SYSTEM) {
            return deviceLocales.firstOrNull { it.language == preferenceValue && it.country !in setOf("XA", "XB") }
                ?: Locale.forLanguageTag(preferenceValue)
        }
        return deviceLocales.firstOrNull { locale -> supported.any { it.preferenceValue == locale.language } }
            ?: Locale.ENGLISH
    }

    companion object {
        private val supported = entries.filter { it != SYSTEM }

        fun fromPreference(value: String?): AppLanguage = entries.firstOrNull { it.preferenceValue == value } ?: SYSTEM
    }
}
