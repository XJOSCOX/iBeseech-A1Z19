package com.ibeseech.app

import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.DatingCity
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
    fun lostSaveRetriesTheSameOperationAndRestoresCityOnAnotherEditor() =
        runBlocking {
            val calls = mutableListOf<DatingPreferenceMutation>()
            var saved = draft()
            val transport: suspend (DatingPreferenceMutation?) -> DatingPreferences = { mutation ->
                if (mutation == null) {
                    saved
                } else {
                    calls.add(mutation)
                    val city = DatingCity("fixture-east", "Fixture East", "manual")
                    saved = saved.copy(location = city, usableDatingLocation = true, revision = 1)
                    if (calls.size == 1) throw AuthException(AuthFailure.Timeout)
                    saved
                }
            }
            val editor = DatingPreferenceEditor(transport)
            editor.resume()
            assertEquals(25, editor.snapshot?.miles)
            editor.update("city", JsonPrimitive("fixture-east"))
            assertFalse(editor.canEdit)
            editor.retry()
            assertEquals(calls.first(), calls.last())
            assertTrue(editor.canEdit)
            val resumed = DatingPreferenceEditor(transport)
            resumed.resume()
            assertEquals("fixture-east", resumed.snapshot?.location?.code)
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

    private fun draft() =
        DatingPreferences(
            0,
            policy,
            emptyMap(),
            JsonObject(emptyMap()),
            true,
            null,
            false,
            listOf(DatingCity("fixture-east", "Fixture East")),
            false,
        )
}
