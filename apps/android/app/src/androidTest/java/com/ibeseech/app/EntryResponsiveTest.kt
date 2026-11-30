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
    fun shortViewportAndLargeTextCanScrollToHelpWhileToolbarStaysPinned() {
        compose.setContent {
            val density = LocalDensity.current.density
            CompositionLocalProvider(LocalDensity provides Density(density, fontScale = 1.6f)) {
                FoundationLocale(AppLanguage.ENGLISH) {
                    IbeseechTheme {
                        Box(Modifier.requiredSize(320.dp, 360.dp)) {
                            LoginPreview(documentsAvailable = true, onPolicy = {}, onOpenPreview = {})
                        }
                    }
                }
            }
        }
        val language = compose.onNodeWithTag("entry-language").assertIsDisplayed()
        val top = language.getBoundsInRoot().top
        val page = compose.onNodeWithTag("entry-login").getBoundsInRoot()
        val signIn = compose.onNodeWithTag("entry-login-email").performScrollTo().getBoundsInRoot()
        val title = compose.onNodeWithText("iBeseech Dev").getBoundsInRoot()
        val toolbar = compose.onNodeWithTag("entry-toolbar").getBoundsInRoot()
        assertEquals(12.48f, signIn.left.value - page.left.value, 0.5f)
        assertEquals(56f, toolbar.bottom.value - toolbar.top.value, 0.5f)
        assertEquals(signIn.left.value - page.left.value, page.right.value - signIn.right.value, 0.5f)
        assertEquals(signIn.left.value, title.left.value, 0.5f)
        compose.onNodeWithText("Your next chapter starts here.").performScrollTo()
        val help = compose.onNodeWithTag("entry-login-help")
        assertFalse(help.isDisplayed())
        help.performScrollTo().assertIsDisplayed()
        assertEquals(top, language.assertIsDisplayed().getBoundsInRoot().top)
    }
}
