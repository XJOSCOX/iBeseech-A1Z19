package com.ibeseech.app.feature.entry

import android.os.SystemClock
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.ibeseech.app.R
import kotlinx.coroutines.delay
import java.text.NumberFormat

// Build 17 normalizes Retry-After to integral delay-seconds, at most one day.
private const val MAX_SERVER_RETRY_AFTER_SECONDS = 86_400L

internal fun parseRetryAfterSeconds(header: String): Long? =
    header
        .trim()
        .takeIf { it.all { char -> char in '0'..'9' } }
        ?.toLongOrNull()
        ?.takeIf { it in 1..MAX_SERVER_RETRY_AFTER_SECONDS }

internal fun passwordRetryDeadline(
    nowMillis: Long,
    seconds: Long,
): Long? = seconds.takeIf { it > 0 && it <= (Long.MAX_VALUE - nowMillis) / 1000 }?.let { nowMillis + it * 1000 }

internal fun passwordRetryRemainingSeconds(
    nowMillis: Long,
    deadlineMillis: Long,
): Long {
    val remaining = (deadlineMillis - nowMillis).coerceAtLeast(0)
    return remaining / 1000 + if (remaining % 1000 == 0L) 0 else 1
}

@Composable
internal fun PasswordRetryFeedback(deadlineMillis: Long) {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var remaining by remember(deadlineMillis) {
        mutableLongStateOf(passwordRetryRemainingSeconds(SystemClock.elapsedRealtime(), deadlineMillis))
    }
    LaunchedEffect(lifecycle, deadlineMillis) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (true) {
                val now = SystemClock.elapsedRealtime()
                remaining = passwordRetryRemainingSeconds(now, deadlineMillis)
                if (remaining == 0L) break
                delay((deadlineMillis - now).coerceAtMost(1000))
            }
        }
    }
    val minutes = remaining > 60
    val count = if (minutes) (remaining - 1) / 60 + 1 else remaining
    val locale = LocalConfiguration.current.locales[0]
    val formatted = remember(locale, count) { NumberFormat.getIntegerInstance(locale).format(count) }
    val text =
        if (count == 0L) {
            stringResource(R.string.auth_password_retry_ready)
        } else {
            val units = if (minutes) R.plurals.auth_password_retry_minutes else R.plurals.auth_password_retry_seconds
            pluralStringResource(units, count.coerceAtMost(Int.MAX_VALUE.toLong()).toInt(), formatted)
        }
    Text(
        text,
        Modifier.testTag("entry-password-retry").semantics {
            // Avoid a screen-reader announcement on every tick.
            if (count == 0L) liveRegion = LiveRegionMode.Polite
        },
    )
}
