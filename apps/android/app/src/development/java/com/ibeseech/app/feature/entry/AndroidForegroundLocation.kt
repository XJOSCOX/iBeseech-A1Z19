package com.ibeseech.app.feature.entry

import android.app.AppOpsManager
import android.content.Context
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.Looper
import android.os.SystemClock
import androidx.core.location.LocationListenerCompat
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
    latitude: Double,
    longitude: Double,
    val accuracy: Float,
    private val elapsedMillis: Long,
    val permission: LocationPermission = LocationPermission.Approximate,
) {
    private val latitude = (kotlin.math.floor(latitude * 50) + 0.5) / 50
    private val longitude = (kotlin.math.floor(longitude * 50) + 0.5) / 50
    private val fineLat = if (permission == LocationPermission.Precise) kotlin.math.floor(latitude * 1_000).toInt() * 100 + 50 else null
    private val fineLon = if (permission == LocationPermission.Precise) kotlin.math.floor(longitude * 1_000).toInt() * 100 + 50 else null

    fun proof(
        challenge: String,
        elapsedNow: Long,
        notBefore: Long = 0,
        sendPrecise: Boolean = false,
    ): JsonObject? {
        val age = elapsedNow - elapsedMillis
        if (elapsedMillis < notBefore || age !in 0..89_999 || !accuracy.isFinite() || accuracy !in 0f..20_000_000f) return null
        val quantized =
            if (sendPrecise && fineLat != null && fineLon != null && accuracy <= 100f) {
                mapOf(
                    "latitudeE5" to JsonPrimitive(fineLat),
                    "longitudeE5" to JsonPrimitive(fineLon),
                    "challenge" to JsonPrimitive(challenge),
                )
            } else {
                datingLocationCell(latitude, longitude, 0, challenge) ?: return null
            }
        return JsonObject(quantized - "capturedAtMs" + mapOf("fixAgeMs" to JsonPrimitive(age), "accuracyMetres" to JsonPrimitive(accuracy)))
    }

    fun meaningfullyDifferent(other: ForegroundFix): Boolean {
        val latDelta = Math.toRadians(other.latitude - latitude)
        val lonDelta = Math.toRadians(other.longitude - longitude)
        val chord =
            sin(latDelta / 2).let { it * it } +
                cos(Math.toRadians(latitude)) * cos(Math.toRadians(other.latitude)) * sin(lonDelta / 2).let { it * it }
        val distance = 12_742_000 * asin(sqrt(chord.coerceIn(0.0, 1.0)))
        return distance > maxOf(3_200f, accuracy + other.accuracy)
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
            hasPreciseDatingLocationPermission(context) && hasDatingLocationPermission(context) &&
                operationAllowed(AppOpsManager.OPSTR_FINE_LOCATION) && operationAllowed(AppOpsManager.OPSTR_COARSE_LOCATION) -> {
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
            val appOps = appOps
            if (appOps == null) {
                close()
                return@callbackFlow
            }
            try {
                appOps.startWatchingMode(AppOpsManager.OPSTR_COARSE_LOCATION, context.packageName, listener)
                appOps.startWatchingMode(AppOpsManager.OPSTR_FINE_LOCATION, context.packageName, listener)
                trySend(Unit)
                awaitClose()
            } catch (_: SecurityException) {
                close()
            } finally {
                appOps.stopWatchingMode(listener)
            }
        }

    private fun providers(
        service: LocationManager,
        access: LocationPermission,
    ) = service
        .getProviders(true)
        .filter {
            it == "fused" || it == LocationManager.NETWORK_PROVIDER ||
                (access == LocationPermission.Precise && it == LocationManager.GPS_PROVIDER)
        }.sortedBy { it != "fused" }

    @Suppress("MissingPermission")
    override suspend fun acquire(
        startedAt: Long,
        timeoutMillis: Long,
        cacheAllowed: Boolean,
        preciseAllowed: Boolean,
    ): DeviceObservation {
        val grant = permission()
        if (grant == LocationPermission.None) return DeviceObservation.Failure(LocationIssue.Permission)
        val access = if (preciseAllowed) grant else LocationPermission.Approximate
        val oldest = if (cacheAllowed) startedAt - 30_000 else startedAt
        val service = manager ?: return DeviceObservation.Failure(LocationIssue.Services)
        return try {
            val sources = providers(service, access)
            if (!service.isLocationEnabled || sources.isEmpty()) return DeviceObservation.Failure(LocationIssue.Services)
            val cached =
                if (cacheAllowed) {
                    sources
                        .mapNotNull { provider ->
                            service.getLastKnownLocation(provider)?.let { safeFix(it, oldest, access, grant) }
                        }.minByOrNull { it.accuracy }
                } else {
                    null
                }
            val valid =
                cached ?: withTimeoutOrNull(timeoutMillis) {
                    suspendCancellableCoroutine { continuation ->
                        // Every source competes to supply the one qualifying observation.
                        val listener =
                            object : LocationListenerCompat {
                                override fun onLocationChanged(location: Location) {
                                    val fix = safeFix(location, oldest, access, grant)
                                    if (fix != null && continuation.isActive) {
                                        service.removeUpdates(this)
                                        continuation.resume(fix)
                                    }
                                }
                            }
                        continuation.invokeOnCancellation {
                            service.removeUpdates(listener)
                        }
                        try {
                            sources.forEach { provider ->
                                if (continuation.isActive) {
                                    service.requestLocationUpdates(provider, 0L, 0f, listener, Looper.getMainLooper())
                                }
                            }
                        } catch (_: SecurityException) {
                            service.removeUpdates(listener)
                            if (continuation.isActive) continuation.resume(null)
                        } catch (_: IllegalArgumentException) {
                            service.removeUpdates(listener)
                            if (continuation.isActive) continuation.resume(null)
                        }
                    }
                }
            if (valid != null && permission() == grant) {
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
}

@Suppress("DEPRECATION")
private fun AndroidForegroundLocation.safeFix(
    location: Location,
    startedAt: Long,
    access: LocationPermission,
    grant: LocationPermission,
): ForegroundFix? = if (permission() == grant) location.safeFix(startedAt, access) else null

@Suppress("DEPRECATION")
private fun Location.safeFix(
    startedAt: Long,
    access: LocationPermission,
): ForegroundFix? {
    val mocked = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) isMock else isFromMockProvider
    val elapsed = elapsedRealtimeNanos / 1_000_000L
    if (mocked || !hasAccuracy() || !accuracy.isFinite() || accuracy < 0f ||
        elapsed !in startedAt..SystemClock.elapsedRealtime() || latitude !in -90.0..<90.0 || longitude !in -180.0..<180.0
    ) {
        return null
    }
    return ForegroundFix(latitude, longitude, accuracy, elapsed, access)
}
