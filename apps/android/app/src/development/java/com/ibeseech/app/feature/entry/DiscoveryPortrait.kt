package com.ibeseech.app.feature.entry

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.style.TextOverflow
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationIconButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

internal data class DiscoveryPhotoState(
    val bitmap: Bitmap? = null,
    val loading: Boolean = true,
)

@Composable
internal fun discoveryPhotoState(
    sessions: EntrySessions,
    sessionId: String,
    memberId: String,
    mediaId: String,
    selectedSlot: Int?,
    retry: Int = 0,
): DiscoveryPhotoState =
    key(sessionId, memberId, mediaId, selectedSlot, retry) {
        val state by produceState(DiscoveryPhotoState()) {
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
    kilometres: Boolean,
    modifier: Modifier = Modifier,
) {
    val photos = person.media.filter { it.kind == "photo" }
    var index by remember(person.id, photos) { mutableIntStateOf(0) }
    var retry by remember(person.id, index) { mutableIntStateOf(0) }
    val photo = photos.getOrNull(index)
    val state =
        if (photo == null) {
            DiscoveryPhotoState(loading = false)
        } else {
            discoveryPhotoState(sessions, sessionId, person.id, photo.id, selectedSlot, retry)
        }

    Surface(
        modifier.fillMaxWidth().testTag("discovery-portrait"),
        shape = DesignTokens.shapes.large,
        color = DiscoveryStyle.portraitInk,
        contentColor = DiscoveryStyle.onPortrait,
    ) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val height = (maxWidth / DiscoveryStyle.portraitAspectRatio).coerceAtMost(DiscoveryStyle.portraitMaxHeight)
            Box(Modifier.fillMaxWidth().height(height)) {
                state.bitmap?.let { bitmap ->
                    Image(
                        bitmap.asImageBitmap(),
                        contentDescription = stringResource(R.string.profile_media_photo),
                        modifier = Modifier.fillMaxSize().testTag("discovery-portrait-photo"),
                        contentScale = ContentScale.Crop,
                    )
                    Box(Modifier.fillMaxSize().background(Brush.verticalGradient(DiscoveryStyle.portraitScrim)))
                }
                if (state.loading) {
                    EntryBusyIndicator(Modifier.align(Alignment.Center))
                } else if (state.bitmap == null) {
                    Column(
                        Modifier.align(Alignment.Center).padding(horizontal = DesignTokens.gap),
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
                if (photos.size > 1) {
                    DiscoveryPhotoControls(
                        index = index,
                        count = photos.size,
                        onPrevious = { index-- },
                        onNext = { index++ },
                        modifier = Modifier.align(Alignment.TopEnd).padding(DesignTokens.compact),
                    )
                }
                DiscoveryPortraitSummary(person, kilometres, Modifier.align(Alignment.BottomStart))
            }
        }
    }
}

@Composable
private fun DiscoveryPhotoControls(
    index: Int,
    count: Int,
    onPrevious: () -> Unit,
    onNext: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val position = stringResource(R.string.profile_media_slide_position, index + 1, count)
    Surface(modifier, shape = CircleShape, color = DiscoveryStyle.portraitControl, contentColor = DiscoveryStyle.onPortrait) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            FoundationIconButton(
                painterResource(R.drawable.entry_arrow_back),
                stringResource(R.string.discovery_photo_previous),
                onPrevious,
                enabled = index > 0,
            )
            Text(
                "${index + 1} / $count",
                Modifier.clearAndSetSemantics { contentDescription = position },
                style = MaterialTheme.typography.labelMedium,
            )
            FoundationIconButton(
                painterResource(R.drawable.entry_chevron_end),
                stringResource(R.string.discovery_photo_next),
                onNext,
                enabled = index < count - 1,
            )
        }
    }
}

@Composable
private fun DiscoveryPortraitSummary(
    person: DiscoveryProfile,
    kilometres: Boolean,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier.fillMaxWidth().padding(DesignTokens.gap),
        verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        if (person.identityVerified) {
            Text(
                stringResource(R.string.discovery_verified),
                Modifier.background(DiscoveryStyle.portraitControl, CircleShape).padding(
                    horizontal = DesignTokens.compact,
                    vertical = DiscoveryStyle.badgeVerticalInset,
                ),
                style = MaterialTheme.typography.labelMedium,
            )
        }
        Text(
            "${person.firstName}, ${person.age}",
            style = MaterialTheme.typography.headlineLarge,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
        val place =
            listOfNotNull(
                person.location,
                person.distanceWithinMiles?.let { discoveryDistanceLabel(it, kilometres) },
            )
        if (place.isNotEmpty()) {
            Text(place.joinToString(" · "), style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}
