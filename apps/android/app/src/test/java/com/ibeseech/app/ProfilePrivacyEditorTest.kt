package com.ibeseech.app

import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.PrivacyChange
import com.ibeseech.app.feature.entry.ProfilePrivacy
import com.ibeseech.app.feature.entry.ProfilePrivacyEditor
import com.ibeseech.app.feature.entry.datingLocationCell
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ProfilePrivacyEditorTest {
    private val defaults = ProfilePrivacy(1, 0, "standard", false, false, emptySet(), listOf("occupation"), emptyMap(), false)

    @Test
    fun switchingRestrictionsSavesWithStableReplayAndUsesTheServerPreview() =
        runBlocking {
            var loseResponse = true
            val sent = mutableListOf<PrivacyChange>()
            val editor =
                ProfilePrivacyEditor { change ->
                    if (change == null) {
                        defaults
                    } else {
                        sent += change
                        if (loseResponse) throw AuthException(AuthFailure.Network)
                        defaults.copy(
                            revision = 1,
                            mode = change.mode,
                            paused = change.paused,
                            verifiedOnly = change.verifiedOnly,
                            shown = change.shown,
                            preview = mapOf("firstName" to "Synthetic", "occupation" to "Fixture"),
                        )
                    }
                }
            editor.reconcile()
            editor.change { it.copy(mode = "matches", verifiedOnly = true, paused = true, shown = setOf("occupation")) }
            assertEquals(AuthFailure.Network, editor.failure)
            loseResponse = false
            editor.reconcile()
            assertEquals(2, sent.size)
            assertEquals(sent[0], sent[1])
            assertTrue(checkNotNull(editor.snapshot).paused)
            assertTrue(checkNotNull(editor.snapshot).valid())
            assertFalse(defaults.copy(preview = mapOf("birthDate" to "2000-01-01")).valid())
        }

    @Test
    fun aFreshEditorReadsTheServerChoiceAndCanClearItWithoutChangingIncomingPrivacy() =
        runBlocking {
            var server = defaults.copy(verifiedOnly = true, resultsIdentityOnly = false)

            fun device() =
                ProfilePrivacyEditor { change ->
                    if (change != null) {
                        assertEquals(server.revision, change.revision)
                        assertEquals(true, change.verifiedOnly)
                        server =
                            server.copy(
                                revision = server.revision + 1,
                                resultsIdentityOnly = change.resultsIdentityOnly ?: server.resultsIdentityOnly,
                            )
                    }
                    server
                }

            assertTrue(device().setResultsIdentityOnly(true))
            val restarted = device()
            restarted.reconcile()
            assertEquals(true, restarted.snapshot?.resultsIdentityOnly)
            val otherDevice = device()
            assertTrue(otherDevice.setResultsIdentityOnly(false))
            restarted.reconcile()
            assertEquals(false, restarted.snapshot?.resultsIdentityOnly)
            assertEquals(true, restarted.snapshot?.verifiedOnly)
        }

    @Test
    fun locationWirePayloadContainsOnlyQuantizedCellsAndChallenge() {
        val payload = checkNotNull(datingLocationCell(-0.001, 0.023, 1234L, "fixture"))
        assertEquals(setOf("latitudeCell", "longitudeCell", "capturedAtMs", "challenge"), payload.keys)
        assertEquals(JsonPrimitive(-1), payload["latitudeCell"])
        assertEquals(JsonPrimitive(1), payload["longitudeCell"])
        assertNull(datingLocationCell(Double.NaN, 0.0, 1234L, "fixture"))
        assertNull(datingLocationCell(90.0, 0.0, 1234L, "fixture"))
    }

    @Test
    fun locationPayloadUsesTheSameCellForNearbyPoints() {
        val first = datingLocationCell(-33.87012, 151.21023, 1234L, "fixture")
        val second = datingLocationCell(-33.87121, 151.21912, 1234L, "fixture")
        assertEquals(first, second)
        assertNull(datingLocationCell(-33.87, 180.0, 1234L, "fixture"))
    }
}
