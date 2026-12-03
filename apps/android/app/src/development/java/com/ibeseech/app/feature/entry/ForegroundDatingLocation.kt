package com.ibeseech.app.feature.entry

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlin.math.floor

internal fun hasDatingLocationPermission(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

internal fun hasPreciseDatingLocationPermission(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

internal fun datingLocationCell(
    latitude: Double,
    longitude: Double,
    capturedAtMs: Long,
    challenge: String,
): JsonObject? {
    if (latitude !in -90.0..<90.0 || longitude !in -180.0..<180.0) return null
    val latitudeUnits = floor(latitude * 50).toInt()
    val longitudeUnits = floor(longitude * 50).toInt()
    return JsonObject(
        mapOf(
            "latitudeCell" to JsonPrimitive(latitudeUnits),
            "longitudeCell" to JsonPrimitive(longitudeUnits),
            "capturedAtMs" to JsonPrimitive(capturedAtMs),
            "challenge" to JsonPrimitive(challenge),
        ),
    )
}
