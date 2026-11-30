package com.ibeseech.app

import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.test.espresso.Espresso.pressBack
import androidx.test.platform.app.InstrumentationRegistry
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.Availability
import com.ibeseech.app.feature.entry.EntryAuthApi
import com.ibeseech.app.feature.entry.LegalRequirement
import com.ibeseech.app.feature.entry.LegalRequirements
import com.ibeseech.app.feature.entry.LoginPreview
import com.ibeseech.app.feature.entry.legal.PolicyId
import com.ibeseech.app.feature.entry.legal.PolicyLibrary
import org.junit.Rule
import org.junit.Test
import java.util.UUID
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
        for ((index, id) in PolicyId.entries.withIndex()) {
            compose.onNodeWithTag("entry-policy-" + id.identifier).performScrollTo().performClick()
            compose.onNodeWithTag("legal-document-" + id.identifier).assertExists()
            if (index == 0) pressBack() else compose.onNodeWithTag("entry-back").performClick()
            compose.onNodeWithTag("entry-create-page").assertExists()
            compose.onNodeWithText("Met: Passwords match").assertExists()
            compose.onNodeWithTag("entry-login-next").assertIsNotEnabled()
        }
        compose.onNodeWithTag("entry-verified-session").assertDoesNotExist()
    }

    @Test
    fun readingApprovedPoliciesKeepsRegistrationStateAndPreviouslyCheckedAgreements() {
        val library = policyLibrary(approveFixtures = true)

        launch(
            object : EntryAuthApi by SyntheticEntryAuth {
                override fun email(address: String) = SyntheticEntryAuth.email(address).copy(registrationAvailable = true)

                override fun legalRequirements(language: String) =
                    LegalRequirements(
                        language,
                        PolicyId.entries.map { id ->
                            val document = checkNotNull(library.find(id, language))
                            LegalRequirement(
                                id.identifier,
                                UUID.randomUUID().toString(),
                                document.version,
                                document.language,
                                document.sha256,
                                if (id == PolicyId.TERMS) "ACCEPTANCE" else "ACKNOWLEDGMENT",
                                required = true,
                            )
                        },
                    )
            },
            library,
        )
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-login-email") }
        compose.onNodeWithTag("entry-login-email").performScrollTo().performClick()
        compose.onNode(hasSetTextAction() and hasText("Email address")).performTextReplacement("fixture@example.test")
        compose.onNodeWithTag("entry-login-next").performClick()
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-create") }
        compose.onNodeWithTag("entry-create").performScrollTo().performClick()
        compose.onAllNodes(hasSetTextAction() and hasText("Password"))[0].performScrollTo().performTextReplacement("Example1!")
        compose.onNode(hasSetTextAction() and hasText("Confirm password")).performScrollTo().performTextReplacement("Example1!")
        for ((index, id) in PolicyId.entries.withIndex()) {
            val agreement = compose.onNodeWithTag("entry-register-agree-" + id.identifier)
            agreement.assertIsNotEnabled()
            compose.onNodeWithTag("entry-policy-" + id.identifier).performScrollTo().performClick()
            compose.onNodeWithTag("legal-document-" + id.identifier).assertExists()
            if (index == 1) pressBack() else compose.onNodeWithTag("entry-back").performClick()
            compose.onNodeWithTag("entry-create-page").assertExists()
            compose.onNodeWithText("Met: Passwords match").assertExists()
            agreement.performScrollTo().performClick().assertIsOn()
            if (index > 0) compose.onNodeWithTag("entry-register-agree-terms-of-service").assertIsOn()
        }
        compose.onNodeWithTag("entry-login-next").assertIsEnabled()
    }

    private fun policyLibrary(approveFixtures: Boolean = false): PolicyLibrary {
        val assets = InstrumentationRegistry.getInstrumentation().targetContext.assets
        return PolicyLibrary.load { path ->
            val bytes = assets.open(path).use { it.readBytes() }
            if (approveFixtures && path == "policies/index.tsv") {
                bytes.decodeToString().replace("\tdraft\t", "\tapproved\t").encodeToByteArray()
            } else {
                bytes
            }
        }
    }

    private fun launch(
        api: EntryAuthApi,
        library: PolicyLibrary = policyLibrary(),
    ) {
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme(dark = true) {
                    LoginPreview(documentsAvailable = true, onPolicy = {}, onOpenPreview = {}, api = api, library = library)
                }
            }
        }
    }
}
