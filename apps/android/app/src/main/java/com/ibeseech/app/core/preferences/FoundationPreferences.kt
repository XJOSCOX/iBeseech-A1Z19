package com.ibeseech.app.core.preferences

import android.content.Context
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.datastore.core.DataStore
import androidx.datastore.core.handlers.ReplaceFileCorruptionHandler
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.ibeseech.app.core.designsystem.theme.AppearanceMode
import com.ibeseech.app.core.localization.AppLanguage
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.map
import java.io.IOException

internal val Context.foundationDataStore by preferencesDataStore(
    name = "foundation_display",
    corruptionHandler = ReplaceFileCorruptionHandler { emptyPreferences() },
)

internal data class DisplayPreferences(
    val appearance: AppearanceMode,
    val language: AppLanguage,
)

internal enum class HeightDisplayUnit { FeetAndInches, Centimetres }

internal class FoundationPreferences(
    private val store: DataStore<Preferences>,
) {
    constructor(context: Context) : this(context.applicationContext.foundationDataStore)

    private val storedPreferences =
        store.data
            .catch { failure -> if (failure is IOException) emit(emptyPreferences()) else throw failure }

    val display =
        storedPreferences.map {
            DisplayPreferences(
                AppearanceMode.fromPreference(it[APPEARANCE]),
                AppLanguage.fromPreference(it[LANGUAGE]),
            )
        }

    val heightUnit = storedPreferences.map { stored -> HeightDisplayUnit.entries.firstOrNull { it.name == stored[HEIGHT_UNIT] } }

    suspend fun setAppearance(mode: AppearanceMode) {
        store.edit { it[APPEARANCE] = mode.preferenceValue }
    }

    suspend fun setLanguage(language: AppLanguage) {
        store.edit { it[LANGUAGE] = language.preferenceValue }
    }

    suspend fun setHeightUnit(unit: HeightDisplayUnit) {
        store.edit { it[HEIGHT_UNIT] = unit.name }
    }

    private companion object {
        val LANGUAGE = stringPreferencesKey("language")
        val APPEARANCE = stringPreferencesKey("appearance")
        val HEIGHT_UNIT = stringPreferencesKey("height_unit")
    }
}

internal data class AppearanceControls(
    val mode: AppearanceMode,
    val select: (AppearanceMode) -> Unit,
)

internal val LocalAppearanceControls = staticCompositionLocalOf<AppearanceControls?> { null }
