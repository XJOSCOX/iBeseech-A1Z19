package com.ibeseech.app.feature.entry

import android.net.Uri
import android.os.SystemClock
import android.widget.MediaController
import android.widget.VideoView
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.viewinterop.AndroidView
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationDivider
import com.ibeseech.app.core.designsystem.components.FoundationIconButton
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive
import java.util.UUID
import kotlin.math.roundToInt
import kotlin.time.Duration.Companion.minutes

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
    val status: String,
    val filters: List<DiscoveryFilter>,
    val paging: DiscoveryPaging,
    val profile: DiscoveryProfileOrder,
    val location: DiscoveryLocationLimits,
    val savedFilters: Map<String, Int>,
    val distance: DiscoveryDistance,
)

@Serializable
internal data class DiscoveryDistance(
    val bandsMiles: List<Int>,
)

@Serializable
internal data class DiscoveryLocationLimits(
    val maxSelected: Map<String, Int>,
)

@Serializable
internal data class DiscoveryProfileOrder(
    val allowedFieldOrder: List<String>,
)

@Serializable
internal data class DiscoverySelectedLocation(
    val slot: Int,
    val cityId: Int,
    val label: String,
)

@Serializable
internal data class DiscoveryCity(
    val cityId: Int,
    val label: String,
)

@Serializable
internal data class DiscoveryCityResults(
    val cities: List<DiscoveryCity>,
)

@Serializable
internal data class DiscoveryCitySearch(
    val query: String,
)

@Serializable
internal data class DiscoveryLocationChange(
    val operationId: String,
    val cityIds: List<Int>,
)

@Serializable
internal data class DiscoverySavedFilter(
    val id: String,
    val label: String,
    val filters: Map<String, JsonElement>,
    val active: Boolean,
)

@Serializable
internal data class DiscoverySavedFilters(
    val filters: List<DiscoverySavedFilter> = emptyList(),
    val id: String? = null,
)

@Serializable
internal data class DiscoveryCapabilities(
    val revision: Int,
    val policy: DiscoveryPolicy,
    val tier: String,
    val selectedLocations: List<DiscoverySelectedLocation>,
    val locationReady: Boolean,
    val distanceUnit: String = "mi",
)

@Serializable
internal data class DiscoveryQuery(
    val filters: Map<String, JsonElement>,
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
    val commonGround: JsonObject = JsonObject(emptyMap()),
    val identityVerified: Boolean = false,
    val photoVerified: Boolean = false,
    val recentlyActive: Boolean = false,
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
    val selectedSlot: Int? = null,
)

@Serializable
internal data class DiscoveryPhotoGrant(
    val url: String,
    val expiresInSeconds: Int,
)

internal class DiscoveryFeedState {
    var capabilities by mutableStateOf<DiscoveryCapabilities?>(null)
    var page by mutableStateOf<DiscoveryPage?>(null)
    var failure by mutableStateOf<AuthFailure?>(null)
    var loading by mutableStateOf(false)
    var selectedSlot by mutableStateOf<Int?>(null)
    var cardIndex by mutableIntStateOf(0)
    val filters = mutableStateMapOf<String, JsonElement>()
    val portraitPhotos = DiscoveryPortraitPhotos()
    var loadedAt: Long? = null
    var lastVisibleCardId: String? = null

    fun expireTraversal(force: Boolean = false) {
        val issuedAt = loadedAt ?: return
        // Match the server's pinned discovery traversal window.
        if (loading || (!force && SystemClock.elapsedRealtime() - issuedAt < 5.minutes.inWholeMilliseconds)) return
        capabilities = null
        page = null
        failure = null
        cardIndex = 0
        loadedAt = null
        portraitPhotos.clear()
    }
}

@Composable
internal fun DiscoveryScreen(
    sessions: EntrySessions,
    sessionId: String,
    searchMode: Boolean,
    feed: DiscoveryFeedState,
    feedScope: CoroutineScope,
    onSearch: () -> Unit,
    onBack: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var capabilities by feed::capabilities
    var page by feed::page
    var failure by feed::failure
    var openingDetail by remember { mutableStateOf(false) }
    val busy = feed.loading || openingDetail
    var filterOpen by remember { mutableStateOf(false) }
    var savedOpen by remember { mutableStateOf(false) }
    var savedLabel by remember { mutableStateOf("") }
    var savedList by remember { mutableStateOf<List<DiscoverySavedFilter>>(emptyList()) }
    var savedError by remember { mutableStateOf(false) }
    var locationOpen by remember { mutableStateOf(false) }
    var cityQuery by remember { mutableStateOf("") }
    var cityResults by remember { mutableStateOf<List<DiscoveryCity>>(emptyList()) }
    var selectedCities by remember { mutableStateOf<List<Int>>(emptyList()) }
    var locationError by remember { mutableStateOf(false) }
    var selectedSlot by feed::selectedSlot
    var cardIndex by feed::cardIndex
    var detail by remember { mutableStateOf<DiscoveryProfile?>(null) }
    var drag by remember { mutableStateOf(0f) }
    val filters = feed.filters
    val filterDraft = remember(sessionId) { mutableStateMapOf<String, JsonElement>() }
    val feedScroll = rememberScrollState()
    val detailScroll = rememberScrollState()
    val shown = detail ?: if (searchMode) null else page?.items?.getOrNull(cardIndex)

    suspend fun refreshSaved() {
        try {
            savedError = false
            savedList =
                withContext(Dispatchers.IO) {
                    sessions.discoverySavedFilters(sessionId, buildJsonObject { put("action", JsonPrimitive("list")) }).filters
                }
        } catch (_: AuthException) {
            savedError = true
        }
    }

    suspend fun load(
        cursor: String? = null,
        refreshPolicy: Boolean = false,
    ) {
        if (feed.loading) return
        feed.loading = true
        failure = null
        val startedAt = SystemClock.elapsedRealtime()
        if (cursor == null) {
            page = null
            feed.portraitPhotos.clear()
            feed.loadedAt = null
        }
        if (refreshPolicy) capabilities = null
        try {
            val current =
                capabilities ?: withContext(Dispatchers.IO) { sessions.discoveryCapabilities(sessionId) }.also { capabilities = it }
            if (current.policy.status != "enabled") {
                page = DiscoveryPage(current.revision, emptyList(), null)
                feed.loadedAt = startedAt
                return
            }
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
            if (cursor == null) {
                cardIndex = 0
                feed.loadedAt = startedAt
            }
        } catch (error: AuthException) {
            failure = error.reason
            if (error.reason == AuthFailure.Conflict) {
                capabilities = null
                page = null
                detail = null
                feed.portraitPhotos.clear()
            }
        } finally {
            feed.loading = false
        }
    }

    suspend fun openDetail(person: DiscoveryProfile) {
        if (feed.loading || openingDetail) return
        openingDetail = true
        failure = null
        try {
            val result =
                withContext(Dispatchers.IO) {
                    sessions.discoveryQuery(
                        sessionId,
                        DiscoveryQuery(filters = emptyMap(), pageSize = 1, selectedSlot = selectedSlot, detailId = person.id),
                    )
                }
            detail = result.items.singleOrNull()
            if (detail == null) load()
        } catch (error: AuthException) {
            failure = error.reason
            page = null
            feed.portraitPhotos.clear()
        } finally {
            openingDetail = false
        }
    }

    fun advance() {
        val current = page ?: return
        if (busy) return
        if (cardIndex + 1 < current.items.size) {
            cardIndex++
        } else {
            current.nextCursor?.let { cursor -> feedScope.launch { load(cursor) } }
        }
    }

    fun openFilters() {
        filterDraft.clear()
        filterDraft.putAll(filters)
        filterOpen = true
    }

    fun applyFilters(clear: Boolean = false) {
        if (busy) return
        filters.clear()
        if (!clear) filters.putAll(filterDraft)
        filterOpen = false
        feedScope.launch { load() }
    }

    LaunchedEffect(feed) {
        if (page == null && failure == null) feedScope.launch { load() }
    }
    LaunchedEffect(shown?.id, detail != null) {
        if (detail != null) {
            detailScroll.scrollTo(0)
        } else if (!searchMode && shown?.id != feed.lastVisibleCardId) {
            feed.lastVisibleCardId = shown?.id
            feedScroll.scrollTo(0)
        }
    }
    val settingsOpen = filterOpen && !searchMode
    BackHandler(enabled = settingsOpen || detail != null || searchMode) {
        when {
            settingsOpen -> filterOpen = false
            detail != null -> detail = null
            else -> onBack()
        }
    }
    val availableFilters =
        capabilities
            ?.policy
            ?.filters
            .orEmpty()
            .filter { it.enabled && capabilities?.tier in it.allowedTiers }
    val filterFields: @Composable () -> Unit = {
        availableFilters.forEach { spec ->
            DiscoveryFilterEditor(
                spec,
                filterDraft[spec.filterId],
                capabilities
                    ?.policy
                    ?.distance
                    ?.bandsMiles
                    .orEmpty(),
                capabilities?.distanceUnit == "km",
            ) { value ->
                if (value == null) filterDraft.remove(spec.filterId) else filterDraft[spec.filterId] = value
            }
        }
    }
    if (settingsOpen) {
        EntryPanel(
            modifier = Modifier.testTag("discovery-settings"),
            header = { EntryBackToolbar({ filterOpen = false }, "discovery-settings-back") },
            showBackdrop = false,
        ) {
            Text(stringResource(R.string.discovery_filters), style = MaterialTheme.typography.headlineMedium)
            FoundationTextButton(stringResource(R.string.discovery_search), {
                filterOpen = false
                onSearch()
            }, Modifier.testTag("discovery-open-search"))
            filterFields()
            if (availableFilters.isNotEmpty()) {
                PrimaryButton(stringResource(R.string.discovery_apply), { applyFilters() }, Modifier.fillMaxWidth())
                FoundationTextButton(stringResource(R.string.discovery_clear_filters), { applyFilters(clear = true) })
            }
        }
        return
    }
    EntryPanel(
        modifier = Modifier.testTag(if (searchMode) "discovery-search" else "discovery-cards"),
        header = {
            Row(
                Modifier.fillMaxWidth().heightIn(min = DesignTokens.pageToolbarHeight),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (detail != null || searchMode) {
                    FoundationIconButton(
                        painterResource(R.drawable.entry_arrow_back),
                        stringResource(R.string.entry_back),
                        { if (detail != null) detail = null else onBack() },
                        Modifier.testTag("discovery-back"),
                    )
                }
                Text(
                    stringResource(if (searchMode) R.string.discovery_search else R.string.discovery_brand_name),
                    modifier = Modifier.weight(1f),
                    style = MaterialTheme.typography.headlineMedium,
                )
                if (detail == null) {
                    if (searchMode && capabilities != null) {
                        FoundationTextButton(stringResource(R.string.discovery_filters), ::openFilters)
                    } else if (!searchMode) {
                        FoundationIconButton(
                            painterResource(R.drawable.discovery_settings_gear),
                            stringResource(R.string.discovery_filters),
                            ::openFilters,
                            Modifier.testTag("discovery-open-settings"),
                            iconSize = DiscoveryStyle.settingsIconSize,
                        )
                    }
                }
            }
        },
        scrollState = if (detail == null) feedScroll else detailScroll,
        showBackdrop = false,
        showLoading = busy,
    ) {
        capabilities?.let { config ->
            if (config.policy.status != "enabled") Text(stringResource(R.string.discovery_unavailable))
            if (!config.locationReady) Text(stringResource(R.string.discovery_location_needed))
            if (detail == null) {
                val canSave = searchMode && (config.policy.savedFilters[config.tier] ?: 0) > 0
                if (canSave || config.tier != "free") {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
                        Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                            if (canSave) {
                                FoundationTextButton(stringResource(R.string.discovery_saved), {
                                    savedOpen = true
                                    scope.launch { refreshSaved() }
                                })
                            }
                        }
                        Box(Modifier.weight(1f), contentAlignment = Alignment.CenterEnd) {
                            if (config.tier != "free") {
                                FoundationTextButton(stringResource(R.string.discovery_places), {
                                    selectedCities = config.selectedLocations.map { it.cityId }
                                    cityResults = emptyList()
                                    cityQuery = ""
                                    locationError = false
                                    locationOpen = true
                                })
                            }
                        }
                    }
                }
                if (config.tier != "free" && config.selectedLocations.isNotEmpty()) {
                    Row(
                        Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                    ) {
                        FilterChip(
                            selectedSlot == null,
                            enabled = !busy,
                            onClick = {
                                selectedSlot = null
                                feedScope.launch { load() }
                            },
                            label = { Text(stringResource(R.string.discovery_nearby)) },
                        )
                        config.selectedLocations.forEach { selected ->
                            FilterChip(
                                selectedSlot == selected.slot,
                                enabled = !busy,
                                onClick = {
                                    selectedSlot = selected.slot
                                    feedScope.launch { load() }
                                },
                                label = { Text(selected.label) },
                            )
                        }
                    }
                }
            }
        }
        failure?.let { reason ->
            val message = if (reason == AuthFailure.RateLimited) stringResource(R.string.auth_rate_limited) else reason.name
            Text(message, color = MaterialTheme.colorScheme.error)
            FoundationTextButton(stringResource(R.string.discovery_refresh), { feedScope.launch { load(refreshPolicy = true) } })
        }
        if (shown != null) {
            val kilometres = capabilities?.distanceUnit == "km"
            if (detail != null) {
                DiscoveryProfileCard(
                    shown,
                    capabilities
                        ?.policy
                        ?.profile
                        ?.allowedFieldOrder
                        .orEmpty(),
                    sessions,
                    sessionId,
                    selectedSlot,
                    kilometres,
                )
            } else {
                val count = page?.items?.size ?: 0
                val canAdvance = cardIndex + 1 < count || page?.nextCursor != null
                val hasPhotoGallery = shown.media.count { it.kind == "photo" } > 1
                DiscoveryPortrait(
                    shown,
                    sessions,
                    sessionId,
                    selectedSlot,
                    kilometres,
                    feed.portraitPhotos,
                    Modifier
                        .pointerInput(shown.id, canAdvance, busy, hasPhotoGallery) {
                            if (!canAdvance || busy || hasPhotoGallery) return@pointerInput
                            val threshold = DiscoveryStyle.portraitSwipeThreshold.toPx()
                            val limit = DiscoveryStyle.portraitSwipeLimit.toPx()
                            detectHorizontalDragGestures(
                                onDragEnd = {
                                    if (drag < -threshold) advance()
                                    drag = 0f
                                },
                                onDragCancel = { drag = 0f },
                                onHorizontalDrag = { change, amount ->
                                    change.consume()
                                    drag = (drag + amount).coerceIn(-limit, 0f)
                                },
                            )
                        }.graphicsLayer { translationX = drag },
                )
                val profileFields =
                    capabilities
                        ?.policy
                        ?.profile
                        ?.allowedFieldOrder
                        .orEmpty()
                val details = profileFields.ifEmpty { listOf("aboutMe", "lookingFor", "interests", "lifestyle") }
                if ("aboutMe" in details) DiscoveryProfileSection(shown, "aboutMe")
                details.distinct().forEach { field ->
                    if (field in listOf("lookingFor", "interests", "lifestyle")) DiscoveryProfileSection(shown, field)
                }
                DiscoveryCommonGround(shown)
                DiscoveryProfileVideo(shown, sessions, sessionId, selectedSlot)
                if (canAdvance) {
                    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
                        val action = if (cardIndex + 1 < count) R.string.discovery_next else R.string.discovery_more
                        PrimaryButton(stringResource(action), ::advance, enabled = !busy)
                    }
                }
            }
        } else if (searchMode && detail == null) {
            page?.items?.forEach { person ->
                Surface(
                    Modifier.fillMaxWidth().clickable(enabled = !busy) { scope.launch { openDetail(person) } },
                    tonalElevation = DiscoveryStyle.cardElevation,
                ) {
                    Column(Modifier.padding(DesignTokens.gap)) {
                        Text("${person.firstName}, ${person.age}", style = MaterialTheme.typography.titleLarge)
                        person.location?.let { Text(it) }
                        person.distanceWithinMiles?.let { Text(discoveryDistanceLabel(it, capabilities?.distanceUnit == "km")) }
                    }
                }
            }
            if (page?.nextCursor !=
                null
            ) {
                FoundationTextButton(
                    stringResource(R.string.discovery_more),
                    { feedScope.launch { load(page?.nextCursor) } },
                    enabled = !busy,
                )
            }
        }
        if (page?.items?.isEmpty() == true && !busy) Text(stringResource(R.string.discovery_empty))
    }
    if (filterOpen) {
        AlertDialog(
            onDismissRequest = { filterOpen = false },
            title = { Text(stringResource(R.string.discovery_filters)) },
            text = {
                Column(
                    Modifier.heightIn(max = DiscoveryStyle.filterSheetMaxHeight).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                ) {
                    filterFields()
                }
            },
            confirmButton = {
                if (availableFilters.isEmpty()) {
                    TextButton(onClick = { filterOpen = false }) { Text(stringResource(R.string.discovery_done)) }
                } else {
                    TextButton(onClick = { applyFilters() }) { Text(stringResource(R.string.discovery_apply)) }
                }
            },
            dismissButton = {
                if (availableFilters.isNotEmpty()) {
                    TextButton(onClick = { applyFilters(clear = true) }) { Text(stringResource(R.string.discovery_clear_filters)) }
                }
            },
        )
    }
    if (savedOpen) {
        AlertDialog(
            onDismissRequest = { savedOpen = false },
            title = { Text(stringResource(R.string.discovery_saved)) },
            text = {
                Column(
                    Modifier.heightIn(max = DiscoveryStyle.savedFiltersSheetMaxHeight).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                ) {
                    OutlinedTextField(
                        savedLabel,
                        { savedLabel = it },
                        label = { Text(stringResource(R.string.discovery_filter_name)) },
                    )
                    TextButton(enabled = savedLabel.trim().isNotEmpty() && filters.isNotEmpty(), onClick = {
                        scope.launch {
                            try {
                                withContext(Dispatchers.IO) {
                                    sessions.discoverySavedFilters(
                                        sessionId,
                                        buildJsonObject {
                                            put("action", JsonPrimitive("save"))
                                            put("id", JsonPrimitive(UUID.randomUUID().toString()))
                                            put("label", JsonPrimitive(savedLabel.trim()))
                                            put("filters", JsonObject(filters.toMap()))
                                        },
                                    )
                                }
                                savedLabel = ""
                                refreshSaved()
                            } catch (_: AuthException) {
                                savedError = true
                            }
                        }
                    }) { Text(stringResource(R.string.discovery_save_filter)) }
                    if (savedError) {
                        Text(
                            stringResource(R.string.discovery_saved_error),
                            color = MaterialTheme.colorScheme.error,
                        )
                    }
                    savedList.forEach { saved ->
                        Row(horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
                            TextButton(enabled = saved.active, onClick = {
                                filters.clear()
                                filters.putAll(saved.filters)
                                savedOpen = false
                                feedScope.launch { load() }
                            }) { Text(saved.label) }
                            TextButton(onClick = {
                                scope.launch {
                                    try {
                                        withContext(Dispatchers.IO) {
                                            sessions.discoverySavedFilters(
                                                sessionId,
                                                buildJsonObject {
                                                    put("action", JsonPrimitive("delete"))
                                                    put("id", JsonPrimitive(saved.id))
                                                },
                                            )
                                        }
                                        refreshSaved()
                                    } catch (_: AuthException) {
                                        savedError = true
                                    }
                                }
                            }) { Text(stringResource(R.string.discovery_delete_filter)) }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { savedOpen = false }) { Text(stringResource(R.string.discovery_done)) }
            },
        )
    }
    if (locationOpen) {
        val limit =
            capabilities
                ?.policy
                ?.location
                ?.maxSelected
                ?.get(capabilities?.tier) ?: 0
        AlertDialog(
            onDismissRequest = { locationOpen = false },
            title = { Text(stringResource(R.string.discovery_places)) },
            text = {
                Column(
                    Modifier.heightIn(max = DiscoveryStyle.placesSheetMaxHeight).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                ) {
                    Text(stringResource(R.string.discovery_places_help))
                    OutlinedTextField(
                        cityQuery,
                        { cityQuery = it },
                        label = { Text(stringResource(R.string.discovery_city_search)) },
                    )
                    TextButton(enabled = cityQuery.trim().length >= 2, onClick = {
                        scope.launch {
                            locationError = false
                            try {
                                cityResults =
                                    withContext(Dispatchers.IO) {
                                        sessions.discoveryCities(sessionId, cityQuery.trim()).cities
                                    }
                            } catch (_: AuthException) {
                                locationError = true
                            }
                        }
                    }) { Text(stringResource(R.string.discovery_city_search)) }
                    if (locationError) {
                        Text(
                            stringResource(R.string.discovery_city_error),
                            color = MaterialTheme.colorScheme.error,
                        )
                    }
                    cityResults.forEach { city ->
                        FilterChip(selectedCities.contains(city.cityId), onClick = {
                            selectedCities =
                                if (selectedCities.contains(city.cityId)) {
                                    selectedCities - city.cityId
                                } else if (selectedCities.size < limit) {
                                    selectedCities + city.cityId
                                } else {
                                    selectedCities
                                }
                        }, label = { Text(city.label) })
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    scope.launch {
                        try {
                            capabilities =
                                withContext(Dispatchers.IO) {
                                    sessions.discoveryLocations(
                                        sessionId,
                                        DiscoveryLocationChange(UUID.randomUUID().toString(), selectedCities),
                                    )
                                }
                            selectedSlot = null
                            locationOpen = false
                            load()
                        } catch (_: AuthException) {
                            locationError = true
                        }
                    }
                }) { Text(stringResource(R.string.discovery_apply)) }
            },
            dismissButton = {
                TextButton(onClick = { locationOpen = false }) { Text(stringResource(R.string.discovery_cancel)) }
            },
        )
    }
}

private fun DiscoveryPage?.orEmpty(): List<DiscoveryProfile> = this?.items.orEmpty()

@Composable
internal fun discoveryDistanceLabel(
    miles: Int,
    kilometres: Boolean,
): String =
    if (kilometres) {
        stringResource(R.string.discovery_within_km, (miles * 1.609344).roundToInt())
    } else {
        stringResource(R.string.discovery_within, miles)
    }

@Composable
private fun DiscoveryFilterEditor(
    spec: DiscoveryFilter,
    current: JsonElement?,
    distanceBands: List<Int>,
    kilometres: Boolean,
    onChange: (JsonElement?) -> Unit,
) {
    val field =
        when (spec.filterId) {
            "education" -> "educationLevel"
            "occupation" -> "occupationCategory"
            "datingCategory" -> "sex"
            else -> spec.filterId
        }
    val label =
        if (field == "recentlyActive") {
            R.string.discovery_profile_recently_active
        } else {
            onboardingFieldLabels[field]
        }
    Text(
        label?.let { stringResource(it) } ?: spec.filterId.replaceFirstChar(Char::uppercaseChar),
        style = MaterialTheme.typography.titleSmall,
    )
    if (spec.filterId == "age" || spec.filterId == "height") {
        val heightFilter = spec.filterId == "height"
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
        Row(horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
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
                                JsonPrimitive(high.toIntOrNull() ?: if (heightFilter) 300 else 120),
                            )
                        },
                    )
                }
            }, label = { Text(if (heightFilter) "From (cm)" else "From") }, modifier = Modifier.weight(1f))
            OutlinedTextField(high, { input ->
                val next = input.toIntOrNull()
                if (next ==
                    null
                ) {
                    onChange(null)
                } else {
                    onChange(
                        buildJsonArray {
                            add(JsonPrimitive(low.toIntOrNull() ?: if (heightFilter) 30 else 18))
                            add(JsonPrimitive(next))
                        },
                    )
                }
            }, label = { Text(if (heightFilter) "To (cm)" else "To") }, modifier = Modifier.weight(1f))
        }
    } else if (spec.filterId == "distance") {
        distanceBands.forEach { miles ->
            val selected = current?.jsonPrimitive?.intOrNull == miles
            FilterChip(
                selected,
                onClick = { onChange(if (selected) null else JsonPrimitive(miles)) },
                label = { Text(discoveryDistanceLabel(miles, kilometres)) },
            )
        }
    } else if (spec.filterId == "minimumPhotos") {
        OutlinedTextField(
            current
                ?.jsonPrimitive
                ?.intOrNull
                ?.toString()
                .orEmpty(),
            { input -> onChange(input.toIntOrNull()?.let(::JsonPrimitive)) },
            label = { Text("Photos") },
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
                label = { Text(onboardingChoiceLabel(option)) },
            )
        }
    }
}

@Composable
private fun DiscoveryProfileCard(
    person: DiscoveryProfile,
    order: List<String>,
    sessions: EntrySessions,
    sessionId: String,
    selectedSlot: Int?,
    kilometres: Boolean,
) {
    Surface(Modifier.fillMaxWidth(), tonalElevation = DiscoveryStyle.cardElevation) {
        Column(Modifier.padding(DesignTokens.gap), verticalArrangement = Arrangement.spacedBy(DiscoveryStyle.contentGap)) {
            val fields =
                order.ifEmpty {
                    listOf(
                        "nameAge",
                        "media",
                        "verification",
                        "location",
                        "lookingFor",
                        "aboutMe",
                        "interests",
                        "lifestyle",
                    )
                }
            fields.distinct().forEach { field ->
                when (field) {
                    "nameAge" -> {
                        Text("${person.firstName}, ${person.age}", style = MaterialTheme.typography.headlineMedium)
                    }

                    "media" -> {
                        DiscoveryCardMedia(person, sessions, sessionId, selectedSlot)
                    }

                    "verification" -> {
                        if (person.identityVerified) Text(stringResource(R.string.discovery_verified))
                    }

                    "location" -> {
                        DiscoveryLocationValues(person, kilometres)
                    }

                    else -> {
                        DiscoveryProfileSection(person, field)
                    }
                }
            }
            DiscoveryCommonGround(person)
        }
    }
}

@Composable
private fun DiscoveryProfileSection(
    person: DiscoveryProfile,
    field: String,
) {
    when (field) {
        "lookingFor" -> {
            person.lookingFor?.takeIf(String::isNotBlank)?.let {
                DiscoveryProfilePanel(R.string.discovery_looking) { DiscoveryProfileChips(it.split(',')) }
            }
        }

        "aboutMe" -> {
            person.aboutMe?.takeIf(String::isNotBlank)?.let {
                DiscoveryProfilePanel(R.string.discovery_about) {
                    Text(it, style = MaterialTheme.typography.bodyLarge)
                }
            }
        }

        "interests" -> {
            person.interests?.takeIf(String::isNotBlank)?.let {
                DiscoveryProfilePanel(R.string.onboarding_interests) { DiscoveryProfileChips(it.split(',')) }
            }
        }

        "lifestyle" -> {
            val fields =
                person.lifestyle.mapNotNull { (key, value) ->
                    (value as? JsonPrimitive)?.contentOrNull?.takeIf(String::isNotBlank)?.let { key to it }
                }
            if (person.recentlyActive || fields.isNotEmpty()) {
                DiscoveryProfilePanel {
                    if (person.recentlyActive) {
                        Text(
                            stringResource(R.string.discovery_profile_recently_active),
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.primary,
                        )
                    }
                    fields.forEachIndexed { index, (key, raw) ->
                        if (index > 0 || person.recentlyActive) FoundationDivider()
                        val label = onboardingFieldLabels[key]?.let { stringResource(it) } ?: key
                        val text = if (key in onboardingChoiceFieldKeys) discoveryChoiceList(raw) else raw
                        val icon = discoveryProfileIcon(key)
                        if (icon != null) {
                            DiscoveryIconValue(icon, label, text)
                        } else {
                            Column(verticalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
                                Text(
                                    label,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    style = MaterialTheme.typography.labelMedium,
                                )
                                Text(text, style = MaterialTheme.typography.bodyMedium)
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun discoveryProfileIcon(field: String): Int? =
    when (field) {
        "height" -> R.drawable.discovery_attribute_height
        "smoking" -> R.drawable.discovery_attribute_smoking
        "drinking" -> R.drawable.discovery_attribute_drink
        "cannabis" -> R.drawable.discovery_attribute_cannabis
        "educationLevel", "school" -> R.drawable.discovery_attribute_education
        "occupation", "occupationCategory" -> R.drawable.discovery_attribute_work
        "languages" -> R.drawable.discovery_attribute_language
        "fitness" -> R.drawable.discovery_attribute_fitness
        "pets" -> R.drawable.discovery_attribute_pets
        "diet" -> R.drawable.discovery_attribute_diet
        "zodiac" -> R.drawable.discovery_attribute_zodiac
        "religion" -> R.drawable.discovery_attribute_faith
        "children", "familyPlans" -> R.drawable.discovery_attribute_family
        "relationshipStructure", "loveLanguage" -> R.drawable.member_nav_likes_inactive
        "communicationStyle" -> R.drawable.member_nav_chats_inactive
        "personalityType" -> R.drawable.member_nav_profile_inactive
        else -> null
    }

@Composable
internal fun DiscoveryLocationValues(
    person: DiscoveryProfile,
    kilometres: Boolean,
) {
    val city = person.location?.takeIf(String::isNotBlank)
    val distance = person.distanceWithinMiles
    if (city == null && distance == null) return

    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(DesignTokens.gap),
        verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        if (city != null) DiscoveryIconValue(R.drawable.discovery_attribute_location, stringResource(R.string.dating_location_title), city)
        if (distance != null) {
            DiscoveryIconValue(
                R.drawable.discovery_attribute_distance,
                stringResource(R.string.profile_privacy_approximate_distance),
                discoveryDistanceLabel(distance, kilometres),
            )
        }
    }
}

@Composable
private fun DiscoveryIconValue(
    icon: Int,
    description: String,
    value: String,
) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(painterResource(icon), description, Modifier.size(DiscoveryStyle.profileDetailIconSize))
        Text(value, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun discoveryChoiceList(value: String): String = value.split(',').map { onboardingChoiceLabel(it.trim()) }.joinToString(", ")

@Composable
private fun DiscoveryProfilePanel(
    title: Int? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = DesignTokens.shapes.large,
        color = colors.surfaceContainerLow,
        border = BorderStroke(DesignTokens.borderWidth, colors.outlineVariant),
    ) {
        Column(
            Modifier.padding(DesignTokens.gap),
            verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
        ) {
            if (title != null) {
                Text(
                    stringResource(title),
                    modifier = Modifier.semantics { heading() },
                    style = MaterialTheme.typography.titleMedium,
                )
            }
            content()
        }
    }
}

@Composable
private fun DiscoveryProfileChips(values: List<String>) {
    val colors = MaterialTheme.colorScheme
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
        verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        values.map(String::trim).filter(String::isNotEmpty).distinct().forEach { value ->
            Surface(
                shape = DesignTokens.shapes.large,
                color = colors.secondaryContainer,
                contentColor = colors.onSecondaryContainer,
            ) {
                Text(
                    onboardingChoiceLabel(value),
                    Modifier.padding(horizontal = DesignTokens.gap, vertical = DiscoveryStyle.profileChipVerticalInset),
                    style = MaterialTheme.typography.labelLarge,
                )
            }
        }
    }
}

@Composable
private fun DiscoveryCommonGround(person: DiscoveryProfile) {
    val shared =
        person.commonGround.values
            .flatMap { value ->
                runCatching { value.jsonArray.map { it.jsonPrimitive.content } }.getOrDefault(emptyList())
            }.distinct()
    if (shared.isNotEmpty()) {
        DiscoveryProfilePanel(R.string.discovery_common_ground) { DiscoveryProfileChips(shared) }
    }
}

@Composable
private fun DiscoveryCardMedia(
    person: DiscoveryProfile,
    sessions: EntrySessions,
    sessionId: String,
    selectedSlot: Int?,
) {
    val photos = person.media.filter { it.kind == "photo" }
    var photoIndex by remember(person.id, photos) { mutableStateOf(0) }
    var openPhotoIndex by remember(person.id, photos, sessionId, selectedSlot) { mutableStateOf<Int?>(null) }
    val photoCache = remember(person.id, photos, sessionId, selectedSlot) { DiscoveryPortraitPhotos() }
    photos.getOrNull(photoIndex)?.let { photo ->
        val bitmap = discoveryPhotoState(sessions, sessionId, person.id, photo.id, selectedSlot, portraitPhotos = photoCache).bitmap
        bitmap?.let {
            val openLabel = stringResource(R.string.discovery_open_photo)
            Image(
                it.asImageBitmap(),
                contentDescription = stringResource(R.string.profile_media_photo),
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .heightIn(max = DiscoveryStyle.photoMaxHeight)
                        .clip(DesignTokens.shapes.large)
                        .clickable(onClickLabel = openLabel) { openPhotoIndex = photoIndex }
                        .testTag("discovery-detail-photo"),
                contentScale = ContentScale.Crop,
            )
        }
        if (photos.size > 1) {
            FoundationTextButton(stringResource(R.string.discovery_photo_next), {
                photoIndex = (photoIndex + 1) % photos.size
            })
        }
    }
    openPhotoIndex?.let { index ->
        DiscoveryPhotoViewer(photos, index, sessions, sessionId, person.id, selectedSlot, photoCache) { openPhotoIndex = null }
    }
    DiscoveryProfileVideo(person, sessions, sessionId, selectedSlot)
}

@Composable
private fun DiscoveryProfileVideo(
    person: DiscoveryProfile,
    sessions: EntrySessions,
    sessionId: String,
    selectedSlot: Int?,
) {
    val video = person.media.firstOrNull { it.kind == "video" } ?: return
    val scope = key(person.id, video.id, sessionId, selectedSlot) { rememberCoroutineScope() }
    var grant by remember(person.id, video.id, sessionId, selectedSlot) { mutableStateOf<DiscoveryPhotoGrant?>(null) }
    var requesting by remember(person.id, video.id, sessionId, selectedSlot) { mutableStateOf(false) }
    var failed by remember(person.id, video.id, sessionId, selectedSlot) { mutableStateOf(false) }
    if (grant == null) {
        DiscoveryProfilePanel {
            if (failed) Text(stringResource(R.string.auth_unavailable))
            FoundationTextButton(
                stringResource(if (failed) R.string.auth_retry else R.string.profile_media_video_label),
                {
                    if (!requesting) {
                        requesting = true
                        scope.launch {
                            try {
                                grant =
                                    withContext(Dispatchers.IO) {
                                        sessions.discoveryMediaGrant(sessionId, person.id, video.id, selectedSlot)
                                    }
                                failed = false
                            } catch (_: AuthException) {
                                failed = true
                            } finally {
                                requesting = false
                            }
                        }
                    }
                },
                enabled = !requesting,
            )
        }
        return
    }
    val authorized = checkNotNull(grant)
    AndroidView(
        factory = { context ->
            VideoView(context).apply {
                setMediaController(MediaController(context))
                setOnPreparedListener { start() }
                setVideoURI(Uri.parse(authorized.url))
            }
        },
        modifier = Modifier.fillMaxWidth().heightIn(min = DiscoveryStyle.videoMinHeight, max = DiscoveryStyle.videoMaxHeight),
        onRelease = { it.stopPlayback() },
    )
}
