package com.ibeseech.app.feature.entry

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import android.view.WindowManager.LayoutParams.FLAG_DIM_BEHIND
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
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
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

internal data class DiscoveryPhotoState(
    val bitmap: Bitmap? = null,
    val loading: Boolean = true,
)

internal data class DiscoveryPhotoKey(
    val memberId: String,
    val mediaId: String,
    val slot: Int?,
)

internal class DiscoveryPortraitPhotos {
    private val photos =
        object : LruCache<DiscoveryPhotoKey, Bitmap>(12 * 1024 * 1024) {
            override fun sizeOf(
                key: DiscoveryPhotoKey,
                value: Bitmap,
            ): Int = value.allocationByteCount
        }

    operator fun get(key: DiscoveryPhotoKey): Bitmap? = photos.get(key)

    operator fun set(
        key: DiscoveryPhotoKey,
        bitmap: Bitmap,
    ) {
        photos.put(key, bitmap)
    }

    fun clear() = photos.evictAll()
}

@Composable
internal fun discoveryPhotoState(
    sessions: EntrySessions,
    sessionId: String,
    memberId: String,
    mediaId: String,
    selectedSlot: Int?,
    retry: Int = 0,
    portraitPhotos: DiscoveryPortraitPhotos? = null,
): DiscoveryPhotoState =
    key(sessionId, memberId, mediaId, selectedSlot, retry) {
        val photoKey = DiscoveryPhotoKey(memberId, mediaId, selectedSlot)
        val cached = remember { portraitPhotos?.get(photoKey) }
        val state by produceState(DiscoveryPhotoState(cached, loading = cached == null)) {
            if (cached != null) return@produceState
            val bitmap =
                try {
                    withContext(Dispatchers.IO) {
                        sessions.discoveryPhoto(sessionId, memberId, mediaId, selectedSlot)?.let { bytes ->
                            val options = BitmapFactory.Options().apply { inSampleSize = 2 }
                            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
                        }
                    }
                } catch (_: AuthException) {
                    null
                }
            if (bitmap != null) portraitPhotos?.set(photoKey, bitmap)
            value = DiscoveryPhotoState(bitmap, loading = false)
        }
        state
    }

@Composable
internal fun DiscoverySwipeProfile(
    person: DiscoveryProfile,
    sessions: EntrySessions,
    sessionId: String,
    selectedSlot: Int?,
    portraitPhotos: DiscoveryPortraitPhotos,
    reactionsEnabled: Boolean,
    onReaction: () -> Unit,
    sectionSpacing: Dp,
    details: @Composable () -> Unit,
) {
    val photos = person.media.filter { it.kind == "photo" }
    var photoOpen by remember(person.id, photos, sessionId, selectedSlot) { mutableStateOf(false) }
    var preview by remember(person.id) { mutableStateOf<DiscoveryReaction?>(null) }
    var committed by remember(person.id) { mutableStateOf<DiscoveryReaction?>(null) }
    var offset by remember(person.id) { mutableStateOf(Offset.Zero) }
    var progress by remember(person.id) { mutableStateOf(0f) }
    var feedbackCenterY by remember(person.id) { mutableStateOf<Float?>(null) }
    var profileCoordinates by remember { mutableStateOf<LayoutCoordinates?>(null) }
    val badgeRadius = with(LocalDensity.current) { (DiscoveryStyle.portraitReactionIconSize / 2 + DesignTokens.gap).toPx() }
    val advance by rememberUpdatedState(onReaction)
    val enabled = reactionsEnabled && committed == null && !photoOpen
    val settledProgress by animateFloatAsState(
        targetValue = if (committed != null) 1f else progress,
        animationSpec = if (committed != null) DiscoveryStyle.portraitReactionSettle else snap(),
        label = "Discover reaction progress",
    )
    LaunchedEffect(person.id, committed) {
        if (committed != null) {
            delay(DiscoveryStyle.portraitReactionFeedbackMillis)
            committed = null
            advance()
        }
    }
    val actions =
        if (enabled) {
            DiscoveryReaction.entries.map { reaction ->
                CustomAccessibilityAction(stringResource(reaction.label)) {
                    if (committed != null) {
                        false
                    } else {
                        feedbackCenterY = null
                        committed = reaction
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
                    onDrag = { reaction, position, fraction, anchorY ->
                        if (reaction != null && preview == null) {
                            val coordinates = profileCoordinates?.takeIf { it.isAttached }
                            feedbackCenterY =
                                if (coordinates != null) {
                                    val visibleBounds = coordinates.boundsInWindow()
                                    val center = coordinates.localToWindow(Offset(0f, anchorY))
                                    val min = visibleBounds.top + badgeRadius
                                    val max = visibleBounds.bottom - badgeRadius
                                    val visibleY = if (min <= max) center.y.coerceIn(min, max) else visibleBounds.center.y
                                    coordinates.windowToLocal(Offset(center.x, visibleY)).y
                                } else {
                                    anchorY
                                }
                        }
                        preview = reaction
                        offset = position
                        progress = fraction
                    },
                    onRelease = { committed = it },
                ),
        ) {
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
                        if (preview == DiscoveryReaction.SuperLike) {
                            val pitchFraction = (offset.y / halfHeight.toPx().coerceAtLeast(1f)).coerceIn(0f, 1f)
                            cameraDistance = height.toPx() * 2f
                            rotationX = -pitchFraction * DiscoveryStyle.PORTRAIT_MAX_TILT_DEGREES
                        }
                    },
                verticalArrangement = Arrangement.spacedBy(sectionSpacing),
            ) {
                Surface(
                    Modifier.fillMaxWidth().height(height).testTag("discovery-portrait"),
                    shape = DesignTokens.shapes.large,
                    color = DiscoveryStyle.portraitInk,
                    contentColor = DiscoveryStyle.onPortrait,
                ) {
                    Box(Modifier.fillMaxSize()) {
                        DiscoveryPortraitPhoto(sessions, sessionId, person.id, photos.firstOrNull(), selectedSlot, portraitPhotos) {
                            if (committed == null) photoOpen = true
                        }
                        DiscoveryPortraitSummary(person, Modifier.align(Alignment.BottomStart))
                    }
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
                                translationY = (feedbackCenterY ?: halfHeight.toPx()) - badgeRadius
                                if (reaction == DiscoveryReaction.SuperLike) {
                                    translationY -= halfHeight.toPx() * (1f - shownProgress)
                                }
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
) {
    var retry by remember(memberId, photo?.id) { mutableIntStateOf(0) }
    val state =
        if (photo == null) {
            DiscoveryPhotoState(loading = false)
        } else {
            discoveryPhotoState(sessions, sessionId, memberId, photo.id, selectedSlot, retry, portraitPhotos)
        }
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        state.bitmap?.let { bitmap ->
            val actionLabel = stringResource(if (expanded) R.string.entry_back else R.string.discovery_open_photo)
            val interaction = if (onPhotoClick != null) Modifier.clickable(onClickLabel = actionLabel, onClick = onPhotoClick) else Modifier
            Image(
                bitmap.asImageBitmap(),
                contentDescription = stringResource(R.string.profile_media_photo),
                modifier =
                    Modifier
                        .fillMaxSize()
                        .then(interaction)
                        .testTag(if (expanded) "discovery-expanded-photo" else "discovery-portrait-photo"),
                contentScale = if (expanded) ContentScale.Fit else ContentScale.Crop,
            )
            if (!expanded) Box(Modifier.fillMaxSize().background(Brush.verticalGradient(DiscoveryStyle.portraitScrim)))
        }
        if (state.loading) {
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
                Text(stringResource(R.string.discovery_photo_unavailable), color = DiscoveryStyle.onPortrait)
                if (photo != null) {
                    TextButton(
                        onClick = { retry++ },
                        colors = ButtonDefaults.textButtonColors(contentColor = DiscoveryStyle.onPortrait),
                    ) { Text(stringResource(R.string.auth_retry)) }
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
        Text(
            "${person.firstName}, ${person.age}",
            style = MaterialTheme.typography.headlineLarge,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
    }
}
