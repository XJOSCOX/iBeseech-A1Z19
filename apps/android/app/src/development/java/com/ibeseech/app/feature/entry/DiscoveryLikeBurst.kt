package com.ibeseech.app.feature.entry

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import com.ibeseech.app.R

@Composable
internal fun DiscoveryLikeBurst(sequence: Int) {
    if (sequence == 0) return
    key(sequence) {
        val progress = remember { Animatable(0f) }
        var finished by remember { mutableStateOf(false) }
        LaunchedEffect(Unit) {
            progress.animateTo(1f, DiscoveryStyle.likeBurstMotion)
            finished = true
        }
        if (!finished) {
            BoxWithConstraints(
                Modifier.fillMaxSize().clipToBounds().testTag("discovery-like-burst"),
                contentAlignment = Alignment.Center,
            ) {
                val radius = minOf(maxWidth, maxHeight) * DiscoveryStyle.LIKE_BURST_RADIUS_FRACTION
                val heartIcon = painterResource(R.drawable.member_nav_likes_active)
                DiscoveryStyle.likeBurstHearts.forEach { heart ->
                    Icon(
                        heartIcon,
                        contentDescription = null,
                        modifier =
                            Modifier.size(heart.size).graphicsLayer {
                                val phase = ((progress.value - heart.delayFraction) / (1f - heart.delayFraction)).coerceIn(0f, 1f)
                                val distance = FastOutSlowInEasing.transform(phase) * radius.toPx()
                                translationX = heart.direction.x * distance
                                translationY = heart.direction.y * distance
                                rotationZ = heart.direction.x * DiscoveryStyle.LIKE_BURST_TILT_DEGREES * phase
                                alpha = DiscoveryStyle.likeBurstAlpha(phase)
                            },
                        tint = DiscoveryStyle.likeBurstColor,
                    )
                }
            }
        }
    }
}
