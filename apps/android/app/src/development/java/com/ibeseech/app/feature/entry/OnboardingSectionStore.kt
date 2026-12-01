package com.ibeseech.app.feature.entry

import android.content.SharedPreferences

internal enum class OnboardingSection {
    About,
    Preferences,
    Biography,
    Details,
    Privacy,
    Location,
    Photos,
    Review,
}

internal class OnboardingSectionStore(
    private val preferences: SharedPreferences,
) {
    fun read(accountId: String): OnboardingSection? {
        val saved = preferences.getString(accountId, null)
        return OnboardingSection.entries.firstOrNull { it.name == saved }
    }

    fun save(
        accountId: String,
        section: OnboardingSection,
    ) {
        if (read(accountId) != section) preferences.edit().putString(accountId, section.name).apply()
    }

    fun clear(accountId: String) {
        if (preferences.contains(accountId)) preferences.edit().remove(accountId).apply()
    }
}
