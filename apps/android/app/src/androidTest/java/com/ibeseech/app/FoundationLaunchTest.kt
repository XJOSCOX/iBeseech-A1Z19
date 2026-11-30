package com.ibeseech.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.drawable.AdaptiveIconDrawable
import android.os.Build
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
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
            val size = 108
            val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
            icon.setBounds(0, 0, size, size)
            icon.draw(Canvas(bitmap))
            val pixels = IntArray(size * size)
            bitmap.getPixels(pixels, 0, size, 0, 0, size, size)
            assertTrue(Color.rgb(33, 29, 41) in pixels)
            assertTrue(Color.rgb(255, 54, 91) in pixels)
            assertTrue(Color.WHITE in pixels)
        }
    }
}
