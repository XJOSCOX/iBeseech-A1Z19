package com.ibeseech.app.feature.entry

import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.snapshotFlow
import kotlinx.coroutines.flow.first
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull

internal val discoveryProfilePreferenceIds = listOf("datingCategory", "age", "distance")

internal class DiscoveryPreferenceDraft(
    private val onboarding: OnboardingEditor,
    private val preferences: DatingPreferenceEditor,
) {
    private val edits = mutableStateMapOf<String, JsonElement>()
    private var committedChanges = false
    val policy get() = preferences.snapshot?.policy
    val kilometres get() = preferences.snapshot?.unit == "km"
    val canClearAge get() = preferences.snapshot?.modes?.get("ageRange") != JsonPrimitive("required")
    val busy get() = onboarding.busy || preferences.busy
    val modified get() = edits.isNotEmpty()
    val failure get() = onboarding.failure ?: preferences.failure
    val categories
        get() =
            onboarding.draft
                ?.fields
                ?.firstOrNull { it.key == "datingPreference" }
                ?.options
                .orEmpty()

    suspend fun load() {
        if (preferences.snapshot == null) preferences.retry()
        if (onboarding.draft == null) onboarding.retry()
    }

    fun reset() = edits.clear()

    fun takeCommittedChanges(): Boolean = committedChanges.also { committedChanges = false }

    fun value(id: String): JsonElement? = (edits[id] ?: saved(id))?.takeUnless { it == JsonNull }

    fun edit(
        id: String,
        value: JsonElement?,
    ) {
        val next = value ?: JsonNull
        if (next == (saved(id) ?: JsonNull)) edits.remove(id) else edits[id] = next
    }

    suspend fun save(): Boolean {
        for ((id, value) in edits.toMap()) {
            val previous = saved(id) ?: JsonNull
            when (id) {
                "datingCategory" -> onboarding.updateSavedChoice("datingPreference", (value as JsonPrimitive).content)
                "age" -> preferences.update("ageRange", value)
                "distance" -> preferences.update("radius", value)
            }
            if ((saved(id) ?: JsonNull) != value) return false
            if (previous != value) committedChanges = true
            edits.remove(id)
        }
        return true
    }

    suspend fun prepareSavedAge() = preferences.prepareRead()

    suspend fun savedAgeFilter(prepared: Boolean): JsonArray? {
        if (preferences.snapshot == null) {
            if (!prepared) preferences.resume()
            snapshotFlow { !preferences.busy }.first { it }
        }
        val age = saved("age") as? JsonArray ?: return null
        val low = (age.getOrNull(0) as? JsonPrimitive)?.intOrNull ?: return null
        val high = (age.getOrNull(1) as? JsonPrimitive)?.intOrNull ?: return null
        if (low !in 18..120 || high < low) return null
        return JsonArray(listOf(JsonPrimitive(low), JsonPrimitive(high.coerceAtMost(120))))
    }

    private fun saved(id: String): JsonElement? {
        val answers = onboarding.draft?.answers
        return when (id) {
            "datingCategory" -> answers?.get("datingPreference")?.let(::JsonPrimitive)
            "age" -> preferences.snapshot?.preferences?.get("ageRange")
            "distance" -> preferences.snapshot?.miles?.let(::JsonPrimitive)
            else -> null
        }
    }
}
