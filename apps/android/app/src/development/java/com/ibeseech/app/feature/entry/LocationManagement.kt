package com.ibeseech.app.feature.entry

import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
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
    val acquisitionSeconds: Int = 30,
    val recoveryRetries: Int = 2,
)

@Serializable
internal data class CurrentLocation(
    val state: LocationQuality,
    val label: String? = null,
    val ageSeconds: Long? = null,
    val expiresAt: String? = null,
    val precision: String? = null,
    val accuracyMetres: Long? = null,
    val belongsToSession: Boolean = false,
    val precisionExpiresAt: String? = null,
    val recentUntil: String? = null,
    val acceptedLocation: Boolean = false,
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
internal data class RefreshAvailability(
    val outcome: String,
    val nextAvailableAt: String? = null,
    val retryAfterSeconds: Long? = null,
)

@Serializable
internal data class LocationRefresh(
    val automatic: RefreshAvailability,
    val manual: RefreshAvailability,
)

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
    val refresh: LocationRefresh? = null,
    val lastSuccessfulAt: String? = null,
    val observation: CurrentLocation? = null,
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
    val observationProtocol: Int = 2,
    @kotlinx.serialization.Transient val serverTime: Instant? = null,
) {
    override fun toString() = "LocationResult(redacted)"
}

internal enum class LocationIssue {
    Permission,
    Services,
    NoFix,
    Network,
    Challenge,
    RateLimited,
    RefreshLimited,
    RefreshDisabled,
    Changed,
    Unavailable,
    SessionEnded,
}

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

    suspend fun acquire(
        startedAt: Long,
        timeoutMillis: Long,
        cacheAllowed: Boolean,
        preciseAllowed: Boolean,
    ): DeviceObservation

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

private enum class LocationRefreshIntent(
    val wireValue: String,
) {
    Automatic("automatic"),
    Manual("manual"),
}

private sealed interface LocationWork {
    data class Refresh(
        val intent: LocationRefreshIntent,
        val permissionOnly: Boolean = false,
    ) : LocationWork

    data class Server(
        val command: LocationCommand?,
    ) : LocationWork
}

internal class StartupLocationSeed(
    val sessionId: String,
    val permission: LocationPermission,
    val state: LocationResult?,
    val capabilities: DiscoveryCapabilities?,
    val full: FullStartup? = null,
)

internal class LocationCoordinator(
    private val device: ForegroundLocationDevice,
    private val transport: suspend (LocationCommand?) -> LocationResult,
    private val clock: () -> Long = SystemClock::elapsedRealtime,
    private val now: () -> Instant = Instant::now,
    startupSeed: StartupLocationSeed? = null,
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
    var lastSuccessfulAt by mutableStateOf<Instant?>(null)
        private set
    var observationAgeMinutes by mutableStateOf<Long?>(null)
        private set
    var refreshing by mutableStateOf(false)
        private set
    var hasCheckedServer by mutableStateOf(false)
        private set
    var supportsOptionalPrecision by mutableStateOf(false)
        private set
    var nextManualRefresh by mutableStateOf<Instant?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var permission by mutableStateOf(device.permission())
        private set

    private var startupSeed = startupSeed
    private var startupFull = startupSeed?.full
    private var startupFullSnapshot: LocationSnapshot? = null
    val hasStartupFull: Boolean get() = startupFull != null
    private var startupCapabilities: Pair<LocationSnapshot, DiscoveryCapabilities>? = null

    private var foreground: Job? = null
    private var acquisition: Job? = null
    private var receiver: Channel<LocationWork>? = null
    private var coldPending = true
    private var locationResolutionPending by mutableStateOf(true)
    private var permissionChecked = false
    private val permissionRechecks = Channel<Unit>(Channel.CONFLATED)
    private val evidenceChanges = Channel<Unit>(Channel.CONFLATED)
    private var manualRefreshPending = false
    private var acceptedFix: ForegroundFix? = null
    private var readAt = 0L
    private var recentValidity: Long? = null
    private var fineValidity = Long.MAX_VALUE
    private var coarseCurrent: CurrentLocation? = null
    private var validity = 0L
    private var blockedUntil = 0L
    private var permissionClearPending = false
    private var precisionDowngradePending = false
    private var manualBlockedUntil = 0L

    val manualRefreshEnabled: Boolean
        get() =
            !busy && retrySeconds == null &&
                (!usable || (snapshot?.refresh?.manual?.outcome != "refresh_disabled" && nextManualRefresh == null))

    val usable get() = quality != LocationQuality.Unavailable

    val waitingForDatingLocation: Boolean
        get() = locationResolutionPending && (!usable || snapshot?.dating?.kind == null || permissionClearPending)

    private var currentMovementVersion by mutableStateOf(0)
    val discoveryOriginKey: List<Any?>
        get() =
            listOf(
                snapshot?.dating?.kind,
                snapshot?.dating?.area,
                snapshot?.dating?.savedRemoteSlot,
                snapshot?.radius?.miles,
                usable,
                currentMovementVersion,
            )

    fun takeStartupFull(): FullStartup? {
        val full = startupFull ?: return null
        startupFull = null
        val ownedSnapshot = startupFullSnapshot
        startupFullSnapshot = null
        val usableScope =
            ownedSnapshot != null && ownedSnapshot === snapshot && usable && !waitingForDatingLocation &&
                permission != LocationPermission.None && device.permission() == permission
        return if (usableScope || full.outcome == "fallback_allowed") {
            full
        } else {
            full.copy(outcome = "history_unavailable", page = null, grant = null)
        }
    }

    fun takeStartupCapabilities(): DiscoveryCapabilities? {
        val seed = startupCapabilities
        startupCapabilities = null
        return seed?.second?.takeIf {
            seed.first === snapshot && usable && !waitingForDatingLocation &&
                device.permission() == permission && permission != LocationPermission.None
        }
    }

    fun refresh() {
        if (busy) return
        val events = receiver
        if (events == null) {
            manualRefreshPending = true
            locationResolutionPending = true
        } else if (events.trySend(LocationWork.Refresh(LocationRefreshIntent.Manual)).isSuccess) {
            locationResolutionPending = true
        }
    }

    fun recheckPermission() {
        permissionRechecks.trySend(Unit)
    }

    fun sync() {
        if (!busy) receiver?.trySend(LocationWork.Server(null))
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
        receiver?.trySend(LocationWork.Server(command(choice.action, payload)))
    }

    fun stop() {
        foreground?.cancel()
        manualRefreshPending = false
        acceptedFix = null
    }

    suspend fun runForeground() =
        coroutineScope {
            foreground = coroutineContext[Job]
            val events = Channel<LocationWork>(1)
            receiver = events
            try {
                val priorPermission = permission.takeIf { permissionChecked }
                checkPermission()
                val permissionBeforeRead = permission
                permissionChecked = true
                val seed =
                    startupSeed?.takeIf {
                        it.permission == permission && permission != LocationPermission.None &&
                            !(
                                permission == LocationPermission.Approximate &&
                                    it.state
                                        ?.location
                                        ?.observation
                                        ?.precision == "precise" &&
                                    it.state
                                        ?.location
                                        ?.observation
                                        ?.belongsToSession == true
                            )
                    }
                startupSeed = null
                startupCapabilities = null
                // A failed policy read leaves the available permission scopes unresolved.
                busy = true
                val firstState =
                    try {
                        val initial = request(null, seed?.state)
                        if (!hasCheckedServer &&
                            issue in setOf(LocationIssue.Network, LocationIssue.Unavailable)
                        ) {
                            request(null)
                        } else {
                            initial
                        }
                    } finally {
                        busy = false
                    }
                checkPermission()
                val current = snapshot?.current
                if (current?.belongsToSession == true) {
                    if (permission == LocationPermission.None) permissionClearPending = true
                    if (permission == LocationPermission.Approximate && current.precision == "precise") {
                        precisionDowngradePending = true
                    }
                }
                val state = snapshot
                if (state != null && seed?.state != null && firstState === seed.state &&
                    seed.full != null && permission == seed.permission &&
                    !permissionClearPending && !precisionDowngradePending
                ) {
                    startupFullSnapshot = state
                }
                val seedCapabilities = seed?.capabilities
                if (state != null && seedCapabilities != null && permission == seed.permission &&
                    !permissionClearPending && !precisionDowngradePending
                ) {
                    startupCapabilities = state to seedCapabilities
                }
                val locallyGranted = permission != LocationPermission.None
                val grantedDuringEntry = permission > (priorPermission ?: permissionBeforeRead)
                val resumeLocationRecovery = !coldPending && waitingForDatingLocation
                val automatic =
                    coldPending && state != null && (
                        state.refresh?.automatic?.outcome == "ok" ||
                            (state.refresh == null && (state.policy.coldLaunch || !usable))
                    )
                val intent =
                    when {
                        manualRefreshPending || grantedDuringEntry || resumeLocationRecovery -> LocationRefreshIntent.Manual
                        automatic -> LocationRefreshIntent.Automatic
                        else -> null
                    }
                coldPending = false
                if ((locallyGranted && intent != null) || permissionClearPending || precisionDowngradePending) {
                    events.trySend(
                        LocationWork.Refresh(
                            intent ?: LocationRefreshIntent.Manual,
                            permissionOnly = intent == null || grantedDuringEntry || (resumeLocationRecovery && !manualRefreshPending),
                        ),
                    )
                } else {
                    locationResolutionPending = false
                }
                manualRefreshPending = false

                fun permissionChanged() {
                    val before = permission
                    checkPermission()
                    if (before != permission) {
                        acquisition?.cancel()
                        events.trySend(LocationWork.Refresh(LocationRefreshIntent.Manual, permissionOnly = true))
                    }
                }
                launch {
                    device.permissionChanges().collect { permissionChanged() }
                    // Keep the existing permission safety check if platform observation is unavailable.
                    while (true) {
                        delay(1_000)
                        permissionChanged()
                    }
                }
                launch { for (signal in permissionRechecks) permissionChanged() }
                launch {
                    while (true) {
                        val wait = nextEvidenceUpdate()
                        if (wait == null) {
                            evidenceChanges.receive()
                        } else if (withTimeoutOrNull(wait) { evidenceChanges.receive() } == null) {
                            permissionChanged()
                        }
                    }
                }
                for (action in events) {
                    busy = true
                    try {
                        when (action) {
                            is LocationWork.Refresh -> {
                                val job = launch(start = CoroutineStart.LAZY) { refreshFromDevice(action.intent, action.permissionOnly) }
                                acquisition = job
                                job.start()
                                job.join()
                                acquisition = null
                                if (job.isCancelled) {
                                    if (permissionClearPending || precisionDowngradePending) {
                                        events.trySend(LocationWork.Refresh(LocationRefreshIntent.Manual, permissionOnly = true))
                                    }
                                } else {
                                    locationResolutionPending = false
                                }
                            }

                            is LocationWork.Server -> {
                                request(action.command)
                            }
                        }
                    } finally {
                        busy = false
                    }
                }
            } finally {
                receiver = null
                events.cancel()
                foreground = null
            }
        }

    private fun checkPermission() {
        val updated = device.permission()
        if (updated < permission) {
            if (updated == LocationPermission.None) {
                permissionClearPending = true
            } else {
                precisionDowngradePending = true
            }
            acceptedFix = null
        }
        if (permission == LocationPermission.None && updated != LocationPermission.None) locationResolutionPending = true
        permission = updated
        updateEvidenceQuality()
        evidenceChanges.trySend(Unit)
    }

    private fun nextEvidenceUpdate(): Long? {
        val time = clock()
        val elapsed = (time - readAt).coerceAtLeast(0)
        val value = snapshot?.current
        val age = value?.ageSeconds
        val waits = mutableListOf<Long>()
        if (value != null) {
            if (value.precision == "precise" && coarseCurrent != null) waits.add(fineValidity - elapsed)
            if (compatible(value)) {
                if (!value.acceptedLocation) waits.add(validity - elapsed)
                if (quality == LocationQuality.Fresh) waits.add(recencyDeadline(value) - elapsed)
            }
            if (age != null) waits.add(60_000 - ((age % 60) * 1_000 + elapsed % 60_000) % 60_000)
        }
        if (nextManualRefresh != null) waits.add(manualBlockedUntil - time)
        if (time < blockedUntil) waits.add(1 + (blockedUntil - time - 1) % 1_000)
        return waits.filter { it > 0 }.minOrNull()
    }

    private fun recencyDeadline(value: CurrentLocation?) =
        recentValidity ?: ((snapshot?.policy?.foregroundMinutes ?: 15) * 120_000L - (value?.ageSeconds ?: Long.MAX_VALUE / 1_000) * 1_000)

    private fun updateEvidenceQuality() {
        val elapsed = (clock() - readAt).coerceAtLeast(0)
        val state = snapshot
        val coarse = coarseCurrent
        if (state?.current?.precision == "precise" && coarse != null && elapsed >= fineValidity) {
            snapshot = state.copy(current = coarse, observation = null)
        }
        val value = snapshot?.current
        observationAgeMinutes = value?.ageSeconds?.let { (it + elapsed / 1_000) / 60 }
        val isRecent = elapsed < recencyDeadline(value)
        quality =
            when {
                !compatible(value) || (value?.acceptedLocation != true && elapsed >= validity) -> LocationQuality.Unavailable
                value?.state == LocationQuality.Fresh && isRecent -> LocationQuality.Fresh
                else -> LocationQuality.Saved
            }
        nextManualRefresh =
            snapshot
                ?.refresh
                ?.manual
                ?.nextAvailableAt
                ?.takeIf { clock() < manualBlockedUntil }
                ?.let { runCatching { Instant.parse(it) }.getOrNull() }
        retrySeconds = (blockedUntil - clock()).takeIf { it > 0 }?.let { 1 + (it - 1) / 1_000 }
    }

    private fun compatible(value: CurrentLocation?): Boolean =
        value != null && value.state != LocationQuality.Unavailable && permission != LocationPermission.None &&
            (value.precision != "precise" || permission == LocationPermission.Precise || !value.belongsToSession)

    private suspend fun refreshFromDevice(
        intent: LocationRefreshIntent,
        permissionOnly: Boolean,
    ) {
        checkPermission()
        // Onboarding can receive a device grant before the first server policy read succeeds.
        if (!hasCheckedServer && permission != LocationPermission.None) {
            if (clock() < blockedUntil) return
            request(null)
            if (!hasCheckedServer) return
            checkPermission()
        }
        val repairingPermission = permissionClearPending || precisionDowngradePending
        if (permissionClearPending) {
            if (request(command("clear", buildJsonObject { put("reason", "permission") }))?.outcome == "ok") {
                permissionClearPending = false
                precisionDowngradePending = false
            } else {
                return
            }
        }
        if (precisionDowngradePending && supportsOptionalPrecision) {
            if (request(command("downgrade", JsonObject(emptyMap())))?.outcome == "ok") {
                precisionDowngradePending = false
            } else {
                return
            }
        }
        if (permission == LocationPermission.None) {
            issue = LocationIssue.Permission
            return
        }
        if ((repairingPermission || permissionOnly) && usable) {
            if (issue == LocationIssue.Permission) issue = null
            return
        }
        if (clock() < blockedUntil) return
        if (intent == LocationRefreshIntent.Manual && usable && !refreshAllowed()) return
        issue = null
        val authorizedPermission = permission
        val allowed = { device.permission() == authorizedPermission }
        refreshing = true
        try {
            acquireWithRetries(intent, allowed)
        } finally {
            refreshing = false
        }
    }

    private fun refreshAllowed(): Boolean {
        val window = snapshot?.refresh?.manual
        return window?.outcome != "refresh_disabled" && clock() >= manualBlockedUntil
    }

    private suspend fun acquireWithRetries(
        intent: LocationRefreshIntent,
        allowed: () -> Boolean,
    ) {
        val modern = supportsOptionalPrecision
        val timeout = (snapshot?.policy?.acquisitionSeconds ?: 30).coerceIn(10, 30) * 1_000L
        val acquisitionDeadline = clock() + timeout
        val retries =
            if (snapshot?.policy?.recoverableRetry != false) {
                (snapshot?.policy?.recoveryRetries ?: 2).coerceIn(0, 2)
            } else {
                0
            }
        val challengeAction = if (modern) "challengeObservation" else "challenge"
        val submitAction = if (modern) "submitObservation" else "submit"
        var operation = UUID.randomUUID().toString()
        var observation: ForegroundFix? = null
        var submitted: LocationCommand? = null
        var renew = false
        var allowCache = modern
        repeat(retries + 1) { attempt ->
            if (!allowed()) throw CancellationException("Location permission changed")
            if (submitted == null) {
                if (modern && observation == null) {
                    val started = clock()
                    observation = acquireFix(started, acquisitionDeadline - started, allowCache, permission == LocationPermission.Precise)
                }
                if (modern && observation == null) {
                    if (!retryable() || attempt == retries) return
                    delay(retryWait(attempt))
                    return@repeat
                }
                val precise =
                    modern && permission == LocationPermission.Precise && observation?.permission == LocationPermission.Precise &&
                        observation.accuracy <= 100f
                val response =
                    request(
                        LocationCommand(
                            challengeAction,
                            operation,
                            buildJsonObject {
                                put("precision", if (precise) "precise" else "approximate")
                                put("renew", renew)
                                if (modern) put("intent", intent.wireValue)
                            },
                            allowed,
                        ),
                    )
                if (response?.outcome == "ok" && response.challenge != null) {
                    val started = clock()
                    if (!modern) {
                        observation =
                            acquireFix(started, acquisitionDeadline - started, cacheAllowed = false, preciseAllowed = false)
                    }
                    if (!allowed()) throw CancellationException("Location permission changed")
                    val payload = observation?.proof(response.challenge, clock(), if (modern) 0 else started, sendPrecise = precise)
                    if (payload != null) {
                        submitted = LocationCommand(submitAction, operation, payload, allowed)
                    } else if (issue == null) {
                        issue = LocationIssue.NoFix
                    }
                }
            }
            if (submitted?.let { request(it) }?.outcome == "ok") {
                val previous = acceptedFix
                val next = observation
                if (snapshot?.dating?.kind == LocationKind.Current && next != null &&
                    previous?.meaningfullyDifferent(next) == true
                ) {
                    currentMovementVersion++
                }
                acceptedFix = next
                return
            }
            when (issue) {
                LocationIssue.Challenge -> {
                    submitted = null
                    if (renew) operation = UUID.randomUUID().toString()
                    renew = !renew
                }

                LocationIssue.Changed, LocationIssue.NoFix -> {
                    submitted = null
                    observation = null
                    allowCache = false
                    operation = UUID.randomUUID().toString()
                    renew = false
                }

                else -> {
                    Unit
                }
            }
            if (!retryable() || attempt == retries) return
            delay(retryWait(attempt))
        }
    }

    private fun retryable(): Boolean =
        issue in setOf(LocationIssue.Challenge, LocationIssue.Changed, LocationIssue.NoFix, LocationIssue.Network)

    private suspend fun acquireFix(
        startedAt: Long,
        timeoutMillis: Long,
        cacheAllowed: Boolean,
        preciseAllowed: Boolean,
    ): ForegroundFix? =
        when (
            val observation =
                withTimeoutOrNull(timeoutMillis) {
                    device.acquire(startedAt, timeoutMillis, cacheAllowed, preciseAllowed)
                }
        ) {
            null -> {
                issue = LocationIssue.NoFix
                null
            }

            is DeviceObservation.Failure -> {
                issue = observation.issue
                null
            }

            is DeviceObservation.Fix -> {
                observation.value
            }
        }

    private suspend fun request(
        command: LocationCommand?,
        initialState: LocationResult? = null,
    ): LocationResult? {
        try {
            command?.requireAuthorization()
            val response = initialState ?: transport(command)
            command?.requireAuthorization()
            if (command == null && response.outcome == "ok") {
                supportsOptionalPrecision = response.observationProtocol >= 3
                hasCheckedServer = true
            }
            response.location?.let { state ->
                val value =
                    if (supportsOptionalPrecision && state.observation != null) {
                        state.copy(current = state.observation)
                    } else {
                        state
                    }
                snapshot = value
                readAt = clock()
                val serverTime = response.serverTime
                coarseCurrent = state.current
                fineValidity = durationAtRead(value.current.precisionExpiresAt, serverTime) ?: Long.MAX_VALUE
                recentValidity = durationAtRead(value.current.recentUntil, serverTime)
                lastSuccessfulAt = value.lastSuccessfulAt?.let { runCatching { Instant.parse(it) }.getOrNull() }
                manualBlockedUntil = readAt + (value.refresh?.manual?.retryAfterSeconds ?: 0)
                    .coerceIn(0, 86_400) * 1_000
                validity = durationAtRead(value.current.expiresAt, serverTime) ?: 0
                updateEvidenceQuality()
                evidenceChanges.trySend(Unit)
            }
            issue =
                when (response.outcome) {
                    "ok" -> null
                    "challenge_expired" -> LocationIssue.Challenge
                    "rate_limited" -> LocationIssue.RateLimited
                    "refresh_limited" -> LocationIssue.RefreshLimited
                    "refresh_disabled" -> LocationIssue.RefreshDisabled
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

    private fun durationAtRead(
        expiresAt: String?,
        serverTime: Instant?,
    ): Long? =
        expiresAt?.let { expiry ->
            runCatching {
                java.time.Duration
                    .between(serverTime ?: now(), Instant.parse(expiry))
                    .toMillis()
            }.getOrNull()
        }

    private fun block(seconds: Long?) {
        val elapsed = clock()
        val delay = (seconds ?: 60).coerceIn(1, (Long.MAX_VALUE - elapsed) / 1_000L)
        blockedUntil = elapsed + delay * 1_000L
        updateEvidenceQuality()
        evidenceChanges.trySend(Unit)
    }

    private fun command(
        action: String,
        value: JsonObject,
    ) = LocationCommand(action, UUID.randomUUID().toString(), value)
}
