package com.ibeseech.app.feature.entry

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import android.os.SystemClock
import androidx.core.content.ContextCompat
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlin.coroutines.resume
import kotlin.math.floor
import kotlin.math.roundToInt

internal fun hasDatingLocationPermission(context: Context): Boolean =
    hasPreciseDatingLocationPermission(context) ||
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

internal fun hasPreciseDatingLocationPermission(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

internal suspend fun foregroundDatingFix(
    context: Context,
    challenge: String? = null,
    allowPrecise: Boolean = false,
): JsonObject? {
    if (!hasDatingLocationPermission(context)) return null
    val manager = context.getSystemService(LocationManager::class.java) ?: return null
    val precise = allowPrecise && hasPreciseDatingLocationPermission(context)
    return try {
        val provider =
            manager.getProviders(true).firstOrNull { it == "fused" }
                ?: LocationManager.GPS_PROVIDER.takeIf { precise && manager.isProviderEnabled(it) }
                ?: LocationManager.NETWORK_PROVIDER.takeIf(manager::isProviderEnabled)
                ?: return null
        val fix =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                withTimeoutOrNull(7500) {
                    suspendCancellableCoroutine { continuation ->
                        val signal = CancellationSignal()
                        continuation.invokeOnCancellation { signal.cancel() }
                        manager.getCurrentLocation(provider, signal, ContextCompat.getMainExecutor(context)) { location ->
                            if (continuation.isActive) continuation.resume(location)
                        }
                    }
                }
            } else {
                manager.getLastKnownLocation(provider)
            }
        fix?.let {
            val precisionAllowed = precise && hasPreciseDatingLocationPermission(context) && it.hasAccuracy() && it.accuracy <= 100f
            fixPayload(it, challenge, precisionAllowed)
        }
    } catch (_: SecurityException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }
}

@Suppress("DEPRECATION")
private fun fixPayload(
    fix: Location,
    challenge: String?,
    precise: Boolean,
): JsonObject? {
    val mocked = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) fix.isMock else fix.isFromMockProvider
    val age = (SystemClock.elapsedRealtimeNanos() - fix.elapsedRealtimeNanos) / 1_000_000_000
    if (mocked != (challenge == null) || age !in 0L..900L ||
        fix.latitude !in -90.0..<90.0 || fix.longitude !in -180.0..<180.0
    ) {
        return null
    }
    if (challenge != null) {
        return datingLocationCell(fix.latitude, fix.longitude, fix.time, challenge, precise)
    }
    return JsonObject(
        mapOf(
            "latitude" to JsonPrimitive(fix.latitude),
            "longitude" to JsonPrimitive(fix.longitude),
            "capturedAtMs" to JsonPrimitive(fix.time),
        ),
    )
}

internal fun datingLocationCell(
    latitude: Double,
    longitude: Double,
    capturedAtMs: Long,
    challenge: String,
    precise: Boolean = false,
): JsonObject? {
    if (latitude !in -90.0..<90.0 || longitude !in -180.0..<180.0) return null
    val latitudeUnits = if (precise) (latitude * 100_000).roundToInt().coerceAtMost(8_999_999) else floor(latitude * 50).toInt()
    val longitudeUnits = if (precise) (longitude * 100_000).roundToInt().coerceAtMost(17_999_999) else floor(longitude * 50).toInt()
    return JsonObject(
        mapOf(
            (if (precise) "latitudeE5" else "latitudeCell") to JsonPrimitive(latitudeUnits),
            (if (precise) "longitudeE5" else "longitudeCell") to JsonPrimitive(longitudeUnits),
            "capturedAtMs" to JsonPrimitive(capturedAtMs),
            "challenge" to JsonPrimitive(challenge),
        ),
    )
}
