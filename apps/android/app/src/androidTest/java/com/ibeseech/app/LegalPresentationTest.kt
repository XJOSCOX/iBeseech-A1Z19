package com.ibeseech.app

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.Density
import androidx.test.platform.app.InstrumentationRegistry
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.feature.entry.WelcomeScreen
import com.ibeseech.app.feature.entry.legal.LegalViewer
import com.ibeseech.app.feature.entry.legal.PolicyId
import com.ibeseech.app.feature.entry.legal.PolicyLibrary
import org.junit.Rule
import org.junit.Test

class LegalPresentationTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun missingDocumentsPreventContinuationDespiteBothSelections() {
        compose.setContent {
            IbeseechTheme {
                WelcomeScreen(false, false, {}, { error("Missing papers allowed continuation") })
            }
        }
        compose.clickEntry("entry-agree-terms")
        compose.clickEntry("entry-acknowledge-privacy")
        compose.onNodeWithTag("entry-continue").assertIsNotEnabled()
    }

    @Test
    fun darkLargeTextViewerMarksEnglishFallbackAndRendersTheCookieTable() {
        val assets = InstrumentationRegistry.getInstrumentation().targetContext.assets
        val library = PolicyLibrary.load { name -> assets.open(name).use { it.readBytes() } }
        compose.setContent {
            val density = LocalDensity.current.density
            CompositionLocalProvider(LocalDensity provides Density(density, fontScale = 1.6f)) {
                FoundationLocale(AppLanguage.HAITIAN_CREOLE) {
                    IbeseechTheme(dark = true) { LegalViewer(PolicyId.COOKIES, library, {}) }
                }
            }
        }
        compose.onNodeWithText("Bouyon sa a disponib nan lang English.").assertExists()
        compose.onNodeWithTag("legal-table").assertExists()
    }
}
