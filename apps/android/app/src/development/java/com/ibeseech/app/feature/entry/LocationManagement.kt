package com.ibeseech.app.feature.entry

import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.Instant
import java.util.UUID
import kotlin.random.Random

@Serializable
internal enum class DatingMode {
    @kotlinx.serialization.SerialName("ask")
    Ask,

    @kotlinx.serialization.SerialName("current")
    Current,

    @kotlinx.serialization.SerialName("home")
    Home,
}

@Serializable
internal enum class LocationKind {
    @kotlinx.serialization.SerialName("current")
    Current,

    @kotlinx.serialization.SerialName("home")
    Home,

    @kotlinx.serialization.SerialName("remote")
    Remote,
}

@Serializable
internal enum class LocationQuality {
    @kotlinx.serialization.SerialName("fresh")
    Fresh,

    @kotlinx.serialization.SerialName("saved")
    Saved,

    @kotlinx.serialization.SerialName("unavailable")
    Unavailable,
}

@Serializable
internal data class LocationPolicy(
    val foregroundMinutes: Int,
    val coldLaunch: Boolean,
    val travelDetection: Boolean,
    val recoverableRetry: Boolean,
)

@Serializable
internal data class CurrentLocation(
    val state: LocationQuality,
    val label: String? = null,
    val ageSeconds: Long? = null,
    val expiresAt: String? = null,
    val precision: String? = null,
) {
    override fun toString() = "CurrentLocation(redacted)"
}

@Serializable
internal data class HomeLocation(
    val area: String,
    val regionCode: String? = null,
) {
    override fun toString() = "HomeLocation(redacted)"
}

@Serializable
internal data class DatingLocation(
    val mode: DatingMode,
    val kind: LocationKind? = null,
    val area: String? = null,
    val reason: String? = null,
    val savedRemoteSlot: Int? = null,
) {
    override fun toString() = "DatingLocation(redacted)"
}

@Serializable
internal data class LocationTrip(
    val choice: DatingMode? = null,
)

@Serializable
internal data class LocationRevisions(
    val current: Long,
    val choice: Long,
    val trip: Long,
)

@Serializable
internal data class LocationRadius(
    val miles: Int,
    val unit: String,
    val policy: DatingPreferencePolicy,
    val revision: Int = 0,
) {
    fun displayDistance(): Int = if (unit == "km") kotlin.math.round(miles * policy.kilometresPerMile).toInt() else miles
}

@Serializable
internal data class LocationSnapshot(
    val policy: LocationPolicy,
    val current: CurrentLocation,
    val home: HomeLocation? = null,
    val homeDeferred: Boolean = false,
    val dating: DatingLocation,
    val trip: LocationTrip? = null,
    val radius: LocationRadius,
    val remoteSlots: Int,
    val revisions: LocationRevisions,
) {
    override fun toString() = "LocationSnapshot(redacted)"
}

@Serializable
internal data class LocationCommand(
    val action: String,
    val operationId: String,
    val value: JsonObject,
    @kotlinx.serialization.Transient val stillAuthorized: (() -> Boolean)? = null,
) {
    fun requireAuthorization() {
        if (stillAuthorized?.invoke() == false) throw CancellationException("Location permission changed")
    }

    override fun toString() = "LocationCommand(redacted)"
}

@Serializable
internal data class LocationResult(
    val outcome: String,
    val location: LocationSnapshot? = null,
    val challenge: String? = null,
    val retryAfterSeconds: Long? = null,
    @kotlinx.serialization.Transient val serverTime: Instant? = null,
) {
    override fun toString() = "LocationResult(redacted)"
}

internal enum class LocationIssue { Permission, Services, NoFix, Network, Challenge, RateLimited, Changed, Unavailable, SessionEnded }

internal enum class LocationPermission { None, Approximate, Precise }

internal sealed interface DeviceObservation {
    data class Fix(
        val value: ForegroundFix,
    ) : DeviceObservation

    data class Failure(
        val issue: LocationIssue,
    ) : DeviceObservation
}

internal interface ForegroundLocationDevice {
    fun permission(): LocationPermission

    suspend fun acquire(startedAt: Long): DeviceObservation

    fun movement(): Flow<ForegroundFix>

    fun permissionChanges(): Flow<Unit> = emptyFlow()
}

internal enum class LocationChoice(
    val action: String,
) {
    ConfirmHome("confirmHome"),
    RelocateHome("relocateHome"),
    DeferHome("deferHome"),
    ClearHome("clearHome"),
    Mode("setMode"),
    Trip("chooseTrip"),
    Remote("setRemoteSlot"),
    Ordinary("clearRemoteSlot"),
}

internal class LocationCoordinator(
    private val device: ForegroundLocationDevice,
    private val transport: suspend (LocationCommand?) -> LocationResult,
    private val clock: () -> Long = SystemClock::elapsedRealtime,
    private val now: () -> Instant = Instant::now,
    private val retryWait: (Int) -> Long = { retry -> (if (retry == 0) 2_000L else 8_000L) + Random.nextLong(-300, 301) },
) {
    var snapshot by mutableStateOf<LocationSnapshot?>(null)
        private set
    var quality by mutableStateOf(LocationQuality.Unavailable)
        private set
    var issue by mutableStateOf<LocationIssue?>(null)
        private set
    var retrySeconds by mutableStateOf<Long?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var permission by mutableStateOf(LocationPermission.None)
        private set

    private var foreground: Job? = null
    private var acquisition: Job? = null
    private var movement: Job? = null
    private var receiver: Channel<LocationCommand?>? = null
    private var coldPending = true
    private var permissionChecked = false
    private val permissionRechecks = Channel<Unit>(Channel.CONFLATED)
    private var manualRefreshPending = false
    private var acceptedFix: ForegroundFix? = null
    private var readAt = 0L
    private var validity = 0L
    private var nextRefresh = 0L
    private var recoveryAt: Long? = null
    private var recoveryUsed = false
    private var blockedUntil = 0L
    private var permissionClearPending = false

    val usable get() = quality != LocationQuality.Unavailable

    private var movementBaseline: ForegroundFix? = null

    private var currentMovementVersion by mutableStateOf(0)
    val discoveryOriginKey: List<Any?>
        get() =
            listOf(
                snapshot?.dating?.kind,
                snapshot?.dating?.area,
                snapshot?.dating?.savedRemoteSlot,
                snapshot?.radius?.miles,
                quality,
                currentMovementVersion,
            )

    fun refresh() {
        if (busy) return
        val events = receiver
        if (events == null) manualRefreshPending = true else events.trySend(null)
    }

    fun recheckPermission() {
        permissionRechecks.trySend(Unit)
    }

    fun sync() {
        if (!busy) receiver?.trySend(command("state", JsonObject(emptyMap())))
    }

    fun select(
        choice: LocationChoice,
        mode: DatingMode? = null,
        slot: Int? = null,
        expected: LocationRevisions? = snapshot?.revisions,
    ) {
        val revision = expected ?: return
        if (busy) return
        val payload =
            buildJsonObject {
                put("choiceRevision", revision.choice)
                if (choice in setOf(LocationChoice.ConfirmHome, LocationChoice.RelocateHome, LocationChoice.Trip, LocationChoice.Remote)) {
                    put("currentRevision", revision.current)
                }
                if (choice in
                    setOf(LocationChoice.ConfirmHome, LocationChoice.RelocateHome, LocationChoice.ClearHome, LocationChoice.Trip)
                ) {
                    put("tripRevision", revision.trip)
                }
                if (mode != null) put("mode", mode.name.lowercase(java.util.Locale.ROOT))
                if (slot != null) put("slot", slot)
            }
        receiver?.trySend(command(choice.action, payload))
    }

    fun stop() {
        foreground?.cancel()
        manualRefreshPending = false
        acceptedFix = null
        movementBaseline = null
    }

    suspend fun runForeground() =
        coroutineScope {
            foreground = coroutineContext[Job]
            val events = Channel<LocationCommand?>(1)
            receiver = events
            try {
                val priorPermission = permission.takeIf { permissionChecked }
                checkPermission()
                permissionChecked = true
                request(null)
                checkPermission()
                val current = snapshot?.current
                if (current?.state != LocationQuality.Unavailable && !compatible(current) && current?.precision != null) {
                    permissionClearPending = true
                }
                val state = snapshot
                if (state != null && coldPending) {
                    coldPending = false
                    if (state.policy.coldLaunch || !usable) {
                        if (permission != LocationPermission.None) events.trySend(null)
                    } else {
                        val untilDue = state.policy.foregroundMinutes * 60_000L - (state.current.ageSeconds ?: 0L) * 1_000L
                        nextRefresh = clock() + untilDue.coerceAtLeast(0)
                        if (shouldRefresh()) events.trySend(null)
                    }
                } else if (shouldRefresh()) {
                    events.trySend(null)
                }
                val resumedWithPermissionChange = priorPermission != null && priorPermission != permission
                if (resumedWithPermissionChange || permissionClearPending || manualRefreshPending) events.trySend(null)
                manualRefreshPending = false
                val scope = this

                fun permissionChanged() {
                    val before = permission
                    checkPermission()
                    if (before != permission) {
                        acquisition?.cancel()
                        watchMovement(scope, events)
                        events.trySend(null)
                    }
                }
                watchMovement(scope, events)
                launch { device.permissionChanges().collect { permissionChanged() } }
                launch { for (signal in permissionRechecks) permissionChanged() }
                launch {
                    while (true) {
                        delay(1_000)
                        permissionChanged()
                        if (shouldRefresh() && !busy) events.trySend(null)
                    }
                }
                for (action in events) {
                    busy = true
                    try {
                        when {
                            action == null -> {
                                val job = launch(start = CoroutineStart.LAZY) { refreshFromDevice() }
                                acquisition = job
                                job.start()
                                job.join()
                                acquisition = null
                                if (permissionClearPending && job.isCancelled) events.trySend(null)
                            }

                            action.action == "state" -> {
                                request(null)
                            }

                            else -> {
                                request(action)
                            }
                        }
                    } finally {
                        busy = false
                    }
                }
            } finally {
                receiver = null
                events.cancel()
                movement?.cancel()
                movement = null
                foreground = null
            }
        }

    private fun shouldRefresh(): Boolean {
        val elapsed = clock()
        val recovery = recoveryAt?.takeUnless { snapshot?.policy?.recoverableRetry == false }
        return permission != LocationPermission.None && elapsed >= blockedUntil &&
            elapsed >= minOf(nextRefresh, recovery ?: Long.MAX_VALUE)
    }

    private fun isRecoverable(): Boolean =
        issue in
            setOf(LocationIssue.NoFix, LocationIssue.Network, LocationIssue.Challenge, LocationIssue.Changed, LocationIssue.RateLimited)

    private fun watchMovement(
        scope: CoroutineScope,
        events: Channel<LocationCommand?>,
    ) {
        movement?.cancel()
        movement = null
        if (permission == LocationPermission.None) return
        movement =
            scope.launch {
                device.movement().collect { fix ->
                    if (movementBaseline == null) movementBaseline = fix
                    val baseline = acceptedFix ?: movementBaseline
                    if (!busy && !isRecoverable() && clock() >= blockedUntil &&
                        baseline?.meaningfullyDifferent(fix, permission) == true
                    ) {
                        events.trySend(null)
                    }
                }
            }
    }

    private fun checkPermission() {
        val updated = device.permission()
        if (updated != permission && (updated == LocationPermission.None || permission == LocationPermission.Precise)) {
            permissionClearPending = true
            acceptedFix = null
            movementBaseline = null
        }
        permission = updated
        updateEvidenceQuality()
    }

    private fun updateEvidenceQuality() {
        val value = snapshot?.current
        val elapsed = (clock() - readAt).coerceAtLeast(0)
        quality =
            when {
                !compatible(value) || elapsed >= validity -> LocationQuality.Unavailable

                value?.state == LocationQuality.Fresh &&
                    (value.ageSeconds ?: Long.MAX_VALUE / 1_000) * 1_000 + elapsed <
                    (snapshot?.policy?.foregroundMinutes ?: 15) * 120_000L -> LocationQuality.Fresh

                else -> LocationQuality.Saved
            }
        retrySeconds = (blockedUntil - clock()).takeIf { it > 0 }?.let { 1 + (it - 1) / 1_000 }
    }

    private fun compatible(value: CurrentLocation?): Boolean =
        value != null && value.state != LocationQuality.Unavailable && permission != LocationPermission.None &&
            (value.precision != "precise" || permission == LocationPermission.Precise)

    private suspend fun refreshFromDevice() {
        checkPermission()
        if (permissionClearPending) {
            if (request(command("clear", buildJsonObject { put("reason", "permission") }))?.outcome == "ok") {
                permissionClearPending = false
            }
        }
        if (permission == LocationPermission.None) {
            issue = LocationIssue.Permission
            return
        }
        val started = clock()
        if (started < blockedUntil) return
        issue = null
        val interval = (snapshot?.policy?.foregroundMinutes ?: 15) * 60_000L
        if (started >= nextRefresh) {
            nextRefresh = started + interval
            recoveryUsed = false
        }
        if (started >= (recoveryAt ?: Long.MAX_VALUE)) recoveryAt = null
        val authorizedPermission = permission
        val allowed = { device.permission() == authorizedPermission }
        val succeeded = withTimeoutOrNull(60_000L) { acquireWithRetries(authorizedPermission, allowed) }
        if (succeeded == null) issue = LocationIssue.Network
        if (succeeded == true) {
            nextRefresh = clock() + interval
            recoveryAt = null
            recoveryUsed = false
        } else if (!recoveryUsed && isRecoverable() && snapshot?.policy?.recoverableRetry != false) {
            // One follow-up per routine interval. Manual requests do not replenish it.
            recoveryAt = maxOf(clock() + 60_000L, blockedUntil)
            recoveryUsed = true
        }
    }

    private suspend fun acquireWithRetries(
        authorizedPermission: LocationPermission,
        allowed: () -> Boolean,
    ): Boolean {
        var operation = UUID.randomUUID().toString()
        var renew = false
        var submitted: LocationCommand? = null
        var lastFix: ForegroundFix? = null
        var useApproximate = authorizedPermission == LocationPermission.Approximate
        repeat(3) { attempt ->
            if (!allowed()) throw CancellationException("Location permission changed")
            if (submitted == null) {
                val probeStarted = clock()
                val observation = acquireFix(probeStarted)
                val sampleBudget = 7_500L - (clock() - probeStarted)
                if (observation != null && sampleBudget > 0) {
                    useApproximate = useApproximate || observation.accuracy > 100f
                    val precision = if (useApproximate) LocationPermission.Approximate else LocationPermission.Precise
                    // Check reception before spending a challenge. Only a second fix,
                    // measured after the server issues the challenge, can become proof.
                    val challenged =
                        request(
                            LocationCommand(
                                "challenge",
                                operation,
                                buildJsonObject {
                                    put("precision", if (useApproximate) "approximate" else "precise")
                                    put("renew", renew)
                                },
                                allowed,
                            ),
                        )
                    if (challenged?.outcome == "ok" && challenged.challenge != null) {
                        if (!allowed()) throw CancellationException("Location permission changed")
                        val proofStart = clock()
                        val fix = withTimeoutOrNull(sampleBudget) { acquireFix(proofStart) }
                        if (fix == null && issue == null) issue = LocationIssue.NoFix
                        if (fix != null) {
                            val payload = fix.proof(challenged.challenge, precision, clock(), proofStart)
                            if (payload == null) {
                                issue = LocationIssue.NoFix
                                if (!useApproximate && fix.accuracy > 100f) {
                                    useApproximate = true
                                    operation = UUID.randomUUID().toString()
                                    renew = false
                                }
                            } else {
                                lastFix = fix
                                submitted = LocationCommand("submit", operation, payload, allowed)
                            }
                        }
                    }
                } else if (observation != null) {
                    issue = LocationIssue.NoFix
                }
            }
            val response = submitted?.let { request(it) }
            if (response?.outcome == "ok") {
                val previous = acceptedFix ?: movementBaseline
                val next = lastFix
                if (snapshot?.dating?.kind == LocationKind.Current && next != null &&
                    previous?.meaningfullyDifferent(next, authorizedPermission) == true
                ) {
                    currentMovementVersion++
                }
                acceptedFix = next
                return true
            }
            when (issue) {
                LocationIssue.Challenge -> {
                    submitted = null
                    if (renew) operation = UUID.randomUUID().toString()
                    renew = !renew
                }

                LocationIssue.Changed -> {
                    submitted = null
                    operation = UUID.randomUUID().toString()
                    renew = false
                }

                LocationIssue.Network, LocationIssue.NoFix -> {
                    Unit
                }

                else -> {
                    return false
                }
            }
            if (attempt == 2 || snapshot?.policy?.recoverableRetry == false) return false
            delay(retryWait(attempt))
        }
        return false
    }

    private suspend fun acquireFix(startedAt: Long): ForegroundFix? =
        when (val observation = device.acquire(startedAt)) {
            is DeviceObservation.Failure -> {
                issue = observation.issue
                null
            }

            is DeviceObservation.Fix -> {
                observation.value
            }
        }

    private suspend fun request(command: LocationCommand?): LocationResult? {
        try {
            command?.requireAuthorization()
            val response = transport(command)
            command?.requireAuthorization()
            response.location?.let { value ->
                snapshot = value
                readAt = clock()
                validity =
                    runCatching {
                        java.time.Duration
                            .between(response.serverTime ?: now(), Instant.parse(value.current.expiresAt))
                            .toMillis()
                    }.getOrDefault(0)
                updateEvidenceQuality()
            }
            issue =
                when (response.outcome) {
                    "ok" -> null
                    "challenge_expired" -> LocationIssue.Challenge
                    "rate_limited" -> LocationIssue.RateLimited
                    "conflict" -> LocationIssue.Changed
                    "denied" -> LocationIssue.SessionEnded
                    else -> LocationIssue.Unavailable
                }
            if (issue == LocationIssue.RateLimited) block(response.retryAfterSeconds)
            return response
        } catch (error: AuthException) {
            issue =
                when (error.reason) {
                    AuthFailure.Network, AuthFailure.Timeout -> LocationIssue.Network
                    AuthFailure.RateLimited -> LocationIssue.RateLimited
                    AuthFailure.SessionEnded, AuthFailure.Denied -> LocationIssue.SessionEnded
                    else -> LocationIssue.Unavailable
                }
            if (issue == LocationIssue.RateLimited) block(error.retryAfterSeconds)
            return null
        }
    }

    private fun block(seconds: Long?) {
        val elapsed = clock()
        val delay = (seconds ?: 60).coerceIn(1, (Long.MAX_VALUE - elapsed) / 1_000L)
        blockedUntil = elapsed + delay * 1_000L
        updateEvidenceQuality()
    }

    private fun command(
        action: String,
        value: JsonObject,
    ) = LocationCommand(action, UUID.randomUUID().toString(), value)
}
