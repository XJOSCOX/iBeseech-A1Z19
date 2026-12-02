package com.ibeseech.app.feature.entry

import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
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
    onDrag: (DiscoveryReaction?, Offset, Float) -> Unit,
    onRelease: (DiscoveryReaction) -> Unit,
): Modifier =
    pointerInput(memberId, enabled) {
        if (!enabled) return@pointerInput
        val threshold = DiscoveryStyle.portraitSwipeThreshold.toPx()
        val limit = DiscoveryStyle.portraitSwipeLimit.toPx()
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false)
            var reaction: DiscoveryReaction? = null
            var distance = 0f
            try {
                while (true) {
                    val event = awaitPointerEvent(PointerEventPass.Initial)
                    val change = event.changes.singleOrNull() ?: break
                    if (change.id != down.id || change.isConsumed) break
                    if (!change.pressed) {
                        if (distance >= threshold) reaction?.let(onRelease)
                        break
                    }
                    val delta = change.position - down.position
                    if (reaction == null) {
                        if (delta.getDistance() <= viewConfiguration.touchSlop) continue
                        reaction =
                            when {
                                abs(delta.x) >= abs(delta.y) -> if (delta.x < 0) DiscoveryReaction.NotLike else DiscoveryReaction.Like
                                delta.y > 0 -> DiscoveryReaction.SuperLike
                                else -> break
                            }
                    }
                    change.consume()
                    distance =
                        when (reaction) {
                            DiscoveryReaction.NotLike -> -delta.x
                            DiscoveryReaction.Like -> delta.x
                            DiscoveryReaction.SuperLike -> delta.y
                        }.coerceIn(0f, limit)
                    val position =
                        when (reaction) {
                            DiscoveryReaction.NotLike -> Offset(-distance, 0f)
                            DiscoveryReaction.Like -> Offset(distance, 0f)
                            DiscoveryReaction.SuperLike -> Offset(0f, distance)
                        }
                    val touchSlop = viewConfiguration.touchSlop
                    val progress = ((distance - touchSlop) / (threshold - touchSlop).coerceAtLeast(1f)).coerceIn(0f, 1f)
                    onDrag(reaction, position, progress)
                }
            } finally {
                onDrag(null, Offset.Zero, 0f)
            }
        }
    }
