package com.ibeseech.app.feature.entry

import android.content.SharedPreferences
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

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
    private val writes = Mutex()

    fun read(accountId: String): OnboardingSection? {
        val saved = preferences.getString(accountId, null)
        return OnboardingSection.entries.firstOrNull { it.name == saved }
    }

    suspend fun save(
        accountId: String,
        section: OnboardingSection,
    ) = write {
        putString(accountId, section.name)
    }

    suspend fun clear(accountId: String) =
        write {
            remove(accountId)
        }

    private suspend fun write(change: SharedPreferences.Editor.() -> Unit) {
        writes.withLock {
            withContext(Dispatchers.IO) {
                // The checkpoint is used after process death. An in-memory apply
                // can become visible to this process before it is durable.
                if (!preferences.edit().apply(change).commit()) {
                    Log.w("OnboardingSectionStore", "Could not persist onboarding checkpoint")
                }
            }
        }
    }
}
