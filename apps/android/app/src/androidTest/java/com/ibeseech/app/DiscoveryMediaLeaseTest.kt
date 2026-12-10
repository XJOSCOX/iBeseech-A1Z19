package com.ibeseech.app

import android.graphics.Bitmap
import android.os.SystemClock
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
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
    fun firstPhotoRecoversOnForegroundReturnWithoutAnExistingLease() {
        val storage = MediaSessionStorage()
        val sessionId = checkNotNull(storage.read()).sessionId
        val bytes = fixturePhoto()
        val reads = AtomicInteger()
        val offline = AtomicBoolean(true)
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
                    return DiscoveryPhotoDownload(bytes, 60)
                }
            }
        val sessions = EntrySessions(api, storage)
        val cache = DiscoveryPortraitPhotos()
        val viewerLifecycle =
            compose.runOnUiThread {
                object : LifecycleOwner {
                    override val lifecycle = LifecycleRegistry(this).apply { currentState = Lifecycle.State.RESUMED }
                }
            }
        compose.setContent {
            CompositionLocalProvider(LocalLifecycleOwner provides viewerLifecycle) {
                val state =
                    discoveryPhotoState(
                        sessions,
                        sessionId,
                        "member",
                        "photo",
                        null,
                        portraitPhotos = cache,
                        renewWhileVisible = true,
                    )
                if (state.bitmap != null) {
                    Text("First photo delivered")
                } else if (!state.loading) {
                    Text("First photo unavailable")
                }
            }
        }
        awaitText("First photo unavailable")
        assertEquals(2, reads.get())
        compose.runOnIdle {
            assertNull(cache[DiscoveryPhotoKey("member", "photo", null)])
            viewerLifecycle.lifecycle.currentState = Lifecycle.State.STARTED
            offline.set(false)
            viewerLifecycle.lifecycle.currentState = Lifecycle.State.RESUMED
        }
        awaitText("First photo delivered")
        assertEquals(3, reads.get())
    }

    @Test
    fun anOpenPhotoRenewsHidesOfflineAndRecoversOnForegroundReturn() {
        val storage = MediaSessionStorage()
        val sessionId = checkNotNull(storage.read()).sessionId
        val bytes = fixturePhoto()
        val reads = AtomicInteger()
        val offline = AtomicBoolean()
        val replacement = CompletableDeferred<Unit>()
        val api =
            object : EntryAuthApi by SyntheticEntryAuth {
                override suspend fun discoveryPhoto(
                    access: String,
                    memberId: String,
                    mediaId: String,
                    selectedSlot: Int?,
                ): DiscoveryPhotoDownload {
                    val number = reads.incrementAndGet()
                    if (offline.get()) throw AuthException(AuthFailure.Network)
                    if (number == 2) replacement.await()
                    return DiscoveryPhotoDownload(bytes, 8)
                }
            }
        val sessions = EntrySessions(api, storage)
        val cache = DiscoveryPortraitPhotos()
        val cacheKey = DiscoveryPhotoKey("member", "photo", null)
        val viewerLifecycle =
            compose.runOnUiThread {
                object : LifecycleOwner {
                    override val lifecycle = LifecycleRegistry(this).apply { currentState = Lifecycle.State.RESUMED }
                }
            }
        compose.setContent {
            CompositionLocalProvider(LocalLifecycleOwner provides viewerLifecycle) {
                val state =
                    discoveryPhotoState(
                        sessions,
                        sessionId,
                        "member",
                        "photo",
                        null,
                        portraitPhotos = cache,
                        renewWhileVisible = true,
                    )
                Text(if (state.bitmap == null) "Photo hidden" else "Photo delivered")
            }
        }

        awaitText("Photo delivered")
        val original = compose.runOnIdle { checkNotNull(cache[cacheKey]).deadline }
        compose.waitUntil(10_000) { reads.get() == 2 }
        compose.onNodeWithText("Photo delivered").assertIsDisplayed()
        replacement.complete(Unit)
        compose.waitUntil(3_000) { compose.runOnIdle { (cache[cacheKey]?.deadline ?: 0L) > original } }
        offline.set(true)
        compose.waitUntil(5_000) { SystemClock.elapsedRealtime() > original }
        compose.onNodeWithText("Photo delivered").assertIsDisplayed()

        compose.waitUntil(12_000) { reads.get() >= 4 }
        awaitText("Photo hidden")
        assertEquals(4, reads.get())
        compose.runOnIdle {
            assertNull(cache[cacheKey])
            viewerLifecycle.lifecycle.currentState = Lifecycle.State.STARTED
            offline.set(false)
            viewerLifecycle.lifecycle.currentState = Lifecycle.State.RESUMED
        }
        awaitText("Photo delivered")
        assertEquals(5, reads.get())
    }

    @Test
    fun confirmedRemovalRejectsLateDecodeAndPreservesAnotherMembersLease() {
        val cache = DiscoveryPortraitPhotos()
        val oldPhoto = DiscoveryPhotoKey("first", "removed", null)
        val anotherSlot = oldPhoto.copy(slot = 2)
        val pendingSlot = oldPhoto.copy(slot = 3)
        val replacement = DiscoveryPhotoKey("first", "replacement", null)
        val remoteReplacement = replacement.copy(slot = 2)
        val other = DiscoveryPhotoKey("second", "other", null)
        val photo = LeasedDiscoveryPhoto(Bitmap.createBitmap(8, 8, Bitmap.Config.ARGB_8888), SystemClock.elapsedRealtime() + 60_000)
        val revision = cache.revision(oldPhoto)
        val otherRevision = cache.revision(other)
        cache.begin(oldPhoto)
        cache.begin(pendingSlot)
        val pendingRevision = cache.revision(pendingSlot)
        assertTrue(cache.store(anotherSlot, photo, cache.revision(anotherSlot)))
        assertTrue(cache.store(other, photo, otherRevision))
        assertTrue(cache.store(remoteReplacement, photo, cache.revision(remoteReplacement)))
        cache.retainProfileMedia("first", setOf("replacement"))
        assertNull(cache[anotherSlot])
        assertFalse(cache.store(oldPhoto, photo, revision))
        assertFalse(cache.store(pendingSlot, photo, pendingRevision))
        cache.finish(oldPhoto)
        cache.finish(pendingSlot)
        assertTrue(cache.store(replacement, photo, cache.revision(replacement)))
        assertNotNull(cache[other])
        assertEquals(otherRevision, cache.revision(other))
        cache.invalidateProfile("first", null)
        assertNull(cache[replacement])
        assertNotNull(cache[remoteReplacement])
        assertNotNull(cache[other])
        cache.clear()
        assertNull(cache[other])
        assertFalse(cache.store(other, photo, otherRevision))
    }

    @Test
    fun confirmedMediaLossHidesConcurrentViewsAcrossSlotsAndPreservesOtherPhotos() = verifyScopedLoss(profileUnavailable = false)

    @Test
    fun confirmedProfileLossHidesAllPhotosInTheCheckedSlotOnly() = verifyScopedLoss(profileUnavailable = true)

    private fun verifyScopedLoss(profileUnavailable: Boolean) {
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
                    if (mediaId == "other" || selectedSlot == 4) return DiscoveryPhotoDownload(bytes, 60)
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
                            else -> if (profileUnavailable) null else listOf(DiscoveryMedia("other", "photo"))
                        }
                    val profile = media?.let { DiscoveryProfile("member", "Fixture", 30, it) }
                    return DiscoveryPage(1, listOfNotNull(profile), null)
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
            val remotePhoto = discoveryPhotoState(sessions, sessionId, "member", "photo", 4, portraitPhotos = cache)
            if (remotePhoto.bitmap != null) Text("Remote shared photo")
            val remoteSibling = discoveryPhotoState(sessions, sessionId, "member", "other", 4, portraitPhotos = cache)
            if (remoteSibling.bitmap != null) Text("Remote other photo")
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
            awaitCount("Other photo", 1)
            awaitCount("Remote shared photo", 1)
            awaitCount("Remote other photo", 1)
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
            awaitCount("Other photo", if (profileUnavailable) 0 else 1)
            awaitCount("Remote shared photo", if (profileUnavailable) 1 else 0)
            awaitCount("Remote other photo", 1)
            assertEquals(3, checks.get())
            compose.runOnIdle {
                assertNull(cache[DiscoveryPhotoKey("member", "photo", 3)])
                assertEquals(!profileUnavailable, cache[DiscoveryPhotoKey("member", "other", 3)] != null)
                assertEquals(profileUnavailable, cache[DiscoveryPhotoKey("member", "photo", 4)] != null)
                assertNotNull(cache[DiscoveryPhotoKey("member", "other", 4)])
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
