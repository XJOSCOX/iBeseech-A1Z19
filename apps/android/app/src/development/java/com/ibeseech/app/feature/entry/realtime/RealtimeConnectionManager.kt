package com.ibeseech.app.feature.entry.realtime

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.selects.select
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.withTimeoutOrNull
import java.time.Duration
import java.time.Instant
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.random.Random

internal class RealtimeFeatureWork(
    val sessionId: String,
    private val current: () -> Boolean,
) {
    // Apply feature state on the owning serial coroutine after each suspended
    // read. The feature must not publish a result outside this custody check.
    fun commitIfCurrent(apply: () -> Unit): Boolean {
        if (!current()) return false
        apply()
        return true
    }
}

internal interface RealtimeFeature {
    suspend fun reconcile(work: RealtimeFeatureWork): Boolean

    suspend fun durable(
        work: RealtimeFeatureWork,
        event: RealtimeMessage.Durable,
    ): Boolean = reconcile(work)

    suspend fun temporary(
        work: RealtimeFeatureWork,
        event: RealtimeMessage.Temporary,
    ) = Unit
}

internal enum class RealtimeStatus { Idle, Connecting, Connected, Rest }

internal class RealtimeConnectionManager(
    private val scope: CoroutineScope,
    private val authority: StateFlow<RealtimeCredential?>,
    private val foreground: StateFlow<Boolean>,
    private val network: StateFlow<Any?>,
    private val transport: RealtimeTransport,
    private val verify: suspend (RealtimeCredential) -> Boolean,
    initialFeatures: Map<RealtimeScope, RealtimeFeature> = emptyMap(),
    private val onDiscoveryInvalidation: () -> Unit = {},
    private val now: () -> Instant = Instant::now,
    private val monotonic: () -> Long = { System.nanoTime() / 1_000_000 },
    jitter: (Long) -> Long = { Random.nextLong(it * 3 / 4, it * 5 / 4 + 1) },
    private val pause: suspend (Long) -> Unit = { delay(it) },
) {
    private data class Ownership(
        val credential: RealtimeCredential?,
        val foreground: Boolean,
        val network: Any?,
    )

    private data class Checkpoint(
        val registrationId: Any,
        val revision: Long,
        val cursor: String,
    )

    private data class Delivery(
        val registrationId: Any,
        val category: String,
        val id: String,
    )

    private class Registration(
        val feature: RealtimeFeature,
    ) {
        val id = Any()
    }

    private class Subscription(
        val registration: Registration,
        observedAtStart: Long?,
    ) {
        var address: RealtimeStream? = null
        var observed: Long? = observedAtStart
        var ready = false
        var boundaryPending = false
        var boundaryRevision: Long? = null
        var worker: Job? = null
        val inbox = Channel<RealtimeMessage>(REALTIME_FEATURE_QUEUE)

        fun close() {
            inbox.cancel()
            worker?.cancel()
        }
    }

    private enum class Exit { Retry, Resync, Verify, Fallback }

    private data class Result(
        val exit: Exit,
        val seconds: Long = 0,
    )

    private val features = MutableStateFlow(initialFeatures.mapValues { Registration(it.value) })
    private val workerSlots = RealtimeScope.entries.associateWith { Semaphore(2) }
    private val retry = RealtimeRetry(jitter)
    private val state = MutableStateFlow(RealtimeStatus.Idle)
    val status: StateFlow<RealtimeStatus> = state
    private val cursors = mutableMapOf<RealtimeScope, Checkpoint>()
    private val delivered = LinkedHashSet<Delivery>()
    private var session: String? = null
    private var unsupported = false

    private val stopped = AtomicBoolean(false)
    private var owner: Ownership? = null
    private var activeAttempt: Attempt? = null

    // All connection state is confined to the provided serial application
    // scope. Cancellation of a feature callback must not delay socket teardown.
    private val job: Job =
        scope.launch {
            var connection: Job? = null
            try {
                combine(authority, foreground, network, ::Ownership).collect { next ->
                    val credential = next.credential
                    if (session == credential?.sessionId && activeAttempt?.wasHealthy() == true) retry.reset()
                    owner = next
                    retireAttempt()
                    connection?.cancel()
                    if (session != credential?.sessionId) {
                        session = credential?.sessionId
                        cursors.clear()
                        delivered.clear()
                        unsupported = false
                        retry.reset()
                    }
                    state.value = if (unsupported) RealtimeStatus.Rest else RealtimeStatus.Idle
                    if (credential != null && next.foreground && next.network != null && !unsupported) {
                        connection =
                            launch {
                                val remaining = Duration.between(now(), credential.deadline).toMillis().coerceAtLeast(1)
                                val completed =
                                    withTimeoutOrNull(remaining) {
                                        supervise(next, credential)
                                        true
                                    }
                                if (completed == null && this@RealtimeConnectionManager.owner === next) {
                                    state.value = RealtimeStatus.Idle
                                }
                            }
                    }
                }
            } finally {
                owner = null
                retireAttempt()
                connection?.cancel()
            }
        }

    // The wire contract has two server-owned scopes. A feature can replace its
    // own scope handler without opening another connection.
    fun register(
        scope: RealtimeScope,
        handler: RealtimeFeature,
    ): AutoCloseable {
        val registration = Registration(handler)
        features.update { it + (scope to registration) }
        return AutoCloseable { features.update { if (it[scope] === registration) it - scope else it } }
    }

    fun cancel() {
        stopped.set(true)
        job.cancel()
    }

    private fun retireAttempt() {
        val previous = activeAttempt
        activeAttempt = null
        previous?.cancelSocket()
    }

    private fun stillOwned(owner: Ownership) =
        !stopped.get() && this.owner === owner && authority.value === owner.credential &&
            foreground.value && network.value == owner.network && owner.credential?.deadline?.isAfter(now()) == true

    private suspend fun supervise(
        owner: Ownership,
        credential: RealtimeCredential,
    ) {
        while (stillOwned(owner)) {
            features.first { it.isNotEmpty() }
            val wait = retry.remaining(monotonic())
            if (wait > 0) pause(wait)
            if (!stillOwned(owner) || features.value.isEmpty()) continue
            retry.started(monotonic())
            state.value = RealtimeStatus.Connecting
            val socket =
                try {
                    transport.open(credential)
                } catch (_: IllegalArgumentException) {
                    unsupported = true
                    state.value = RealtimeStatus.Rest
                    return
                }
            val attempt = Attempt(owner, credential.sessionId, socket)
            activeAttempt = attempt
            val result = attempt.run()
            if (!stillOwned(owner)) return
            if (result.exit == Exit.Fallback) {
                unsupported = true
                state.value = RealtimeStatus.Rest
                return
            }
            if (result.exit == Exit.Resync) cursors.clear()
            retry.failed(monotonic(), result.seconds * 1_000, attempt.wasHealthy())
            state.value = RealtimeStatus.Rest
            if (result.exit == Exit.Verify) runFeature { verify(credential) }
        }
    }

    private inner class Attempt(
        private val owner: Ownership,
        private val sessionId: String,
        private val socket: RealtimeSocket,
    ) {
        private val active = mutableMapOf<RealtimeScope, Subscription>()
        private val retired = LinkedHashSet<RealtimeStream>()
        private val failures = Channel<Pair<Subscription, Result>>(RealtimeScope.entries.size)
        private var healthySince: Long? = null
        private var earnedHealthyReset = false

        fun cancelSocket() = socket.cancel()

        fun wasHealthy() = earnedHealthyReset || healthySince?.let { monotonic() - it >= 30_000 } == true

        private fun checkHealth() {
            val desired = features.value
            if (desired.isNotEmpty() &&
                desired.all { (key, registration) ->
                    active[key]?.let { it.ready && it.registration === registration } == true
                }
            ) {
                if (healthySince == null) healthySince = monotonic()
            } else {
                earnedHealthyReset = wasHealthy()
                healthySince = null
            }
        }

        private fun current(
            key: RealtimeScope,
            lane: Subscription,
        ) = stillOwned(owner) && activeAttempt === this && active[key] === lane && features.value[key] === lane.registration

        suspend fun run(): Result {
            val changes = Channel<Unit>(Channel.CONFLATED)
            val observer = scope.launch { features.collect { changes.trySend(Unit) } }
            try {
                val first = withTimeoutOrNull(8_000) { socket.input.receiveCatching().getOrNull() } ?: return Result(Exit.Retry)
                if (first !is SocketInput.Text) return terminal(first)
                when (val greeting = RealtimeWire.parse(first.value)) {
                    RealtimeMessage.Welcome -> Unit
                    is RealtimeMessage.Retry -> return Result(Exit.Retry, greeting.afterSeconds.toLong())
                    else -> return Result(Exit.Fallback)
                }
                if (!stillOwned(owner)) return Result(Exit.Retry)
                state.value = RealtimeStatus.Connected
                if (!syncSubscriptions()) return Result(Exit.Retry)
                while (stillOwned(owner)) {
                    val exit =
                        select<Result?> {
                            failures.onReceive { (lane, result) ->
                                result.takeIf { active.any { (key, value) -> value === lane && current(key, lane) } }
                            }
                            changes.onReceive {
                                if (features.value.isEmpty() || !syncSubscriptions()) Result(Exit.Retry) else null
                            }
                            socket.input.onReceiveCatching { incoming ->
                                if (!stillOwned(owner)) return@onReceiveCatching Result(Exit.Retry)
                                when (val frame = incoming.getOrNull()) {
                                    null -> Result(Exit.Retry)
                                    is SocketInput.Text -> route(RealtimeWire.parse(frame.value))
                                    else -> terminal(frame)
                                }
                            }
                        }
                    if (exit != null) return exit
                }
                return Result(Exit.Retry)
            } finally {
                if (activeAttempt === this) activeAttempt = null
                socket.cancel()
                observer.cancel()
                changes.cancel()
                active.values.forEach(Subscription::close)
                failures.cancel()
            }
        }

        private fun syncSubscriptions(): Boolean {
            val desired = features.value
            for ((key, lane) in active.toMap()) {
                val address = lane.address ?: continue
                if (desired[key] !== lane.registration) {
                    if (!socket.send(RealtimeWire.unsubscribe(address))) return false
                    active.remove(key)
                    lane.close()
                    retired.add(address)
                    if (retired.size > 8) retired.remove(retired.first())
                    cursors.remove(key)
                }
            }
            for ((key, registration) in desired) {
                if (key in active) continue
                val cursor = cursors[key]?.takeIf { it.registrationId === registration.id }
                if (cursor == null) cursors.remove(key)
                active[key] = Subscription(registration, cursor?.revision)
                if (!socket.send(RealtimeWire.subscribe(key, cursor?.cursor))) return false
            }
            checkHealth()
            return true
        }

        private fun route(message: RealtimeMessage): Result? {
            when (message) {
                is RealtimeMessage.Subscribed -> {
                    val lane = active[message.scope] ?: return Result(Exit.Fallback)
                    if (lane.address != null ||
                        active.values.any { it.address?.stream == message.address.stream }
                    ) {
                        return Result(Exit.Fallback)
                    }
                    lane.address = message.address
                    if (!syncSubscriptions()) return Result(Exit.Retry)
                    if (!current(message.scope, lane)) return null
                    if (!startWorker(message.scope, lane)) return Result(Exit.Retry)
                    return enqueue(lane, message)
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
                    val (key, lane) = active.entries.firstOrNull { it.value.address == address } ?: return Result(Exit.Resync)
                    if (!current(key, lane)) return null
                    if (key == RealtimeScope.Sync && message is RealtimeMessage.Resync && message.revision == null) {
                        onDiscoveryInvalidation()
                    }
                    if (message is RealtimeMessage.Resync && message.revision != null) {
                        lane.ready = false
                        lane.boundaryPending = true
                        lane.boundaryRevision = null
                        checkHealth()
                    }
                    return enqueue(lane, message)
                }
            }
        }

        private fun enqueue(
            lane: Subscription,
            message: RealtimeMessage,
        ) = if (lane.inbox.trySend(message).isSuccess) null else Result(Exit.Retry)

        private fun startWorker(
            key: RealtimeScope,
            lane: Subscription,
        ): Boolean {
            val slots = workerSlots.getValue(key)
            // Keep one replacement slot per scope so a canceled callback cannot
            // block its successor. Never queue a job waiting for a worker slot.
            if (!slots.tryAcquire()) return false
            val worker =
                scope.launch {
                    for (message in lane.inbox) {
                        if (!current(key, lane)) break
                        val outcome = deliver(key, lane, message) ?: continue
                        if (current(key, lane) && failures.trySend(lane to outcome).isFailure) socket.cancel()
                        break
                    }
                }
            worker.invokeOnCompletion { slots.release() }
            lane.worker = worker
            return true
        }

        private suspend fun feature(
            key: RealtimeScope,
            lane: Subscription,
            work: suspend (RealtimeFeatureWork) -> Boolean,
        ) = runFeature {
            val job = currentCoroutineContext()[Job]
            val custody = RealtimeFeatureWork(sessionId) { job?.isActive == true && current(key, lane) }
            if (!current(key, lane)) false else work(custody)
        }

        private suspend fun deliver(
            key: RealtimeScope,
            lane: Subscription,
            message: RealtimeMessage,
        ): Result? {
            val handler = lane.registration.feature
            val address = checkNotNull(lane.address)
            when (message) {
                is RealtimeMessage.Subscribed -> {
                    val ready = if (key == RealtimeScope.Sync) feature(key, lane, handler::reconcile) else lane.observed != null
                    if (!current(key, lane)) return null
                    if (key == RealtimeScope.Sync && !ready) return Result(Exit.Retry)
                    lane.ready = ready && !lane.boundaryPending
                    checkHealth()
                }

                is RealtimeMessage.Acknowledged -> {
                    val observed = lane.observed ?: return Result(Exit.Resync)
                    if (message.revision > observed) return Result(Exit.Resync)
                    val previous = cursors[key]?.revision ?: -1
                    if (message.revision >= previous) cursors[key] = Checkpoint(lane.registration.id, message.revision, message.cursor)
                    if (message.revision == lane.boundaryRevision) {
                        lane.boundaryRevision = null
                        lane.boundaryPending = false
                        lane.ready = true
                        checkHealth()
                    }
                }

                is RealtimeMessage.Resync -> {
                    val boundary = message.revision
                    if (boundary != null && key != RealtimeScope.Account) return Result(Exit.Fallback)
                    if (boundary != null) cursors.remove(key)
                    if (!feature(key, lane, handler::reconcile)) return Result(Exit.Retry)
                    if (boundary != null && current(key, lane)) {
                        lane.observed = boundary
                        lane.boundaryRevision = boundary
                        if (!socket.send(RealtimeWire.checkpoint("sync.complete", address, boundary))) return Result(Exit.Retry)
                    }
                }

                is RealtimeMessage.Durable -> {
                    if (key != RealtimeScope.Account) return Result(Exit.Fallback)
                    val observed = lane.observed ?: return Result(Exit.Resync)
                    if (message.revision <= observed) return null
                    if (observed == Long.MAX_VALUE || message.revision != observed + 1) return Result(Exit.Resync)
                    val delivery = Delivery(lane.registration.id, "durable", message.id)
                    if (delivery !in delivered && !feature(key, lane) { handler.durable(it, message) }) return Result(Exit.Retry)
                    if (current(key, lane)) {
                        rememberDelivered(delivery)
                        lane.observed = message.revision
                        if (!socket.send(RealtimeWire.checkpoint("ack", address, message.revision))) return Result(Exit.Retry)
                    }
                }

                is RealtimeMessage.Temporary -> {
                    val delivery = Delivery(lane.registration.id, key.wire, message.id)
                    if (message.expires.isAfter(now()) && delivery !in delivered) {
                        val handled =
                            feature(key, lane) {
                                handler.temporary(it, message)
                                true
                            }
                        if (handled && current(key, lane)) rememberDelivered(delivery)
                    }
                }

                else -> {
                    return Result(Exit.Fallback)
                }
            }
            return null
        }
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
