package com.ibeseech.app.feature.entry

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import com.ibeseech.app.core.preferences.foundationDataStore
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import java.io.IOException

internal class WelcomePreference(
    private val store: DataStore<Preferences>,
) {
    constructor(context: Context) : this(context.applicationContext.foundationDataStore)

    val completed =
        store.data
            .map { it[COMPLETED] ?: false }
            .catch { failure ->
                if (failure is IOException) emit(false) else throw failure
            }.distinctUntilChanged()

    suspend fun setCompleted(value: Boolean) {
        store.edit { preferences ->
            if (value) preferences[COMPLETED] = true else preferences.remove(COMPLETED)
        }
    }

    private companion object {
        val COMPLETED = booleanPreferencesKey("development_welcome_completed")
    }
}
