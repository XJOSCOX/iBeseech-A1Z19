package com.ibeseech.app.feature.entry.realtime

internal const val REALTIME_FEATURE_QUEUE = 8

internal class RealtimeRetry(
    private val jitter: (Long) -> Long,
) {
    private var failures = 0
    private var retryAt = 0L

    fun reset() {
        failures = 0
        retryAt = 0L
    }

    fun started(now: Long) {
        if (failures == 8) retryAt = maxOf(retryAt, now + 60_000)
    }

    fun failed(
        now: Long,
        serverMillis: Long,
        healthy: Boolean,
    ) {
        if (healthy) reset()
        failures = (failures + 1).coerceAtMost(8)
        val localMillis = if (failures == 8) 60_000 else jitter((500L shl (failures - 1)).coerceAtMost(30_000)).coerceIn(250, 30_000)
        retryAt = maxOf(retryAt, now + maxOf(localMillis, serverMillis))
    }

    fun remaining(now: Long) = (retryAt - now).coerceAtLeast(0)
}
