package com.ibeseech.app.feature.entry

import android.os.SystemClock
import android.util.Log
import com.ibeseech.app.BuildConfig

// Opt in on the Development debug device. No identifiers, content or outcomes
// from the wire are logged. A run number is only the device's monotonic clock.
internal object DiscoveryTiming {
    private const val TAG = "IBDiscoveryTiming"

    enum class Stage {
        SocketFrame,
        SyncInvalidation,
        SocketSignal,
        ForegroundSignal,
        LiveReconcile,
        LiveRetry,
        ForegroundDetail,
        SearchAudit,
        CapabilitiesStarted,
        CapabilitiesFinished,
        RestStarted,
        RestFinished,
        ProjectionApplied,
        ComposeDraw,
    }

    fun start(stage: Stage): Long {
        if (!enabled()) return 0L
        val run = SystemClock.elapsedRealtimeNanos()
        record(stage, run)
        return run
    }

    fun record(
        stage: Stage,
        run: Long,
    ) {
        if (run > 0L && enabled()) {
            Log.d(TAG, "stage=${stage.name} run=$run elapsedNanos=${SystemClock.elapsedRealtimeNanos()}")
        }
    }

    fun enabled(): Boolean = BuildConfig.DEBUG && Log.isLoggable(TAG, Log.DEBUG)
}
