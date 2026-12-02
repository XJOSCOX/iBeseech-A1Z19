package com.ibeseech.app.feature.entry

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import android.view.WindowManager.LayoutParams.FLAG_DIM_BEHIND
import androidx.compose.animation.core.Animatable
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
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.Dispatchers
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
internal fun DiscoveryPortrait(
    person: DiscoveryProfile,
    sessions: EntrySessions,
    sessionId: String,
    selectedSlot: Int?,
    portraitPhotos: DiscoveryPortraitPhotos,
    modifier: Modifier = Modifier,
) {
    val photos = person.media.filter { it.kind == "photo" }
    var enlargedPhoto by remember(person.id, photos, sessionId, selectedSlot) { mutableStateOf<Int?>(null) }
    Surface(
        modifier.fillMaxWidth().testTag("discovery-portrait"),
        shape = DesignTokens.shapes.large,
        color = DiscoveryStyle.portraitInk,
        contentColor = DiscoveryStyle.onPortrait,
    ) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val height = (maxWidth / DiscoveryStyle.portraitAspectRatio).coerceAtMost(DiscoveryStyle.portraitMaxHeight)
            Box(Modifier.fillMaxWidth().height(height)) {
                if (photos.size > 1) {
                    key(person.id, sessionId, selectedSlot, photos) {
                        val pager = rememberPagerState { photos.size }
                        HorizontalPager(
                            state = pager,
                            modifier = Modifier.fillMaxSize().testTag("discovery-photo-gallery"),
                            // Preload neighboring photos while the current member's gallery is open.
                            beyondViewportPageCount = 1,
                            key = { index -> photos[index].id },
                        ) { index ->
                            DiscoveryPortraitPhoto(sessions, sessionId, person.id, photos[index], selectedSlot, portraitPhotos) {
                                enlargedPhoto = index
                            }
                        }
                        DiscoveryPhotoDots(
                            index = pager.currentPage,
                            count = photos.size,
                            modifier = Modifier.align(Alignment.TopCenter).padding(DesignTokens.compact),
                        )
                    }
                } else {
                    DiscoveryPortraitPhoto(sessions, sessionId, person.id, photos.firstOrNull(), selectedSlot, portraitPhotos) {
                        enlargedPhoto = 0
                    }
                }
                DiscoveryPortraitSummary(person, Modifier.align(Alignment.BottomStart))
            }
        }
    }
    enlargedPhoto?.let { index ->
        DiscoveryPhotoViewer(photos, index, sessions, sessionId, person.id, selectedSlot, portraitPhotos) { enlargedPhoto = null }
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
private fun DiscoveryPhotoDots(
    index: Int,
    count: Int,
    modifier: Modifier = Modifier,
) {
    val position = stringResource(R.string.profile_media_slide_position, index + 1, count)
    Surface(
        modifier.clearAndSetSemantics { contentDescription = position },
        shape = CircleShape,
        color = DiscoveryStyle.portraitControl,
    ) {
        Row(
            Modifier.padding(horizontal = DesignTokens.compact, vertical = DiscoveryStyle.photoDotGap),
            horizontalArrangement = Arrangement.spacedBy(DiscoveryStyle.photoDotGap),
        ) {
            repeat(count) { dot ->
                val active = index == dot
                Box(
                    Modifier
                        .size(
                            width = if (active) DiscoveryStyle.activePhotoDotWidth else DiscoveryStyle.photoDotSize,
                            height = DiscoveryStyle.photoDotSize,
                        ).clip(CircleShape)
                        .background(if (active) DiscoveryStyle.onPortrait else DiscoveryStyle.inactivePhotoDot),
                )
            }
        }
    }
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
        key(person.id) {
            BoxWithConstraints(Modifier.fillMaxWidth()) {
                val gap = ((maxWidth - DesignTokens.touchTarget * 3) / 2).coerceIn(0.dp, DiscoveryStyle.portraitActionGap)
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(gap, Alignment.CenterHorizontally),
                ) {
                    DiscoveryPortraitAction(
                        R.drawable.discovery_action_not_like,
                        R.string.discovery_action_not_like,
                        DiscoveryStyle.notLikeIconColor,
                        clockwise = false,
                    )
                    DiscoveryPortraitAction(
                        R.drawable.discovery_action_super_like,
                        R.string.discovery_action_super_like,
                        DiscoveryStyle.superLikeIconColor,
                    )
                    DiscoveryPortraitAction(
                        R.drawable.member_nav_likes_active,
                        R.string.discovery_action_like,
                        DiscoveryStyle.likeIconColor,
                    )
                }
            }
        }
    }
}

@Composable
private fun DiscoveryPortraitAction(
    icon: Int,
    label: Int,
    tint: Color,
    clockwise: Boolean = true,
) {
    val jump = remember { Animatable(0f) }
    var taps by remember { mutableIntStateOf(0) }
    val placeholder = stringResource(R.string.nav_coming_soon)
    LaunchedEffect(taps) {
        if (taps != 0) {
            jump.animateTo(1f, DiscoveryStyle.portraitActionRise)
            jump.animateTo(0f, DiscoveryStyle.portraitActionBounce)
        }
    }
    Box(
        Modifier
            .size(DesignTokens.touchTarget)
            .clickable(interactionSource = null, indication = null, role = Role.Button) { taps++ }
            .semantics { stateDescription = placeholder },
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            painterResource(icon),
            contentDescription = stringResource(label),
            modifier =
                Modifier
                    .size(DiscoveryStyle.portraitActionIconSize)
                    .graphicsLayer {
                        val lift = jump.value
                        val scale = 1f + lift * DiscoveryStyle.PORTRAIT_ACTION_SCALE_BOOST
                        scaleX = scale
                        scaleY = scale
                        translationY = -lift * DiscoveryStyle.portraitActionLift.toPx()
                        rotationZ = lift * DiscoveryStyle.PORTRAIT_ACTION_TILT * (if (clockwise) 1f else -1f)
                    },
            tint = tint,
        )
    }
}
