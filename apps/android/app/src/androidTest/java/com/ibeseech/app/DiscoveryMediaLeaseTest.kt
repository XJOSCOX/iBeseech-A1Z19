package com.ibeseech.app

import android.graphics.Bitmap
import android.os.SystemClock
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.DiscoveryMedia
import com.ibeseech.app.feature.entry.DiscoveryPage
import com.ibeseech.app.feature.entry.DiscoveryPhotoDownload
import com.ibeseech.app.feature.entry.DiscoveryPhotoKey
import com.ibeseech.app.feature.entry.DiscoveryPortraitPhotos
import com.ibeseech.app.feature.entry.DiscoveryProfile
import com.ibeseech.app.feature.entry.DiscoveryQuery
import com.ibeseech.app.feature.entry.EntryAuthApi
import com.ibeseech.app.feature.entry.EntrySessions
import com.ibeseech.app.feature.entry.LeasedDiscoveryPhoto
import com.ibeseech.app.feature.entry.SessionCredentials
import com.ibeseech.app.feature.entry.SessionStorage
import com.ibeseech.app.feature.entry.discoveryPhotoState
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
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
        val storage = MediaSessionStorage()
        val credentials = checkNotNull(storage.read())
        val bytes = fixturePhoto()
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
        val revision = cache.revision(oldPhoto)
        val otherRevision = cache.revision(other)
        cache.begin(oldPhoto)
        assertTrue(cache.store(other, photo, otherRevision))
        cache.invalidateMember("first", setOf("replacement"))
        assertFalse(cache.store(oldPhoto, photo, revision))
        cache.finish(oldPhoto)
        assertTrue(cache.store(replacement, photo, cache.revision(replacement)))
        assertNotNull(cache[other])
        assertEquals(otherRevision, cache.revision(other))
        cache.invalidateMember("first")
        assertNull(cache[replacement])
        assertNotNull(cache[other])
        cache.clear()
        assertNull(cache[other])
        assertFalse(cache.store(other, photo, otherRevision))
    }

    @Test
    fun confirmedMediaLossHidesConcurrentViewsWithoutInvalidatingAnotherPhoto() {
        val storage = MediaSessionStorage()
        val sessionId = checkNotNull(storage.read()).sessionId
        val bytes = fixturePhoto()
        val reads = AtomicInteger()
        val checks = AtomicInteger()
        val gates = List(5) { CompletableDeferred<Unit>() }
        val lateFinished = AtomicBoolean()
        val api =
            object : EntryAuthApi by SyntheticEntryAuth {
                override suspend fun discoveryPhoto(
                    access: String,
                    memberId: String,
                    mediaId: String,
                    selectedSlot: Int?,
                ): DiscoveryPhotoDownload {
                    if (mediaId == "other") return DiscoveryPhotoDownload(bytes, 60)
                    val attempt = reads.getAndIncrement()
                    when (attempt) {
                        0 -> {
                            gates[0].await()
                        }

                        in 1..3 -> {
                            gates[attempt].await()
                            throw AuthException(AuthFailure.DiscoveryMediaUnavailable)
                        }

                        4 -> {
                            withContext(NonCancellable) {
                                gates[4].await()
                                lateFinished.set(true)
                            }
                        }
                    }
                    return DiscoveryPhotoDownload(bytes, 60)
                }

                override suspend fun discoveryQuery(
                    access: String,
                    query: DiscoveryQuery,
                ): DiscoveryPage {
                    check(query.detailId == "member" && query.selectedSlot == 3 && query.filters.isEmpty())
                    val media =
                        when (checks.incrementAndGet()) {
                            1 -> listOf(DiscoveryMedia("photo", "photo"), DiscoveryMedia("other", "photo"))
                            2 -> throw AuthException(AuthFailure.RateLimited)
                            else -> listOf(DiscoveryMedia("other", "photo"))
                        }
                    return DiscoveryPage(1, listOf(DiscoveryProfile("member", "Fixture", 30, media)), null)
                }
            }
        val cache = DiscoveryPortraitPhotos()
        val sessions = EntrySessions(api, storage)
        val viewCount = mutableIntStateOf(5)
        val retry = mutableIntStateOf(0)
        compose.setContent {
            for (index in 0 until viewCount.intValue) {
                key(index) {
                    val state = discoveryPhotoState(sessions, sessionId, "member", "photo", 3, retry.intValue, cache)
                    Text(
                        if (state.bitmap != null) {
                            "Shared photo"
                        } else if (state.loading) {
                            "Loading photo"
                        } else {
                            "Hidden photo"
                        },
                    )
                }
            }
            val sibling = discoveryPhotoState(sessions, sessionId, "member", "other", 3, portraitPhotos = cache)
            if (sibling.bitmap != null) Text("Other photo")
        }

        fun awaitCount(
            text: String,
            expected: Int,
        ) {
            compose.waitUntil(6_000) { compose.onAllNodesWithText(text).fetchSemanticsNodes().size == expected }
        }

        try {
            compose.waitUntil(6_000) { reads.get() == 5 }
            gates[0].complete(Unit)
            awaitCount("Shared photo", 1)
            compose.runOnIdle { viewCount.intValue = 6 }
            awaitCount("Shared photo", 2)
            assertEquals(5, reads.get())

            gates[1].complete(Unit)
            awaitCount("Hidden photo", 1)
            awaitCount("Shared photo", 2)
            assertEquals(1, checks.get())

            gates[2].complete(Unit)
            awaitCount("Hidden photo", 2)
            awaitCount("Shared photo", 2)
            assertEquals(2, checks.get())

            gates[3].complete(Unit)
            awaitCount("Hidden photo", 6)
            compose.onNodeWithText("Other photo").assertExists()
            assertEquals(3, checks.get())
            compose.runOnIdle {
                assertNull(cache[DiscoveryPhotoKey("member", "photo", 3)])
                assertNotNull(cache[DiscoveryPhotoKey("member", "other", 3)])
                assertNotNull(storage.read())
            }

            gates[4].complete(Unit)
            compose.waitUntil(6_000) { lateFinished.get() }
            awaitCount("Hidden photo", 6)
            assertEquals(5, reads.get())

            compose.runOnIdle {
                viewCount.intValue = 1
                retry.intValue++
            }
            awaitCount("Shared photo", 1)
            assertEquals(6, reads.get())
        } finally {
            gates.forEach { it.complete(Unit) }
        }
    }

    private class MediaSessionStorage : SessionStorage {
        @Volatile
        private var value: SessionCredentials? =
            SessionCredentials(
                "synthetic-access",
                "synthetic-refresh",
                UUID.randomUUID().toString(),
                Instant.now().plusSeconds(600).toString(),
                Instant.now().plusSeconds(1_200).toString(),
            )

        override fun read() = value

        override fun replace(credentials: SessionCredentials) {
            value = credentials
        }

        override fun clear() {
            value = null
        }
    }

    private fun fixturePhoto() =
        ByteArrayOutputStream().use { output ->
            val bitmap = Bitmap.createBitmap(16, 24, Bitmap.Config.ARGB_8888)
            try {
                check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, output))
                output.toByteArray()
            } finally {
                bitmap.recycle()
            }
        }

    private fun awaitText(text: String) {
        compose.waitUntil(6_000) { compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty() }
    }
}
