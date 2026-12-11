package com.ibeseech.app.feature.entry

import android.net.Uri
import android.os.SystemClock
import android.widget.MediaController
import android.widget.VideoView
import androidx.activity.compose.BackHandler
import androidx.activity.compose.ReportDrawnWhen
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationIconButton
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import com.ibeseech.app.core.preferences.HeightDisplayUnit
import com.ibeseech.app.feature.entry.realtime.RealtimeConnectionManager
import com.ibeseech.app.feature.entry.realtime.RealtimeFeature
import com.ibeseech.app.feature.entry.realtime.RealtimeFeatureWork
import com.ibeseech.app.feature.entry.realtime.RealtimeScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.Transient
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive
import java.util.UUID
import kotlin.math.roundToInt
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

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
    val verificationLevel: Int? = null,
    val resultsIdentityOnly: Boolean? = null,
    val discoveryPreferencesWritable: Boolean = false,
) {
    val genuineVerification: GenuineVerification?
        get() = GenuineVerification.fromApi(verificationLevel)
}

@Serializable
internal data class DiscoveryQuery(
    val filters: Map<String, JsonElement>,
    val pageSize: Int = 10,
    val selectedSlot: Int? = null,
    val detailId: String? = null,
    val cursor: String? = null,
    @Transient val live: Boolean = false,
    @Transient val omit: List<String> = emptyList(),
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
    val activityStatus: String? = null,
    @Transient val activityObservedAt: Long? = null,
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
    @Transient val downloadAuthorization: DiscoveryDownloadAuthorization? = null,
)

internal class DiscoveryDownloadAuthorization(
    private val access: String,
) {
    fun headers() = mapOf("Authorization" to "Bearer $access")
}

internal class DiscoveryFeedState(
    val portraitPhotos: DiscoveryPortraitPhotos,
) {
    var capabilities by mutableStateOf<DiscoveryCapabilities?>(null)
    var page by mutableStateOf<DiscoveryPage?>(null)
    var failure by mutableStateOf<AuthFailure?>(null)
    var loading by mutableStateOf(false)
    var cardIndex by mutableIntStateOf(0)
    val filters = mutableStateMapOf<String, JsonElement>()
    var loadedAt: Long? = null
    var lastVisibleCardId: String? = null
    var verificationReadAt: Long? = null
    var authorityReadAt = Long.MIN_VALUE
    var startupFilters: JsonObject? = null
    var startupBlocked = false
    val liveSignals = Channel<Long>(Channel.CONFLATED)
    var hasRealtimeScope = false
    var liveRetryAt = 0L
    var refreshAtBoundary by mutableStateOf(false)
    var exclusions = emptyList<String>()
    val delivered = linkedSetOf<String>()
    val canReseed get() = refreshAtBoundary && delivered.size < 64

    fun expireTraversal(force: Boolean = false) {
        val issuedAt = loadedAt ?: return
        // Match the server's pinned discovery traversal window.
        if (loading || (!force && SystemClock.elapsedRealtime() - issuedAt < 5.minutes.inWholeMilliseconds)) return
        capabilities = null
        page = null
        failure = null
        cardIndex = 0
        loadedAt = null
        refreshAtBoundary = false
        startupFilters = null
        exclusions = emptyList()
        delivered.clear()
        portraitPhotos.clear()
    }
}

@Composable
internal fun DiscoveryScreen(
    sessions: EntrySessions,
    sessionId: String,
    searchMode: Boolean,
    sessionCheckRevision: Int,
    onSessionRejected: () -> Unit,
    feed: DiscoveryFeedState,
    feedScope: CoroutineScope,
    onboarding: OnboardingEditor,
    datingPreferences: DatingPreferenceEditor,
    onPreferencesSaved: () -> Unit,
    privacyEditor: ProfilePrivacyEditor?,
    onVerificationSaved: () -> Unit,
    legacyIdentityFilter: Boolean,
    onLegacyIdentityFilterChanged: (Boolean) -> Unit,
    onSearch: () -> Unit,
    onBack: () -> Unit,
    location: LocationCoordinator? = null,
    onLocation: (() -> Unit)? = null,
    realtime: RealtimeConnectionManager? = null,
    behindMemberNavigation: Boolean = false,
) {
    val scope = rememberCoroutineScope()
    var capabilities by feed::capabilities
    val filters = feed.filters
    val storedIdentityOnly = capabilities?.resultsIdentityOnly
    val identityOnly = storedIdentityOnly ?: legacyIdentityFilter
    val verificationEditable = storedIdentityOnly == null || capabilities?.discoveryPreferencesWritable == true

    fun verificationFilter(): Map<String, JsonElement> {
        val config = capabilities ?: return emptyMap()
        val supported =
            config.policy.filters.any {
                it.filterId == IDENTITY_VERIFICATION_FILTER && it.enabled && config.tier in it.allowedTiers
            }
        val legacy = config.resultsIdentityOnly == null && legacyIdentityFilter
        val preset = filters[IDENTITY_VERIFICATION_FILTER] == JsonPrimitive(true)
        return if (supported && (legacy || preset)) mapOf(IDENTITY_VERIFICATION_FILTER to JsonPrimitive(true)) else emptyMap()
    }

    var page by feed::page
    var failure by feed::failure
    var openingDetail by remember { mutableStateOf(false) }
    var likeBurst by remember(sessionId) { mutableStateOf<Any?>(null) }
    val busy = feed.loading || openingDetail
    var filterOpen by remember { mutableStateOf(false) }
    var savedOpen by remember { mutableStateOf(false) }
    var savedLabel by remember { mutableStateOf("") }
    var savedList by remember { mutableStateOf<List<DiscoverySavedFilter>>(emptyList()) }
    var savedError by remember { mutableStateOf(false) }
    var locationOpen by remember { mutableStateOf(false) }
    val selectedSlot: Int? = null
    var cardIndex by feed::cardIndex
    var detail by remember { mutableStateOf<DiscoveryProfile?>(null) }
    var originalIdentityOnly by remember(sessionId) { mutableStateOf(false) }
    val filterDraft = remember(sessionId) { mutableStateMapOf<String, JsonElement>() }
    val profilePreferences = remember(onboarding, datingPreferences) { DiscoveryPreferenceDraft(onboarding, datingPreferences) }
    var savingPreferences by remember { mutableStateOf(false) }
    var preferenceSaveFailed by remember { mutableStateOf(false) }
    val feedScroll = rememberScrollState()
    val detailScroll = rememberScrollState()
    val selectedProfile = detail ?: if (searchMode) null else page?.items?.getOrNull(cardIndex)
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val selectedId = selectedProfile?.id
    var renderedTiming by remember(feed) { mutableStateOf(0L) }
    val completedDraw = remember(feed) { longArrayOf(0L) }
    val trackDraw = remember { DiscoveryTiming.enabled() }
    val maxActivityAge = 30.seconds.inWholeMilliseconds
    var observedAt by remember(selectedProfile) { mutableStateOf(selectedProfile?.activityObservedAt) }
    var currentActivity by remember(selectedProfile) {
        val fresh = selectedProfile?.activityObservedAt?.let { SystemClock.elapsedRealtime() - it < maxActivityAge } == true
        mutableStateOf(selectedProfile?.activityStatus.takeIf { fresh })
    }
    var currentProjection by remember(selectedProfile) { mutableStateOf(selectedProfile) }
    val detailRead = remember(feed, sessionId) { Mutex() }
    val liveFeature =
        remember(feed, sessionId) {
            object : RealtimeFeature {
                override suspend fun reconcile(work: RealtimeFeatureWork): Boolean =
                    work.sessionId == sessionId &&
                        work.commitIfCurrent {
                            feed.hasRealtimeScope = true
                            DiscoveryTiming.start(DiscoveryTiming.Stage.SocketSignal)
                            feed.liveSignals.trySend(SystemClock.elapsedRealtime())
                        }
            }
        }
    DisposableEffect(realtime, liveFeature) {
        val handle = realtime?.register(RealtimeScope.Sync, liveFeature)
        onDispose { handle?.close() }
    }
    LaunchedEffect(lifecycle, sessions, sessionId, selectedProfile, selectedSlot, identityOnly) {
        if (selectedId == null) return@LaunchedEffect
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (isActive) {
                val dueIn = observedAt?.let { maxActivityAge - (SystemClock.elapsedRealtime() - it) } ?: 0
                withContext(Dispatchers.Default) { delay(dueIn.coerceAtLeast(0)) }
                currentActivity = null
                val timing = DiscoveryTiming.start(DiscoveryTiming.Stage.ForegroundDetail)
                try {
                    val response =
                        detailRead.withLock {
                            withContext(Dispatchers.IO) {
                                DiscoveryTiming.record(DiscoveryTiming.Stage.RestStarted, timing)
                                sessions.discoveryQuery(
                                    sessionId,
                                    DiscoveryQuery(
                                        verificationFilter(),
                                        pageSize = 1,
                                        selectedSlot = selectedSlot,
                                        detailId = selectedId,
                                        live = feed.hasRealtimeScope,
                                    ),
                                    observeOnly = true,
                                )
                            }
                        }
                    DiscoveryTiming.record(DiscoveryTiming.Stage.RestFinished, timing)
                    val refreshed = response.items.singleOrNull()?.takeIf { it.id == selectedId }
                    val previous = currentProjection
                    if (refreshed != null && previous != null && previous.media != refreshed.media) {
                        feed.portraitPhotos.retainProfileMedia(selectedId, refreshed.media.mapTo(mutableSetOf()) { it.id })
                        page =
                            page?.let { results ->
                                results.copy(
                                    items =
                                        results.items.map {
                                            if (it.id == selectedId) it.copy(media = refreshed.media) else it
                                        },
                                )
                            }
                        if (detail?.id == selectedId) detail = detail?.copy(media = refreshed.media)
                    }
                    currentProjection = refreshed
                    currentActivity = refreshed?.activityStatus
                } catch (failure: AuthException) {
                    when (failure.reason) {
                        AuthFailure.Denied, AuthFailure.SessionEnded -> {
                            currentProjection = null
                            onSessionRejected()
                        }

                        AuthFailure.Conflict -> {
                            currentProjection = null
                        }

                        else -> {
                            Unit
                        }
                    }
                }
                if (currentProjection == null) {
                    feed.portraitPhotos.invalidateProfile(selectedId, selectedSlot)
                    page = page?.let { it.copy(items = it.items.filterNot { profile -> profile.id == selectedId }) }
                    cardIndex = cardIndex.coerceAtMost((page?.items?.lastIndex ?: 0).coerceAtLeast(0))
                    if (detail?.id == selectedId) detail = null
                    DiscoveryTiming.record(DiscoveryTiming.Stage.ProjectionApplied, timing)
                    if (timing > 0L) renderedTiming = timing
                    return@repeatOnLifecycle
                }
                observedAt = SystemClock.elapsedRealtime()
            }
        }
    }
    val showDistance = location?.quality != LocationQuality.Saved
    val shown =
        currentProjection?.let {
            it.copy(activityStatus = currentActivity, distanceWithinMiles = it.distanceWithinMiles.takeIf { showDistance })
        }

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

    fun deferLiveRead(error: AuthException) {
        val waitMs =
            when {
                error.reason == AuthFailure.RateLimited -> (error.retryAfterSeconds ?: 60L).coerceAtMost(3_600L) * 1_000
                error.reason.recoverableSessionCheck -> 1_500L
                else -> return
            }
        feed.liveRetryAt = maxOf(feed.liveRetryAt, SystemClock.elapsedRealtime() + waitMs)
    }

    suspend fun load(
        cursor: String? = null,
        refreshPolicy: Boolean = false,
        retryTransient: Boolean = false,
        live: Boolean = false,
        reseed: Boolean = false,
        timing: Long = 0L,
    ) {
        if (feed.loading || location?.waitingForDatingLocation == true || (!searchMode && location?.hasStartupFull == true)) return
        val exclusions =
            when {
                cursor != null -> feed.exclusions
                reseed -> feed.delivered.toList()
                else -> emptyList()
            }
        val observe = live || exclusions.isNotEmpty()
        feed.loading = true
        if (!live) failure = null
        val startedAt = SystemClock.elapsedRealtime()
        if (cursor == null && !live && !reseed) {
            feed.startupFilters = null
            page = null
            feed.loadedAt = null
        }
        if (refreshPolicy && !live && !reseed) capabilities = null

        var attemptedCapabilities: DiscoveryCapabilities? = null

        suspend fun loadPage() {
            val existing = attemptedCapabilities ?: capabilities.takeUnless { refreshPolicy }
            val seed = if (!searchMode && !refreshPolicy && !observe) location?.takeStartupCapabilities() else null
            val (current, savedAge) =
                coroutineScope {
                    // Cold Discover can hydrate its saved preference while policy is in flight.
                    // This preparation cannot replay a pending preference mutation.
                    val preparation =
                        if (retryTransient && cursor == null && !searchMode && !observe &&
                            existing == null && seed == null && filters["age"] == null
                        ) {
                            async { profilePreferences.prepareSavedAge() }
                        } else {
                            null
                        }
                    val policy =
                        existing ?: (
                            seed ?: withContext(Dispatchers.IO) {
                                DiscoveryTiming.record(DiscoveryTiming.Stage.CapabilitiesStarted, timing)
                                traceStartup("IB Discovery capabilities") {
                                    sessions.discoveryCapabilities(sessionId, observeOnly = observe)
                                }.also {
                                    DiscoveryTiming.record(DiscoveryTiming.Stage.CapabilitiesFinished, timing)
                                }
                            }
                        ).also {
                            capabilities = it
                            feed.verificationReadAt = SystemClock.elapsedRealtime()
                        }
                    attemptedCapabilities = policy
                    val canFilterAge = policy.policy.filters.any { it.filterId == "age" && it.enabled && policy.tier in it.allowedTiers }
                    val age =
                        if (policy.policy.status == "enabled" && policy.locationReady && filters["age"] == null && canFilterAge) {
                            traceStartup("IB Discovery saved age") {
                                profilePreferences.savedAgeFilter(prepared = preparation?.await() == true)
                            }
                        } else {
                            preparation?.cancel()
                            null
                        }
                    policy to age
                }
            if (current.policy.status != "enabled") {
                page = DiscoveryPage(current.revision, emptyList(), null)
                feed.loadedAt = startedAt
                return
            }
            if (!current.locationReady) return
            val activeFilters = filters.toMutableMap()
            activeFilters.putAll(verificationFilter())
            if (!searchMode) discoveryFeedExcludedFilterIds.forEach(activeFilters::remove)
            if (activeFilters["age"] == null && savedAge != null) activeFilters["age"] = savedAge
            val startupFilters = feed.startupFilters.takeIf { cursor != null }
            val result =
                withContext(Dispatchers.IO) {
                    DiscoveryTiming.record(DiscoveryTiming.Stage.RestStarted, timing)
                    traceStartup("IB Discovery page") {
                        sessions.discoveryQuery(
                            sessionId,
                            DiscoveryQuery(
                                startupFilters ?: activeFilters,
                                if (startupFilters !=
                                    null
                                ) {
                                    1
                                } else {
                                    current.policy.paging.defaultSize
                                        .coerceIn(1, current.policy.paging.maxSize)
                                },
                                selectedSlot,
                                cursor = cursor,
                                live = observe,
                                omit = exclusions,
                            ),
                        )
                    }
                }
            DiscoveryTiming.record(DiscoveryTiming.Stage.RestFinished, timing)
            val observedAt = SystemClock.elapsedRealtime()
            val delivered =
                result.items.map {
                    feed.portraitPhotos.retainProfileMedia(it.id, it.media.mapTo(mutableSetOf()) { media -> media.id })
                    it.copy(activityObservedAt = observedAt)
                }
            if (reseed && delivered.isEmpty()) {
                feed.refreshAtBoundary = false
                return
            }
            if (cursor == null && !reseed) feed.delivered.clear()
            feed.exclusions = exclusions
            delivered.forEach { if (feed.delivered.size < 64) feed.delivered.add(it.id) }
            page = result.copy(items = if (cursor == null) delivered else (page.orEmpty() + delivered).distinctBy { it.id })
            feed.authorityReadAt = startedAt
            if (live) failure = null
            DiscoveryTiming.record(DiscoveryTiming.Stage.ProjectionApplied, timing)
            if (timing > 0L) renderedTiming = timing
            if (cursor == null) {
                cardIndex = 0
                feed.loadedAt = startedAt
                feed.refreshAtBoundary = false
            }
        }

        try {
            try {
                loadPage()
            } catch (error: AuthException) {
                if (!retryTransient || cursor != null || !error.reason.recoverableSessionCheck) throw error
                if (location?.waitingForDatingLocation == true) return
                markStartupTrace("IB Discovery initial read retry ${error.reason.name}")
                loadPage()
            }
        } catch (error: AuthException) {
            if (error.reason == AuthFailure.Denied || error.reason == AuthFailure.SessionEnded) onSessionRejected()
            if (cursor == null) markStartupTrace("IB Discovery initial read failure ${error.reason.name}")
            if (live) {
                deferLiveRead(error)
                return
            }
            failure = error.reason
            if (error.reason == AuthFailure.Conflict) {
                capabilities = null
                page = null
                detail = null
                feed.portraitPhotos.clear()
                try {
                    val refreshed = withContext(Dispatchers.IO) { sessions.discoveryCapabilities(sessionId) }
                    capabilities = refreshed
                    if (!refreshed.locationReady) failure = null
                } catch (refreshError: AuthException) {
                    if (refreshError.reason in setOf(AuthFailure.Denied, AuthFailure.SessionEnded)) onSessionRejected()
                }
            }
        } finally {
            feed.loading = false
        }
    }

    var searchAuditOffset by remember(feed, sessionId) { mutableIntStateOf(0) }

    suspend fun reconcileLive(
        periodicSearchCheck: Boolean = false,
        timing: Long = 0L,
    ) {
        if (feed.loading || openingDetail || location?.waitingForDatingLocation == true || feed.startupBlocked) return
        val startedAt = SystemClock.elapsedRealtime()
        val oldPage = page
        if (oldPage == null || oldPage.items.isEmpty()) {
            if (!periodicSearchCheck) load(refreshPolicy = true, live = true, timing = timing)
            return
        }
        if (!periodicSearchCheck) feed.refreshAtBoundary = true
        val focused = detail ?: if (!searchMode) oldPage.items.getOrNull(cardIndex) else null
        val targets =
            when {
                focused != null -> {
                    listOf(focused)
                }

                periodicSearchCheck -> {
                    val count = oldPage.items.size.coerceAtMost(20)
                    List(minOf(4, count)) { oldPage.items[(searchAuditOffset + it) % count] }
                }

                else -> {
                    oldPage.items.take(20)
                }
            }
        val activeFilters = filters.toMap() + verificationFilter()
        val detailFilters = if (searchMode) activeFilters else activeFilters.filterKeys { it !in discoveryFeedExcludedFilterIds }
        val originalSlot = selectedSlot
        detailRead.withLock {
            val updated = mutableMapOf<String, DiscoveryProfile?>()
            try {
                for (target in targets) {
                    val result =
                        withContext(Dispatchers.IO) {
                            DiscoveryTiming.record(DiscoveryTiming.Stage.RestStarted, timing)
                            sessions.discoveryQuery(
                                sessionId,
                                DiscoveryQuery(detailFilters, 1, originalSlot, detailId = target.id, live = feed.hasRealtimeScope),
                                observeOnly = true,
                            )
                        }
                    DiscoveryTiming.record(DiscoveryTiming.Stage.RestFinished, timing)
                    updated[target.id] = result.items.singleOrNull()?.takeIf { it.id == target.id }
                }
            } catch (error: AuthException) {
                when (error.reason) {
                    AuthFailure.Denied, AuthFailure.SessionEnded -> {
                        onSessionRejected()
                        return
                    }

                    AuthFailure.Conflict -> {
                        // Whole-query authorization/policy loss is canonical. A
                        // transport failure or exhausted quota leaves usable state.
                        targets.forEach { updated[it.id] = null }
                    }

                    else -> {
                        deferLiveRead(error)
                    }
                }
            }
            if (!kotlinx.coroutines.currentCoroutineContext().isActive ||
                page !== oldPage || filters.toMap() + verificationFilter() != activeFilters
            ) {
                return
            }
            val browsingId = if (searchMode) null else oldPage.items.getOrNull(cardIndex)?.id
            for ((id, result) in updated) {
                if (result == null) {
                    feed.portraitPhotos.invalidateProfile(id, originalSlot)
                } else {
                    feed.portraitPhotos.retainProfileMedia(id, result.media.mapTo(mutableSetOf()) { it.id })
                }
            }
            val remaining =
                oldPage.items.mapNotNull { prior ->
                    if (prior.id in updated) updated[prior.id]?.copy(activityObservedAt = startedAt) else prior
                }
            page = oldPage.copy(items = remaining)
            if (timing > 0L && remaining != oldPage.items) {
                DiscoveryTiming.record(DiscoveryTiming.Stage.ProjectionApplied, timing)
                renderedTiming = timing
            }
            if (browsingId != null) {
                val index = remaining.indexOfFirst { it.id == browsingId }
                cardIndex = if (index >= 0) index else cardIndex.coerceAtMost(remaining.lastIndex.coerceAtLeast(0))
            }
            val detailId = detail?.id
            if (detailId != null && detailId in updated) detail = updated[detailId]?.copy(activityObservedAt = startedAt)
            if (periodicSearchCheck) {
                val remainingChecked = targets.count { target -> updated[target.id] != null }
                searchAuditOffset = (searchAuditOffset + remainingChecked) % remaining.size.coerceIn(1, 20)
            } else if (updated.size == targets.size) {
                feed.authorityReadAt = startedAt
            }
        }
        if (!periodicSearchCheck && page?.items?.isEmpty() == true) load(refreshPolicy = true, live = true, timing = timing)
    }

    // A Search list can remain visible after the server's short exposure window
    // ends. Confirm small batches without recording a new impression.
    LaunchedEffect(lifecycle, sessionId, feed, searchMode) {
        if (!searchMode) return@LaunchedEffect
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (isActive) {
                withContext(Dispatchers.Default) { delay(maxActivityAge) }
                if (detail == null && SystemClock.elapsedRealtime() >= feed.liveRetryAt) {
                    val timing = DiscoveryTiming.start(DiscoveryTiming.Stage.SearchAudit)
                    reconcileLive(periodicSearchCheck = true, timing = timing)
                }
            }
        }
    }

    LaunchedEffect(lifecycle, sessionId, feed, realtime) {
        if (realtime == null) return@LaunchedEffect
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            if (feed.hasRealtimeScope) {
                DiscoveryTiming.start(DiscoveryTiming.Stage.ForegroundSignal)
                feed.liveSignals.trySend(SystemClock.elapsedRealtime())
            }
            for (signal in feed.liveSignals) {
                delay(250)
                var latest = signal
                while (true) latest = feed.liveSignals.tryReceive().getOrNull() ?: break
                snapshotFlow { !feed.loading && !openingDetail && !savingPreferences && !filterOpen }.first { it }
                if (latest <= feed.authorityReadAt) continue
                val retry = feed.liveRetryAt - SystemClock.elapsedRealtime()
                if (retry > 0) withContext(Dispatchers.Default) { delay(retry) }
                val previous = feed.liveRetryAt
                reconcileLive(timing = DiscoveryTiming.start(DiscoveryTiming.Stage.LiveReconcile))
                if (feed.liveRetryAt > previous) {
                    withContext(Dispatchers.Default) {
                        delay((feed.liveRetryAt - SystemClock.elapsedRealtime()).coerceAtLeast(0))
                    }
                    snapshotFlow { !feed.loading && !openingDetail && !savingPreferences && !filterOpen }.first { it }
                    reconcileLive(timing = DiscoveryTiming.start(DiscoveryTiming.Stage.LiveRetry))
                }
            }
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
                        DiscoveryQuery(verificationFilter(), pageSize = 1, selectedSlot = selectedSlot, detailId = person.id),
                    )
                }
            detail = result.items.singleOrNull()?.copy(activityObservedAt = SystemClock.elapsedRealtime())
            val authorized = detail
            if (authorized == null) {
                feed.portraitPhotos.invalidateProfile(person.id, selectedSlot)
                load()
            } else {
                feed.portraitPhotos.retainProfileMedia(person.id, authorized.media.mapTo(mutableSetOf()) { it.id })
            }
        } catch (error: AuthException) {
            failure = error.reason
            if (error.reason == AuthFailure.Denied || error.reason == AuthFailure.SessionEnded) onSessionRejected()
        } finally {
            openingDetail = false
        }
    }

    suspend fun advance() {
        val current = page ?: return
        if (busy) return
        if (cardIndex + 1 >= current.items.size) {
            if (feed.canReseed) {
                load(refreshPolicy = true, live = true, reseed = true)
                return
            }
            current.nextCursor?.let { load(it) }
        }
        if (cardIndex + 1 < (page?.items?.size ?: 0)) {
            cardIndex++
        }
    }

    fun openFilters() {
        likeBurst = null
        filterDraft.clear()
        filterDraft.putAll(filters)
        filterDraft.remove(IDENTITY_VERIFICATION_FILTER)
        originalIdentityOnly = identityOnly
        if (identityOnly) filterDraft[IDENTITY_VERIFICATION_FILTER] = JsonPrimitive(true)
        if (!searchMode) {
            discoveryProfilePreferenceIds.forEach(filterDraft::remove)
            discoveryFeedExcludedFilterIds.forEach(filterDraft::remove)
            profilePreferences.reset()
            preferenceSaveFailed = false
        }
        filterOpen = true
    }

    suspend fun saveIdentityOnly(checked: Boolean): Boolean {
        if (capabilities?.resultsIdentityOnly == null) {
            onLegacyIdentityFilterChanged(checked)
            return true
        }
        if (capabilities?.discoveryPreferencesWritable != true || privacyEditor?.setResultsIdentityOnly(checked) != true) {
            return false
        }
        onVerificationSaved()
        return true
    }

    fun applyFilters(clear: Boolean = false) {
        if (busy || savingPreferences) return
        val saveProfile = !searchMode && !clear && profilePreferences.modified
        val nextIdentityOnly = !clear && filterDraft[IDENTITY_VERIFICATION_FILTER] == JsonPrimitive(true)
        val changeIdentity = verificationEditable && if (clear) identityOnly else nextIdentityOnly != originalIdentityOnly
        savingPreferences = saveProfile || changeIdentity
        preferenceSaveFailed = false
        feedScope.launch {
            try {
                if (saveProfile && !profilePreferences.save()) {
                    preferenceSaveFailed = true
                    return@launch
                }
                if (profilePreferences.takeCommittedChanges()) onPreferencesSaved()
                if (changeIdentity && !saveIdentityOnly(nextIdentityOnly)) {
                    preferenceSaveFailed = true
                    return@launch
                }
                val presetIdentity = filters[IDENTITY_VERIFICATION_FILTER]
                filters.clear()
                if (!clear) {
                    filters.putAll(filterDraft)
                    filters.remove(IDENTITY_VERIFICATION_FILTER)
                    if (!changeIdentity && presetIdentity != null) filters[IDENTITY_VERIFICATION_FILTER] = presetIdentity
                }
                filterOpen = false
                if (!changeIdentity || storedIdentityOnly != null) load(refreshPolicy = changeIdentity)
            } finally {
                savingPreferences = false
            }
        }
    }

    fun closeSettings() {
        if (savingPreferences) return
        filterOpen = false
        if (profilePreferences.takeCommittedChanges()) {
            onPreferencesSaved()
            feedScope.launch { load() }
        }
    }

    val waitingForLocation = location?.waitingForDatingLocation == true
    ReportDrawnWhen { page != null && !waitingForLocation }
    LaunchedEffect(feed, legacyIdentityFilter, waitingForLocation) {
        if (!waitingForLocation && page == null && failure == null && !feed.startupBlocked) {
            val startup = if (searchMode) null else location?.takeStartupFull()
            if (startup == null || startup.outcome == "fallback_allowed") {
                feedScope.launch { load(refreshPolicy = capabilities?.locationReady == false, retryTransient = startup == null) }
                return@LaunchedEffect
            }
            val projection = startup.page
            val policy = startup.context.capabilities
            val deadline = startup.requestedAt + startup.traversalExpiresInMs
            val now = SystemClock.elapsedRealtime()
            if (projection == null || policy == null || startup.selectedSlot != selectedSlot ||
                startup.filters == null || projection.revision != policy.revision || deadline <= now ||
                (startup.outcome != "page" && startup.outcome != "empty") || projection.items.size > 1 ||
                (startup.outcome == "empty") != projection.items.isEmpty() ||
                (policy.resultsIdentityOnly == null && legacyIdentityFilter)
            ) {
                feed.startupBlocked = true
                failure = AuthFailure.Unavailable
                return@LaunchedEffect
            }
            startup.grant?.let { grant ->
                val profile = projection.items.firstOrNull()
                if (profile?.media?.firstOrNull { it.kind == "photo" }?.id == grant.mediaId) {
                    feed.portraitPhotos.prepareStartup(
                        DiscoveryPhotoKey(profile.id, grant.mediaId, selectedSlot),
                        grant,
                        startup.requestedAt,
                    )
                }
            }
            capabilities = policy
            feed.startupFilters = startup.filters
            feed.authorityReadAt = startup.requestedAt
            feed.verificationReadAt = startup.requestedAt
            feed.loadedAt = deadline - 5.minutes.inWholeMilliseconds
            feed.delivered.addAll(projection.items.map { it.id })
            page = projection.copy(items = projection.items.map { it.copy(activityObservedAt = now) })
        }
    }
    LaunchedEffect(sessionCheckRevision) {
        if (page == null && failure in setOf(AuthFailure.Network, AuthFailure.Timeout, AuthFailure.Unavailable)) {
            feedScope.launch { load() }
        }
    }
    LaunchedEffect(shown?.id, detail != null) {
        if (detail != null) {
            detailScroll.scrollTo(0)
        } else if (!searchMode && shown?.id != feed.lastVisibleCardId) {
            feed.lastVisibleCardId = shown?.id
            feedScroll.scrollTo(0)
        }
    }

    suspend fun refreshVerification() {
        val lastRead = feed.verificationReadAt ?: return
        if (capabilities?.verificationLevel == null || busy || savingPreferences ||
            SystemClock.elapsedRealtime() - lastRead < maxActivityAge
        ) {
            return
        }
        feed.verificationReadAt = SystemClock.elapsedRealtime()
        try {
            val previous = capabilities ?: return
            val refreshed = withContext(Dispatchers.IO) { sessions.discoveryCapabilities(sessionId) }
            capabilities = refreshed
            feed.verificationReadAt = SystemClock.elapsedRealtime()
            if (previous.resultsIdentityOnly != refreshed.resultsIdentityOnly ||
                previous.verificationLevel != refreshed.verificationLevel ||
                previous.policy.status != refreshed.policy.status || previous.revision != refreshed.revision ||
                previous.locationReady != refreshed.locationReady || previous.tier != refreshed.tier
            ) {
                detail = null
                feed.portraitPhotos.clear()
                if (refreshed.locationReady && refreshed.policy.status == "enabled") {
                    load()
                } else {
                    page = DiscoveryPage(refreshed.revision, emptyList(), null)
                    cardIndex = 0
                    feed.loadedAt = null
                }
            }
        } catch (failure: AuthException) {
            if (failure.reason == AuthFailure.Denied || failure.reason == AuthFailure.SessionEnded) {
                detail = null
                page = null
                feed.portraitPhotos.clear()
                onSessionRejected()
            }
        }
    }

    val settingsOpen = filterOpen && !searchMode
    LaunchedEffect(lifecycle, sessionId, storedIdentityOnly != null) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            refreshVerification()
            while (isActive && capabilities?.resultsIdentityOnly != null) {
                delay(maxActivityAge)
                refreshVerification()
            }
        }
    }
    LaunchedEffect(filterOpen) {
        if (!filterOpen) return@LaunchedEffect
        refreshVerification()
        if (settingsOpen) profilePreferences.load()
    }
    BackHandler(enabled = settingsOpen || detail != null || searchMode) {
        when {
            settingsOpen -> closeSettings()
            detail != null -> detail = null
            else -> onBack()
        }
    }
    val enabledFilters =
        capabilities
            ?.policy
            ?.filters
            .orEmpty()
            .filter { it.enabled }
    val tierFilters = enabledFilters.filter { capabilities?.tier in it.allowedTiers }
    val availableFilters =
        if (storedIdentityOnly != null && tierFilters.none { it.filterId == IDENTITY_VERIFICATION_FILTER }) {
            // Clearing a saved account restriction remains available if the optional Search filter is unpublished.
            tierFilters + DiscoveryFilter(IDENTITY_VERIFICATION_FILTER, true, emptyList(), "selection", emptyList(), 1)
        } else {
            tierFilters
        }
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
                verification = capabilities?.genuineVerification,
                verificationEditable = verificationEditable,
            ) { value ->
                if (value == null) filterDraft.remove(spec.filterId) else filterDraft[spec.filterId] = value
            }
        }
    }
    val recoveringInitialFeed = page == null && feed.loading && failure?.recoverableSessionCheck == true
    val showInitialFeedLoading =
        !searchMode && detail == null && page == null &&
            (waitingForLocation || (feed.loading && (failure == null || recoveringInitialFeed) && capabilities?.locationReady != false))
    val timingModifier =
        if (trackDraw) {
            Modifier.drawWithContent {
                drawContent()
                val timing = renderedTiming
                if (timing > 0L && completedDraw[0] != timing) {
                    completedDraw[0] = timing
                    DiscoveryTiming.record(DiscoveryTiming.Stage.ComposeDraw, timing)
                }
            }
        } else {
            Modifier
        }
    EntryPanel(
        modifier = Modifier.testTag(if (searchMode) "discovery-search" else "discovery-cards").then(timingModifier),
        behindMemberNavigation = behindMemberNavigation,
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
                            painterResource(R.drawable.discovery_search_icon),
                            stringResource(R.string.discovery_search),
                            onSearch,
                            Modifier.testTag("discovery-open-search"),
                        )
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
        contentAlignment = if (showInitialFeedLoading) Alignment.CenterVertically else Alignment.Top,
        showLoading = openingDetail || (feed.loading && page == null && !showInitialFeedLoading),
        overlay = {
            likeBurst?.let { burst ->
                key(burst) {
                    DiscoveryLikeBurst {
                        if (likeBurst === burst) likeBurst = null
                    }
                }
            }
        },
    ) { compact ->
        if (showInitialFeedLoading) {
            StartupHeartPulse(Modifier.align(Alignment.CenterHorizontally).testTag("discovery-initial-loading"))
            return@EntryPanel
        }
        capabilities?.let { config ->
            if (config.policy.status != "enabled") Text(stringResource(R.string.discovery_unavailable))
            if (!config.locationReady && !waitingForLocation) {
                Text(stringResource(R.string.discovery_location_needed))
                location?.let { coordinator ->
                    coordinator.issue?.let { LocationIssueMessage(it, coordinator.retrySeconds) }
                    FoundationTextButton(
                        label = stringResource(R.string.dating_location_refresh),
                        onClick = coordinator::refresh,
                        modifier = Modifier.testTag("discovery-refresh-location"),
                        enabled = coordinator.manualRefreshEnabled,
                    )
                }
                onLocation?.let { FoundationTextButton(stringResource(R.string.location_manage), it) }
            } else if (config.locationReady && !waitingForLocation && searchMode && detail == null) {
                location?.snapshot?.let { snapshot ->
                    if (snapshot.dating.kind != null) {
                        Text(DatingOriginLabel(snapshot, location.quality), style = MaterialTheme.typography.labelLarge)
                    }
                }
            }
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
                                    locationOpen = true
                                })
                            }
                        }
                    }
                }
            }
        }
        failure?.takeUnless { waitingForLocation || recoveringInitialFeed }?.let { reason ->
            val rateLimited = reason == AuthFailure.RateLimited
            Text(
                stringResource(if (rateLimited) R.string.auth_rate_limited else R.string.discovery_load_failed),
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                style = MaterialTheme.typography.bodyLarge,
            )
            FoundationTextButton(
                stringResource(if (rateLimited) R.string.discovery_refresh else R.string.discovery_search_again),
                onClick = {
                    val blocked = feed.startupBlocked
                    feed.startupBlocked = false
                    feedScope.launch { load(refreshPolicy = true, retryTransient = !blocked) }
                },
                modifier = Modifier.testTag("discovery-search-again"),
            )
        }
        if (shown != null) {
            val kilometres = capabilities?.distanceUnit == "km"
            val imperialHeight = preferredHeightDisplayUnit()?.let { it == HeightDisplayUnit.FeetAndInches } ?: !kilometres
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
                    imperialHeight,
                    feed.portraitPhotos,
                )
            } else {
                val profileFields =
                    capabilities
                        ?.policy
                        ?.profile
                        ?.allowedFieldOrder
                        .orEmpty()
                DiscoverySwipeProfile(
                    shown,
                    sessions,
                    sessionId,
                    selectedSlot,
                    feed.portraitPhotos,
                    next = page?.items?.getOrNull(cardIndex + 1)?.copy(activityStatus = null),
                    canAdvance = page?.let { cardIndex + 1 < it.items.size || it.nextCursor != null || feed.canReseed } == true,
                    reactionsEnabled = !busy && !settingsOpen,
                    onReaction = ::advance,
                    onLike = { if (!filterOpen) likeBurst = Any() },
                    sectionSpacing = if (compact) DiscoveryStyle.contentGap else DesignTokens.gap,
                ) {
                    DiscoveryInlineProfile(shown, profileFields, kilometres, imperialHeight)
                    DiscoveryProfileVideo(shown, sessions, sessionId, selectedSlot)
                }
            }
        } else if (searchMode && detail == null) {
            page?.items?.forEach { person ->
                Surface(
                    Modifier.fillMaxWidth().clickable(enabled = !busy) { scope.launch { openDetail(person) } },
                    tonalElevation = DiscoveryStyle.cardElevation,
                ) {
                    Column(Modifier.padding(DesignTokens.gap)) {
                        Text(
                            stringResource(R.string.discovery_profile_name_age, person.firstName, person.age),
                            style = MaterialTheme.typography.titleLarge,
                        )
                        person.location?.let { Text(discoveryCityLabel(it)) }
                        person.distanceWithinMiles?.takeIf { showDistance }?.let {
                            Text(discoveryDistanceLabel(it, capabilities?.distanceUnit == "km"))
                        }
                    }
                }
            }
            if (page?.nextCursor != null || feed.canReseed) {
                FoundationTextButton(
                    stringResource(R.string.discovery_more),
                    {
                        feedScope.launch {
                            if (feed.canReseed) {
                                load(refreshPolicy = true, live = true, reseed = true)
                            } else {
                                page?.nextCursor?.let { load(it) }
                            }
                        }
                    },
                    enabled = !busy,
                )
            }
        }
        if (page?.items?.isEmpty() == true && !busy) {
            Text(stringResource(R.string.discovery_empty))
            if (identityOnly && verificationEditable && capabilities?.genuineVerification == GenuineVerification.Unverified) {
                Text(stringResource(R.string.verification_clear_results))
                FoundationTextButton(stringResource(R.string.verification_clear_filter), {
                    feedScope.launch {
                        if (saveIdentityOnly(false)) {
                            filters.remove(IDENTITY_VERIFICATION_FILTER)
                            load(refreshPolicy = true)
                        } else {
                            failure = privacyEditor?.failure ?: AuthFailure.Unavailable
                        }
                    }
                }, enabled = privacyEditor?.busy != true)
            }
        }
    }
    if (!searchMode) {
        EntrySideDrawer(open = settingsOpen, onDismiss = ::closeSettings, tag = "discovery-settings") {
            DiscoverySettings(
                filters = availableFilters,
                enabledFilters = enabledFilters,
                draft = filterDraft,
                distanceBands =
                    capabilities
                        ?.policy
                        ?.distance
                        ?.bandsMiles
                        .orEmpty(),
                kilometres = capabilities?.distanceUnit == "km",
                profilePreferences = profilePreferences,
                verification = capabilities?.genuineVerification,
                verificationEditable = verificationEditable,
                saving = savingPreferences,
                saveFailed = preferenceSaveFailed,
                onRetry = { scope.launch { profilePreferences.load() } },
                onBack = ::closeSettings,
                onApply = { applyFilters() },
                onClear = { applyFilters(clear = true) },
            )
        }
    }
    if (filterOpen && searchMode) {
        AlertDialog(
            onDismissRequest = { filterOpen = false },
            title = { Text(stringResource(R.string.discovery_filters)) },
            text = {
                Column(
                    Modifier.heightIn(max = DiscoveryStyle.filterSheetMaxHeight).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                ) {
                    capabilities?.genuineVerification?.let { DiscoveryVerificationStatus(it) }
                    if (preferenceSaveFailed) Text(stringResource(R.string.auth_unavailable), color = MaterialTheme.colorScheme.error)
                    filterFields()
                }
            },
            confirmButton = {
                if (availableFilters.isEmpty()) {
                    TextButton(onClick = { filterOpen = false }) { Text(stringResource(R.string.discovery_done)) }
                } else {
                    TextButton(
                        enabled = !savingPreferences,
                        onClick = { applyFilters() },
                    ) { Text(stringResource(R.string.discovery_apply)) }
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
                    TextButton(enabled = savedLabel.trim().isNotEmpty() && (filters.isNotEmpty() || identityOnly), onClick = {
                        scope.launch {
                            try {
                                withContext(Dispatchers.IO) {
                                    sessions.discoverySavedFilters(
                                        sessionId,
                                        buildJsonObject {
                                            put("action", JsonPrimitive("save"))
                                            put("id", JsonPrimitive(UUID.randomUUID().toString()))
                                            put("label", JsonPrimitive(savedLabel.trim()))
                                            put("filters", JsonObject(filters + verificationFilter()))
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
    if (locationOpen && location != null) {
        LocationRemoteDialog(sessions, sessionId, location, { locationOpen = false }, onSaved = { updated ->
            capabilities = updated
        })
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
        pluralStringResource(R.plurals.discovery_within_miles, miles, miles)
    }

@Composable
internal fun DiscoveryFilterEditor(
    spec: DiscoveryFilter,
    current: JsonElement?,
    distanceBands: List<Int>,
    kilometres: Boolean,
    showLabel: Boolean = true,
    verification: GenuineVerification? = null,
    verificationEditable: Boolean = true,
    onChange: (JsonElement?) -> Unit,
) {
    if (showLabel) Text(discoveryFilterLabel(spec.filterId), style = MaterialTheme.typography.titleSmall)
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
            }, label = {
                Text(stringResource(if (heightFilter) R.string.discovery_filter_from_cm else R.string.discovery_filter_from))
            }, modifier = Modifier.weight(1f))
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
            }, label = {
                Text(stringResource(if (heightFilter) R.string.discovery_filter_to_cm else R.string.discovery_filter_to))
            }, modifier = Modifier.weight(1f))
        }
    } else if (spec.filterId == "distance") {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
            distanceBands.forEach { miles ->
                val selected = current?.jsonPrimitive?.intOrNull == miles
                FilterChip(
                    selected,
                    onClick = { onChange(if (selected) null else JsonPrimitive(miles)) },
                    label = { Text(discoveryDistanceLabel(miles, kilometres)) },
                )
            }
        }
    } else if (spec.filterId == "minimumPhotos") {
        OutlinedTextField(
            current
                ?.jsonPrimitive
                ?.intOrNull
                ?.toString()
                .orEmpty(),
            { input -> onChange(input.toIntOrNull()?.let(::JsonPrimitive)) },
            label = { Text(stringResource(R.string.discovery_filter_photo_count)) },
        )
    } else if (spec.filterId == IDENTITY_VERIFICATION_FILTER) {
        val checked = current == JsonPrimitive(true)
        FilterChip(
            checked,
            enabled = verificationEditable && verification.canEditIdentityOnly(checked),
            onClick = { onChange(if (checked) null else JsonPrimitive(true)) },
            label = { Text(stringResource(R.string.discovery_filter_identity_verified_only)) },
        )
        if (verification == GenuineVerification.Unverified && checked) {
            Text(stringResource(R.string.verification_clear_results), style = MaterialTheme.typography.bodySmall)
        }
    } else if (spec.allowedValues.isEmpty()) {
        FilterChip(current != null, onClick = {
            onChange(
                if (current ==
                    null
                ) {
                    JsonPrimitive(true)
                } else {
                    null
                },
            )
        }, label = { Text(stringResource(R.string.discovery_filter_yes)) })
    } else {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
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
}

@Composable
private fun DiscoveryProfileCard(
    person: DiscoveryProfile,
    order: List<String>,
    sessions: EntrySessions,
    sessionId: String,
    selectedSlot: Int?,
    kilometres: Boolean,
    imperialHeight: Boolean,
    photoCache: DiscoveryPortraitPhotos,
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
                        Column(verticalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
                            person.activityLabel?.let { label ->
                                DiscoveryActivityBadge(label, onPortrait = false)
                            }
                            Text(
                                stringResource(R.string.discovery_profile_name_age, person.firstName, person.age),
                                style = MaterialTheme.typography.headlineMedium,
                            )
                        }
                    }

                    "media" -> {
                        DiscoveryCardMedia(person, sessions, sessionId, selectedSlot, photoCache)
                    }

                    "verification" -> {
                        if (person.identityVerified) Text(stringResource(R.string.discovery_verified))
                    }

                    "location" -> {
                        DiscoveryLocationValues(person, kilometres)
                    }

                    else -> {
                        DiscoveryProfileSection(person, field, imperialHeight)
                    }
                }
            }
            DiscoveryCommonGround(person)
        }
    }
}

@Composable
private fun DiscoveryCardMedia(
    person: DiscoveryProfile,
    sessions: EntrySessions,
    sessionId: String,
    selectedSlot: Int?,
    photoCache: DiscoveryPortraitPhotos,
) {
    val photos = person.media.filter { it.kind == "photo" }
    var photoIndex by remember(person.id, photos) { mutableStateOf(0) }
    var openPhotoIndex by remember(person.id, photos, sessionId, selectedSlot) { mutableStateOf<Int?>(null) }
    var photoRetry by remember(sessions, sessionId, person.id, photos) { mutableIntStateOf(0) }
    photos.getOrNull(photoIndex)?.let { photo ->
        val state =
            discoveryPhotoState(
                sessions,
                sessionId,
                person.id,
                photo.id,
                selectedSlot,
                photoRetry,
                photoCache,
                renewWhileVisible = openPhotoIndex == null,
            )
        val bitmap = state.bitmap
        if (bitmap == null && !state.loading) {
            Text(stringResource(R.string.discovery_photo_load_failed))
            FoundationTextButton(stringResource(R.string.discovery_reload_photo), { photoRetry++ })
        }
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
                setVideoURI(Uri.parse(authorized.url), authorized.downloadAuthorization?.headers().orEmpty())
            }
        },
        modifier = Modifier.fillMaxWidth().heightIn(min = DiscoveryStyle.videoMinHeight, max = DiscoveryStyle.videoMaxHeight),
        onRelease = { it.stopPlayback() },
    )
}
