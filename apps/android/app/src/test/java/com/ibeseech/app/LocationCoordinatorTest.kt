package com.ibeseech.app

import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.CurrentLocation
import com.ibeseech.app.feature.entry.DatingLocation
import com.ibeseech.app.feature.entry.DatingMode
import com.ibeseech.app.feature.entry.DatingPreferencePolicy
import com.ibeseech.app.feature.entry.DeviceObservation
import com.ibeseech.app.feature.entry.ForegroundFix
import com.ibeseech.app.feature.entry.ForegroundLocationDevice
import com.ibeseech.app.feature.entry.HomeLocation
import com.ibeseech.app.feature.entry.LocationChoice
import com.ibeseech.app.feature.entry.LocationCommand
import com.ibeseech.app.feature.entry.LocationCoordinator
import com.ibeseech.app.feature.entry.LocationIssue
import com.ibeseech.app.feature.entry.LocationKind
import com.ibeseech.app.feature.entry.LocationPermission
import com.ibeseech.app.feature.entry.LocationPolicy
import com.ibeseech.app.feature.entry.LocationQuality
import com.ibeseech.app.feature.entry.LocationRadius
import com.ibeseech.app.feature.entry.LocationRefresh
import com.ibeseech.app.feature.entry.LocationResult
import com.ibeseech.app.feature.entry.LocationRevisions
import com.ibeseech.app.feature.entry.LocationSnapshot
import com.ibeseech.app.feature.entry.LocationTrip
import com.ibeseech.app.feature.entry.RefreshAvailability
import com.ibeseech.app.feature.entry.StartupLocationSeed
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.management.ManagementFactory
import java.time.Instant

class LocationCoordinatorTest {
    private val now = Instant.parse("2026-12-03T12:00:00Z")
    private val radius = LocationRadius(25, "mi", DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, emptyList(), emptyList(), emptyList()))
    private val proof = "3ab983cd-7dd3-4e13-883c-a287dccf0001"
    private val fresh =
        LocationSnapshot(
            LocationPolicy(15, true, true, true),
            CurrentLocation(LocationQuality.Fresh, "Fixture current", 0, now.plusSeconds(86_400).toString(), "approximate"),
            dating = DatingLocation(DatingMode.Ask, LocationKind.Current, "Fixture current"),
            radius = radius,
            remoteSlots = 0,
            revisions = LocationRevisions(5, 8, 2),
        )

    private fun modern(
        outcome: String,
        state: LocationSnapshot? = null,
        challenge: String? = null,
        retryAfterSeconds: Long? = null,
    ) = LocationResult(outcome, state, challenge, retryAfterSeconds, observationProtocol = 3)

    private class Device : ForegroundLocationDevice {
        var permissionReads = 0
        var acquisitions = 0
        var lastTimeout: Long? = null
        var allowed = LocationPermission.Approximate
        var nextLongitude = -97.0
        val permissionEvents = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
        var fix: suspend (Long) -> DeviceObservation = { started ->
            DeviceObservation.Fix(ForegroundFix(30.0, nextLongitude, 70f, started))
        }

        override fun permission(): LocationPermission {
            permissionReads++
            return allowed
        }

        override suspend fun acquire(
            startedAt: Long,
            timeoutMillis: Long,
            cacheAllowed: Boolean,
            preciseAllowed: Boolean,
        ): DeviceObservation {
            acquisitions++
            lastTimeout = timeoutMillis
            return fix(startedAt)
        }

        override fun permissionChanges() = permissionEvents
    }

    private suspend fun waitFor(predicate: () -> Boolean) {
        withTimeout(4_000) { while (!predicate()) delay(5) }
    }

    @Test
    fun startupLocationIsOneShotAndPermissionScoped() =
        runBlocking {
            val state = fresh.copy(policy = fresh.policy.copy(coldLaunch = false))
            for (permission in listOf(LocationPermission.Approximate, LocationPermission.Precise)) {
                val device = Device().apply { allowed = permission }
                var requests = 0
                val coordinator =
                    LocationCoordinator(
                        device,
                        transport = {
                            requests++
                            modern("ok", state)
                        },
                        clock = { System.nanoTime() / 1_000_000 },
                        now = { now },
                        startupSeed = StartupLocationSeed("fixture", LocationPermission.Approximate, modern("ok", state), null),
                    )
                val foreground = launch { coordinator.runForeground() }
                waitFor { coordinator.hasCheckedServer && !coordinator.busy }
                assertEquals(if (permission == LocationPermission.Approximate) 0 else 1, requests)
                assertEquals(state, coordinator.snapshot)
                foreground.cancelAndJoin()
                val resumed = launch { coordinator.runForeground() }
                waitFor { requests == if (permission == LocationPermission.Approximate) 1 else 2 }
                resumed.cancelAndJoin()
                assertEquals(0, device.acquisitions)
            }
        }

    @Test
    fun idleForegroundAndStoppedLocationWork() =
        runBlocking {
            val device = Device()
            var requests = 0
            val state = fresh.copy(policy = fresh.policy.copy(coldLaunch = false))
            val coordinator =
                LocationCoordinator(device, {
                    requests++
                    modern("ok", state)
                }, clock = { System.nanoTime() / 1_000_000 }, now = { now })
            val active = launch { coordinator.runForeground() }
            waitFor { coordinator.hasCheckedServer && !coordinator.busy }
            val thread = ManagementFactory.getThreadMXBean()
            val permissionReads = device.permissionReads
            val cpu = thread.currentThreadCpuTime
            delay(6_250)
            val readsWhileForeground = device.permissionReads - permissionReads
            val foregroundCpu = thread.currentThreadCpuTime - cpu
            active.cancelAndJoin()
            val readsAfterStop = device.permissionReads
            delay(2_100)
            println(
                ("R23D idle: foregroundReads=%d foregroundThreadCpuNs=%d backgroundReads=%d acquisitions=%d locationRequests=%d")
                    .format(readsWhileForeground, foregroundCpu, device.permissionReads - readsAfterStop, device.acquisitions, requests),
            )
            assertEquals(0, readsWhileForeground)
            assertEquals(readsAfterStop, device.permissionReads)
            assertEquals(0, device.acquisitions)
            assertEquals(1, requests)
        }

    @Test
    fun devicePermissionIsKnownBeforeStartingTheForegroundCoordinator() {
        for (initial in LocationPermission.entries) {
            val device = Device().apply { allowed = initial }
            val coordinator = LocationCoordinator(device, { error("No server request before foreground entry") })
            assertEquals(initial, coordinator.permission)
            assertFalse(coordinator.hasCheckedServer)
        }
    }

    @Test
    fun coldForegroundCoalescesRequestsAndElapsedTimeNeverTriggersAcquisitionOnResume() =
        runBlocking {
            var elapsed = 100L
            val device = Device()
            val started = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Unit>()
            var initial = true
            device.fix = {
                if (initial) {
                    initial = false
                    started.complete(Unit)
                    release.await()
                }
                DeviceObservation.Fix(ForegroundFix(30.0, device.nextLongitude, 70f, it))
            }
            val commands = mutableListOf<LocationCommand?>()
            val missing =
                fresh.copy(
                    current = CurrentLocation(LocationQuality.Unavailable),
                    dating = DatingLocation(DatingMode.Ask),
                )
            val coordinator =
                LocationCoordinator(device, {
                    commands.add(it)
                    val state = if (commands.size == 1) missing else fresh
                    modern("ok", state, challenge = proof)
                }, clock = { elapsed }, now = { now }, retryWait = { 0 })
            assertTrue(coordinator.waitingForDatingLocation)
            var active = launch { coordinator.runForeground() }
            started.await()
            assertTrue(coordinator.waitingForDatingLocation)
            repeat(10) { coordinator.refresh() }
            release.complete(Unit)
            waitFor { commands.count { it?.action == "submitObservation" } == 1 && !coordinator.busy }
            assertFalse(coordinator.waitingForDatingLocation)
            assertEquals(1, commands.count { it?.action == "challengeObservation" })
            val approximate = commands.first { it?.action == "submitObservation" }!!.value
            assertTrue("longitudeCell" in approximate)
            assertFalse("longitudeE5" in approximate)
            active.cancelAndJoin()

            active = launch { coordinator.runForeground() }
            waitFor { commands.count { it == null } == 2 && !coordinator.busy }
            assertEquals(1, commands.count { it?.action == "challengeObservation" })
            coordinator.refresh()
            waitFor { commands.count { it?.action == "submitObservation" } == 2 && !coordinator.busy }

            elapsed += 15 * 60_000L
            delay(1_050)
            assertEquals(2, commands.count { it?.action == "submitObservation" })
            active.cancelAndJoin()
            active = launch { coordinator.runForeground() }
            waitFor { commands.count { it == null } == 3 }
            delay(1_050)
            assertEquals(2, commands.count { it?.action == "submitObservation" })
            active.cancelAndJoin()
        }

    @Test
    fun permissionGrantWithUsableEvidenceKeepsManualRefreshSeparateAcrossDevices() =
        runBlocking {
            val phone = Device().apply { allowed = LocationPermission.None }
            val tablet = Device().apply { allowed = LocationPermission.Approximate }
            val requests = mutableListOf<LocationCommand?>()
            val policy = fresh.copy(policy = fresh.policy.copy(coldLaunch = false))
            val phoneCoordinator =
                LocationCoordinator(phone, { command ->
                    requests.add(command)
                    modern("ok", policy, challenge = proof)
                }, clock = { 100L }, now = { now }, retryWait = { 0 })
            val tabletCoordinator =
                LocationCoordinator(tablet, { modern("ok", policy, challenge = proof) }, clock = { 100L }, now = { now })
            var phoneActive = launch { phoneCoordinator.runForeground() }
            val tabletActive = launch { tabletCoordinator.runForeground() }
            waitFor { phoneCoordinator.snapshot != null && tabletCoordinator.snapshot != null && !phoneCoordinator.busy }
            assertFalse(phoneCoordinator.usable)
            assertTrue(tabletCoordinator.usable)
            assertFalse(requests.any { it?.action == "challengeObservation" })

            phone.allowed = LocationPermission.Approximate
            phoneCoordinator.recheckPermission()
            waitFor { phoneCoordinator.usable && !phoneCoordinator.busy }
            assertFalse(requests.any { it?.action == "submitObservation" })

            phoneCoordinator.refresh()
            waitFor { requests.count { it?.action == "submitObservation" } == 1 && !phoneCoordinator.busy }

            phoneActive.cancelAndJoin()
            phoneActive = launch { phoneCoordinator.runForeground() }
            phoneCoordinator.refresh()
            waitFor { requests.count { it?.action == "submitObservation" } == 2 && !phoneCoordinator.busy }
            assertTrue("latitudeCell" in requests.last()!!.value)
            assertEquals(LocationPermission.Approximate, tabletCoordinator.permission)
            assertTrue(tabletCoordinator.usable)
            phoneActive.cancelAndJoin()
            tabletActive.cancelAndJoin()
        }

    @Test
    fun grantWithMissingEvidenceStaysPendingAndSupportsDirectRetryAfterNoFix() =
        runBlocking {
            val device = Device().apply { allowed = LocationPermission.None }
            val started = CompletableDeferred<Unit>()
            val noFix = CompletableDeferred<Unit>()
            device.fix = {
                started.complete(Unit)
                noFix.await()
                DeviceObservation.Failure(LocationIssue.NoFix)
            }
            val missing =
                fresh.copy(
                    policy = fresh.policy.copy(coldLaunch = false, recoverableRetry = false),
                    current = CurrentLocation(LocationQuality.Unavailable),
                    dating = DatingLocation(DatingMode.Ask),
                )
            val requests = mutableListOf<LocationCommand?>()
            val coordinator =
                LocationCoordinator(device, { command ->
                    requests.add(command)
                    modern("ok", if (command?.action == "submitObservation") fresh else missing, challenge = proof)
                }, clock = { 100L }, now = { now })
            val foreground = launch { coordinator.runForeground() }
            waitFor { coordinator.hasCheckedServer && !coordinator.waitingForDatingLocation }

            device.allowed = LocationPermission.Approximate
            coordinator.recheckPermission()
            started.await()
            assertTrue(coordinator.waitingForDatingLocation)
            assertFalse(requests.any { it?.action == "challengeObservation" })

            noFix.complete(Unit)
            waitFor { !coordinator.waitingForDatingLocation && coordinator.issue == LocationIssue.NoFix }
            device.fix = { time -> DeviceObservation.Fix(ForegroundFix(30.0, -97.0, 70f, time)) }
            coordinator.refresh()
            assertTrue(coordinator.waitingForDatingLocation)
            waitFor { coordinator.usable && !coordinator.waitingForDatingLocation }
            assertEquals(1, requests.count { it?.action == "submitObservation" })
            foreground.cancelAndJoin()
        }

    @Test
    fun upgradingApproximatePermissionPreservesEvidenceUntilAnExplicitRefresh() =
        runBlocking {
            val device = Device()
            val initial = fresh.copy(policy = fresh.policy.copy(coldLaunch = false))
            val requests = mutableListOf<LocationCommand?>()
            val coordinator =
                LocationCoordinator(device, { command ->
                    requests.add(command)
                    modern("ok", initial, challenge = proof)
                }, clock = { 1_000L }, now = { now }, retryWait = { 0 })
            val active = launch { coordinator.runForeground() }
            waitFor { coordinator.usable && !coordinator.busy }
            device.allowed = LocationPermission.Precise
            device.fix = { start ->
                DeviceObservation.Fix(ForegroundFix(30.0, -97.0, 70f, start, LocationPermission.Precise))
            }
            coordinator.recheckPermission()
            waitFor { coordinator.permission == LocationPermission.Precise && !coordinator.busy }
            assertEquals(listOf(null), requests)
            assertEquals("approximate", coordinator.snapshot?.current?.precision)
            coordinator.refresh()
            waitFor { requests.any { it?.action == "submitObservation" } && !coordinator.busy }
            assertTrue("latitudeE5" in requests.last()!!.value)
            active.cancelAndJoin()
        }

    @Test
    fun failedColdLaunchSpendsNoChallengeAndManualRecoveryUsesOneObservation() =
        runBlocking {
            var elapsed = 100L
            val device = Device()
            var acquisitions = 0
            var receptionRestored = false
            device.fix = { started ->
                acquisitions++
                if (receptionRestored) {
                    DeviceObservation.Fix(ForegroundFix(30.0, -97.0, 70f, started))
                } else {
                    DeviceObservation.Failure(LocationIssue.NoFix)
                }
            }
            val commands = mutableListOf<LocationCommand?>()
            val coordinator =
                LocationCoordinator(device, {
                    commands.add(it)
                    modern("ok", fresh, challenge = proof)
                }, clock = { elapsed }, now = { now }, retryWait = { 0 })
            val active = launch { coordinator.runForeground() }
            waitFor { acquisitions == 3 && !coordinator.busy }
            assertEquals(listOf(null), commands)
            assertEquals(LocationIssue.NoFix, coordinator.issue)
            receptionRestored = true
            elapsed += 60_000
            coordinator.refresh()
            waitFor { commands.any { it?.action == "submitObservation" } && !coordinator.busy }
            assertEquals(4, acquisitions)
            assertEquals(1, commands.count { it?.action == "challengeObservation" })
            active.cancelAndJoin()
        }

    @Test
    fun manualRefreshHonorsServerAbuseBudgetWithoutAnAutomaticRetry() =
        runBlocking {
            var elapsed = 100L
            val device = Device()
            var challenges = 0
            val coordinator =
                LocationCoordinator(device, { command ->
                    if (command?.action == "challengeObservation") {
                        challenges++
                        modern("rate_limited", fresh, retryAfterSeconds = 90)
                    } else {
                        modern("ok", fresh)
                    }
                }, clock = { elapsed }, now = { now }, retryWait = { 0 })
            val active = launch { coordinator.runForeground() }
            waitFor { challenges == 1 && !coordinator.busy }
            elapsed += 89_999
            repeat(20) { coordinator.refresh() }
            delay(100)
            assertEquals(1, challenges)
            elapsed += 1
            delay(1_050)
            assertEquals(1, challenges)
            coordinator.refresh()
            waitFor { challenges == 2 && !coordinator.busy }
            active.cancelAndJoin()
        }

    @Test
    fun acceptsOneSlowObservationAndOneRecentlyCachedObservation() =
        runBlocking {
            var elapsed = 40_000L
            var attempts = 0
            val device = Device()
            device.fix = { started ->
                attempts++
                if (attempts == 1) elapsed += 22_000
                val measured = if (attempts == 1) elapsed else started - 20_000
                DeviceObservation.Fix(ForegroundFix(30.0, -97.0, 800f, measured))
            }
            val commands = mutableListOf<LocationCommand>()
            val coordinator =
                LocationCoordinator(device, { command ->
                    if (command != null) commands.add(command)
                    modern("ok", fresh, challenge = proof)
                }, clock = { elapsed }, now = { now }, retryWait = { 0 })
            val active = launch { coordinator.runForeground() }
            waitFor { commands.any { it.action == "submitObservation" } && !coordinator.busy }
            assertEquals(1, attempts)
            assertEquals(listOf("challengeObservation", "submitObservation"), commands.map { it.action })
            assertEquals(JsonPrimitive("automatic"), commands.first().value["intent"])
            assertEquals(JsonPrimitive(0), commands.last().value["fixAgeMs"])
            assertTrue("latitudeCell" in commands.last().value)
            coordinator.refresh()
            waitFor { commands.size == 4 && !coordinator.busy }
            assertEquals(2, attempts)
            assertEquals(JsonPrimitive("manual"), commands[2].value["intent"])
            assertEquals(JsonPrimitive(20_000), commands.last().value["fixAgeMs"])
            active.cancelAndJoin()
        }

    @Test
    fun policyTimeoutAndColdLaunchMembershipWindowAreRespected() =
        runBlocking {
            val device = Device()
            var elapsed = 1_000L
            val end = now.plusSeconds(60)
            val limited = RefreshAvailability("refresh_limited", end.toString(), 60)
            var state =
                fresh.copy(
                    policy = fresh.policy.copy(acquisitionSeconds = 19),
                    refresh = LocationRefresh(limited, limited),
                )
            val commands = mutableListOf<LocationCommand?>()
            val coordinator =
                LocationCoordinator(device, { cmd ->
                    commands.add(cmd)
                    if (cmd?.action == "submitObservation") {
                        state = state.copy(refresh = LocationRefresh(limited, limited))
                    }
                    modern("ok", state, challenge = proof)
                }, clock = { elapsed }, now = { now })
            val running = launch { coordinator.runForeground() }
            waitFor { coordinator.hasCheckedServer && coordinator.usable }
            assertEquals(listOf(null), commands)
            assertEquals(end, coordinator.nextManualRefresh)
            coordinator.refresh()
            delay(50)
            assertEquals(listOf(null), commands)
            // A synthetic jump does not advance the event loop's scheduled timer.
            elapsed += 60_001
            coordinator.recheckPermission()
            waitFor { coordinator.manualRefreshEnabled }
            coordinator.refresh()
            waitFor { commands.any { it?.action == "submitObservation" } && !coordinator.busy }
            assertEquals(19_000L, device.lastTimeout)
            running.cancelAndJoin()
        }

    @Test
    fun preciseDowngradeCancelsFineSubmissionAndClearsOnlyThatSessionPrecision() =
        runBlocking {
            val device = Device().apply { allowed = LocationPermission.Precise }
            device.fix = { DeviceObservation.Fix(ForegroundFix(30.1234, -97.1234, 35f, it, LocationPermission.Precise)) }
            val pending = CompletableDeferred<LocationCommand>()
            val cancelled = CompletableDeferred<Unit>()
            val calls = mutableListOf<String>()
            val coordinator =
                LocationCoordinator(device, { cmd ->
                    if (cmd != null) calls.add(cmd.action)
                    if (cmd?.action == "submitObservation" && !pending.isCompleted) {
                        pending.complete(cmd)
                        try {
                            CompletableDeferred<LocationResult>().await()
                        } finally {
                            cancelled.complete(Unit)
                        }
                    } else {
                        modern("ok", fresh, challenge = proof)
                    }
                }, clock = { 10_000L }, now = { now })
            val running = launch { coordinator.runForeground() }
            val proof = pending.await()
            assertTrue("latitudeE5" in proof.value)
            device.allowed = LocationPermission.Approximate
            device.permissionEvents.emit(Unit)
            withTimeout(900) { cancelled.await() }
            waitFor { "downgrade" in calls && !coordinator.busy }
            assertFalse(proof.stillAuthorized!!.invoke())
            assertFalse("clear" in calls)
            running.cancelAndJoin()
        }

    @Test
    fun build14FallbackUsesOnePostChallengeCoarseObservation() =
        runBlocking {
            var acquisitions = 0
            val operations = mutableListOf<LocationCommand>()
            val device =
                Device().apply {
                    allowed = LocationPermission.Precise
                    fix = {
                        acquisitions++
                        assertEquals("challenge", operations.single().action)
                        DeviceObservation.Fix(ForegroundFix(30.0, -97.0, 35f, it, LocationPermission.Precise))
                    }
                }
            val coordinator =
                LocationCoordinator(device, { cmd ->
                    if (cmd != null) operations.add(cmd)
                    LocationResult("ok", fresh, challenge = proof)
                }, clock = { 10_000L }, now = { now })
            val running = launch { coordinator.runForeground() }
            waitFor { operations.any { it.action == "submit" } && !coordinator.busy }
            assertEquals(1, acquisitions)
            val payload = operations.last().value
            assertTrue("latitudeCell" in payload)
            assertFalse("latitudeE5" in payload)
            running.cancelAndJoin()
        }

    @Test
    fun foregroundRevocationCancelsActiveAcquisitionBeforeChallenge() =
        runBlocking {
            val device = Device().apply { allowed = LocationPermission.Approximate }
            val acquiring = CompletableDeferred<Unit>()
            val cancelled = CompletableDeferred<Unit>()
            device.fix = {
                acquiring.complete(Unit)
                try {
                    CompletableDeferred<DeviceObservation>().await()
                } finally {
                    cancelled.complete(Unit)
                }
            }
            val commands = mutableListOf<LocationCommand?>()
            val coordinator =
                LocationCoordinator(device, {
                    commands.add(it)
                    modern("ok", fresh)
                }, clock = { 100L }, now = { now })
            val active = launch { coordinator.runForeground() }
            acquiring.await()
            device.allowed = LocationPermission.None
            device.permissionEvents.emit(Unit)
            withTimeout(900) { cancelled.await() }
            waitFor { coordinator.issue == LocationIssue.Permission && !coordinator.busy }
            assertEquals(listOf(null, "clear"), commands.map { it?.action })
            assertFalse(coordinator.usable)
            active.cancelAndJoin()
        }

    @Test
    fun revocationCancelsPendingCoarseSubmission() =
        runBlocking {
            val device = Device().apply { allowed = LocationPermission.Approximate }
            val submitting = CompletableDeferred<LocationCommand>()
            val cancelled = CompletableDeferred<Unit>()
            val commands = mutableListOf<LocationCommand>()
            val coordinator =
                LocationCoordinator(device, { command ->
                    if (command != null) commands.add(command)
                    if (command?.action == "submitObservation") {
                        submitting.complete(command)
                        try {
                            CompletableDeferred<LocationResult>().await()
                        } finally {
                            cancelled.complete(Unit)
                        }
                    } else {
                        // The permission clear keeps the other device's qualifying evidence.
                        modern("ok", fresh, challenge = proof)
                    }
                }, clock = { 100L }, now = { now }, retryWait = { 0 })
            val active = launch { coordinator.runForeground() }
            val pending = submitting.await()
            device.allowed = LocationPermission.None
            device.permissionEvents.emit(Unit)
            withTimeout(900) { cancelled.await() }
            waitFor { commands.any { it.action == "clear" } && !coordinator.busy }
            assertFalse(pending.stillAuthorized!!.invoke())
            assertEquals(listOf("challengeObservation", "submitObservation", "clear"), commands.map { it.action })
            assertEquals(LocationQuality.Unavailable, coordinator.quality)
            active.cancelAndJoin()
        }

    @Test
    fun networkRetriesReplayTheSameProofAndChallengesCanRenewWithoutChangingTheOperation() =
        runBlocking {
            val device = Device()
            val commands = mutableListOf<LocationCommand>()
            var failures = 0
            val coordinator =
                LocationCoordinator(device, { request ->
                    if (request != null) commands.add(request)
                    if (request?.action == "submitObservation") {
                        when (failures++) {
                            0 -> throw AuthException(AuthFailure.Network)
                            1 -> modern("challenge_expired", fresh)
                            else -> modern("ok", fresh)
                        }
                    } else {
                        modern("ok", fresh, challenge = proof)
                    }
                }, clock = { 1_000L }, now = { now }, retryWait = { 0 })
            val active = launch { coordinator.runForeground() }
            waitFor { failures == 3 && !coordinator.busy }
            val proofs = commands.filter { it.action == "submitObservation" }
            assertEquals(proofs[0], proofs[1])
            val challenges = commands.filter { it.action == "challengeObservation" }
            assertEquals(challenges[0].operationId, challenges[1].operationId)
            assertEquals(JsonPrimitive(true), challenges[1].value["renew"])
            assertEquals(LocationQuality.Fresh, coordinator.quality)
            active.cancelAndJoin()
        }

    @Test
    fun foregroundCancellationStopsAnOutstandingFixAndRevocationClearsSessionEvidence() =
        runBlocking {
            val device = Device().apply { allowed = LocationPermission.Approximate }
            val fetching = CompletableDeferred<Unit>()
            val cancelled = CompletableDeferred<Unit>()
            device.fix = {
                fetching.complete(Unit)
                try {
                    CompletableDeferred<DeviceObservation>().await()
                } finally {
                    cancelled.complete(Unit)
                }
            }
            val commands = mutableListOf<LocationCommand?>()
            val precise = fresh.copy(current = fresh.current.copy(precision = "precise"))
            val coordinator =
                LocationCoordinator(device, {
                    commands.add(it)
                    modern("ok", precise, challenge = proof)
                }, clock = { 200L }, now = { now }, retryWait = { 0 })
            var active = launch { coordinator.runForeground() }
            fetching.await()
            active.cancelAndJoin()
            assertTrue(cancelled.isCompleted)
            assertFalse(commands.any { it?.action == "submitObservation" })
            device.allowed = LocationPermission.None
            active = launch { coordinator.runForeground() }
            waitFor { commands.any { it?.action == "clear" } && coordinator.issue == LocationIssue.Permission }
            assertEquals(LocationQuality.Unavailable, coordinator.quality)
            assertEquals(LocationIssue.Permission, coordinator.issue)
            active.cancelAndJoin()
        }

    @Test
    fun savedEvidenceSurvivesAFailedRefreshAndNeverStaysCurrentPastFreshness() =
        runBlocking {
            val receipt = now.minusSeconds(2)
            val prior =
                fresh.copy(
                    current =
                        fresh.current.copy(
                            ageSeconds = 1_799,
                            expiresAt = now.plusSeconds(2).toString(),
                            recentUntil = now.plusSeconds(1).toString(),
                        ),
                    lastSuccessfulAt = receipt.toString(),
                )
            val device = Device()
            val coordinator =
                LocationCoordinator(device, {
                    if (it == null) modern("ok", prior) else throw AuthException(AuthFailure.Network)
                }, clock = { System.nanoTime() / 1_000_000 }, now = { now }, retryWait = { 0 })
            val active = launch { coordinator.runForeground() }
            waitFor { coordinator.issue == LocationIssue.Network && !coordinator.busy }
            assertTrue(coordinator.usable)
            assertEquals(LocationQuality.Fresh, coordinator.quality)
            assertEquals(receipt, coordinator.lastSuccessfulAt)
            assertEquals(29L, coordinator.observationAgeMinutes)
            waitFor { coordinator.quality == LocationQuality.Saved }
            assertTrue(coordinator.usable)
            assertEquals(30L, coordinator.observationAgeMinutes)
            assertEquals(receipt, coordinator.lastSuccessfulAt)
            waitFor { coordinator.quality == LocationQuality.Unavailable }
            assertFalse(coordinator.usable)
            active.cancelAndJoin()
        }

    @Test
    fun acceptedCurrentRemainsSavedAtEveryAgeButStillRequiresDevicePermission() =
        runBlocking {
            for (days in listOf(1L, 7L, 30L, 90L, 365L, 36_500L)) {
                val observedAt = now.minusSeconds(days * 86_400)
                val stored =
                    fresh.copy(
                        policy = fresh.policy.copy(coldLaunch = false),
                        current =
                            fresh.current.copy(
                                state = LocationQuality.Saved,
                                ageSeconds = days * 86_400,
                                expiresAt = observedAt.plusSeconds(86_400).toString(),
                                recentUntil = observedAt.plusSeconds(900).toString(),
                                acceptedLocation = true,
                            ),
                        lastSuccessfulAt = observedAt.toString(),
                    )
                val device = Device()
                var reads = 0
                val coordinator =
                    LocationCoordinator(device, {
                        if (it == null) {
                            reads++
                            modern("ok", stored)
                        } else {
                            modern("ok", stored.copy(current = CurrentLocation(LocationQuality.Unavailable)))
                        }
                    }, clock = { 100L }, now = { now })
                val active = launch { coordinator.runForeground() }
                waitFor { reads > 0 && coordinator.quality == LocationQuality.Saved }
                assertTrue(coordinator.usable)
                assertEquals(days * 1_440, coordinator.observationAgeMinutes)
                assertEquals(observedAt, coordinator.lastSuccessfulAt)
                assertEquals(0, device.acquisitions)
                device.allowed = LocationPermission.None
                device.permissionEvents.emit(Unit)
                waitFor { coordinator.quality == LocationQuality.Unavailable }
                assertEquals(0, device.acquisitions)
                active.cancelAndJoin()
            }
        }

    @Test
    fun fineEvidenceExpiryFallsBackToAcceptedCoarseWithoutRequestingGps() =
        runBlocking {
            val coarse =
                fresh.current.copy(
                    acceptedLocation = true,
                    recentUntil = now.plusSeconds(10).toString(),
                    expiresAt = now.plusSeconds(30).toString(),
                )
            val retained =
                fresh.copy(
                    policy = fresh.policy.copy(coldLaunch = false),
                    current = coarse,
                    observation =
                        coarse.copy(
                            label = "Fixture precise area",
                            precision = "precise",
                            precisionExpiresAt = now.plusSeconds(20).toString(),
                            belongsToSession = true,
                        ),
                )
            val device = Device().apply { allowed = LocationPermission.Precise }
            var elapsed = 0L
            val coordinator =
                LocationCoordinator(device, { modern("ok", retained) }, clock = { elapsed }, now = { now })
            val active = launch { coordinator.runForeground() }
            waitFor { coordinator.snapshot?.current?.precision == "precise" }
            assertEquals(LocationQuality.Fresh, coordinator.quality)
            elapsed = 31_000
            device.permissionEvents.emit(Unit)
            waitFor { coordinator.snapshot?.current?.precision == "approximate" && coordinator.quality == LocationQuality.Saved }
            assertEquals(coarse.label, coordinator.snapshot?.current?.label)
            assertTrue(coordinator.usable)
            assertEquals(0, device.acquisitions)
            active.cancelAndJoin()
        }

    @Test
    fun conflictRefreshesServerChoicesAndReconnectionRecognizesReturnWithoutLocalTripState() =
        runBlocking {
            val device = Device()
            var remoteState =
                fresh.copy(
                    home = HomeLocation("Fixture home"),
                    trip = LocationTrip(),
                    dating = DatingLocation(DatingMode.Ask, LocationKind.Home, "Fixture home"),
                    policy = fresh.policy.copy(coldLaunch = false),
                )
            val commands = mutableListOf<LocationCommand?>()
            val coordinator =
                LocationCoordinator(device, { command ->
                    commands.add(command)
                    if (command?.action == "chooseTrip") {
                        remoteState = remoteState.copy(trip = LocationTrip(DatingMode.Current), revisions = LocationRevisions(6, 9, 3))
                        modern("conflict", remoteState)
                    } else {
                        modern("ok", remoteState)
                    }
                }, clock = { 2_000L }, now = { now }, retryWait = { 0 })
            var active = launch { coordinator.runForeground() }
            waitFor { coordinator.snapshot != null }
            coordinator.select(LocationChoice.Trip, DatingMode.Home)
            waitFor { coordinator.issue == LocationIssue.Changed }
            val choice = commands.last()!!
            assertEquals(JsonPrimitive(8), choice.value["choiceRevision"])
            assertEquals(JsonPrimitive(5), choice.value["currentRevision"])
            assertEquals(JsonPrimitive(2), choice.value["tripRevision"])
            assertEquals(DatingMode.Current, coordinator.snapshot?.trip?.choice)
            assertNotNull(coordinator.snapshot?.home)
            active.cancelAndJoin()
            remoteState = remoteState.copy(trip = null, dating = fresh.dating)
            active = launch { coordinator.runForeground() }
            waitFor { coordinator.snapshot?.trip == null }
            assertEquals(LocationKind.Current, coordinator.snapshot?.dating?.kind)
            active.cancelAndJoin()
        }
}
