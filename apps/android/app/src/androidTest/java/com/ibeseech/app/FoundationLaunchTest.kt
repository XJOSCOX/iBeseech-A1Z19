package com.ibeseech.app

import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.drawable.AdaptiveIconDrawable
import android.graphics.drawable.Drawable
import android.os.Build
import android.view.ContextThemeWrapper
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import com.ibeseech.app.core.designsystem.tokens.DarkColors
import com.ibeseech.app.core.designsystem.tokens.LightColors
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class FoundationLaunchTest {
    @get:Rule
    val compose = createAndroidComposeRule<MainActivity>()

    @Test
    fun launchShowsVersionOnTheEntryScreen() {
        compose.waitUntil(timeoutMillis = 10_000) { compose.hasEntryNode("entry-welcome") || compose.hasEntryNode("entry-login") }
        val version = compose.activity.getString(R.string.entry_app_version, BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE)
        compose.onNodeWithText(version).assertExists()
    }

    @Test
    fun installedAppUsesTheBrandKitAdaptiveIcon() {
        val activity = compose.activity
        val applicationIcon = activity.packageManager.getApplicationIcon(activity.applicationInfo)
        val roundIcon = requireNotNull(activity.getDrawable(R.mipmap.ic_launcher_round))
        for (icon in listOf(applicationIcon, roundIcon)) {
            assertTrue(icon is AdaptiveIconDrawable)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                assertNotNull((icon as AdaptiveIconDrawable).monochrome)
            }
            val pixels = renderedPixels(icon)
            assertTrue(Color.rgb(33, 29, 41) in pixels)
            assertTrue(Color.rgb(255, 54, 91) in pixels)
            assertTrue(Color.WHITE in pixels)
        }
    }

    @Test
    fun launchThemeUsesEntryColorsAndTransparentLogoInBothSystemModes() {
        val activity = compose.activity
        for (dark in listOf(false, true)) {
            val config =
                Configuration(activity.resources.configuration).apply {
                    val night = if (dark) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO
                    uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or night
                }
            val launch = ContextThemeWrapper(activity.createConfigurationContext(config), R.style.Theme_IBeseech)
            val expected = if (dark) DarkColors.surface.toArgb() else LightColors.surface.toArgb()
            val window = launch.obtainStyledAttributes(intArrayOf(android.R.attr.windowBackground, android.R.attr.windowLightStatusBar))
            try {
                assertEquals(expected, window.getColor(0, Color.TRANSPARENT))
                assertEquals(!dark, window.getBoolean(1, dark))
            } finally {
                window.recycle()
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val splash =
                    launch.obtainStyledAttributes(
                        intArrayOf(android.R.attr.windowSplashScreenBackground, android.R.attr.windowSplashScreenAnimatedIcon),
                    )
                try {
                    assertEquals(expected, splash.getColor(0, Color.TRANSPARENT))
                    val pixels = renderedPixels(requireNotNull(splash.getDrawable(1)))
                    assertTrue(Color.TRANSPARENT in pixels)
                    assertTrue((if (dark) Color.WHITE else Color.rgb(36, 33, 43)) in pixels)
                    assertTrue((if (dark) Color.rgb(255, 54, 91) else Color.rgb(233, 29, 72)) in pixels)
                } finally {
                    splash.recycle()
                }
            }
        }
    }

    private fun renderedPixels(drawable: Drawable): IntArray {
        val size = 108
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        drawable.setBounds(0, 0, size, size)
        drawable.draw(Canvas(bitmap))
        return IntArray(size * size).also { bitmap.getPixels(it, 0, size, 0, 0, size, size) }
    }
}
