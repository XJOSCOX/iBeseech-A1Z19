package com.ibeseech.app

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import com.ibeseech.app.core.designsystem.theme.AppearanceMode
import com.ibeseech.app.core.preferences.FoundationPreferences
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class AppearanceTest {
    @get:Rule
    val temporary = TemporaryFolder()

    @Test
    fun systemFollowsDeviceAndExplicitModesOverrideIt() {
        assertFalse(AppearanceMode.SYSTEM.isDark(false))
        assertTrue(AppearanceMode.SYSTEM.isDark(true))
        assertFalse(AppearanceMode.LIGHT.isDark(true))
        assertTrue(AppearanceMode.DARK.isDark(false))
    }

    @Test
    fun missingAndInvalidStoredModesDefaultToSystem() =
        runBlocking {
            val job = SupervisorJob()
            try {
                val store =
                    PreferenceDataStoreFactory.create(scope = CoroutineScope(Dispatchers.IO + job)) {
                        temporary.root.resolve("invalid.preferences_pb")
                    }
                val preferences = FoundationPreferences(store)
                assertEquals(AppearanceMode.SYSTEM, preferences.display.first().appearance)
                store.edit { it[stringPreferencesKey("appearance")] = "invalid" }
                assertEquals(AppearanceMode.SYSTEM, preferences.display.first().appearance)
            } finally {
                job.cancelAndJoin()
            }
        }

    @Test
    fun explicitModeSurvivesStorageRecreation() =
        runBlocking {
            val file = temporary.root.resolve("restore.preferences_pb")
            val first = SupervisorJob()
            try {
                val store = PreferenceDataStoreFactory.create(scope = CoroutineScope(Dispatchers.IO + first)) { file }
                FoundationPreferences(store).setAppearance(AppearanceMode.DARK)
            } finally {
                first.cancelAndJoin()
            }
            val restarted = SupervisorJob()
            try {
                val store = PreferenceDataStoreFactory.create(scope = CoroutineScope(Dispatchers.IO + restarted)) { file }
                assertEquals(AppearanceMode.DARK, FoundationPreferences(store).display.first().appearance)
            } finally {
                restarted.cancelAndJoin()
            }
        }
}
