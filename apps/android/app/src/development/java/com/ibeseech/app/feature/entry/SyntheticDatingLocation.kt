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

internal fun hasDatingLocationPermission(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

internal suspend fun foregroundDatingFix(
    context: Context,
    challenge: String? = null,
): JsonObject? {
    if (!hasDatingLocationPermission(context)) return null
    val manager = context.getSystemService(LocationManager::class.java) ?: return null
    return try {
        val provider =
            manager.getProviders(true).firstOrNull { it == "fused" }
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
        fix?.let { fixPayload(it, challenge) }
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
): JsonObject? {
    val mocked = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) fix.isMock else fix.isFromMockProvider
    val age = (SystemClock.elapsedRealtimeNanos() - fix.elapsedRealtimeNanos) / 1_000_000_000
    if (mocked != (challenge == null) || age !in 0L..900L ||
        fix.latitude !in -90.0..<90.0 || fix.longitude !in -180.0..<180.0
    ) {
        return null
    }
    if (challenge != null) {
        return datingLocationCell(fix.latitude, fix.longitude, fix.time, challenge)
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
): JsonObject? {
    if (latitude !in -90.0..<90.0 || longitude !in -180.0..<180.0) return null
    return JsonObject(
        mapOf(
            "latitudeCell" to JsonPrimitive(floor(latitude * 50).toInt()),
            "longitudeCell" to JsonPrimitive(floor(longitude * 50).toInt()),
            "capturedAtMs" to JsonPrimitive(capturedAtMs),
            "challenge" to JsonPrimitive(challenge),
        ),
    )
}
