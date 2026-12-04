package com.ibeseech.app.feature.entry

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberUpdatedState
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable

@Serializable
internal data class ForegroundPresence(
    val foreground: Boolean,
)

@Serializable
internal data class PresenceSettings(
    val heartbeatSeconds: Int,
)

@Composable
internal fun ObserveMemberPresence(
    sessions: EntrySessions,
    sessionId: String,
    onSessionRejected: () -> Unit,
) {
    val sessionRejected = rememberUpdatedState(onSessionRejected)
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle, sessions, sessionId) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            var heartbeatSeconds = 60
            try {
                while (isActive) {
                    try {
                        heartbeatSeconds =
                            withContext(Dispatchers.IO) { sessions.updatePresence(sessionId, foreground = true) }
                                .heartbeatSeconds
                                .coerceIn(15, 120)
                    } catch (failure: AuthException) {
                        if (failure.reason == AuthFailure.SessionEnded || failure.reason == AuthFailure.Denied) {
                            sessionRejected.value()
                            break
                        }
                        // Absence of a heartbeat lets the server expire the lease.
                    }
                    delay(heartbeatSeconds * 1_000L)
                }
            } finally {
                withContext(NonCancellable + Dispatchers.IO) {
                    try {
                        sessions.updatePresence(sessionId, foreground = false)
                    } catch (_: AuthException) {
                        // Sign-out or a lost connection is also covered by server expiry.
                    }
                }
            }
        }
    }
}
