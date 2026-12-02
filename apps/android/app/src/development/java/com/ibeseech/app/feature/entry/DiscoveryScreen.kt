package com.ibeseech.app.feature.entry

import android.graphics.BitmapFactory
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive

@Serializable
internal data class DiscoveryFilter(
    val filterId: String,
    val enabled: Boolean,
    val allowedTiers: List<String>,
    val valueType: String,
    val allowedValues: List<String>,
    val selectionLimit: Int,
)

@Serializable
internal data class DiscoveryPaging(
    val defaultSize: Int,
    val maxSize: Int,
)

@Serializable
internal data class DiscoveryPolicy(
    val filters: List<DiscoveryFilter>,
    val paging: DiscoveryPaging,
)

@Serializable
internal data class DiscoverySelectedLocation(
    val slot: Int,
    val cityId: Int,
    val label: String,
)

@Serializable
internal data class DiscoveryCapabilities(
    val revision: Int,
    val policy: DiscoveryPolicy,
    val tier: String,
    val selectedLocations: List<DiscoverySelectedLocation>,
    val locationReady: Boolean,
)

@Serializable
internal data class DiscoveryQuery(
    val filters: Map<String, JsonElement> = emptyMap(),
    val pageSize: Int = 10,
    val selectedSlot: Int? = null,
    val detailId: String? = null,
    val cursor: String? = null,
)

@Serializable
internal data class DiscoveryMedia(
    val id: String,
    val kind: String,
)

@Serializable
internal data class DiscoveryProfile(
    val id: String,
    val firstName: String,
    val age: Int,
    val media: List<DiscoveryMedia>,
    val location: String? = null,
    val distanceWithinMiles: Int? = null,
    val lookingFor: String? = null,
    val aboutMe: String? = null,
    val interests: String? = null,
    val lifestyle: JsonObject = JsonObject(emptyMap()),
    val identityVerified: Boolean = false,
)

@Serializable
internal data class DiscoveryPage(
    val revision: Int,
    val items: List<DiscoveryProfile>,
    val nextCursor: String?,
)

@Serializable
internal data class DiscoveryPhotoRequest(
    val memberId: String,
    val mediaId: String,
)

@Serializable
internal data class DiscoveryPhotoGrant(
    val url: String,
    val expiresInSeconds: Int,
)

@Composable
internal fun DiscoveryScreen(
    sessions: EntrySessions,
    sessionId: String,
    searchMode: Boolean,
    onBack: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var capabilities by remember(sessionId) { mutableStateOf<DiscoveryCapabilities?>(null) }
    var page by remember(sessionId) { mutableStateOf<DiscoveryPage?>(null) }
    var failure by remember { mutableStateOf<AuthFailure?>(null) }
    var busy by remember { mutableStateOf(false) }
    var filterOpen by remember { mutableStateOf(false) }
    var selectedSlot by remember { mutableStateOf<Int?>(null) }
    var cardIndex by remember { mutableStateOf(0) }
    var detail by remember { mutableStateOf<DiscoveryProfile?>(null) }
    var drag by remember { mutableStateOf(0f) }
    val filters = remember(sessionId) { mutableStateMapOf<String, JsonElement>() }

    suspend fun load(cursor: String? = null) {
        busy = true
        failure = null
        try {
            val current =
                capabilities ?: withContext(Dispatchers.IO) { sessions.discoveryCapabilities(sessionId) }.also { capabilities = it }
            val result =
                withContext(Dispatchers.IO) {
                    sessions.discoveryQuery(
                        sessionId,
                        DiscoveryQuery(
                            filters.toMap(),
                            current.policy.paging.defaultSize
                                .coerceIn(1, current.policy.paging.maxSize),
                            selectedSlot,
                            cursor = cursor,
                        ),
                    )
                }
            page = if (cursor == null) result else result.copy(items = page.orEmpty() + result.items)
            if (cursor == null) cardIndex = 0
        } catch (error: AuthException) {
            failure = error.reason
            if (error.reason == AuthFailure.Conflict) capabilities = null
        } finally {
            busy = false
        }
    }
    LaunchedEffect(sessionId, searchMode) { load() }
    BackHandler { if (detail != null) detail = null else onBack() }
    EntryPanel(
        modifier = Modifier.testTag(if (searchMode) "discovery-search" else "discovery-cards"),
        header = { EntryBackToolbar({ if (detail != null) detail = null else onBack() }, "discovery-back") },
        showBackdrop = false,
        showLoading = busy,
    ) { compact ->
        Text(
            stringResource(if (searchMode) R.string.discovery_search else R.string.discovery_discover),
            style = if (compact) MaterialTheme.typography.headlineMedium else MaterialTheme.typography.headlineLarge,
        )
        capabilities?.let { config ->
            if (!config.locationReady) Text(stringResource(R.string.discovery_location_needed))
            if (searchMode && detail == null) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    FoundationTextButton(stringResource(R.string.discovery_filters), { filterOpen = true })
                    if (config.selectedLocations.isNotEmpty()) {
                        FoundationTextButton(
                            config.selectedLocations.firstOrNull { it.slot == selectedSlot }?.label ?: "Nearby",
                            {
                                selectedSlot =
                                    if (selectedSlot ==
                                        null
                                    ) {
                                        config.selectedLocations.first().slot
                                    } else {
                                        null
                                    }
                                ; scope.launch { load() }
                            },
                        )
                    }
                }
            }
        }
        if (failure != null) {
            Text(failure!!.name, color = MaterialTheme.colorScheme.error)
            FoundationTextButton(stringResource(R.string.discovery_refresh), { scope.launch { load() } })
        }
        val shown = detail ?: if (searchMode) null else page?.items?.getOrNull(cardIndex)
        if (shown != null) {
            val gesture =
                if (detail == null) {
                    Modifier
                        .pointerInput(cardIndex, page?.nextCursor) {
                            detectHorizontalDragGestures(
                                onDragEnd = {
                                    if (drag < -80f) {
                                        if (cardIndex + 1 < (page?.items?.size ?: 0)) {
                                            cardIndex++
                                        } else if (page?.nextCursor != null) {
                                            scope.launch { load(page?.nextCursor) }
                                        }
                                    }
                                    drag = 0f
                                },
                                onHorizontalDrag = { change, amount ->
                                    change.consume()
                                    drag = (drag + amount).coerceIn(-160f, 0f)
                                },
                            )
                        }.graphicsLayer { translationX = drag }
                } else {
                    Modifier
                }
            DiscoveryProfileCard(shown, sessions, sessionId, gesture)
            if (detail == null) {
                val count = page?.items?.size ?: 0
                if (cardIndex + 1 < count) {
                    PrimaryButton(stringResource(R.string.discovery_next), { cardIndex++ })
                } else if (page?.nextCursor != null) {
                    PrimaryButton(stringResource(R.string.discovery_more), { scope.launch { load(page?.nextCursor) } })
                }
            }
        } else if (searchMode && detail == null) {
            page?.items?.forEach { person ->
                Surface(Modifier.fillMaxWidth().clickable { detail = person }, tonalElevation = 2.dp) {
                    Column(Modifier.padding(16.dp)) {
                        Text("${person.firstName}, ${person.age}", style = MaterialTheme.typography.titleLarge)
                        person.location?.let { Text(it) }
                        person.distanceWithinMiles?.let { Text(stringResource(R.string.discovery_within, it)) }
                    }
                }
            }
            if (page?.nextCursor !=
                null
            ) {
                FoundationTextButton(stringResource(R.string.discovery_more), { scope.launch { load(page?.nextCursor) } })
            }
        }
        if (page?.items?.isEmpty() == true && !busy) Text(stringResource(R.string.discovery_empty))
    }
    if (filterOpen) {
        val available =
            capabilities
                ?.policy
                ?.filters
                .orEmpty()
                .filter { it.enabled && capabilities?.tier in it.allowedTiers }
        AlertDialog(
            onDismissRequest = { filterOpen = false },
            title = { Text(stringResource(R.string.discovery_filters)) },
            text = {
                Column(
                    Modifier.heightIn(max = 520.dp).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    available.forEach { spec ->
                        DiscoveryFilterEditor(spec, filters[spec.filterId]) { value ->
                            if (value == null) filters.remove(spec.filterId) else filters[spec.filterId] = value
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    filterOpen = false
                    scope.launch { load() }
                }) { Text(stringResource(R.string.discovery_apply)) }
            },
            dismissButton = {
                TextButton(onClick = {
                    filters.clear()
                    filterOpen = false
                    scope.launch { load() }
                }) { Text("Clear") }
            },
        )
    }
}

private fun DiscoveryPage?.orEmpty(): List<DiscoveryProfile> = this?.items.orEmpty()

@Composable
private fun DiscoveryFilterEditor(
    spec: DiscoveryFilter,
    current: JsonElement?,
    onChange: (JsonElement?) -> Unit,
) {
    Text(spec.filterId.replaceFirstChar(Char::uppercaseChar), style = MaterialTheme.typography.titleSmall)
    if (spec.filterId == "age") {
        val values = current?.let { runCatching { it.jsonArray }.getOrNull() }
        val low =
            values
                ?.getOrNull(0)
                ?.jsonPrimitive
                ?.content
                .orEmpty()
        val high =
            values
                ?.getOrNull(1)
                ?.jsonPrimitive
                ?.content
                .orEmpty()
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(low, { input ->
                val next = input.toIntOrNull()
                if (next ==
                    null
                ) {
                    onChange(null)
                } else {
                    onChange(
                        buildJsonArray {
                            add(JsonPrimitive(next))
                            add(
                                JsonPrimitive(high.toIntOrNull() ?: 120),
                            )
                        },
                    )
                }
            }, label = { Text("From") }, modifier = Modifier.weight(1f))
            OutlinedTextField(high, { input ->
                val next = input.toIntOrNull()
                if (next ==
                    null
                ) {
                    onChange(null)
                } else {
                    onChange(
                        buildJsonArray {
                            add(JsonPrimitive(low.toIntOrNull() ?: 18))
                            add(JsonPrimitive(next))
                        },
                    )
                }
            }, label = { Text("To") }, modifier = Modifier.weight(1f))
        }
    } else if (spec.filterId == "distance" || spec.filterId == "minimumPhotos") {
        OutlinedTextField(
            current
                ?.jsonPrimitive
                ?.intOrNull
                ?.toString()
                .orEmpty(),
            { input -> onChange(input.toIntOrNull()?.let(::JsonPrimitive)) },
            label = { Text(if (spec.filterId == "distance") "Miles" else "Photos") },
        )
    } else if (spec.allowedValues.isEmpty()) {
        FilterChip(current != null, onClick = { onChange(if (current == null) JsonPrimitive(true) else null) }, label = { Text("Yes") })
    } else {
        spec.allowedValues.forEach { option ->
            val chosen =
                current?.let { value ->
                    if (value is kotlinx.serialization.json.JsonArray) {
                        value.any { it.jsonPrimitive.content == option }
                    } else {
                        value.jsonPrimitive.content == option
                    }
                } == true
            FilterChip(
                chosen,
                onClick = {
                    if (spec.selectionLimit <= 1) {
                        onChange(if (chosen) null else JsonPrimitive(option))
                    } else {
                        val existing =
                            (current as? kotlinx.serialization.json.JsonArray)?.map { it.jsonPrimitive.content }
                                ?: current?.let { listOf(it.jsonPrimitive.content) }.orEmpty()
                        val updated = if (chosen) existing - option else (existing + option).take(spec.selectionLimit)
                        onChange(if (updated.isEmpty()) null else buildJsonArray { updated.forEach { add(JsonPrimitive(it)) } })
                    }
                },
                label = { Text(option.replace('_', ' ')) },
            )
        }
    }
}

@Composable
private fun DiscoveryProfileCard(
    person: DiscoveryProfile,
    sessions: EntrySessions,
    sessionId: String,
    modifier: Modifier = Modifier,
) {
    Surface(modifier.fillMaxWidth(), tonalElevation = 2.dp) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            person.media.firstOrNull { it.kind == "photo" }?.let { photo ->
                val bitmap by produceState<android.graphics.Bitmap?>(null, person.id, photo.id) {
                    value =
                        runCatching {
                            withContext(Dispatchers.IO) {
                                sessions.discoveryPhoto(sessionId, person.id, photo.id)?.let { bytes ->
                                    val options = BitmapFactory.Options().apply { inSampleSize = 2 }
                                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
                                }
                            }
                        }.getOrNull()
                }
                bitmap?.let {
                    Image(
                        it.asImageBitmap(),
                        contentDescription = null,
                        modifier = Modifier.fillMaxWidth().heightIn(max = 430.dp),
                        contentScale = ContentScale.Crop,
                    )
                }
            }
            Text("${person.firstName}, ${person.age}", style = MaterialTheme.typography.headlineMedium)
            person.location?.let { Text(it) }
            person.distanceWithinMiles?.let { Text(stringResource(R.string.discovery_within, it)) }
            if (person.identityVerified) Text("Verified")
            person.lookingFor?.let {
                Text(stringResource(R.string.discovery_looking), style = MaterialTheme.typography.titleMedium)
                Text(it.replace('_', ' '))
            }
            person.aboutMe?.let {
                Text(stringResource(R.string.discovery_about), style = MaterialTheme.typography.titleMedium)
                Text(it)
            }
            person.interests?.let { Text(it.replace('_', ' ')) }
            person.lifestyle.forEach { (key, value) -> Text("$key: ${value.jsonPrimitive.content.replace('_', ' ')}") }
        }
    }
}
