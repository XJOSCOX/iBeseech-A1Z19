package com.ibeseech.app

import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.isDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.espresso.Espresso.pressBack
import com.ibeseech.app.feature.entry.WelcomePreference
import com.ibeseech.app.navigation.PreviewTab
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test

class NavigationActivityTest {
    @get:Rule
    val compose = createAndroidComposeRule<MainActivity>()

    private lateinit var welcome: WelcomePreference
    private var originalCompletion = false

    @Before
    fun enterDashboard() {
        welcome = WelcomePreference(compose.activity)
        originalCompletion = runBlocking { welcome.completed.first() }
        compose.openDashboard()
    }

    @After
    fun restoreWelcome() = runBlocking { welcome.setCompleted(originalCompletion) }

    @Test
    fun discoverStartsSelectedAndEachTabCanBeSelectedRepeatedly() {
        compose.onNodeWithTag("preview-tab-DISCOVER").assertIsSelected()
        for (tab in PreviewTab.entries + PreviewTab.entries.reversed()) {
            select(tab)
            select(tab)
            compose.onNodeWithTag("preview-tab-" + tab.name).assertIsSelected()
        }
    }

    @Test
    fun returningFromATabRootGoesToDiscoverInOneBackAction() {
        select(PreviewTab.LIKES)
        select(PreviewTab.CHATS)
        select(PreviewTab.CHATS)
        pressBack()
        compose.onNodeWithTag("preview-tab-DISCOVER").assertIsSelected()
    }

    @Test
    fun recreationRestoresToolsAndReturningRevealsTheSameTab() {
        select(PreviewTab.PROFILE)
        compose.onNodeWithTag("preview-open-tools").performClick()
        compose.onNodeWithTag("preview-tab-PROFILE").assertDoesNotExist()
        compose.activityRule.scenario.recreate()
        compose.onNodeWithTag("preview-return").assertExists()
        compose.onNodeWithTag("preview-return").performClick()
        compose.onNodeWithTag("preview-tab-PROFILE").assertIsSelected()
    }

    private fun select(tab: PreviewTab) {
        val node = compose.onNodeWithTag("preview-tab-" + tab.name)
        if (!node.isDisplayed()) node.performScrollTo()
        node.performClick()
    }
}
