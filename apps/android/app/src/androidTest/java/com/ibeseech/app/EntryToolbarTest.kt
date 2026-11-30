package com.ibeseech.app

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.ibeseech.app.core.designsystem.theme.AppearanceMode
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.core.preferences.AppearanceControls
import com.ibeseech.app.core.preferences.LocalAppearanceControls
import com.ibeseech.app.feature.entry.LoginPreview
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class EntryToolbarTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun loginToolbarOffersLanguageAndAppearanceIndependently() {
        val language = mutableStateOf(AppLanguage.ENGLISH)
        val appearance = mutableStateOf(AppearanceMode.SYSTEM)
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme(dark = appearance.value == AppearanceMode.DARK) {
                    CompositionLocalProvider(
                        LocalLanguageControls provides LanguageControls(language.value) { language.value = it },
                        LocalAppearanceControls provides AppearanceControls(appearance.value) { appearance.value = it },
                    ) {
                        LoginPreview(documentsAvailable = true, onPolicy = {}, onOpenPreview = {}, api = SyntheticEntryAuth)
                    }
                }
            }
        }
        compose.onNodeWithText("Your next chapter starts here.").assertExists()
        compose.onNodeWithText("New connections. Meaningful moments. Endless possibilities.").assertExists()
        compose.onNodeWithText("iBeseech Dev").assertDoesNotExist()
        val page = compose.onNodeWithTag("entry-login").getBoundsInRoot()
        val toolbar = compose.onNodeWithTag("entry-toolbar").getBoundsInRoot()
        val appearanceIcon = compose.onNodeWithTag("entry-appearance-icon", useUnmergedTree = true).getBoundsInRoot()
        val languageBadge = compose.onNodeWithTag("entry-language-badge", useUnmergedTree = true).getBoundsInRoot()
        val settingsTarget = compose.onNodeWithTag("entry-settings").getBoundsInRoot()
        val languageTarget = compose.onNodeWithTag("entry-language").getBoundsInRoot()
        val form = compose.onNodeWithTag("entry-login-email").performScrollTo().getBoundsInRoot()
        assertEquals(toolbar.left.value - page.left.value, page.right.value - appearanceIcon.right.value, 0.5f)
        assertEquals(form.left.value, toolbar.left.value, 0.5f)
        assertEquals(form.right.value, appearanceIcon.right.value, 0.5f)
        val toolbarCenter = (toolbar.top.value + toolbar.bottom.value) / 2
        assertEquals(toolbarCenter, (appearanceIcon.top.value + appearanceIcon.bottom.value) / 2, 0.5f)
        assertEquals(toolbarCenter, (languageBadge.top.value + languageBadge.bottom.value) / 2, 0.5f)
        assertEquals(14.4f, appearanceIcon.left.value - languageBadge.right.value, 0.5f)
        assertEquals(48f, settingsTarget.bottom.value - settingsTarget.top.value, 0.5f)
        assertEquals(48f, settingsTarget.right.value - settingsTarget.left.value, 0.5f)
        assertEquals(languageTarget.right.value, settingsTarget.left.value, 0.5f)
        assertEquals(48f, languageTarget.bottom.value - languageTarget.top.value, 0.5f)
        assertEquals(24f, appearanceIcon.bottom.value - appearanceIcon.top.value, 0.5f)
        assertEquals(24f, languageBadge.bottom.value - languageBadge.top.value, 0.5f)
        compose.onNodeWithTag("entry-language").performClick()
        compose.onNodeWithText("Français").performClick()
        compose.onNodeWithContentDescription("Appearance").performClick()
        compose.onNodeWithText("Dark").performClick()
        compose.onNodeWithText("Close").performClick()
        compose.runOnIdle {
            assertEquals(AppLanguage.FRENCH, language.value)
            assertEquals(AppearanceMode.DARK, appearance.value)
        }
    }
}
