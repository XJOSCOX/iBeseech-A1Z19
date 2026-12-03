package com.ibeseech.app.feature.entry

import android.app.AppOpsManager
import android.content.Context
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import android.os.Looper
import android.os.SystemClock
import androidx.core.content.ContextCompat
import androidx.core.location.LocationListenerCompat
import androidx.core.location.LocationManagerCompat
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlin.coroutines.resume
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

internal class ForegroundFix(
    private val latitude: Double,
    private val longitude: Double,
    val accuracy: Float,
    private val elapsedMillis: Long,
) {
    fun proof(
        challenge: String,
        precision: LocationPermission,
        elapsedNow: Long,
        notBefore: Long = 0,
    ): JsonObject? {
        val age = elapsedNow - elapsedMillis
        if (elapsedMillis < notBefore || age !in 0..89_999 || !accuracy.isFinite() || accuracy !in 0f..20_000_000f) return null
        val precise = precision == LocationPermission.Precise
        if (precise && accuracy > 100f) return null
        val quantized = datingLocationCell(latitude, longitude, 0, challenge, precise) ?: return null
        return JsonObject(quantized - "capturedAtMs" + mapOf("fixAgeMs" to JsonPrimitive(age), "accuracyMetres" to JsonPrimitive(accuracy)))
    }

    fun meaningfullyDifferent(
        other: ForegroundFix,
        permission: LocationPermission,
    ): Boolean {
        val latDelta = Math.toRadians(other.latitude - latitude)
        val lonDelta = Math.toRadians(other.longitude - longitude)
        val chord =
            sin(latDelta / 2).let { it * it } +
                cos(Math.toRadians(latitude)) * cos(Math.toRadians(other.latitude)) * sin(lonDelta / 2).let { it * it }
        val distance = 12_742_000 * asin(sqrt(chord.coerceIn(0.0, 1.0)))
        val granularity = if (permission == LocationPermission.Precise) 100f else 3_200f
        return distance > maxOf(granularity, accuracy + other.accuracy)
    }

    override fun toString() = "ForegroundFix(redacted)"
}

internal class AndroidForegroundLocation(
    context: Context,
) : ForegroundLocationDevice {
    private val context = context.applicationContext
    private val manager get() = context.getSystemService(LocationManager::class.java)
    private val appOps = context.getSystemService(AppOpsManager::class.java)

    override fun permission(): LocationPermission =
        when {
            hasPreciseDatingLocationPermission(context) && operationAllowed(AppOpsManager.OPSTR_FINE_LOCATION) -> {
                LocationPermission.Precise
            }

            hasDatingLocationPermission(context) && operationAllowed(AppOpsManager.OPSTR_COARSE_LOCATION) -> {
                LocationPermission.Approximate
            }

            else -> {
                LocationPermission.None
            }
        }

    private fun operationAllowed(operation: String): Boolean {
        val mode = appOps?.checkOpNoThrow(operation, android.os.Process.myUid(), context.packageName)
        return mode != AppOpsManager.MODE_IGNORED && mode != AppOpsManager.MODE_ERRORED
    }

    override fun permissionChanges() =
        callbackFlow {
            val listener = AppOpsManager.OnOpChangedListener { _, _ -> trySend(Unit) }
            try {
                appOps?.startWatchingMode(AppOpsManager.OPSTR_FINE_LOCATION, context.packageName, listener)
                appOps?.startWatchingMode(AppOpsManager.OPSTR_COARSE_LOCATION, context.packageName, listener)
                trySend(Unit)
                awaitClose { appOps?.stopWatchingMode(listener) }
            } catch (_: SecurityException) {
                appOps?.stopWatchingMode(listener)
                close()
            }
        }

    private fun providers(service: LocationManager) =
        service
            .getProviders(true)
            .filter {
                it == "fused" || it == LocationManager.NETWORK_PROVIDER ||
                    (it == LocationManager.GPS_PROVIDER && permission() == LocationPermission.Precise)
            }.sortedBy { listOf("fused", LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER).indexOf(it) }

    @Suppress("MissingPermission")
    override suspend fun acquire(startedAt: Long): DeviceObservation {
        if (permission() == LocationPermission.None) return DeviceObservation.Failure(LocationIssue.Permission)
        val service = manager ?: return DeviceObservation.Failure(LocationIssue.Services)
        return try {
            val sources = providers(service)
            if (!service.isLocationEnabled || sources.isEmpty()) return DeviceObservation.Failure(LocationIssue.Services)
            val valid =
                withTimeoutOrNull(7_500L) {
                    suspendCancellableCoroutine { continuation ->
                        // A fresh fix can arrive from either fused, network, or GPS.
                        // Cached results from before challenge issuance cannot be submitted.
                        val signals = sources.map { CancellationSignal() }
                        val listener =
                            object : LocationListenerCompat {
                                override fun onLocationChanged(location: Location) {
                                    val fix = location.safeFix(startedAt)
                                    if (fix != null && continuation.isActive) {
                                        signals.forEach(CancellationSignal::cancel)
                                        service.removeUpdates(this)
                                        continuation.resume(fix)
                                    }
                                }
                            }
                        continuation.invokeOnCancellation {
                            signals.forEach(CancellationSignal::cancel)
                            service.removeUpdates(listener)
                        }
                        try {
                            sources.zip(signals).forEach { (provider, signal) ->
                                if (continuation.isActive) {
                                    LocationManagerCompat.getCurrentLocation(
                                        service,
                                        provider,
                                        signal,
                                        ContextCompat.getMainExecutor(context),
                                    ) { location ->
                                        if (location != null) listener.onLocationChanged(location)
                                    }
                                    service.requestLocationUpdates(provider, 0L, 0f, listener, Looper.getMainLooper())
                                }
                            }
                        } catch (_: SecurityException) {
                            signals.forEach(CancellationSignal::cancel)
                            service.removeUpdates(listener)
                            if (continuation.isActive) continuation.resume(null)
                        } catch (_: IllegalArgumentException) {
                            signals.forEach(CancellationSignal::cancel)
                            service.removeUpdates(listener)
                            if (continuation.isActive) continuation.resume(null)
                        }
                    }
                }
            if (valid != null) {
                DeviceObservation.Fix(valid)
            } else {
                DeviceObservation.Failure(if (permission() == LocationPermission.None) LocationIssue.Permission else LocationIssue.NoFix)
            }
        } catch (_: SecurityException) {
            DeviceObservation.Failure(LocationIssue.Permission)
        } catch (_: IllegalArgumentException) {
            DeviceObservation.Failure(LocationIssue.Services)
        }
    }

    @Suppress("MissingPermission")
    override fun movement() =
        callbackFlow {
            val service = manager
            if (service == null || permission() == LocationPermission.None) {
                close()
                return@callbackFlow
            }
            val listener =
                object : LocationListenerCompat {
                    override fun onLocationChanged(location: Location) {
                        location.safeFix(SystemClock.elapsedRealtime() - 30_000)?.let { trySend(it) }
                    }
                }
            try {
                // Coarse permission exposes only an approximate observation. This
                // listener never sends coordinates and exists only while resumed.
                providers(service).firstOrNull()?.let {
                    service.requestLocationUpdates(it, 30_000, 100f, listener, Looper.getMainLooper())
                }
            } catch (_: SecurityException) {
                close()
            } catch (_: IllegalArgumentException) {
                close()
            }
            awaitClose { service.removeUpdates(listener) }
        }
}

@Suppress("DEPRECATION")
private fun Location.safeFix(startedAt: Long): ForegroundFix? {
    val mocked = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) isMock else isFromMockProvider
    val elapsed = elapsedRealtimeNanos / 1_000_000L
    if (mocked || !hasAccuracy() || !accuracy.isFinite() || accuracy < 0f ||
        elapsed !in startedAt..SystemClock.elapsedRealtime() || latitude !in -90.0..<90.0 || longitude !in -180.0..<180.0
    ) {
        return null
    }
    return ForegroundFix(latitude, longitude, accuracy, elapsed)
}
