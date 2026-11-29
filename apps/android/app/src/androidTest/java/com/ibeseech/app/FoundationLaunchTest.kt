package com.ibeseech.app

import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import org.junit.Rule
import org.junit.Test

class FoundationLaunchTest {
    @get:Rule
    val compose = createAndroidComposeRule<MainActivity>()

    @Test
    fun launcherRendersApplicationName() {
        compose.waitUntil(timeoutMillis = 10_000) { compose.hasEntryNode("entry-welcome") || compose.hasEntryNode("entry-login") }
        compose.onNodeWithText(compose.activity.getString(R.string.app_name)).assertExists()
    }
}
