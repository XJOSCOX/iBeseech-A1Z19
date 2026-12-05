package com.ibeseech.app.feature.entry

import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.Dp
import com.ibeseech.app.R
import kotlin.math.abs

internal enum class DiscoveryReaction(
    val label: Int,
) {
    NotLike(R.string.discovery_action_not_like),
    Like(R.string.discovery_action_like),
    SuperLike(R.string.discovery_action_super_like),
}

internal fun Modifier.discoveryReactionGestures(
    memberId: String,
    enabled: Boolean,
    portraitHeight: Dp,
    visibleHeight: () -> Float?,
    onDrag: (DiscoveryReaction?, Offset, Float, Float?) -> Unit,
    onRelease: (DiscoveryReaction?) -> Unit,
): Modifier =
    pointerInput(memberId, enabled, portraitHeight) {
        if (!enabled) return@pointerInput
        val photoHeight = portraitHeight.toPx()
        val touchSlop = viewConfiguration.touchSlop
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false)
            val startedOnPhoto = down.position.y < photoHeight
            val detailAnchorY = down.position.y.takeUnless { startedOnPhoto }
            val pageHeight = visibleHeight()?.takeIf { it > 0f } ?: photoHeight
            var reaction: DiscoveryReaction? = null
            var completed: DiscoveryReaction? = null
            var distance = 0f
            try {
                while (true) {
                    val event = awaitPointerEvent(PointerEventPass.Initial)
                    val change = event.changes.singleOrNull() ?: break
                    if (change.id != down.id || change.isConsumed) break
                    if (!change.pressed) {
                        val extent = if (reaction == DiscoveryReaction.SuperLike) pageHeight else size.width.toFloat()
                        if (distance >= extent * DiscoveryStyle.PORTRAIT_SWIPE_COMMIT_FRACTION) completed = reaction
                        break
                    }
                    val delta = change.position - down.position
                    if (reaction == null) {
                        if (delta.getDistance() <= touchSlop) continue
                        reaction =
                            when {
                                abs(delta.x) >= abs(delta.y) -> if (delta.x < 0) DiscoveryReaction.NotLike else DiscoveryReaction.Like
                                delta.y > 0 && startedOnPhoto -> DiscoveryReaction.SuperLike
                                else -> break
                            }
                    }
                    change.consume()
                    distance =
                        when (reaction) {
                            DiscoveryReaction.NotLike -> -delta.x
                            DiscoveryReaction.Like -> delta.x
                            DiscoveryReaction.SuperLike -> delta.y
                        }
                    val iconTravel = if (reaction == DiscoveryReaction.SuperLike) photoHeight / 2f else size.width / 2f
                    val progress = ((distance - touchSlop) / (iconTravel - touchSlop).coerceAtLeast(1f)).coerceIn(0f, 1f)
                    onDrag(reaction, delta, progress, detailAnchorY)
                }
            } finally {
                if (reaction != null) onRelease(completed)
            }
        }
    }
