package com.ibeseech.app.feature.entry

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import java.time.Instant
import java.util.UUID

@Serializable
internal data class DatingPreferencePolicy(
    val version: Int,
    val minMiles: Int,
    val maxMiles: Int,
    val stepMiles: Int,
    val defaultMiles: Int,
    val kilometresPerMile: Double,
    val requiredModes: List<String>,
    val lifestyleFields: List<String>,
    val structureOptions: List<String>,
)

@Serializable
internal data class DatingCity(
    val code: String,
    val label: String,
    val source: String? = null,
    val expiresAt: String? = null,
    val observedAt: String? = null,
    val precision: String? = null,
)

@Serializable
internal data class DatingPreferences(
    val revision: Int,
    val policy: DatingPreferencePolicy,
    val answers: Map<String, String>,
    val preferences: JsonObject,
    val syntheticLocation: Boolean,
    val location: DatingCity?,
    val usableDatingLocation: Boolean,
    val cities: List<DatingCity>,
    val discoveryEligible: Boolean,
    val realLocation: Boolean = false,
    val manualCity: DatingCity? = null,
    val deviceCity: DatingCity? = null,
    val challenge: String? = null,
    val automaticRefreshAfter: String? = null,
    val preciseLocation: Boolean = false,
) {
    val miles get() = (preferences["radius"] as? JsonPrimitive)?.intOrNull ?: policy.defaultMiles
    val unit get() = (preferences["unit"] as? JsonPrimitive)?.contentOrNull ?: "mi"
    val modes get() = preferences["modes"] as? JsonObject ?: JsonObject(emptyMap())

    fun hasUsableDeviceLocation(context: Context): Boolean {
        val city = deviceCity ?: return false
        val expiry = city.expiresAt?.let { runCatching { Instant.parse(it) }.getOrNull() } ?: return false
        return realLocation && usableDatingLocation && expiry.isAfter(Instant.now()) &&
            if (city.precision == "precise") hasPreciseDatingLocationPermission(context) else hasDatingLocationPermission(context)
    }

    fun valid(): Boolean =
        revision >= 0 && policy.version == 1 && policy.minMiles > 0 && policy.maxMiles >= policy.minMiles &&
            policy.stepMiles > 0 && policy.defaultMiles in policy.minMiles..policy.maxMiles &&
            policy.kilometresPerMile.isFinite() && policy.kilometresPerMile > 0.0 &&
            miles in policy.minMiles..policy.maxMiles && unit in setOf("mi", "km") &&
            !discoveryEligible && (!syntheticLocation || !realLocation) &&
            (!preciseLocation || realLocation) &&
            (syntheticLocation || realLocation || (deviceCity == null && cities.isEmpty())) &&
            usableDatingLocation == (location != null)

    override fun toString() = "DatingPreferences(redacted)"
}

@Serializable
internal data class DatingPreferenceMutation(
    val operationId: String,
    val revision: Int,
    val version: Int,
    val field: String,
    val value: JsonElement,
) {
    override fun toString() = "DatingPreferenceMutation(redacted)"
}

internal enum class DeviceLocationRefresh { Updated, Deferred, Cooldown, PermissionDenied, NoFix }

internal class DatingPreferenceEditor(
    private val transport: suspend (DatingPreferenceMutation?) -> DatingPreferences,
) {
    var snapshot by mutableStateOf<DatingPreferences?>(null)
        private set

    var busy by mutableStateOf(false)
        private set

    var failure by mutableStateOf<AuthFailure?>(null)
        private set

    private var pending by mutableStateOf<DatingPreferenceMutation?>(null)
    var locating by mutableStateOf(false)
        private set

    val canEdit get() = !busy && pending == null && snapshot != null

    suspend fun resume() {
        if (snapshot == null || (pending != null && failure?.recoverableSessionCheck == true)) retry()
    }

    suspend fun retry() {
        if (busy) return
        val mutation = pending
        busy = true
        failure = null
        try {
            snapshot = transport(mutation)
            pending = null
        } catch (error: AuthException) {
            failure = error.reason
            if (error.reason == AuthFailure.Conflict) {
                snapshot = null
                pending = null
                try {
                    snapshot = transport(null)
                } catch (read: AuthException) {
                    failure = read.reason
                }
            } else if (!error.reason.recoverableSessionCheck && error.reason != AuthFailure.RateLimited) {
                pending = null
            }
        } finally {
            busy = false
        }
    }

    suspend fun update(
        field: String,
        value: JsonElement,
    ) {
        val current = snapshot ?: return
        if (!canEdit || current.preferences[field] == value) return
        pending = DatingPreferenceMutation(UUID.randomUUID().toString(), current.revision, current.policy.version, field, value)
        retry()
    }

    suspend fun refreshDevice(
        context: Context,
        explicit: Boolean,
        replaceManual: Boolean = false,
    ): DeviceLocationRefresh {
        var current = snapshot ?: return DeviceLocationRefresh.Deferred
        if (!current.realLocation || !canEdit || locating) return DeviceLocationRefresh.Deferred
        if (!hasDatingLocationPermission(context)) {
            if (current.deviceCity != null) update("clearDevice", JsonPrimitive(true))
            return DeviceLocationRefresh.PermissionDenied
        }
        if (current.deviceCity?.precision == "precise" && !hasPreciseDatingLocationPermission(context)) {
            update("clearDevice", JsonPrimitive(true))
            if (!canEdit || failure != null) return DeviceLocationRefresh.Deferred
            current = snapshot ?: return DeviceLocationRefresh.Deferred
        }
        val now = Instant.now()
        if (!explicit && (
                current.deviceCity?.observedAt?.let { Instant.parse(it).plusSeconds(900).isAfter(now) } == true ||
                    current.automaticRefreshAfter?.let { Instant.parse(it).isAfter(now) } == true
            )
        ) {
            return DeviceLocationRefresh.Deferred
        }
        locating = true
        try {
            update("deviceChallenge", JsonPrimitive(if (explicit) "explicit" else "automatic"))
            if (failure != null) return DeviceLocationRefresh.Deferred
            val nonce = snapshot?.challenge
            if (nonce != null) {
                val fix = foregroundDatingFix(context, nonce, allowPrecise = current.preciseLocation) ?: return DeviceLocationRefresh.NoFix
                update("deviceFix", fix)
                if (failure != null) return DeviceLocationRefresh.Deferred
            }
            val resolved = snapshot
            if (explicit && replaceManual && resolved?.manualCity != null && resolved.deviceCity != null) {
                if (!hasDatingLocationPermission(context)) return DeviceLocationRefresh.PermissionDenied
                update("manualCity", JsonNull)
                if (failure != null) return DeviceLocationRefresh.Deferred
                if (snapshot?.deviceCity != null && snapshot?.manualCity == null) return DeviceLocationRefresh.Updated
            }
            return when {
                nonce == null -> DeviceLocationRefresh.Cooldown
                resolved?.deviceCity == null -> DeviceLocationRefresh.NoFix
                else -> DeviceLocationRefresh.Updated
            }
        } finally {
            locating = false
            if (pending?.field in setOf("deviceChallenge", "deviceFix")) pending = null
        }
    }
}
