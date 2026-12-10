package com.ibeseech.app.feature.entry

import android.animation.ValueAnimator
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.ibeseech.app.R

@Composable
internal fun StartupHeartPulse(modifier: Modifier = Modifier) {
    val pulse =
        if (ValueAnimator.areAnimatorsEnabled()) {
            rememberInfiniteTransition(label = "iBeseech loading").animateFloat(
                initialValue = 0.9f,
                targetValue = 1.06f,
                animationSpec = infiniteRepeatable(tween(650), RepeatMode.Reverse),
                label = "Heart pulse",
            )
        } else {
            null
        }
    Icon(
        painterResource(R.drawable.ic_launcher_foreground),
        contentDescription = stringResource(R.string.foundation_loading),
        tint = MaterialTheme.colorScheme.primary,
        modifier =
            modifier.size(72.dp).graphicsLayer {
                scaleX = pulse?.value ?: 1f
                scaleY = scaleX
            },
    )
}
