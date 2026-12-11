package com.ibeseech.app

import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.DatingPreferenceEditor
import com.ibeseech.app.feature.entry.DatingPreferenceMutation
import com.ibeseech.app.feature.entry.DatingPreferencePolicy
import com.ibeseech.app.feature.entry.DatingPreferences
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DatingPreferenceEditorTest {
    private val policy = DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, listOf("radius"), emptyList(), emptyList())

    @Test
    fun lostSaveRetriesTheSameOperationAndRestoresRadiusOnAnotherEditor() =
        runBlocking {
            val calls = mutableListOf<DatingPreferenceMutation>()
            var saved = draft()
            val transport: suspend (DatingPreferenceMutation?) -> DatingPreferences = { mutation ->
                if (mutation == null) {
                    saved
                } else {
                    calls.add(mutation)
                    saved = saved.copy(preferences = JsonObject(mapOf("radius" to mutation.value)), revision = 1)
                    if (calls.size == 1) throw AuthException(AuthFailure.Timeout)
                    saved
                }
            }
            val editor = DatingPreferenceEditor(transport = transport)
            editor.resume()
            assertEquals(25, editor.snapshot?.miles)
            editor.update("radius", JsonPrimitive(35))
            assertFalse(editor.canEdit)
            editor.retry()
            assertEquals(calls.first(), calls.last())
            assertTrue(editor.canEdit)
            val resumed = DatingPreferenceEditor(transport = transport)
            resumed.resume()
            assertEquals(35, resumed.snapshot?.miles)
        }

    @Test
    fun startupPreparationReadsOnceAndDoesNotReplayPendingWrite() =
        runBlocking {
            val calls = mutableListOf<DatingPreferenceMutation?>()
            val editor =
                DatingPreferenceEditor { mutation ->
                    calls.add(mutation)
                    if (mutation != null) throw AuthException(AuthFailure.Timeout)
                    draft()
                }

            assertTrue(editor.prepareRead())
            assertFalse(editor.prepareRead())
            assertEquals(listOf<DatingPreferenceMutation?>(null), calls)

            editor.update("radius", JsonPrimitive(35))
            assertFalse(editor.prepareRead())
            assertEquals(listOf(null, "radius"), calls.map { it?.field })
            assertFalse(editor.canEdit)
        }

    @Test
    fun conflictingChangeReloadsTheAuthoritativeRadius() =
        runBlocking {
            var saved = draft()
            val editor =
                DatingPreferenceEditor { mutation ->
                    if (mutation != null) throw AuthException(AuthFailure.Conflict)
                    saved
                }
            editor.resume()
            saved = saved.copy(revision = 2, preferences = JsonObject(mapOf("radius" to JsonPrimitive(200), "unit" to JsonPrimitive("km"))))
            editor.update("radius", JsonPrimitive(35))
            assertEquals(AuthFailure.Conflict, editor.failure)
            assertEquals(200, editor.snapshot?.miles)
            assertEquals("km", editor.snapshot?.unit)
        }

    @Test
    fun aNewRadiusPolicyPreservesThePreviouslySavedDistance() {
        val state =
            draft().copy(
                policy = policy.copy(minMiles = 30, maxMiles = 100, defaultMiles = 35),
                preferences = JsonObject(mapOf("radius" to JsonPrimitive(25))),
            )
        assertTrue(state.valid())
        assertEquals(25, state.miles)
    }

    private fun draft() =
        DatingPreferences(
            0,
            policy,
            emptyMap(),
            JsonObject(emptyMap()),
            true,
            null,
            false,
            false,
        )
}
