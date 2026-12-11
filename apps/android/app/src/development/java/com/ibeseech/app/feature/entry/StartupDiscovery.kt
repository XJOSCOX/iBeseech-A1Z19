package com.ibeseech.app.feature.entry

import kotlinx.serialization.Serializable
import kotlinx.serialization.Transient
import kotlinx.serialization.json.JsonObject

@Serializable
internal data class StartupIntent(
    val permission: String,
    val ordinal: Int,
    val operationId: String,
    val action: String = "bootstrap",
)

@Serializable
internal data class StartupProgress(
    val ordinal: Int = 0,
    val pending: StartupIntent? = null,
)

@Serializable
internal data class StartupPortraitGrant(
    val mediaId: String,
    val url: String,
    val expiresInSeconds: Int,
)

@Serializable
internal data class FullStartup(
    val version: Int,
    val context: StartupContext,
    val outcome: String,
    val ordinal: Int? = null,
    val page: DiscoveryPage? = null,
    val filters: JsonObject? = null,
    val selectedSlot: Int? = null,
    val traversalExpiresInMs: Long = 0,
    val grant: StartupPortraitGrant? = null,
    @Transient val requestedAt: Long = 0,
) {
    override fun toString() = "FullStartup(redacted)"
}
