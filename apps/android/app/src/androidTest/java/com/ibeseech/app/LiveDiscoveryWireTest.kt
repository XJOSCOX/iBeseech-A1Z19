package com.ibeseech.app

import android.graphics.Bitmap
import android.os.SystemClock
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.test.platform.app.InstrumentationRegistry
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.feature.entry.AccountRouting
import com.ibeseech.app.feature.entry.ActiveSession
import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.DatingPreferenceEditor
import com.ibeseech.app.feature.entry.DiscoveryCapabilities
import com.ibeseech.app.feature.entry.DiscoveryDistance
import com.ibeseech.app.feature.entry.DiscoveryFeedState
import com.ibeseech.app.feature.entry.DiscoveryLocationLimits
import com.ibeseech.app.feature.entry.DiscoveryMedia
import com.ibeseech.app.feature.entry.DiscoveryPage
import com.ibeseech.app.feature.entry.DiscoveryPaging
import com.ibeseech.app.feature.entry.DiscoveryPhotoDownload
import com.ibeseech.app.feature.entry.DiscoveryPolicy
import com.ibeseech.app.feature.entry.DiscoveryPortraitPhotos
import com.ibeseech.app.feature.entry.DiscoveryProfile
import com.ibeseech.app.feature.entry.DiscoveryProfileOrder
import com.ibeseech.app.feature.entry.DiscoveryQuery
import com.ibeseech.app.feature.entry.DiscoveryScreen
import com.ibeseech.app.feature.entry.EntryAuthApi
import com.ibeseech.app.feature.entry.EntrySessions
import com.ibeseech.app.feature.entry.OnboardingEditor
import com.ibeseech.app.feature.entry.SessionCredentials
import com.ibeseech.app.feature.entry.SessionStorage
import com.ibeseech.app.feature.entry.realtime.RealtimeConnectionManager
import com.ibeseech.app.feature.entry.realtime.RealtimeSocket
import com.ibeseech.app.feature.entry.realtime.RealtimeTransport
import com.ibeseech.app.feature.entry.realtime.SocketInput
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.time.Instant
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

class LiveDiscoveryWireTest {
    @get:Rule val compose = createComposeRule()

    @Test
    fun emptyDiscoveryReconcilesAndConfirmedRemovalClearsTheActiveCard() = exerciseDiscovery(searchMode = false)

    @Test
    fun visibleSearchRechecksAnExistingResultWithoutAnInvalidation() = exerciseDiscovery(searchMode = true)

    @Test
    fun firstDiscoverPageRecoversWithoutRefetchingCapabilities() = exerciseDiscovery(searchMode = false, failInitialPage = true)

    @Test
    fun firstSearchPageRecoversWithoutRefetchingCapabilities() = exerciseDiscovery(searchMode = true, failInitialPage = true)

    @Test
    fun visiblePortraitDeliveryStartsBeforeHiddenSwipePreview() = exerciseDiscovery(searchMode = false, prioritizePortrait = true)

    @Test
    fun retryInProgressReplacesThePreviousLoadError() = exerciseDiscovery(searchMode = false, recoverInitialPageLive = true)

    private fun exerciseDiscovery(
        searchMode: Boolean,
        failInitialPage: Boolean = false,
        prioritizePortrait: Boolean = false,
        recoverInitialPageLive: Boolean = false,
    ) {
        val instrument = InstrumentationRegistry.getInstrumentation()
        val eligible = AtomicBoolean(searchMode || failInitialPage || prioritizePortrait || recoverInitialPageLive)
        val firstPhotoStarted = AtomicBoolean()
        val hiddenPhotoStarted = AtomicBoolean()
        val releasePhoto = CompletableDeferred<Unit>()
        val initialPageFailure = AtomicBoolean(failInitialPage)
        val initialPageAttempts = AtomicInteger()
        val capabilityReads = AtomicInteger()
        val liveReads = AtomicInteger()
        val firstPages = AtomicInteger()
        val failNextLivePage = AtomicBoolean()
        val detailReads = AtomicInteger()
        val recoveringPage = CompletableDeferred<Unit>()
        val sid = UUID.randomUUID().toString()
        val accountId = UUID.randomUUID().toString()
        val expires = Instant.now().plusSeconds(300).toString()
        val storage =
            object : SessionStorage {
                override fun read() = SessionCredentials("synthetic-access", "synthetic-refresh", sid, expires, expires)

                override fun replace(credentials: SessionCredentials) = error("Unexpected rotation")

                override fun clear() = error("Unexpected sign-out")
            }
        val api =
            object : EntryAuthApi by SyntheticEntryAuth {
                override suspend fun restore(access: String) = ActiveSession("active", accountId, sid, expires, AccountRouting.Dashboard)

                override suspend fun discoveryCapabilities(access: String): DiscoveryCapabilities {
                    capabilityReads.incrementAndGet()
                    return DiscoveryCapabilities(
                        revision = 1,
                        policy =
                            DiscoveryPolicy(
                                "enabled",
                                emptyList(),
                                DiscoveryPaging(10, 20),
                                DiscoveryProfileOrder(emptyList()),
                                DiscoveryLocationLimits(emptyMap()),
                                emptyMap(),
                                DiscoveryDistance(listOf(5, 25)),
                            ),
                        tier = "free",
                        selectedLocations = emptyList(),
                        locationReady = true,
                    )
                }

                override suspend fun discoveryPhoto(
                    access: String,
                    memberId: String,
                    mediaId: String,
                    selectedSlot: Int?,
                ): DiscoveryPhotoDownload {
                    if (memberId == "candidate") {
                        firstPhotoStarted.set(true)
                        releasePhoto.await()
                    } else {
                        hiddenPhotoStarted.set(true)
                    }
                    val bytes = ByteArrayOutputStream()
                    val bitmap = Bitmap.createBitmap(8, 8, Bitmap.Config.ARGB_8888)
                    try {
                        bitmap.compress(Bitmap.CompressFormat.PNG, 100, bytes)
                    } finally {
                        bitmap.recycle()
                    }
                    return DiscoveryPhotoDownload(bytes.toByteArray(), 60)
                }

                override suspend fun discoveryQuery(
                    access: String,
                    query: DiscoveryQuery,
                ): DiscoveryPage {
                    if (!query.live && query.detailId == null) {
                        val attempt = initialPageAttempts.incrementAndGet()
                        if (initialPageFailure.compareAndSet(true, false) || (recoverInitialPageLive && attempt <= 2)) {
                            throw AuthException(AuthFailure.Timeout)
                        }
                    }
                    if (query.live) {
                        liveReads.incrementAndGet()
                        if (recoverInitialPageLive) recoveringPage.await()
                    }
                    if (query.live && query.detailId == null && failNextLivePage.compareAndSet(true, false)) {
                        throw AuthException(AuthFailure.Unavailable)
                    }
                    if (query.detailId == null) firstPages.incrementAndGet() else detailReads.incrementAndGet()
                    if (prioritizePortrait) {
                        return DiscoveryPage(
                            1,
                            listOf(
                                DiscoveryProfile("candidate", "Live fixture", 35, listOf(DiscoveryMedia("primary-photo", "photo"))),
                                DiscoveryProfile("next", "Next fixture", 35, listOf(DiscoveryMedia("preview-photo", "photo"))),
                            ),
                            null,
                        )
                    }
                    return DiscoveryPage(
                        1,
                        if (eligible.get()) listOf(DiscoveryProfile("candidate", "Live fixture", 35, emptyList())) else emptyList(),
                        null,
                    )
                }
            }
        val sessions = EntrySessions(api, storage)
        runBlocking { assertTrue(sessions.restore()?.sessionId == sid) }
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
        val stream = UUID.randomUUID().toString()
        val epoch = UUID.randomUUID().toString()
        val socket =
            object : RealtimeSocket {
                override val input = Channel<SocketInput>(8)

                override fun send(text: String): Boolean {
                    if (text.contains("subscribe") && !text.contains("unsubscribe")) {
                        input.trySend(
                            SocketInput.Text(
                                """{"v":1,"kind":"control","type":"subscribed","scope":"sync","stream":"$stream","epoch":"$epoch"}""",
                            ),
                        )
                    }
                    return true
                }

                override fun cancel() {
                    input.cancel()
                }
            }
        var realtime: RealtimeConnectionManager? = null
        val feed = DiscoveryFeedState(DiscoveryPortraitPhotos())
        try {
            instrument.runOnMainSync {
                realtime =
                    RealtimeConnectionManager(
                        scope,
                        sessions.realtimeAuthority,
                        MutableStateFlow(true),
                        MutableStateFlow("fixture"),
                        RealtimeTransport {
                            socket.input.trySend(
                                SocketInput.Text("""{"v":1,"kind":"control","type":"welcome","at":"2026-12-05T00:00:00Z"}"""),
                            )
                            socket
                        },
                        { false },
                    )
            }
            compose.setContent {
                IbeseechTheme {
                    DiscoveryScreen(
                        sessions,
                        sid,
                        searchMode,
                        0,
                        { error("Fixture session rejected") },
                        feed,
                        scope,
                        OnboardingEditor { error("Discovery may not mutate onboarding") },
                        DatingPreferenceEditor { error("Discovery may not mutate preferences") },
                        {},
                        null,
                        {},
                        false,
                        {},
                        {},
                        {},
                        realtime = realtime.takeUnless { searchMode || failInitialPage || prioritizePortrait },
                    )
                }
            }
            val emptyText = instrument.targetContext.getString(R.string.discovery_empty)

            fun waitFor(
                text: String,
                timeoutMs: Long = 10_000,
            ) {
                compose.waitUntil(timeoutMs) {
                    compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()
                }
            }

            fun invalidate() {
                assertTrue(
                    socket.input
                        .trySend(
                            SocketInput.Text(
                                """{"v":1,"kind":"control","type":"resync.required","stream":"$stream","epoch":"$epoch"}""",
                            ),
                        ).isSuccess,
                )
            }
            if (recoverInitialPageLive) {
                val retry = "discovery-search-again"
                compose.waitUntil(10_000) { compose.onAllNodesWithTag(retry).fetchSemanticsNodes().isNotEmpty() }
                assertEquals(2, initialPageAttempts.get())
                compose.waitUntil(10_000) { feed.hasRealtimeScope }
                invalidate()
                compose.waitUntil(10_000) { liveReads.get() == 1 }
                try {
                    compose.waitForIdle()
                    assertTrue(compose.onAllNodesWithTag(retry).fetchSemanticsNodes().isEmpty())
                } finally {
                    recoveringPage.complete(Unit)
                }
                waitFor("Live fixture")
                return
            }
            if (prioritizePortrait) {
                compose.waitUntil(10_000) { firstPhotoStarted.get() }
                compose.waitForIdle()
                assertTrue(!hiddenPhotoStarted.get())
                releasePhoto.complete(Unit)
                compose.waitUntil(10_000) {
                    compose.onAllNodesWithTag("discovery-portrait-photo").fetchSemanticsNodes().isNotEmpty()
                }
                compose.waitUntil(10_000) { hiddenPhotoStarted.get() }
                return
            }
            if (failInitialPage) {
                waitFor("Live fixture")
                assertEquals(2, initialPageAttempts.get())
                assertEquals(1, capabilityReads.get())
                return
            }
            if (searchMode) {
                waitFor("Live fixture")
                val impressions = firstPages.get()
                eligible.set(false)
                waitFor(emptyText, 40_000)
                assertTrue(detailReads.get() > 0)
                assertEquals(impressions, firstPages.get())
                return
            }
            waitFor(emptyText)
            compose.waitUntil(10_000) { feed.hasRealtimeScope }
            eligible.set(true)
            failNextLivePage.set(true)
            val start = SystemClock.elapsedRealtime()
            invalidate()
            waitFor("Live fixture")
            assertTrue(!failNextLivePage.get())
            val beforeRemoval = liveReads.get()
            eligible.set(false)
            invalidate()
            waitFor(emptyText)
            assertTrue(liveReads.get() > beforeRemoval)
            android.util.Log.i("DiscoveryFixture", "Synthetic UI appearance and removal ms=" + (SystemClock.elapsedRealtime() - start))
        } finally {
            instrument.runOnMainSync {
                realtime?.cancel()
                scope.cancel()
            }
        }
    }
}
