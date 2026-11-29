package com.ibeseech.app

import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.isDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.lifecycle.Lifecycle
import org.junit.Rule
import org.junit.Test

class DevelopmentLifecycleTest {
    @get:Rule
    val compose = createAndroidComposeRule<MainActivity>()

    @Test
    fun backgroundAndResumePreserveTheSelectedTabAndToolsReturn() {
        val profile = compose.onNodeWithTag("preview-tab-PROFILE")
        if (!profile.isDisplayed()) profile.performScrollTo()
        profile.performClick()
        val scenario = compose.activityRule.scenario
        scenario.moveToState(Lifecycle.State.CREATED)
        scenario.moveToState(Lifecycle.State.RESUMED)
        profile.assertIsSelected()
        compose.onNodeWithTag("preview-open-tools").performClick()
        scenario.moveToState(Lifecycle.State.CREATED)
        scenario.moveToState(Lifecycle.State.RESUMED)
        compose.onNodeWithTag("preview-return").performClick()
        profile.assertIsSelected()
    }
}
