package com.ibeseech.app

import com.ibeseech.app.feature.entry.realtime.RealtimeConnectionManager
import com.ibeseech.app.feature.entry.realtime.RealtimeCredential
import com.ibeseech.app.feature.entry.realtime.RealtimeFeature
import com.ibeseech.app.feature.entry.realtime.RealtimeFeatureWork
import com.ibeseech.app.feature.entry.realtime.RealtimeMessage
import com.ibeseech.app.feature.entry.realtime.RealtimeRetry
import com.ibeseech.app.feature.entry.realtime.RealtimeScope
import com.ibeseech.app.feature.entry.realtime.RealtimeSocket
import com.ibeseech.app.feature.entry.realtime.RealtimeStatus
import com.ibeseech.app.feature.entry.realtime.RealtimeTransport
import com.ibeseech.app.feature.entry.realtime.RealtimeWire
import com.ibeseech.app.feature.entry.realtime.SocketInput
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class RealtimeConnectionTest {
    @Test
    fun multiplexesWithOneSocketAndRotatesOwnershipOnHandoffAndBackground() =
        runBlocking {
            val fixture = Fixture(this)
            try {
                fixture.network.value = "wifi"
                fixture.foreground.value = true
                val first = fixture.open(1)
                first.welcome()
                first.expect("subscribe", "account")
                val sync = fixture.manager.register(RealtimeScope.Sync, fixture.feature)
                first.expect("subscribe", "sync")
                first.subscribed()
                first.subscribed("sync", SYNC_STREAM)
                eventually { fixture.reconciled == 1 }
                assertEquals(1, fixture.sockets.size)
                sync.close()
                first.expect("unsubscribe", SYNC_STREAM)
                fixture.network.value = "mobile"
                val second = fixture.open(2)
                assertTrue(first.cancelled)
                fixture.foreground.value = false
                eventually { second.cancelled }
                assertEquals(RealtimeStatus.Idle, fixture.manager.status.value)
                fixture.foreground.value = true
                val third = fixture.open(3)
                fixture.authority.value = fixture.credential("same-session")
                val fourth = fixture.open(4)
                assertTrue(third.cancelled)
                assertSame(fixture.authority.value, fourth.credential)
                fixture.authority.value = null
                eventually { fourth.cancelled }
            } finally {
                fixture.manager.cancel()
            }
        }

    @Test
    fun missingCursorReconcilesBeforeSyncCompleteAndDeduplicatesOrderedReceipts() =
        runBlocking {
            val fixture = Fixture(this)
            try {
                val socket = fixture.start()
                socket.welcome()
                socket.expect("subscribe", "account")
                socket.subscribed()
                val rest = CompletableDeferred<Boolean>()
                fixture.result = { rest.await() }
                socket.boundary(20)
                eventually { fixture.reconciled == 1 }
                assertFalse(socket.sent.any { it.contains("sync.complete") })
                rest.complete(true)
                socket.expect("sync.complete", "20")
                socket.acknowledged(20)
                socket.durable(21)
                socket.expect("ack", "21")
                socket.durable(21)
                delay(30)
                assertEquals(listOf(21L), fixture.receipts)
                socket.acknowledged(21)
                delay(20)
                socket.durable(23)
                val recovered = fixture.open(2)
                assertTrue(socket.cancelled)
                recovered.welcome()
                recovered.expect("subscribe", "account")
                assertFalse(recovered.sent.any { it.contains("cursor") })
                recovered.subscribed()
                recovered.boundary(23)
                recovered.expect("sync.complete", "23")
            } finally {
                fixture.manager.cancel()
            }
        }

    @Test
    fun retainsOnlyAcknowledgedCursorAcrossDeploymentAndHandlesExpiredHistory() =
        runBlocking {
            val fixture = Fixture(this)
            try {
                val socket = fixture.start()
                socket.welcome()
                socket.expect("subscribe", "account")
                socket.subscribed()
                socket.boundary(5)
                socket.expect("sync.complete", "5")
                socket.acknowledged(5)
                socket.durable(6)
                socket.expect("ack", "6")
                socket.offer(SocketInput.Closed(1001))
                val replacement = fixture.open(2)
                replacement.welcome()
                replacement.expect("subscribe", CURSOR)
                replacement.subscribed()
                replacement.boundary(100)
                replacement.expect("sync.complete", "100")
                replacement.durable(101)
                replacement.expect("ack", "101")
                assertEquals(listOf(6L, 101L), fixture.receipts)
            } finally {
                fixture.manager.cancel()
            }
        }

    @Test
    fun replacementHandlerDoesNotInheritAnotherHandlersCursor() =
        runBlocking {
            val fixture = Fixture(this)
            try {
                val first = fixture.start()
                first.welcome()
                first.expect("subscribe", "account")
                first.subscribed()
                first.boundary(5)
                first.expect("sync.complete", "5")
                first.acknowledged(5)
                first.durable(6)
                first.expect("ack", "6")
                fixture.foreground.value = false
                eventually { first.cancelled }
                val newFeature = fixture.manager.register(RealtimeScope.Account, object : RealtimeFeature by fixture.feature {})
                try {
                    fixture.foreground.value = true
                    val replacement = fixture.open(2)
                    replacement.welcome()
                    replacement.expect("subscribe", "account")
                    assertFalse(replacement.sent.any { it.contains("cursor") })
                    replacement.subscribed()
                    replacement.boundary(5)
                    replacement.expect("sync.complete", "5")
                    replacement.durable(6)
                    replacement.expect("ack", "6")
                    assertEquals(listOf(6L, 6L), fixture.receipts)
                } finally {
                    newFeature.close()
                }
            } finally {
                fixture.manager.cancel()
            }
        }

    @Test
    fun failedRestCannotAcknowledgeBoundaryAndReconnectRetriesIt() =
        runBlocking {
            val fixture = Fixture(this)
            try {
                fixture.result = { throw java.io.IOException("fixture transport unavailable") }
                val socket = fixture.start()
                socket.welcome()
                socket.expect("subscribe", "account")
                socket.subscribed()
                socket.boundary(8)
                val replacement = fixture.open(2)
                assertFalse(socket.sent.any { it.contains("sync.complete") })
                fixture.result = { true }
                replacement.welcome()
                replacement.expect("subscribe", "account")
                replacement.subscribed()
                replacement.boundary(8)
                replacement.expect("sync.complete", "8")
            } finally {
                fixture.manager.cancel()
            }
        }

    @Test
    fun retiredAccountCannotFinishDelayedSnapshotAcrossSwitch() =
        runBlocking {
            val fixture = Fixture(this)
            val late = CompletableDeferred<Boolean>()
            try {
                fixture.result = { withContext(NonCancellable) { late.await() } }
                val old = fixture.start()
                old.welcome()
                old.expect("subscribe", "account")
                old.subscribed()
                old.boundary(7)
                eventually { fixture.reconciled == 1 }
                fixture.authority.value = fixture.credential("next-account")
                val second = fixture.open(2)
                assertTrue(old.cancelled)
                second.welcome()
                second.expect("subscribe", "account")
                assertFalse(second.sent.any { it.contains("cursor") })
                late.complete(true)
                delay(30)
                assertFalse(old.sent.any { it.contains("sync.complete") })
            } finally {
                late.complete(true)
                fixture.manager.cancel()
            }
        }

    @Test
    fun serverRetrySurvivesHandoffAndUnsupportedProtocolUsesRest() =
        runBlocking {
            val fixture = Fixture(this)
            try {
                val socket = fixture.start()
                socket.offer(SocketInput.Failed(429, 1))
                eventually { socket.cancelled }
                fixture.network.value = "mobile"
                delay(500)
                assertEquals(1, fixture.sockets.size)
                val second = fixture.open(2)
                second.offer(SocketInput.Failed(404, null))
                eventually { second.cancelled && fixture.manager.status.value == RealtimeStatus.Rest }
                fixture.network.value = "wifi"
                fixture.foreground.value = false
                delay(20)
                fixture.foreground.value = true
                delay(320)
                assertEquals(2, fixture.sockets.size)
            } finally {
                fixture.manager.cancel()
            }
        }

    @Test
    fun confirmedSocketRevocationRechecksExistingCustodyOnce() =
        runBlocking {
            val fixture = Fixture(this)
            try {
                val socket = fixture.start()
                socket.offer(SocketInput.Closed(4401))
                eventually { fixture.verifications == 1 && socket.cancelled }
                assertEquals(null, fixture.authority.value)
                delay(300)
                assertEquals(1, fixture.sockets.size)
            } finally {
                fixture.manager.cancel()
            }
        }

    @Test
    fun impossibleEpochAndMalformedOversizedPayloadsFailClosed() =
        runBlocking {
            assertEquals(RealtimeMessage.Unsupported, RealtimeWire.parse("x".repeat(16_385)))
            assertEquals(RealtimeMessage.Unsupported, RealtimeWire.parse("{"))
            assertEquals(RealtimeMessage.Unsupported, RealtimeWire.parse("""{"v":2,"kind":"control","type":"welcome"}"""))
            val fixture = Fixture(this)
            try {
                val socket = fixture.start()
                socket.welcome()
                socket.expect("subscribe", "account")
                socket.subscribed()
                socket.boundary(1)
                socket.expect("sync.complete", "1")
                socket.durable(2, epoch = STREAM)
                val replacement = fixture.open(2)
                assertTrue(socket.cancelled)
                assertTrue(fixture.receipts.isEmpty())
                replacement.offer(SocketInput.Invalid)
                eventually { fixture.manager.status.value == RealtimeStatus.Rest }
            } finally {
                fixture.manager.cancel()
            }
        }

    @Test
    fun stalledSocketExpiresWithoutStartingCredentialRefresh() =
        runBlocking {
            val fixture = Fixture(this)
            try {
                fixture.authority.value = RealtimeCredential("same-session", "fixture", Instant.now().plusMillis(600))
                fixture.foreground.value = true
                fixture.network.value = "wifi"
                val socket = fixture.open(1)
                eventually { socket.cancelled }
                assertEquals(0, fixture.verifications)
                assertEquals(RealtimeStatus.Idle, fixture.manager.status.value)
            } finally {
                fixture.manager.cancel()
            }
        }

    @Test
    fun prolongedOutageRecoversAutomaticallyWithLongerServerDeadline() =
        runBlocking {
            val clock = RetryClock()
            val fixture = Fixture(this, clock)
            try {
                fixture.start()
                val initial = listOf(500L, 1_000, 2_000, 4_000, 8_000, 16_000, 30_000)
                for ((index, interval) in initial.withIndex()) {
                    fixture.open(index + 1).offer(SocketInput.Failed(503, null))
                    clock.advanceRetry(interval)
                }
                fixture.open(8).offer(SocketInput.Failed(503, null))
                clock.advanceRetry(60_000)
                fixture.open(9).offer(SocketInput.Failed(429, 120))
                clock.advanceRetry(120_000)
                val recovered = fixture.open(10)
                recovered.welcome()
                recovered.expect("subscribe", "account")
                recovered.subscribed()
                recovered.boundary(7)
                recovered.expect("sync.complete", "7")
                recovered.acknowledged(7)
                recovered.durable(8)
                recovered.expect("ack", "8")
                assertEquals(listOf(8L), fixture.receipts)
                assertEquals("wifi", fixture.network.value)
            } finally {
                fixture.manager.cancel()
            }
        }

    @Test
    fun canceledRecoveryDoesNotBypassTheNextLowFrequencySlot() {
        val retry = RealtimeRetry { it }
        var now = 0L
        repeat(8) {
            retry.failed(now, 0, false)
            now += retry.remaining(now)
        }
        retry.started(now)
        // Simulate another network handoff before the recovery request returns.
        assertEquals(59_999L, retry.remaining(now + 1))
        assertEquals(0L, retry.remaining(now + 60_000))
    }

    @Test
    fun healthyRecoveryReleasesItsReservedSlotOnNetworkHandoff() =
        runBlocking {
            val clock = RetryClock()
            val fixture = Fixture(this, clock)
            try {
                fixture.start()
                for ((index, interval) in listOf(500L, 1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 60_000).withIndex()) {
                    fixture.open(index + 1).offer(SocketInput.Closed(1001))
                    clock.advanceRetry(interval)
                }
                val recovered = fixture.open(9)
                recovered.begin()
                recovered.expect("sync.complete", "1")
                recovered.acknowledged(1)
                recovered.durable(2)
                recovered.expect("ack", "2")
                clock.now += 30_000
                fixture.network.value = "mobile"
                fixture.open(10)
                assertTrue(recovered.cancelled)
            } finally {
                fixture.manager.cancel()
            }
        }

    @Test
    fun slowReconciliationFailuresEscalateUntilThirtyHealthySecondsAfterBoundary() =
        runBlocking {
            val clock = RetryClock()
            val fixture = Fixture(this, clock)
            try {
                fixture.start()
                for ((index, interval) in listOf(500L, 1_000, 2_000).withIndex()) {
                    val reconcile = CompletableDeferred<Boolean>()
                    fixture.result = { reconcile.await() }
                    val socket = fixture.open(index + 1)
                    socket.begin()
                    eventually { fixture.reconciled == index + 1 }
                    clock.now += 31_000
                    reconcile.complete(false)
                    clock.advanceRetry(interval)
                }
                fixture.result = { true }
                val short = fixture.open(4)
                short.begin()
                short.expect("sync.complete", "1")
                clock.now += 31_000
                // Sending sync.complete without the server checkpoint isn't a healthy stream.
                short.offer(SocketInput.Closed(1001))
                clock.advanceRetry(4_000)
                val healthy = fixture.open(5)
                healthy.begin()
                healthy.expect("sync.complete", "1")
                healthy.acknowledged(1)
                healthy.durable(2)
                healthy.expect("ack", "2")
                clock.now += 30_000
                healthy.offer(SocketInput.Closed(1001))
                clock.advanceRetry(500)
                assertTrue(fixture.open(6) !== healthy)
            } finally {
                fixture.manager.cancel()
            }
        }

    @Test
    fun slowSyncDoesNotDelayAccountOrderingOrRevocation() =
        runBlocking {
            val fixture = Fixture(this)
            val started = CompletableDeferred<Unit>()
            val blocked = CompletableDeferred<Boolean>()
            val sync =
                fixture.manager.register(
                    RealtimeScope.Sync,
                    object : RealtimeFeature {
                        override suspend fun reconcile(work: RealtimeFeatureWork): Boolean {
                            started.complete(Unit)
                            return blocked.await()
                        }
                    },
                )
            try {
                val socket = fixture.start()
                socket.begin()
                socket.expect("subscribe", "sync")
                socket.subscribed("sync", SYNC_STREAM)
                withTimeout(4_000) { started.await() }
                socket.expect("sync.complete", "1")
                socket.acknowledged(1)
                val deliveredAt = System.nanoTime()
                socket.durable(2)
                socket.durable(3)
                socket.expect("ack", "3")
                val elapsedMicros = (System.nanoTime() - deliveredAt) / 1_000
                println("RT3 synthetic pair while sync blocked: $elapsedMicros us")
                assertEquals(listOf(2L, 3L), fixture.receipts)
                assertFalse(blocked.isCompleted)
                socket.offer(SocketInput.Closed(4401))
                eventually { fixture.verifications == 1 && socket.cancelled }
            } finally {
                sync.close()
                fixture.manager.cancel()
            }
        }

    @Test
    fun replacedHandlerCannotDeliverQueuedOrLateResults() =
        runBlocking {
            val fixture = Fixture(this)
            val started = CompletableDeferred<Unit>()
            val late = CompletableDeferred<Unit>()
            val result = CompletableDeferred<Boolean>()
            var retiredCommits = 0
            val retired =
                fixture.manager.register(
                    RealtimeScope.Account,
                    object : RealtimeFeature {
                        override suspend fun reconcile(work: RealtimeFeatureWork): Boolean {
                            started.complete(Unit)
                            return withContext(NonCancellable) {
                                late.await()
                                work.commitIfCurrent { retiredCommits++ }.also { result.complete(it) }
                            }
                        }
                    },
                )
            try {
                val socket = fixture.start()
                socket.begin()
                withTimeout(4_000) { started.await() }
                socket.durable(2)
                val next = fixture.manager.register(RealtimeScope.Account, fixture.feature)
                try {
                    retired.close()
                    socket.expect("unsubscribe", STREAM)
                    socket.subscribed("account", ALTERNATE_STREAM)
                    socket.boundary(7, ALTERNATE_STREAM)
                    socket.expect("sync.complete", ALTERNATE_STREAM)
                    late.complete(Unit)
                    assertFalse(withTimeout(4_000) { result.await() })
                    assertEquals(0, retiredCommits)
                    assertFalse(socket.sent.any { it.contains("sync.complete") && !it.contains(ALTERNATE_STREAM) })
                    assertTrue(fixture.receipts.isEmpty())
                    assertEquals(1, fixture.sockets.size)
                } finally {
                    next.close()
                }
            } finally {
                late.complete(Unit)
                retired.close()
                fixture.manager.cancel()
            }
        }

    @Test
    fun laneOverflowRestartsFromAnAcknowledgedCheckpointOnly() =
        runBlocking {
            val fixture = Fixture(this)
            val block = CompletableDeferred<Boolean>()
            try {
                fixture.result = { block.await() }
                val first = fixture.start()
                first.begin()
                eventually { fixture.reconciled == 1 }
                for (revision in 2..10) first.durable(revision)
                val next = fixture.open(2)
                assertTrue(first.cancelled)
                assertTrue(fixture.receipts.isEmpty())
                assertFalse(first.sent.any { it.contains("sync.complete") })
                fixture.result = { true }
                next.begin()
                assertFalse(next.sent.any { it.contains("cursor") })
                next.expect("sync.complete", "1")
                first.durable(2)
                assertTrue(fixture.receipts.isEmpty())
            } finally {
                fixture.manager.cancel()
            }
        }

    @Test
    fun credentialExpiryFencesStalledFeatureResultsAndStopsRecovery() =
        runBlocking {
            val fixture = Fixture(this)
            val started = CompletableDeferred<Unit>()
            val late = CompletableDeferred<Unit>()
            val permitted = CompletableDeferred<Boolean>()
            var committed = false
            fixture.manager.register(
                RealtimeScope.Account,
                object : RealtimeFeature {
                    override suspend fun reconcile(work: RealtimeFeatureWork): Boolean {
                        started.complete(Unit)
                        return withContext(NonCancellable) {
                            late.await()
                            work.commitIfCurrent { committed = true }.also { permitted.complete(it) }
                        }
                    }
                },
            )
            try {
                fixture.authority.value = RealtimeCredential("same-session", "fixture", Instant.now().plusMillis(700))
                val socket = fixture.start()
                socket.begin()
                withTimeout(4_000) { started.await() }
                eventually { socket.cancelled && fixture.manager.status.value == RealtimeStatus.Idle }
                late.complete(Unit)
                assertFalse(withTimeout(4_000) { permitted.await() })
                assertFalse(committed)
                assertFalse(socket.sent.any { it.contains("sync.complete") })
                assertEquals(1, fixture.sockets.size)
            } finally {
                late.complete(Unit)
                fixture.manager.cancel()
            }
        }

    private class RetryClock {
        var now = 1L
        private val waits = Channel<Pair<Long, CompletableDeferred<Unit>>>(1)

        suspend fun pause(millis: Long) {
            val release = CompletableDeferred<Unit>()
            waits.send(millis to release)
            release.await()
        }

        suspend fun advanceRetry(expected: Long) {
            val (millis, release) = withTimeout(4_000) { waits.receive() }
            assertEquals(expected, millis)
            now += millis
            release.complete(Unit)
        }
    }

    private class Fixture(
        scope: CoroutineScope,
        clock: RetryClock? = null,
    ) {
        fun credential(id: String) = RealtimeCredential(id, "fixture", Instant.now().plusSeconds(60))

        val authority = MutableStateFlow<RealtimeCredential?>(credential("same-session"))
        val foreground = MutableStateFlow(false)
        val network = MutableStateFlow<Any?>(null)
        val sockets = mutableListOf<FakeSocket>()
        val receipts = mutableListOf<Long>()
        var verifications = 0
        var reconciled = 0
        var result: suspend () -> Boolean = { true }
        val feature =
            object : RealtimeFeature {
                override suspend fun reconcile(work: RealtimeFeatureWork): Boolean {
                    reconciled++
                    return result()
                }

                override suspend fun durable(
                    work: RealtimeFeatureWork,
                    event: RealtimeMessage.Durable,
                ): Boolean = work.commitIfCurrent { receipts.add(event.revision) }
            }
        val manager =
            RealtimeConnectionManager(
                scope,
                authority,
                foreground,
                network,
                RealtimeTransport { FakeSocket(it).also(sockets::add) },
                {
                    verifications++
                    authority.value = null
                    false
                },
                mapOf(RealtimeScope.Account to feature),
                monotonic = { clock?.now ?: System.nanoTime() / 1_000_000 },
                jitter = { if (clock == null) 250 else it },
                pause = { if (clock == null) delay(it) else clock.pause(it) },
            )

        suspend fun start(): FakeSocket {
            foreground.value = true
            network.value = "wifi"
            return open(1)
        }

        suspend fun open(number: Int): FakeSocket {
            eventually { sockets.size >= number }
            return sockets[number - 1]
        }
    }

    private class FakeSocket(
        val credential: RealtimeCredential,
    ) : RealtimeSocket {
        override val input = Channel<SocketInput>(32)
        val sent = mutableListOf<String>()
        var cancelled = false

        fun offer(frame: SocketInput) {
            input.trySend(frame)
        }

        override fun send(text: String): Boolean = !cancelled && sent.add(text)

        override fun cancel() {
            cancelled = true
            input.cancel()
        }

        suspend fun expect(
            type: String,
            value: String,
        ) = eventually { sent.any { it.contains(type) && it.contains(value) } }

        fun welcome() = control(""" "type":"welcome","at":"$AT" """)

        fun subscribed(
            scope: String = "account",
            stream: String = STREAM,
        ) = control(""" "type":"subscribed","scope":"$scope","stream":"$stream","epoch":"$EPOCH" """)

        suspend fun begin() {
            welcome()
            expect("subscribe", "account")
            subscribed()
            boundary(1)
        }

        fun boundary(
            revision: Int,
            stream: String = STREAM,
        ) = control(""" "type":"resync.required","stream":"$stream","epoch":"$EPOCH","revision":"$revision" """)

        fun acknowledged(revision: Int) =
            control(""" "type":"ack","stream":"$STREAM","epoch":"$EPOCH","revision":"$revision","cursor":"$CURSOR" """)

        fun durable(
            revision: Int,
            epoch: String = EPOCH,
        ) {
            val id = revision.toString().padStart(12, '0')
            offer(
                SocketInput.Text(
                    """{"v":1,"kind":"event","type":"account.changed","stream":"$STREAM","epoch":"$epoch",
                    "id":"00000000-0000-4000-8000-$id","revision":"$revision","at":"$AT","payload":{}}""",
                ),
            )
        }

        private fun control(fields: String) = offer(SocketInput.Text("""{"v":1,"kind":"control",$fields}"""))
    }

    private companion object {
        const val STREAM = "00000000-0000-4000-8000-000000000101"
        const val ALTERNATE_STREAM = "00000000-0000-4000-8000-000000000105"
        const val SYNC_STREAM = "00000000-0000-4000-8000-000000000102"
        const val EPOCH = "00000000-0000-4000-8000-000000000103"
        const val CURSOR = "00000000-0000-4000-8000-000000000104"
        const val AT = "2026-12-05T13:00:00.000Z"

        suspend fun eventually(condition: () -> Boolean) {
            withTimeout(4_000) {
                while (!condition()) delay(5)
            }
        }
    }
}
