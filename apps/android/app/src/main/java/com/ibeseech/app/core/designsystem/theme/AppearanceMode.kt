package com.ibeseech.app.core.designsystem.theme

internal enum class AppearanceMode(
    val preferenceValue: String,
) {
    SYSTEM("system"),
    LIGHT("light"),
    DARK("dark"),
    ;

    fun isDark(systemDark: Boolean): Boolean =
        when (this) {
            SYSTEM -> systemDark
            LIGHT -> false
            DARK -> true
        }

    companion object {
        fun fromPreference(value: String?): AppearanceMode = entries.firstOrNull { it.preferenceValue == value } ?: SYSTEM
    }
}
