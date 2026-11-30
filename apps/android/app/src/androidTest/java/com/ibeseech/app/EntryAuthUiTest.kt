package com.ibeseech.app

import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.Availability
import com.ibeseech.app.feature.entry.EntryAuthApi
import com.ibeseech.app.feature.entry.LegalRequirements
import com.ibeseech.app.feature.entry.LoginPreview
import org.junit.Rule
import org.junit.Test
import java.util.concurrent.atomic.AtomicInteger

class EntryAuthUiTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun failedAvailabilityHidesEveryMethodAndRetryExposesOnlyImplementedEmail() {
        val attempts = AtomicInteger()
        launch(
            object : EntryAuthApi by SyntheticEntryAuth {
                override fun availability(): Availability =
                    if (attempts.incrementAndGet() == 1) {
                        throw AuthException(AuthFailure.Timeout)
                    } else {
                        Availability(true, true, true, true, false)
                    }
            },
        )
        val retry = compose.onNodeWithText("Try again")
        compose.waitUntil(10_000) { compose.onAllNodes(hasText("Try again")).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("entry-login-email").assertDoesNotExist()
        compose.onNodeWithTag("login-policy-notice").assertExists()
        retry.performScrollTo().performClick()
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-login-email") }
        for (method in listOf("facebook", "google", "phone")) {
            compose.onNodeWithTag("entry-login-$method").assertDoesNotExist()
        }
    }

    @Test
    fun syntheticOpenRegistrationShowsPasswordRequirementsAndFailsClosedWithoutApprovedLegalReferences() {
        launch(
            object : EntryAuthApi by SyntheticEntryAuth {
                override fun email(address: String) = SyntheticEntryAuth.email(address).copy(registrationAvailable = true)

                override fun legalRequirements(language: String) = LegalRequirements(language, emptyList())
            },
        )
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-login-email") }
        compose.onNodeWithTag("entry-login-email").performScrollTo().performClick()
        compose.onNode(hasSetTextAction() and hasText("Email address")).performTextReplacement("fixture@example.test")
        compose.onNodeWithTag("entry-login-next").performClick()
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-create") }
        compose.onNodeWithTag("entry-create").performScrollTo().performClick()
        compose.onNodeWithTag("entry-create-page").assertExists()
        compose.onNodeWithTag("entry-login-next").assertIsNotEnabled()
        compose.onAllNodes(hasSetTextAction() and hasText("Password"))[0].performScrollTo().performTextReplacement("Example1!")
        compose.onAllNodes(hasContentDescription("Show password"))[0].performScrollTo().performClick()
        compose.onNodeWithText("Required: Passwords match").assertExists()
        compose.onNode(hasSetTextAction() and hasText("Confirm password")).performScrollTo().performTextReplacement("Example1!")
        compose.onNodeWithTag("entry-login-next").assertIsNotEnabled()
        compose.onNodeWithText("Registration requires current approved policies.", substring = true).assertExists()
        compose.onNodeWithTag("entry-verified-session").assertDoesNotExist()
    }

    private fun launch(api: EntryAuthApi) {
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme(dark = true) {
                    LoginPreview(documentsAvailable = true, onPolicy = {}, onOpenPreview = {}, api = api)
                }
            }
        }
    }
}
