package com.ibeseech.app.feature.entry.realtime

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.selects.select
import kotlinx.coroutines.withTimeoutOrNull
import java.time.Duration
import java.time.Instant
import kotlin.random.Random

internal interface RealtimeFeature {
    suspend fun reconcile(sessionId: String): Boolean

    suspend fun durable(
        sessionId: String,
        event: RealtimeMessage.Durable,
    ): Boolean = reconcile(sessionId)

    suspend fun temporary(
        sessionId: String,
        event: RealtimeMessage.Temporary,
    ) = Unit
}

internal enum class RealtimeStatus { Idle, Connecting, Connected, Rest }

internal class RealtimeConnectionManager(
    scope: CoroutineScope,
    private val authority: StateFlow<RealtimeCredential?>,
    private val foreground: StateFlow<Boolean>,
    private val network: StateFlow<Any?>,
    private val transport: RealtimeTransport,
    private val verify: suspend (RealtimeCredential) -> Boolean,
    initialFeatures: Map<RealtimeScope, RealtimeFeature> = emptyMap(),
    private val now: () -> Instant = Instant::now,
    private val monotonic: () -> Long = { System.nanoTime() / 1_000_000 },
    private val jitter: (Long) -> Long = { Random.nextLong(it * 3 / 4, it * 5 / 4 + 1) },
) {
    private data class Ownership(
        val credential: RealtimeCredential?,
        val foreground: Boolean,
        val network: Any?,
    )

    private data class Checkpoint(
        val feature: RealtimeFeature,
        val revision: Long,
        val cursor: String,
    )

    private data class Delivery(
        val feature: RealtimeFeature,
        val category: String,
        val id: String,
    )

    private class Subscription(
        val feature: RealtimeFeature,
        observedAtStart: Long?,
    ) {
        var address: RealtimeStream? = null
        var observed: Long? = observedAtStart
    }

    private enum class Exit { Retry, Resync, Verify, Fallback }

    private data class Result(
        val exit: Exit,
        val seconds: Long = 0,
    )

    private val features = MutableStateFlow(initialFeatures.toMap())
    private val state = MutableStateFlow(RealtimeStatus.Idle)
    val status: StateFlow<RealtimeStatus> = state
    private val cursors = mutableMapOf<RealtimeScope, Checkpoint>()
    private val delivered = LinkedHashSet<Delivery>()
    private var session: String? = null
    private var unsupported = false
    private var serverRetryAt = 0L

    private var owner: Ownership? = null
    private var openSocket: RealtimeSocket? = null

    // All connection state is confined to the provided serial application
    // scope. Cancellation of a feature callback must not delay socket teardown.
    private val job: Job =
        scope.launch {
            var connection: Job? = null
            try {
                combine(authority, foreground, network, ::Ownership).collect { next ->
                    owner = next
                    openSocket?.cancel()
                    openSocket = null
                    connection?.cancel()
                    val credential = next.credential
                    if (session != credential?.sessionId) {
                        session = credential?.sessionId
                        cursors.clear()
                        delivered.clear()
                        unsupported = false
                        serverRetryAt = 0
                    }
                    state.value = if (unsupported) RealtimeStatus.Rest else RealtimeStatus.Idle
                    if (credential != null && next.foreground && next.network != null && !unsupported) {
                        connection = launch { supervise(next, credential) }
                    }
                }
            } finally {
                owner = null
                openSocket?.cancel()
                openSocket = null
                connection?.cancel()
            }
        }

    // The wire contract has two server-owned scopes. A feature can replace its
    // own scope handler without opening another connection.
    fun register(
        scope: RealtimeScope,
        handler: RealtimeFeature,
    ): AutoCloseable {
        features.update { it + (scope to handler) }
        return AutoCloseable { features.update { if (it[scope] === handler) it - scope else it } }
    }

    fun cancel() {
        job.cancel()
    }

    private fun stillOwned(owner: Ownership) =
        this.owner === owner && authority.value === owner.credential && foreground.value && network.value == owner.network &&
            owner.credential?.deadline?.isAfter(now()) == true

    private suspend fun supervise(
        owner: Ownership,
        credential: RealtimeCredential,
    ) {
        var failures = 0
        while (stillOwned(owner)) {
            if (features.value.isEmpty()) {
                features.first { it.isNotEmpty() }
                if (!stillOwned(owner)) return
            }
            val retry = (serverRetryAt - monotonic()).coerceAtLeast(0)
            if (retry > 0) delay(retry)
            if (!stillOwned(owner)) return
            val started = monotonic()
            state.value = RealtimeStatus.Connecting
            val remaining = Duration.between(now(), credential.deadline).toMillis().coerceAtLeast(1)
            val result = withTimeoutOrNull(remaining) { runAttempt(owner, credential) }
            if (result == null) {
                if (this.owner === owner) state.value = RealtimeStatus.Idle
                return
            }
            if (!stillOwned(owner)) return
            if (result.exit == Exit.Fallback) {
                unsupported = true
                state.value = RealtimeStatus.Rest
                return
            }
            if (result.exit == Exit.Verify) runFeature { verify(credential) }
            if (!stillOwned(owner)) return
            if (result.exit == Exit.Resync) cursors.clear()
            serverRetryAt = maxOf(serverRetryAt, monotonic() + result.seconds * 1_000)
            if (monotonic() - started >= 30_000) failures = 0
            if (failures >= 7) {
                state.value = RealtimeStatus.Rest
                return
            }
            val base = (500L shl failures).coerceAtMost(30_000)
            failures++
            state.value = RealtimeStatus.Rest
            delay(jitter(base).coerceIn(250, 30_000))
        }
    }

    private suspend fun runAttempt(
        owner: Ownership,
        credential: RealtimeCredential,
    ): Result =
        coroutineScope {
            val socket =
                try {
                    transport.open(credential)
                } catch (_: IllegalArgumentException) {
                    return@coroutineScope Result(Exit.Fallback)
                }
            openSocket = socket
            val changes = Channel<Unit>(Channel.CONFLATED)
            val observe = launch { features.collect { changes.trySend(Unit) } }
            try {
                val first =
                    withTimeoutOrNull(8_000) { socket.input.receiveCatching().getOrNull() }
                        ?: return@coroutineScope Result(Exit.Retry)
                if (first !is SocketInput.Text) return@coroutineScope terminal(first)
                if (RealtimeWire.parse(first.value) != RealtimeMessage.Welcome) return@coroutineScope Result(Exit.Fallback)
                if (!stillOwned(owner)) return@coroutineScope Result(Exit.Retry)
                state.value = RealtimeStatus.Connected
                val subscribed = mutableMapOf<RealtimeScope, Subscription>()
                val retired = LinkedHashSet<RealtimeStream>()
                if (!syncSubscriptions(socket, subscribed, retired)) return@coroutineScope Result(Exit.Retry)
                while (stillOwned(owner)) {
                    val input =
                        select<SocketInput?> {
                            changes.onReceive { null }
                            socket.input.onReceiveCatching { it.getOrNull() ?: SocketInput.Failed(null, null) }
                        }
                    if (!stillOwned(owner)) return@coroutineScope Result(Exit.Retry)
                    if (input == null) {
                        if (features.value.isEmpty() ||
                            !syncSubscriptions(socket, subscribed, retired)
                        ) {
                            return@coroutineScope Result(Exit.Retry)
                        }
                        continue
                    }
                    if (input !is SocketInput.Text) return@coroutineScope terminal(input)
                    val message = RealtimeWire.parse(input.value)
                    val outcome = handle(owner, credential.sessionId, socket, subscribed, retired, message)
                    if (outcome != null) return@coroutineScope outcome
                }
                Result(Exit.Retry)
            } finally {
                observe.cancel()
                changes.cancel()
                if (openSocket === socket) openSocket = null
                socket.cancel()
            }
        }

    private fun syncSubscriptions(
        socket: RealtimeSocket,
        active: MutableMap<RealtimeScope, Subscription>,
        retired: LinkedHashSet<RealtimeStream>,
    ): Boolean {
        val desired = features.value
        for ((scope, sub) in active.toMap()) {
            val address = sub.address ?: continue
            if (desired[scope] !== sub.feature) {
                if (!socket.send(RealtimeWire.unsubscribe(address))) return false
                active.remove(scope)
                retired.add(address)
                if (retired.size > 8) retired.remove(retired.first())
                cursors.remove(scope)
            }
        }
        for ((scope, handler) in desired) {
            if (scope in active) continue
            val cursor = cursors[scope]?.takeIf { it.feature === handler }
            if (cursor == null) cursors.remove(scope)
            active[scope] = Subscription(handler, cursor?.revision)
            if (!socket.send(RealtimeWire.subscribe(scope, cursor?.cursor))) return false
        }
        return true
    }

    private suspend fun handle(
        owner: Ownership,
        sessionId: String,
        socket: RealtimeSocket,
        active: MutableMap<RealtimeScope, Subscription>,
        retired: LinkedHashSet<RealtimeStream>,
        message: RealtimeMessage,
    ): Result? {
        when (message) {
            is RealtimeMessage.Subscribed -> {
                val sub = active[message.scope] ?: return Result(Exit.Fallback)
                if (sub.address != null || active.values.any { it.address?.stream == message.address.stream }) return Result(Exit.Fallback)
                sub.address = message.address
                if (!syncSubscriptions(socket, active, retired)) return Result(Exit.Retry)
                if (message.scope == RealtimeScope.Sync && features.value[message.scope] === sub.feature) {
                    if (!runFeature { sub.feature.reconcile(sessionId) }) return Result(Exit.Retry)
                }
            }

            is RealtimeMessage.Retry -> {
                return Result(Exit.Retry, message.afterSeconds.toLong())
            }

            RealtimeMessage.Unsupported, RealtimeMessage.Welcome -> {
                return Result(Exit.Fallback)
            }

            else -> {
                val address =
                    when (message) {
                        is RealtimeMessage.Acknowledged -> message.address
                        is RealtimeMessage.Resync -> message.address
                        is RealtimeMessage.Durable -> message.address
                        is RealtimeMessage.Temporary -> message.address
                        else -> return Result(Exit.Fallback)
                    }
                if (address in retired) return null
                val (scope, sub) =
                    active.entries.firstOrNull { it.value.address == address }
                        ?: return Result(Exit.Resync)
                if (features.value[scope] !== sub.feature) return null
                return deliver(owner, sessionId, socket, scope, sub, message)
            }
        }
        return null
    }

    private suspend fun deliver(
        owner: Ownership,
        sessionId: String,
        socket: RealtimeSocket,
        scope: RealtimeScope,
        sub: Subscription,
        message: RealtimeMessage,
    ): Result? {
        when (message) {
            is RealtimeMessage.Acknowledged -> {
                val observed = sub.observed ?: return Result(Exit.Resync)
                if (message.revision > observed) return Result(Exit.Resync)
                val previous = cursors[scope]?.revision ?: -1
                if (message.revision >= previous) cursors[scope] = Checkpoint(sub.feature, message.revision, message.cursor)
            }

            is RealtimeMessage.Resync -> {
                val boundary = message.revision
                if (boundary != null && scope != RealtimeScope.Account) return Result(Exit.Fallback)
                if (boundary != null) cursors.remove(scope)
                if (!runFeature { sub.feature.reconcile(sessionId) }) return Result(Exit.Retry)
                if (boundary != null && stillOwned(owner) && features.value[scope] === sub.feature) {
                    sub.observed = boundary
                    if (!socket.send(RealtimeWire.checkpoint("sync.complete", message.address, boundary))) return Result(Exit.Retry)
                }
            }

            is RealtimeMessage.Durable -> {
                if (scope != RealtimeScope.Account) return Result(Exit.Fallback)
                val observed = sub.observed ?: return Result(Exit.Resync)
                if (message.revision <= observed) return null
                if (observed == Long.MAX_VALUE || message.revision != observed + 1) return Result(Exit.Resync)
                val key = Delivery(sub.feature, "durable", message.id)
                if (key !in delivered &&
                    !runFeature { sub.feature.durable(sessionId, message) }
                ) {
                    return Result(Exit.Retry)
                }
                if (stillOwned(owner) && features.value[scope] === sub.feature) {
                    rememberDelivered(key)
                    sub.observed = message.revision
                    if (!socket.send(RealtimeWire.checkpoint("ack", message.address, message.revision))) return Result(Exit.Retry)
                }
            }

            is RealtimeMessage.Temporary -> {
                val key = Delivery(sub.feature, scope.wire, message.id)
                if (message.expires.isAfter(now()) && key !in delivered) {
                    val handled =
                        runFeature {
                            sub.feature.temporary(sessionId, message)
                            true
                        }
                    if (handled && stillOwned(owner) && features.value[scope] === sub.feature) rememberDelivered(key)
                }
            }

            else -> {
                return Result(Exit.Fallback)
            }
        }
        return null
    }

    private suspend fun runFeature(action: suspend () -> Boolean): Boolean =
        try {
            withTimeoutOrNull(10_000) { action() } == true
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            false
        }

    private fun rememberDelivered(key: Delivery) {
        delivered.add(key)
        if (delivered.size > 256) delivered.remove(delivered.first())
    }

    private fun terminal(input: SocketInput): Result =
        when (input) {
            is SocketInput.Closed -> {
                when (input.code) {
                    4401 -> Result(Exit.Verify)
                    4409 -> Result(Exit.Resync)
                    4429 -> Result(Exit.Retry, 5)
                    1002, 1003, 1008, 1009 -> Result(Exit.Fallback)
                    else -> Result(Exit.Retry)
                }
            }

            is SocketInput.Failed -> {
                when (input.status) {
                    401 -> Result(Exit.Verify)
                    400, 403, 404, 405, 426, 501 -> Result(Exit.Fallback)
                    else -> Result(Exit.Retry, input.retrySeconds?.coerceIn(0, 120) ?: if (input.status == 429) 5 else 0)
                }
            }

            SocketInput.Invalid, is SocketInput.Text -> {
                Result(Exit.Fallback)
            }
        }
}
