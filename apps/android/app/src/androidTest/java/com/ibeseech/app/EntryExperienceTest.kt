package com.ibeseech.app

import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performFirstLinkClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.text.LinkAnnotation
import androidx.test.espresso.Espresso.pressBack
import com.ibeseech.app.core.preferences.FoundationPreferences
import com.ibeseech.app.feature.entry.WelcomePreference
import com.ibeseech.app.feature.entry.legal.PolicyId
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test

class EntryExperienceTest {
    @get:Rule
    val compose = createAndroidComposeRule<MainActivity>()
    private lateinit var preference: WelcomePreference
    private var original = false

    @Before
    fun beginAtWelcome() =
        runBlocking {
            preference = WelcomePreference(compose.activity)
            original = preference.completed.first()
            preference.setCompleted(false)
            compose.waitUntil(timeoutMillis = 10_000) { compose.hasEntryNode("entry-welcome") }
        }

    @After
    fun restorePreference() = runBlocking { preference.setCompleted(original) }

    @Test
    fun welcomeRequiresBothControlsAndRestoresSelectionAfterReading() {
        assertTrue(compose.onNodeWithTag("entry-welcome-logo").isDisplayed())
        compose.onNodeWithText("iBeseech Dev").assertDoesNotExist()
        val version = compose.activity.getString(R.string.entry_app_version, BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE)
        assertTrue(compose.onNodeWithText(version).isDisplayed())
        compose.onNodeWithTag("entry-continue").assertIsNotEnabled()
        compose.clickEntry("entry-agree-terms")
        compose.onNodeWithTag("entry-continue").assertIsNotEnabled()
        for (id in PolicyId.entries) {
            compose.clickEntry("entry-policy-" + id.identifier)
            compose.onNodeWithTag("legal-document-" + id.identifier).assertExists()
            pressBack()
            compose.onNodeWithTag("entry-agree-terms").assertIsOn()
        }
        compose.clickEntry("entry-acknowledge-privacy")
        compose.onNodeWithTag("entry-continue").assertIsEnabled()
        compose.clickEntry("entry-continue")
        compose.waitUntil(timeoutMillis = 10_000) { compose.hasEntryNode("entry-login") }
        compose.activityRule.scenario.recreate()
        compose.waitUntil(timeoutMillis = 10_000) { compose.hasEntryNode("entry-login") }
        assertTrue(compose.onNodeWithText(version).isDisplayed())
        compose.onNodeWithTag("entry-welcome-logo").assertDoesNotExist()
        assertTrue(compose.onNodeWithTag("entry-login-logo").isDisplayed())
    }

    @Test
    fun loginOffersReadOnlyPoliciesAndDisabledAuthentication() {
        completeWelcome()
        val toolbar = compose.onNodeWithTag("entry-toolbar").getBoundsInRoot()
        val pageStart = toolbar.left.value
        compose.onNodeWithText("Continue with email").assertIsEnabled()
        val unavailableMethods =
            listOf(
                Triple("facebook", "Continue with Facebook", BuildConfig.PREVIEW_AUTH_FACEBOOK_VISIBLE),
                Triple("google", "Continue with Google", BuildConfig.PREVIEW_AUTH_GOOGLE_VISIBLE),
                Triple("phone", "Continue with phone number", BuildConfig.PREVIEW_AUTH_PHONE_VISIBLE),
            )
        for ((method, label, visible) in unavailableMethods) {
            val button = compose.onNodeWithTag("entry-login-" + method)
            if (visible) {
                button.assertIsNotEnabled().assertTextContains(label)
            } else {
                button.assertDoesNotExist()
            }
        }
        for (id in PolicyId.entries) {
            compose.onNodeWithTag("entry-policy-" + id.identifier).assertDoesNotExist()
            val notice = compose.onNodeWithTag("login-policy-notice")
            if (!notice.isDisplayed()) notice.performScrollTo()
            notice.performFirstLinkClick { (it.item as? LinkAnnotation.Clickable)?.tag == id.identifier }
            val document = compose.onNodeWithTag("legal-document-" + id.identifier).getBoundsInRoot()
            val arrow = compose.onNodeWithTag("entry-back-icon", useUnmergedTree = true).getBoundsInRoot()
            compose.onNodeWithTag("entry-back").assertContentDescriptionEquals("Back")
            assertEquals(pageStart, arrow.left.value, 0.5f)
            assertEquals(pageStart, document.left.value, 0.5f)
            if (id == PolicyId.TERMS) {
                val scrollArea = compose.onNodeWithTag("legal-scroll")
                val viewer = compose.onNodeWithTag("legal-viewer").getBoundsInRoot()
                assertEquals(viewer.top, scrollArea.getBoundsInRoot().top)
                assertTrue(arrow.top > viewer.top)
                scrollArea.performTouchInput { swipeUp() }
                assertEquals(arrow, compose.onNodeWithTag("entry-back-icon", useUnmergedTree = true).getBoundsInRoot())
            }
            if (id == PolicyId.COOKIES) compose.onNodeWithTag("legal-table").assertExists()
            compose.clickEntry("entry-back")
            compose.onNodeWithTag("entry-login").assertExists()
        }
        runBlocking { assertEquals(true, preference.completed.first()) }
    }

    @Test
    fun emailPreviewAcceptsSixDigitsAndBackReturnsThroughEachStep() {
        completeWelcome()
        compose.clickEntry("entry-login-help")
        compose.onNodeWithText("Account recovery and help with sign-in codes", substring = true).assertExists()
        compose.onNodeWithText("Close").performClick()
        val toolbar = compose.onNodeWithTag("entry-toolbar").getBoundsInRoot()
        compose.clickEntry("entry-login-email")
        compose.onNodeWithTag("entry-login").assertDoesNotExist()
        compose.onNodeWithTag("entry-email-page").assertExists()
        compose.onNodeWithText("Enter your email").assertExists()
        val email = compose.onNode(hasSetTextAction() and hasText("Email address"))
        val next = compose.onNodeWithTag("entry-login-next").assertIsNotEnabled()
        val back = compose.onNodeWithTag("entry-login-back").assertContentDescriptionEquals("Back")
        val backTarget = back.getBoundsInRoot()
        val emailBounds = email.getBoundsInRoot()
        val arrow = compose.onNodeWithTag("entry-login-back-icon", useUnmergedTree = true).getBoundsInRoot()
        assertEquals(toolbar.left.value, arrow.left.value, 0.5f)
        assertEquals(toolbar.left.value, emailBounds.left.value, 0.5f)
        assertEquals((toolbar.top.value + toolbar.bottom.value) / 2, (arrow.top.value + arrow.bottom.value) / 2, 0.5f)
        assertEquals(48f, backTarget.bottom.value - backTarget.top.value, 0.5f)
        assertEquals(24f, arrow.bottom.value - arrow.top.value, 0.5f)
        assertTrue(backTarget.bottom < emailBounds.top)
        assertTrue(next.getBoundsInRoot().top > emailBounds.bottom)
        email.performScrollTo().performTextReplacement("preview@example.test")
        next.assertIsEnabled()
        compose.clickEntry("entry-login-next")
        compose.onNodeWithTag("entry-code-page").assertExists()
        compose.onNodeWithText("Development preview. No email is sent.").assertExists()
        email.assertDoesNotExist()
        val code = compose.onNode(hasSetTextAction() and hasText("6-digit code"))
        code.performScrollTo().performTextReplacement("12a34567")
        code.assertTextContains("123456")
        compose.clickEntry("entry-login-back")
        email.assertTextContains("preview@example.test")
        compose.clickEntry("entry-login-next")
        compose.onNode(hasSetTextAction() and hasText("123456")).assertDoesNotExist()
        pressBack()
        // Android may dismiss the IME before dispatching Back to the entry screen.
        if (compose.hasEntryNode("entry-code-page")) pressBack()
        compose.waitUntil(timeoutMillis = 10_000) { compose.hasEntryNode("entry-email-page") }
        email.assertExists()
        compose.clickEntry("entry-login-back")
        compose.onNodeWithTag("entry-login-email").assertIsEnabled()
        compose.activityRule.scenario.recreate()
        compose.clickEntry("entry-login-email")
        compose.onNode(hasSetTextAction() and hasText("preview@example.test")).assertDoesNotExist()
    }

    @Test
    fun explicitPreviewReturnsToLoginAndResetPreservesDisplayPreferences() {
        val display = FoundationPreferences(compose.activity)
        val before = runBlocking { display.display.first() }
        compose.openDashboard()
        compose.onNodeWithTag("preview-tab-DISCOVER").assertExists()
        pressBack()
        compose.onNodeWithTag("entry-login").assertExists()
        compose.clickEntry("entry-settings")
        compose.clickEntry("entry-open-preview")
        compose.clickEntry("preview-open-tools")
        compose.clickEntry("entry-reset")
        compose.waitUntil(timeoutMillis = 10_000) { compose.hasEntryNode("entry-welcome") }
        compose.onNodeWithTag("entry-continue").assertIsNotEnabled()
        runBlocking {
            assertFalse(preference.completed.first())
            assertEquals(before, display.display.first())
        }
    }

    private fun completeWelcome() {
        compose.clickEntry("entry-agree-terms")
        compose.clickEntry("entry-acknowledge-privacy")
        compose.clickEntry("entry-continue")
        compose.waitUntil(timeoutMillis = 10_000) { compose.hasEntryNode("entry-login") }
    }
}
