package com.ibeseech.app

import android.graphics.Bitmap
import android.os.SystemClock
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.DiscoveryPhotoDownload
import com.ibeseech.app.feature.entry.DiscoveryPhotoKey
import com.ibeseech.app.feature.entry.DiscoveryPortraitPhotos
import com.ibeseech.app.feature.entry.EntryAuthApi
import com.ibeseech.app.feature.entry.EntrySessions
import com.ibeseech.app.feature.entry.LeasedDiscoveryPhoto
import com.ibeseech.app.feature.entry.SessionCredentials
import com.ibeseech.app.feature.entry.SessionStorage
import com.ibeseech.app.feature.entry.discoveryPhotoState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.time.Instant
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

class DiscoveryMediaLeaseTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun authorizedReuseNeedsNoDeliveryAndExpiredPhotoStaysHiddenUntilOnlineRetry() {
        val credentials =
            SessionCredentials(
                "synthetic-access",
                "synthetic-refresh",
                UUID.randomUUID().toString(),
                Instant.now().plusSeconds(600).toString(),
                Instant.now().plusSeconds(1_200).toString(),
            )
        val storage =
            object : SessionStorage {
                private var value: SessionCredentials? = credentials

                override fun read() = value

                override fun replace(credentials: SessionCredentials) {
                    value = credentials
                }

                override fun clear() {
                    value = null
                }
            }
        val bytes =
            ByteArrayOutputStream().use { output ->
                val bitmap = Bitmap.createBitmap(16, 24, Bitmap.Config.ARGB_8888)
                try {
                    check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, output))
                    output.toByteArray()
                } finally {
                    bitmap.recycle()
                }
            }
        val reads = AtomicInteger()
        val offline = AtomicBoolean()
        val revoked = AtomicBoolean()
        val api =
            object : EntryAuthApi by SyntheticEntryAuth {
                override suspend fun discoveryPhoto(
                    access: String,
                    memberId: String,
                    mediaId: String,
                    selectedSlot: Int?,
                ): DiscoveryPhotoDownload {
                    reads.incrementAndGet()
                    if (offline.get()) throw AuthException(AuthFailure.Network)
                    if (revoked.get()) throw AuthException(AuthFailure.Denied)
                    return DiscoveryPhotoDownload(bytes, 4)
                }
            }
        val sessions = EntrySessions(api, storage)
        val rejection = AtomicBoolean()
        val cache = DiscoveryPortraitPhotos { rejection.set(true) }
        val mediaId = mutableStateOf("photo")
        val mounted = mutableStateOf(true)
        val retry = mutableIntStateOf(0)
        compose.setContent {
            LaunchedEffect(cache) { cache.expire() }
            if (mounted.value) {
                val state = discoveryPhotoState(sessions, credentials.sessionId, "member", mediaId.value, null, retry.intValue, cache)
                if (state.bitmap != null) Text("Photo delivered")
                if (!state.loading && state.bitmap == null) Text("Photo hidden")
            }
        }

        awaitText("Photo delivered")
        assertEquals(1, reads.get())
        val cacheKey = DiscoveryPhotoKey("member", "photo", null)
        val allocation = compose.runOnIdle { checkNotNull(cache[cacheKey]).bitmap.allocationByteCount }
        assertEquals(384, allocation)
        compose.runOnIdle { mounted.value = false }
        compose.waitForIdle()
        compose.runOnIdle {
            offline.set(true)
            mounted.value = true
        }
        compose.onNodeWithText("Photo delivered").assertIsDisplayed()
        assertEquals(1, reads.get())

        awaitText("Photo hidden")
        assertEquals(1, reads.get())
        compose.runOnIdle {
            assertNull(cache[cacheKey])
            retry.intValue++
        }
        compose.waitUntil(5_000) { reads.get() == 3 }
        awaitText("Photo hidden")

        compose.runOnIdle {
            offline.set(false)
            retry.intValue++
        }
        awaitText("Photo delivered")
        assertEquals(4, reads.get())

        compose.runOnIdle {
            revoked.set(true)
            mediaId.value = "another-photo"
        }
        compose.waitUntil(5_000) { rejection.get() }
        compose.runOnIdle {
            assertNull(cache[cacheKey])
            assertNull(storage.read())
        }
    }

    @Test
    fun confirmedRemovalRejectsLateDecodeAndPreservesAnotherMembersLease() {
        val cache = DiscoveryPortraitPhotos()
        val oldPhoto = DiscoveryPhotoKey("first", "removed", null)
        val replacement = DiscoveryPhotoKey("first", "replacement", null)
        val other = DiscoveryPhotoKey("second", "other", null)
        val photo = LeasedDiscoveryPhoto(Bitmap.createBitmap(8, 8, Bitmap.Config.ARGB_8888), SystemClock.elapsedRealtime() + 60_000)
        val revision = cache.revision("first")
        val otherRevision = cache.revision("second")
        cache.begin(oldPhoto)
        assertTrue(cache.store(other, photo, otherRevision))
        cache.retainAuthorizedMedia("first", setOf("replacement"))
        assertFalse(cache.store(oldPhoto, photo, revision))
        cache.finish(oldPhoto)
        assertTrue(cache.store(replacement, photo, cache.revision("first")))
        assertNotNull(cache[other])
        assertEquals(otherRevision, cache.revision("second"))
        cache.invalidateMember("first")
        assertNull(cache[replacement])
        assertNotNull(cache[other])
        cache.clear()
        assertNull(cache[other])
        assertFalse(cache.store(other, photo, otherRevision))
    }

    private fun awaitText(text: String) {
        compose.waitUntil(6_000) { compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty() }
    }
}
