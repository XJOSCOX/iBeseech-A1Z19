package com.ibeseech.app.feature.entry

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.SystemClock
import android.util.LruCache
import android.view.WindowManager.LayoutParams.FLAG_DIM_BEHIND
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.VectorConverter
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

internal data class DiscoveryPhotoState(
    val bitmap: Bitmap? = null,
    val loading: Boolean = true,
)

internal data class DiscoveryPhotoKey(
    val memberId: String,
    val mediaId: String,
    val slot: Int?,
)

internal class DiscoveryPhotoDownload(
    val bytes: ByteArray,
    val expiresInSeconds: Int,
)

internal data class LeasedDiscoveryPhoto(
    val bitmap: Bitmap,
    val deadline: Long,
)

internal data class DiscoveryPhotoRevision(
    val scope: Int,
    val photo: Int,
)

private sealed interface DiscoveryPhotoVisibility {
    data object ProfileUnavailable : DiscoveryPhotoVisibility

    data class ProfileAvailable(
        val mediaIds: Set<String>,
    ) : DiscoveryPhotoVisibility
}

internal class DiscoveryPortraitPhotos(
    private val onSessionRejected: () -> Unit = {},
) {
    private val changes = Channel<Unit>(Channel.CONFLATED)
    private val users = mutableMapOf<DiscoveryPhotoKey, Int>()
    private var startupGrant: Pair<DiscoveryPhotoKey, Pair<StartupPortraitGrant, Long>>? = null

    fun prepareStartup(
        key: DiscoveryPhotoKey,
        grant: StartupPortraitGrant,
        requestedAt: Long,
    ) {
        startupGrant = key to (grant to discoveryLeaseDeadline(requestedAt, grant.expiresInSeconds))
    }

    fun takeStartupGrant(key: DiscoveryPhotoKey): Pair<StartupPortraitGrant, Long>? {
        val grant = startupGrant?.takeIf { it.first == key }?.second ?: return null
        startupGrant = null
        return grant.takeIf { it.second > SystemClock.elapsedRealtime() }
    }

    private val mediaRevisions = mutableStateMapOf<DiscoveryPhotoKey, Int>()
    private var scopeRevision by mutableIntStateOf(0)
    var sessionRejected by mutableStateOf(false)
        private set

    fun revision(key: DiscoveryPhotoKey) = DiscoveryPhotoRevision(scopeRevision, mediaRevisions[key] ?: 0)

    // A key remains tracked while it is mounted or has a delivery in progress,
    // even when its bitmap has been evicted from the LRU.
    fun begin(key: DiscoveryPhotoKey) {
        users[key] = (users[key] ?: 0) + 1
    }

    fun finish(key: DiscoveryPhotoKey) {
        val count = users[key] ?: return
        if (count == 1) {
            users.remove(key)
            mediaRevisions.remove(key)
        } else {
            users[key] = count - 1
        }
    }

    private val photos =
        object : LruCache<DiscoveryPhotoKey, LeasedDiscoveryPhoto>(12 * 1024 * 1024) {
            override fun sizeOf(
                key: DiscoveryPhotoKey,
                value: LeasedDiscoveryPhoto,
            ): Int = value.bitmap.allocationByteCount
        }

    operator fun get(key: DiscoveryPhotoKey): LeasedDiscoveryPhoto? {
        val photo = photos.get(key) ?: return null
        if (photo.deadline > SystemClock.elapsedRealtime()) return photo
        photos.remove(key)
        return null
    }

    fun store(
        key: DiscoveryPhotoKey,
        photo: LeasedDiscoveryPhoto,
        expectedRevision: DiscoveryPhotoRevision,
    ): Boolean {
        if (expectedRevision != revision(key) || photo.deadline <= SystemClock.elapsedRealtime()) return false
        photos.put(key, photo)
        changes.trySend(Unit)
        return true
    }

    fun clear() {
        startupGrant = null
        scopeRevision++
        mediaRevisions.clear()
        photos.evictAll()
        changes.trySend(Unit)
    }

    fun rejectSession() {
        if (sessionRejected) return
        sessionRejected = true
        clear()
        onSessionRejected()
    }

    fun invalidateProfile(
        memberId: String,
        slot: Int?,
    ) {
        invalidatePhotos { it.memberId == memberId && it.slot == slot }
    }

    fun retainProfileMedia(
        memberId: String,
        mediaIds: Set<String>,
    ) {
        // Build 17 projects all reviewed media for a visible member independently of slot.
        invalidatePhotos { it.memberId == memberId && it.mediaId !in mediaIds }
    }

    private fun invalidatePhotos(matches: (DiscoveryPhotoKey) -> Boolean) {
        if (startupGrant?.first?.let(matches) == true) startupGrant = null
        val removed = (photos.snapshot().keys + users.keys).filter(matches)
        if (removed.isEmpty()) return
        removed.forEach(::removePhoto)
        changes.trySend(Unit)
    }

    private fun removePhoto(key: DiscoveryPhotoKey) {
        if (key in users) mediaRevisions[key] = (mediaRevisions[key] ?: 0) + 1
        photos.remove(key)
    }

    suspend fun expire() {
        while (true) {
            val now = SystemClock.elapsedRealtime()
            val entries = photos.snapshot()
            entries.filterValues { it.deadline <= now }.keys.forEach(photos::remove)
            val next =
                entries.values
                    .map { it.deadline - now }
                    .filter { it > 0 }
                    .minOrNull()
            if (next == null) {
                changes.receive()
            } else {
                withContext(Dispatchers.Default) { withTimeoutOrNull(next) { changes.receive() } }
            }
        }
    }
}

internal fun discoveryLeaseDeadline(
    requestedAt: Long,
    expiresInSeconds: Int,
): Long = requestedAt + expiresInSeconds * 1_000L

@Composable
internal fun discoveryLeaseExpired(deadline: Long): Boolean {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var expired by remember(deadline) { mutableStateOf(deadline <= SystemClock.elapsedRealtime()) }
    val resumes = remember(deadline, lifecycle) { Channel<Unit>(Channel.CONFLATED) }
    DisposableEffect(lifecycle, resumes) {
        val observer =
            LifecycleEventObserver { _, event ->
                if (event == Lifecycle.Event.ON_START || event == Lifecycle.Event.ON_RESUME) resumes.trySend(Unit)
            }
        lifecycle.addObserver(observer)
        onDispose {
            lifecycle.removeObserver(observer)
            resumes.cancel()
        }
    }
    LaunchedEffect(deadline, resumes) {
        while (true) {
            val remaining = deadline - SystemClock.elapsedRealtime()
            if (remaining <= 0) {
                expired = true
                break
            }
            withContext(Dispatchers.Default) { withTimeoutOrNull(remaining) { resumes.receive() } }
        }
    }
    return expired || deadline <= SystemClock.elapsedRealtime()
}

@Composable
internal fun discoveryPhotoState(
    sessions: EntrySessions,
    sessionId: String,
    memberId: String,
    mediaId: String,
    selectedSlot: Int?,
    retry: Int = 0,
    portraitPhotos: DiscoveryPortraitPhotos,
    renewWhileVisible: Boolean = false,
): DiscoveryPhotoState {
    if (portraitPhotos.sessionRejected) return DiscoveryPhotoState(loading = false)
    return key(sessions, sessionId, memberId, mediaId, selectedSlot, portraitPhotos) {
        val photoKey = DiscoveryPhotoKey(memberId, mediaId, selectedSlot)
        DisposableEffect(Unit) {
            portraitPhotos.begin(photoKey)
            onDispose { portraitPhotos.finish(photoKey) }
        }
        key(retry) {
            val revision = remember { portraitPhotos.revision(photoKey) }
            if (revision == portraitPhotos.revision(photoKey)) {
                leasedDiscoveryPhotoState(sessions, sessionId, photoKey, portraitPhotos, revision, renewWhileVisible)
            } else {
                DiscoveryPhotoState(loading = false)
            }
        }
    }
}

@Composable
private fun leasedDiscoveryPhotoState(
    sessions: EntrySessions,
    sessionId: String,
    photoKey: DiscoveryPhotoKey,
    portraitPhotos: DiscoveryPortraitPhotos,
    revision: DiscoveryPhotoRevision,
    renewWhileVisible: Boolean,
): DiscoveryPhotoState {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var photo by remember { mutableStateOf(portraitPhotos[photoKey]) }
    var deadline by remember { mutableStateOf(photo?.deadline) }
    var loading by remember { mutableStateOf(photo == null) }
    var attemptedDeadline by remember { mutableStateOf<Long?>(null) }
    var networkRecovery by remember { mutableIntStateOf(0) }
    var attemptedFirstDeliveryRecovery by remember { mutableIntStateOf(0) }
    var needsNetworkRecovery by remember { mutableStateOf(false) }
    var recoveryPending by remember { mutableStateOf(false) }

    suspend fun deliver() {
        loading = true
        try {
            val shared = portraitPhotos[photoKey]?.takeIf { it.deadline > (deadline ?: 0L) }
            val delivered = shared ?: fetchDiscoveryPhoto(sessions, sessionId, photoKey, portraitPhotos, revision)
            needsNetworkRecovery = false
            if (delivered != null && revision == portraitPhotos.revision(photoKey)) {
                photo = delivered
                deadline = delivered.deadline
            }
        } catch (failure: AuthException) {
            markStartupTrace("IB Discovery portrait failure ${failure.reason.name}")
            needsNetworkRecovery = failure.reason.recoverableSessionCheck
        } finally {
            loading = false
        }
    }

    LaunchedEffect(Unit) {
        if (photo == null) deliver()
    }

    val expiresAt = deadline
    LaunchedEffect(expiresAt, renewWhileVisible, lifecycle, networkRecovery) {
        if (!renewWhileVisible || (expiresAt == null && networkRecovery == 0)) return@LaunchedEffect
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            if (expiresAt == null) {
                if (networkRecovery != attemptedFirstDeliveryRecovery && needsNetworkRecovery && !loading) {
                    attemptedFirstDeliveryRecovery = networkRecovery
                    deliver()
                }
                return@repeatOnLifecycle
            }
            // Start a new authorized delivery shortly before the current lease ends.
            // At expiry the renderer still hides the old bitmap if delivery has not finished.
            val remaining = (expiresAt - SystemClock.elapsedRealtime()).coerceAtLeast(0L)
            delay(remaining - minOf(5_000L, remaining / 4))
            if (attemptedDeadline != expiresAt && !loading) {
                deliver()
                attemptedDeadline = expiresAt
            }
        }
    }

    fun needsRecovery(): Boolean = needsNetworkRecovery || deadline?.let { it <= SystemClock.elapsedRealtime() } == true

    // The network can return while Android's system controls cover the app or
    // while the previous request is unwinding. Keep one wakeup until idle.
    ObserveSessionConnection(enabled = renewWhileVisible) {
        if (needsRecovery()) recoveryPending = true
    }
    LaunchedEffect(recoveryPending, loading, renewWhileVisible) {
        if (!recoveryPending || loading || !renewWhileVisible) return@LaunchedEffect
        recoveryPending = false
        if (needsRecovery()) {
            attemptedDeadline = null
            networkRecovery++
        }
    }

    val current = photo
    val expired = current != null && discoveryLeaseExpired(current.deadline)
    LaunchedEffect(current, expired) { if (expired && photo === current) photo = null }
    val bitmap = current?.bitmap?.takeUnless { expired }
    return DiscoveryPhotoState(bitmap, loading && bitmap == null)
}

private suspend fun fetchDiscoveryPhoto(
    sessions: EntrySessions,
    sessionId: String,
    photoKey: DiscoveryPhotoKey,
    portraitPhotos: DiscoveryPortraitPhotos,
    revision: DiscoveryPhotoRevision,
): LeasedDiscoveryPhoto? {
    portraitPhotos.begin(photoKey)
    try {
        val leased = downloadLeasedDiscoveryPhoto(sessions, sessionId, photoKey, portraitPhotos.takeStartupGrant(photoKey)) ?: return null
        return leased.takeIf { portraitPhotos.store(photoKey, it, revision) }
    } catch (failure: AuthException) {
        if (failure.reason == AuthFailure.SessionEnded || failure.reason == AuthFailure.Denied) {
            portraitPhotos.rejectSession()
            return null
        }
        if (failure.reason != AuthFailure.DiscoveryMediaUnavailable) throw failure
        if (revision != portraitPhotos.revision(photoKey)) return null
        try {
            val visibility = revalidateDiscoveryPhotoVisibility(sessions, sessionId, photoKey)
            if (revision != portraitPhotos.revision(photoKey)) return null
            when (visibility) {
                DiscoveryPhotoVisibility.ProfileUnavailable -> portraitPhotos.invalidateProfile(photoKey.memberId, photoKey.slot)
                is DiscoveryPhotoVisibility.ProfileAvailable -> portraitPhotos.retainProfileMedia(photoKey.memberId, visibility.mediaIds)
                null -> Unit
            }
        } catch (recheck: AuthException) {
            if (recheck.reason == AuthFailure.SessionEnded || recheck.reason == AuthFailure.Denied) portraitPhotos.rejectSession()
        }
        return null
    } finally {
        portraitPhotos.finish(photoKey)
    }
}

private suspend fun downloadLeasedDiscoveryPhoto(
    sessions: EntrySessions,
    sessionId: String,
    key: DiscoveryPhotoKey,
    startupGrant: Pair<StartupPortraitGrant, Long>?,
): LeasedDiscoveryPhoto? =
    withContext(Dispatchers.IO) {
        var prepared = startupGrant

        suspend fun download(): Pair<DiscoveryPhotoDownload, Long>? {
            val seed = prepared
            prepared = null
            if (seed != null && seed.second > SystemClock.elapsedRealtime()) {
                return sessions.redeemStartupPortrait(sessionId, seed.first)?.let { it to seed.second }
            }
            val requestedAt = SystemClock.elapsedRealtime()
            return sessions.discoveryPhoto(sessionId, key.memberId, key.mediaId, key.slot)?.let {
                it to discoveryLeaseDeadline(requestedAt, it.expiresInSeconds)
            }
        }

        val (download, deadline) =
            try {
                download()
            } catch (failure: AuthException) {
                if (!failure.reason.recoverableSessionCheck) throw failure
                download()
            } ?: return@withContext null
        if (deadline <= SystemClock.elapsedRealtime()) return@withContext null
        val options = BitmapFactory.Options().apply { inSampleSize = 2 }
        traceStartup("IB Discovery portrait decode") {
            BitmapFactory.decodeByteArray(download.bytes, 0, download.bytes.size, options)
        }?.let {
            LeasedDiscoveryPhoto(it, deadline)
        }
    }

private suspend fun revalidateDiscoveryPhotoVisibility(
    sessions: EntrySessions,
    sessionId: String,
    key: DiscoveryPhotoKey,
): DiscoveryPhotoVisibility? {
    // Build 17 masks expired leases, quota failures and authorization loss
    // with the same media 404. The live unfiltered detail confirms visibility.
    val items =
        withContext(Dispatchers.IO) {
            sessions
                .discoveryQuery(
                    sessionId,
                    DiscoveryQuery(emptyMap(), pageSize = 1, selectedSlot = key.slot, detailId = key.memberId),
                ).items
        }
    if (items.isEmpty()) return DiscoveryPhotoVisibility.ProfileUnavailable
    val profile = items.singleOrNull()?.takeIf { it.id == key.memberId } ?: return null
    return DiscoveryPhotoVisibility.ProfileAvailable(profile.media.mapTo(mutableSetOf()) { it.id })
}

@Composable
internal fun DiscoverySwipeProfile(
    person: DiscoveryProfile,
    sessions: EntrySessions,
    sessionId: String,
    selectedSlot: Int?,
    portraitPhotos: DiscoveryPortraitPhotos,
    next: DiscoveryProfile?,
    canAdvance: Boolean,
    reactionsEnabled: Boolean,
    onReaction: suspend () -> Unit,
    onLike: () -> Unit,
    sectionSpacing: Dp,
    details: @Composable () -> Unit,
) {
    val visibleLifecycle by LocalLifecycleOwner.current.lifecycle.currentStateFlow
        .collectAsState()
    val photos = person.media.filter { it.kind == "photo" }
    var photoOpen by remember(person.id, photos, sessionId, selectedSlot) { mutableStateOf(false) }
    var primaryPhotoReady by remember(person.id, photos.firstOrNull()?.id, sessionId, selectedSlot, portraitPhotos) {
        mutableStateOf(false)
    }
    var preview by remember(person.id) { mutableStateOf<DiscoveryReaction?>(null) }
    var committed by remember(person.id) { mutableStateOf<DiscoveryReaction?>(null) }
    var settling by remember(person.id) { mutableStateOf(false) }
    var offset by remember(person.id) { mutableStateOf(Offset.Zero) }
    var progress by remember(person.id) { mutableStateOf(0f) }
    var feedbackCenterY by remember(person.id) { mutableStateOf<Float?>(null) }
    var horizontalCenterY by remember(person.id) { mutableStateOf<Float?>(null) }
    var profileCoordinates by remember { mutableStateOf<LayoutCoordinates?>(null) }
    var portraitCoordinates by remember { mutableStateOf<LayoutCoordinates?>(null) }
    val badgeRadius = with(LocalDensity.current) { (DiscoveryStyle.portraitReactionIconSize / 2 + DesignTokens.gap).toPx() }
    val advance by rememberUpdatedState(onReaction)
    val celebrateLike by rememberUpdatedState(onLike)
    val enabled = reactionsEnabled && !settling && !photoOpen
    val settledProgress by animateFloatAsState(
        targetValue = if (committed != null) 1f else progress,
        animationSpec = if (committed != null) DiscoveryStyle.portraitReactionSettle else snap(),
        label = "Discover reaction progress",
    )
    LaunchedEffect(person.id, settling) {
        if (settling) {
            val visible = profileCoordinates.visibleProfileBounds()
            val horizontalExit = (visible?.width ?: 0f) + (visible?.height ?: 0f) / 4f
            val target =
                if (canAdvance) {
                    when (committed) {
                        DiscoveryReaction.NotLike -> Offset(-horizontalExit, offset.y)
                        DiscoveryReaction.Like -> Offset(horizontalExit, offset.y)
                        DiscoveryReaction.SuperLike -> Offset(offset.x, visible?.bottom ?: offset.y)
                        null -> Offset.Zero
                    }
                } else {
                    Offset.Zero
                }
            val startDistance = offset.getDistance().coerceAtLeast(1f)
            val startProgress = progress
            Animatable(offset, Offset.VectorConverter).animateTo(target, tween(DesignTokens.MOTION_MILLIS)) {
                offset = value
                if (committed == null) progress = startProgress * (value.getDistance() / startDistance).coerceIn(0f, 1f)
            }
            if (committed == DiscoveryReaction.Like) celebrateLike()
            if (committed != null && canAdvance) advance()
            offset = Offset.Zero
            progress = 0f
            preview = null
            committed = null
            settling = false
        }
    }
    val actions =
        if (enabled) {
            DiscoveryReaction.entries.map { reaction ->
                CustomAccessibilityAction(stringResource(reaction.label)) {
                    if (settling) {
                        false
                    } else {
                        feedbackCenterY = null
                        horizontalCenterY = profileCoordinates.visibleFeedbackBounds(portraitCoordinates)?.center?.y
                        committed = reaction
                        settling = true
                        true
                    }
                }
            }
        } else {
            emptyList()
        }
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val height = (maxWidth / DiscoveryStyle.portraitAspectRatio).coerceAtMost(DiscoveryStyle.portraitMaxHeight)
        val halfWidth = maxWidth / 2
        val halfHeight = height / 2
        val portraitCenterY = with(LocalDensity.current) { halfHeight.toPx() }
        Box(
            Modifier
                .fillMaxWidth()
                .testTag("discovery-swipe-profile")
                .onGloballyPositioned { profileCoordinates = it }
                .semantics { customActions = actions }
                .discoveryReactionGestures(
                    person.id,
                    enabled,
                    height,
                    visibleHeight = { profileCoordinates.visibleProfileBounds()?.height },
                    onDrag = { reaction, position, fraction, detailAnchorY ->
                        if (reaction != null && preview == null) {
                            val visible = profileCoordinates.visibleFeedbackBounds(portraitCoordinates.takeIf { detailAnchorY == null })
                            val anchorY = detailAnchorY ?: visible?.center?.y ?: portraitCenterY
                            horizontalCenterY = visible?.center?.y
                            feedbackCenterY =
                                if (visible != null) {
                                    val min = visible.top + badgeRadius
                                    val max = visible.bottom - badgeRadius
                                    if (min <= max) anchorY.coerceIn(min, max) else visible.center.y
                                } else {
                                    anchorY
                                }
                        }
                        preview = reaction
                        offset = position
                        progress = fraction
                    },
                    onRelease = { reaction ->
                        if (!settling) {
                            committed = reaction
                            settling = true
                        }
                    },
                ),
        ) {
            val showNext = preview != null || settling
            if (next != null && visibleLifecycle.isAtLeast(Lifecycle.State.RESUMED) && (primaryPhotoReady || showNext)) {
                val visible = if (showNext) profileCoordinates.visibleProfileBounds() else null
                val previewHeight = with(LocalDensity.current) { visible?.height?.toDp()?.coerceAtMost(height) ?: height }
                Box(
                    Modifier
                        .matchParentSize()
                        .clipToBounds()
                        .graphicsLayer { alpha = if (showNext) 1f else 0f }
                        .then(if (showNext) Modifier.testTag("discovery-next-preview") else Modifier)
                        .clearAndSetSemantics {},
                ) {
                    DiscoveryPortraitCover(
                        next,
                        sessions,
                        sessionId,
                        selectedSlot,
                        portraitPhotos,
                        Modifier
                            .fillMaxWidth()
                            .height(previewHeight)
                            .graphicsLayer { translationY = visible?.top ?: 0f },
                    )
                }
            }
            Column(
                Modifier
                    .fillMaxWidth()
                    .graphicsLayer {
                        translationX = offset.x
                        translationY = offset.y
                        val pivotY = (feedbackCenterY ?: halfHeight.toPx()) / size.height.coerceAtLeast(1f)
                        transformOrigin = TransformOrigin(0.5f, pivotY.coerceIn(0f, 1f))
                        val tiltFraction = (offset.x / halfWidth.toPx().coerceAtLeast(1f)).coerceIn(-1f, 1f)
                        rotationZ = tiltFraction * DiscoveryStyle.PORTRAIT_MAX_TILT_DEGREES
                        if ((committed ?: preview) == DiscoveryReaction.SuperLike) {
                            val pitchFraction = (offset.y / halfHeight.toPx().coerceAtLeast(1f)).coerceIn(0f, 1f)
                            cameraDistance = height.toPx() * 2f
                            rotationX = -pitchFraction * DiscoveryStyle.PORTRAIT_MAX_TILT_DEGREES
                        }
                    }.background(MaterialTheme.colorScheme.surface),
                verticalArrangement = Arrangement.spacedBy(sectionSpacing),
            ) {
                DiscoveryPortraitCover(
                    person,
                    sessions,
                    sessionId,
                    selectedSlot,
                    portraitPhotos,
                    Modifier
                        .fillMaxWidth()
                        .height(height)
                        .testTag("discovery-portrait")
                        .onGloballyPositioned { portraitCoordinates = it },
                    renewWhileVisible = !photoOpen,
                    onInitialPhotoReady = { primaryPhotoReady = true },
                ) {
                    if (!settling) photoOpen = true
                }
                details()
            }
            val shownProgress = if (committed != null) settledProgress else progress
            (committed ?: preview)?.let { reaction ->
                if (shownProgress > 0f) {
                    Box(Modifier.matchParentSize().clipToBounds(), contentAlignment = Alignment.TopCenter) {
                        DiscoveryReactionFeedback(
                            reaction,
                            Modifier.graphicsLayer {
                                val remaining = halfWidth.toPx() * (1f - shownProgress)
                                translationX =
                                    when (reaction) {
                                        DiscoveryReaction.Like -> -remaining
                                        DiscoveryReaction.NotLike -> remaining
                                        DiscoveryReaction.SuperLike -> 0f
                                    }
                                val centerY =
                                    if (reaction == DiscoveryReaction.SuperLike) {
                                        (feedbackCenterY ?: halfHeight.toPx()) - halfHeight.toPx() * (1f - shownProgress)
                                    } else {
                                        horizontalCenterY ?: halfHeight.toPx()
                                    }
                                translationY = centerY - badgeRadius
                                alpha = shownProgress
                            },
                        )
                    }
                }
            }
        }
    }
    if (photoOpen) {
        DiscoveryPhotoViewer(photos, 0, sessions, sessionId, person.id, selectedSlot, portraitPhotos) { photoOpen = false }
    }
}

private fun LayoutCoordinates?.visibleFeedbackBounds(portrait: LayoutCoordinates?): Rect? {
    val profile = this?.takeIf { it.isAttached } ?: return null
    val windowBounds =
        portrait?.takeIf { it.isAttached }?.boundsInWindow()?.takeUnless { it.isEmpty }
            ?: return profile.visibleProfileBounds()
    return Rect(profile.windowToLocal(windowBounds.topLeft), profile.windowToLocal(windowBounds.bottomRight))
}

private fun LayoutCoordinates?.visibleProfileBounds(): Rect? {
    val coordinates = this?.takeIf { it.isAttached } ?: return null
    val visible = coordinates.boundsInWindow()
    return Rect(coordinates.windowToLocal(visible.topLeft), coordinates.windowToLocal(visible.bottomRight))
}

@Composable
private fun DiscoveryPortraitCover(
    person: DiscoveryProfile,
    sessions: EntrySessions,
    sessionId: String,
    selectedSlot: Int?,
    portraitPhotos: DiscoveryPortraitPhotos,
    modifier: Modifier,
    renewWhileVisible: Boolean = false,
    onInitialPhotoReady: (() -> Unit)? = null,
    onPhotoClick: (() -> Unit)? = null,
) {
    val photo = person.media.firstOrNull { it.kind == "photo" }
    var initialPhotoSettled by remember(person.id, photo?.id, sessionId, selectedSlot) {
        mutableStateOf(onInitialPhotoReady == null || photo == null)
    }
    Surface(
        modifier,
        shape = DesignTokens.shapes.large,
        color = DiscoveryStyle.portraitInk,
        border = BorderStroke(DesignTokens.borderWidth, DiscoveryStyle.portraitBorder),
        contentColor = DiscoveryStyle.onPortrait,
    ) {
        Box(Modifier.fillMaxSize()) {
            DiscoveryPortraitPhoto(
                sessions,
                sessionId,
                person.id,
                photo,
                selectedSlot,
                portraitPhotos,
                onPhotoClick = onPhotoClick,
                allowRetry = onPhotoClick != null,
                startupPlaceholder = !initialPhotoSettled,
                onInitialPhotoSettled =
                    onInitialPhotoReady?.let { ready ->
                        { visible ->
                            initialPhotoSettled = true
                            if (visible) ready()
                        }
                    },
                renewWhileVisible = renewWhileVisible,
            )
            if (initialPhotoSettled) DiscoveryPortraitSummary(person, Modifier.align(Alignment.BottomStart))
        }
    }
}

@Composable
internal fun DiscoveryPhotoViewer(
    photos: List<DiscoveryMedia>,
    initialPage: Int,
    sessions: EntrySessions,
    sessionId: String,
    memberId: String,
    selectedSlot: Int?,
    portraitPhotos: DiscoveryPortraitPhotos,
    onClose: () -> Unit,
) {
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        SideEffect {
            window?.apply {
                addFlags(FLAG_DIM_BEHIND)
                setDimAmount(DiscoveryStyle.photoViewerDimAmount)
            }
        }
        val pager = rememberPagerState(initialPage = initialPage) { photos.size }
        val position = stringResource(R.string.profile_media_slide_position, pager.currentPage + 1, photos.size)
        HorizontalPager(
            state = pager,
            beyondViewportPageCount = 1,
            modifier =
                Modifier
                    .widthIn(max = DesignTokens.readableWidth)
                    .fillMaxWidth(DiscoveryStyle.photoViewerWidthFraction)
                    .fillMaxHeight(DiscoveryStyle.photoViewerHeightFraction)
                    .testTag("discovery-photo-viewer")
                    .semantics { stateDescription = position },
            key = { photos[it].id },
        ) { index ->
            DiscoveryPortraitPhoto(
                sessions,
                sessionId,
                memberId,
                photos[index],
                selectedSlot,
                portraitPhotos,
                expanded = true,
                onPhotoClick = onClose,
                renewWhileVisible = index == pager.currentPage,
            )
        }
    }
}

@Composable
private fun DiscoveryPortraitPhoto(
    sessions: EntrySessions,
    sessionId: String,
    memberId: String,
    photo: DiscoveryMedia?,
    selectedSlot: Int?,
    portraitPhotos: DiscoveryPortraitPhotos,
    expanded: Boolean = false,
    onPhotoClick: (() -> Unit)? = null,
    allowRetry: Boolean = true,
    renewWhileVisible: Boolean = false,
    startupPlaceholder: Boolean = false,
    onInitialPhotoSettled: ((Boolean) -> Unit)? = null,
) {
    var retry by remember(memberId, photo?.id) { mutableIntStateOf(0) }
    val state =
        if (photo == null) {
            DiscoveryPhotoState(loading = false)
        } else {
            discoveryPhotoState(sessions, sessionId, memberId, photo.id, selectedSlot, retry, portraitPhotos, renewWhileVisible)
        }
    if (!state.loading && onInitialPhotoSettled != null) {
        SideEffect { onInitialPhotoSettled(state.bitmap != null) }
    }
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        state.bitmap?.let { bitmap ->
            val firstDraw =
                if (onInitialPhotoSettled != null) {
                    val drawn = remember { booleanArrayOf(false) }
                    Modifier.drawWithContent {
                        drawContent()
                        if (!drawn[0]) {
                            drawn[0] = true
                            markStartupTrace("IB Discovery portrait first draw")
                        }
                    }
                } else {
                    Modifier
                }
            val actionLabel = stringResource(if (expanded) R.string.entry_back else R.string.discovery_open_photo)
            val interaction = if (onPhotoClick != null) Modifier.clickable(onClickLabel = actionLabel, onClick = onPhotoClick) else Modifier
            Image(
                bitmap.asImageBitmap(),
                contentDescription = stringResource(R.string.profile_media_photo),
                modifier =
                    Modifier
                        .fillMaxSize()
                        .then(firstDraw)
                        .then(interaction)
                        .then(
                            if (onPhotoClick != null) {
                                Modifier.testTag(if (expanded) "discovery-expanded-photo" else "discovery-portrait-photo")
                            } else {
                                Modifier
                            },
                        ),
                contentScale = if (expanded) ContentScale.Fit else ContentScale.Crop,
            )
            if (!expanded) Box(Modifier.fillMaxSize().background(Brush.verticalGradient(DiscoveryStyle.portraitScrim)))
        }
        if (state.loading && startupPlaceholder) {
            Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surfaceVariant), contentAlignment = Alignment.Center) {
                StartupHeartPulse()
            }
        } else if (state.loading) {
            EntryBusyIndicator()
        } else if (state.bitmap == null) {
            val feedback =
                if (expanded) {
                    Modifier
                        .background(DiscoveryStyle.portraitControl, DesignTokens.shapes.medium)
                        .padding(DesignTokens.gap)
                } else {
                    Modifier.padding(horizontal = DesignTokens.gap)
                }
            Column(
                feedback,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                val message = if (photo == null) R.string.discovery_photo_unavailable else R.string.discovery_photo_load_failed
                Text(stringResource(message), color = DiscoveryStyle.onPortrait, textAlign = TextAlign.Center)
                if (photo != null && allowRetry) {
                    TextButton(
                        onClick = { retry++ },
                        modifier = Modifier.testTag("discovery-reload-photo"),
                        colors = ButtonDefaults.textButtonColors(contentColor = DiscoveryStyle.onPortrait),
                    ) { Text(stringResource(R.string.discovery_reload_photo)) }
                }
            }
        }
    }
}

@Composable
private fun DiscoveryReactionFeedback(
    reaction: DiscoveryReaction,
    modifier: Modifier,
) {
    val (icon, tint) =
        when (reaction) {
            DiscoveryReaction.NotLike -> R.drawable.discovery_action_not_like to DiscoveryStyle.notLikeReactionColor
            DiscoveryReaction.Like -> R.drawable.discovery_reaction_check to DiscoveryStyle.likeReactionColor
            DiscoveryReaction.SuperLike -> R.drawable.discovery_action_super_like to DiscoveryStyle.superLikeReactionColor
        }
    Icon(
        painterResource(icon),
        contentDescription = stringResource(reaction.label),
        modifier =
            modifier
                .background(DiscoveryStyle.portraitControl, CircleShape)
                .padding(DesignTokens.gap)
                .size(DiscoveryStyle.portraitReactionIconSize),
        tint = tint,
    )
}

@Composable
private fun DiscoveryPortraitSummary(
    person: DiscoveryProfile,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier.fillMaxWidth().padding(DesignTokens.gap),
        verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        if (person.photoVerified && person.identityVerified) {
            Icon(
                painterResource(R.drawable.discovery_verification_scalloped),
                contentDescription = stringResource(R.string.discovery_photo_and_identity_verified),
                modifier = Modifier.size(DiscoveryStyle.verificationBadgeSize),
                tint = DiscoveryStyle.onPortrait,
            )
        } else {
            Row(
                Modifier.background(DiscoveryStyle.portraitControl, CircleShape).padding(
                    horizontal = DesignTokens.compact,
                    vertical = DiscoveryStyle.badgeVerticalInset,
                ),
                horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                val icon =
                    if (person.photoVerified) {
                        R.drawable.discovery_verification_scalloped
                    } else {
                        R.drawable.discovery_verification_scalloped_unverified
                    }
                Icon(
                    painterResource(icon),
                    contentDescription = null,
                    modifier =
                        Modifier
                            .size(DiscoveryStyle.verificationLabelIconSize)
                            .testTag(if (person.photoVerified) "discovery-photo-verified-icon" else "discovery-photo-unverified-icon"),
                    tint = DiscoveryStyle.onPortrait,
                )
                val label = if (person.photoVerified) R.string.discovery_photo_verified else R.string.discovery_photo_unverified
                Text(stringResource(label), style = MaterialTheme.typography.labelMedium)
            }
        }
        person.activityLabel?.let { label ->
            DiscoveryActivityBadge(label, onPortrait = true)
        }
        Text(
            stringResource(R.string.discovery_profile_name_age, person.firstName, person.age),
            style = MaterialTheme.typography.headlineLarge,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
    }
}
