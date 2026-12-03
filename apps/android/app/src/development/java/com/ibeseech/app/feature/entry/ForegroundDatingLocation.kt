package com.ibeseech.app.feature.entry

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlin.math.floor
import kotlin.math.roundToInt

internal fun hasDatingLocationPermission(context: Context): Boolean =
    hasPreciseDatingLocationPermission(context) ||
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

internal fun hasPreciseDatingLocationPermission(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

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
