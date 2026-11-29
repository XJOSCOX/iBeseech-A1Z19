package com.ibeseech.app

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import com.ibeseech.app.core.designsystem.theme.AppearanceMode
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.preferences.FoundationPreferences
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.util.Locale

class LocalizationTest {
    @get:Rule
    val temporary = TemporaryFolder()

    @Test
    fun deviceModeUsesFirstSupportedLocaleAndRetainsRegion() {
        assertEquals(Locale.CANADA_FRENCH, AppLanguage.SYSTEM.resolve(listOf(Locale.JAPANESE, Locale.CANADA_FRENCH)))
        assertEquals(Locale.GERMAN, AppLanguage.SYSTEM.resolve(listOf(Locale.GERMAN, Locale.CANADA_FRENCH)))
    }

    @Test
    fun missingAndUnsupportedValuesFallBackToEnglishOnUnsupportedDevices() {
        for (value in listOf(null, "ja", "invalid")) {
            val mode = AppLanguage.fromPreference(value)
            assertEquals(AppLanguage.SYSTEM, mode)
            assertEquals(Locale.ENGLISH, mode.resolve(listOf(Locale.JAPANESE)))
        }
        assertEquals(Locale.ENGLISH, AppLanguage.SYSTEM.resolve(emptyList()))
    }

    @Test
    fun eightExplicitChoicesOverrideAnUnrelatedDeviceLocale() {
        for (code in listOf("en", "fr", "ht", "es", "pt", "de", "it", "nl")) {
            assertEquals(code, AppLanguage.fromPreference(code).resolve(listOf(Locale.JAPANESE)).language)
        }
    }

    @Test
    fun languageAndAppearancePersistIndependently() =
        runBlocking {
            val file = temporary.root.resolve("display.preferences_pb")
            val first = SupervisorJob()
            try {
                val store = PreferenceDataStoreFactory.create(scope = CoroutineScope(Dispatchers.IO + first)) { file }
                val preferences = FoundationPreferences(store)
                assertEquals(AppLanguage.SYSTEM, preferences.display.first().language)
                preferences.setAppearance(AppearanceMode.DARK)
                preferences.setLanguage(AppLanguage.HAITIAN_CREOLE)
                assertEquals(AppearanceMode.DARK, preferences.display.first().appearance)
            } finally {
                first.cancelAndJoin()
            }
            val restarted = SupervisorJob()
            try {
                val store = PreferenceDataStoreFactory.create(scope = CoroutineScope(Dispatchers.IO + restarted)) { file }
                val preferences = FoundationPreferences(store)
                assertEquals(AppLanguage.HAITIAN_CREOLE, preferences.display.first().language)
                assertEquals(AppearanceMode.DARK, preferences.display.first().appearance)
                preferences.setAppearance(AppearanceMode.LIGHT)
                assertEquals(AppLanguage.HAITIAN_CREOLE, preferences.display.first().language)
            } finally {
                restarted.cancelAndJoin()
            }
        }
}
