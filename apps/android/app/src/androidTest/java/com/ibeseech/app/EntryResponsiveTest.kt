package com.ibeseech.app

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.isDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.feature.entry.LoginPreview
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test

class EntryResponsiveTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun shortViewportAndLargeTextCanScrollToPreviewWhileToolbarStaysPinned() {
        var previewOpened = false
        compose.setContent {
            val density = LocalDensity.current.density
            CompositionLocalProvider(LocalDensity provides Density(density, fontScale = 1.6f)) {
                FoundationLocale(AppLanguage.ENGLISH) {
                    IbeseechTheme {
                        Box(Modifier.requiredSize(320.dp, 360.dp)) {
                            LoginPreview(documentsAvailable = true, onPolicy = {}, onOpenPreview = { previewOpened = true })
                        }
                    }
                }
            }
        }
        val language = compose.onNodeWithTag("entry-language").assertIsDisplayed()
        val top = language.getBoundsInRoot().top
        val page = compose.onNodeWithTag("entry-login").getBoundsInRoot()
        val signIn = compose.onNodeWithTag("entry-sign-in").performScrollTo().getBoundsInRoot()
        assertEquals(signIn.left.value - page.left.value, page.right.value - signIn.right.value, 0.5f)
        compose.onNodeWithText("Your next chapter starts here.").performScrollTo()
        val preview = compose.onNodeWithTag("entry-open-preview")
        assertFalse(preview.isDisplayed())
        preview.performScrollTo().assertIsDisplayed().performClick()
        assertEquals(top, language.assertIsDisplayed().getBoundsInRoot().top)
        compose.runOnIdle { assertEquals(true, previewOpened) }
    }
}
