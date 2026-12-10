package com.ibeseech.app

import android.animation.ValueAnimator
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.test.platform.app.InstrumentationRegistry
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.feature.entry.StartupHeartPulse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Rule
import org.junit.Test

class StartupHeartPulseTest {
    @get:Rule val compose = createComposeRule()

    @Test
    fun brandedPulseSupportsBothThemesAndTheSystemMotionSetting() {
        val dark = mutableStateOf(false)
        val motionEnabled = ValueAnimator.areAnimatorsEnabled()
        compose.mainClock.autoAdvance = false
        try {
            compose.setContent {
                IbeseechTheme(dark = dark.value) {
                    StartupHeartPulse(Modifier.testTag("review-heart"))
                }
            }
            val label = InstrumentationRegistry.getInstrumentation().targetContext.getString(R.string.foundation_loading)
            val heart = compose.onNodeWithTag("review-heart")

            fun pixels(): Int {
                val image = heart.captureToImage().toPixelMap()
                var hash = 0
                for (y in 0 until image.height) {
                    for (x in 0 until image.width) {
                        hash = 31 * hash + image[x, y].hashCode()
                    }
                }
                return hash
            }

            val initial = pixels()
            compose.mainClock.advanceTimeBy(540)
            compose.onNodeWithContentDescription(label).assertIsDisplayed()
            val later = pixels()
            if (motionEnabled) assertNotEquals(initial, later) else assertEquals(initial, later)
            compose.runOnIdle { dark.value = true }
            compose.mainClock.advanceTimeByFrame()
            compose.onNodeWithContentDescription(label).assertIsDisplayed()
            assertNotEquals(later, pixels())
            println("Startup pulse verified with animator scale enabled=$motionEnabled")
        } finally {
            compose.mainClock.autoAdvance = true
        }
    }
}
