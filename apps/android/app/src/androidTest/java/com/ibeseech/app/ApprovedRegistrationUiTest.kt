package com.ibeseech.app

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performFirstLinkClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.text.LinkAnnotation
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.EntryAuthApi
import com.ibeseech.app.feature.entry.LegalRequirement
import com.ibeseech.app.feature.entry.LegalRequirements
import com.ibeseech.app.feature.entry.LoginPreview
import com.ibeseech.app.feature.entry.RegistrationSubmission
import com.ibeseech.app.feature.entry.legal.PolicyLibrary
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import java.io.IOException
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.CopyOnWriteArrayList

class ApprovedRegistrationUiTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun syntheticApprovedDocumentsEnableNeutralReceiptAndReuseTheOperationAfterTimeout() {
        val documents =
            listOf(
                "terms-of-service" to "ACCEPTANCE",
                "privacy-policy" to "ACKNOWLEDGMENT",
                "cookie-policy" to "ACKNOWLEDGMENT",
            ).map { (id, kind) ->
                val title = "Synthetic $id"
                val bytes =
                    "# $title\n\n**Version 1.0 | Synthetic approved fixture**\n\n## Fixture\n\nFor isolated validation only.\n"
                        .toByteArray()
                val digest = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
                Triple(LegalRequirement(id, UUID.randomUUID().toString(), "1.0", "en", digest, kind, true), bytes, title)
            }
        val library =
            PolicyLibrary.load { path ->
                if (path == "policies/index.tsv") {
                    documents
                        .joinToString("\n") { (requirement, _, title) ->
                            "${requirement.policyId}\ten\t1.0\tapproved\t${requirement.digest}\t$title"
                        }.toByteArray()
                } else {
                    documents.firstOrNull { (requirement, _, _) -> path == "policies/${requirement.policyId}-en.md" }?.second
                        ?: throw IOException()
                }
            }
        val attempts = CopyOnWriteArrayList<String>()
        val api =
            object : EntryAuthApi by SyntheticEntryAuth {
                override suspend fun email(address: String) = SyntheticEntryAuth.email(address).copy(registrationAvailable = true)

                override suspend fun legalRequirements(language: String) = LegalRequirements(language, documents.map { it.first })

                override suspend fun register(submission: RegistrationSubmission) {
                    assertEquals(documents.map { it.first.referenceId }, submission.evidence.map { it.referenceId })
                    attempts.add(submission.operationId)
                    if (attempts.size == 1) throw AuthException(AuthFailure.Timeout)
                }
            }

        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme {
                    LoginPreview(documentsAvailable = true, onPolicy = {}, onOpenPreview = {}, api = api, library = library)
                }
            }
        }
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-login-email") }
        compose.clickEntry("entry-login-email")
        compose.onNode(hasSetTextAction() and hasText("Email address")).performTextReplacement("fixture@example.test")
        compose.onNodeWithTag("entry-login-next").performSemanticsAction(SemanticsActions.OnClick)
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-create") }
        compose.clickEntry("entry-create")
        for ((requirement, _, _) in documents) {
            compose.waitUntil(10_000) { compose.hasEntryNode("registration-policy-notice") }
            compose.onNodeWithTag("registration-policy-notice").performFirstLinkClick {
                (it.item as? LinkAnnotation.Clickable)?.tag == requirement.policyId
            }
            compose.onNodeWithTag("legal-document-${requirement.policyId}").assertExists()
            compose.clickEntry("entry-back")
        }
        compose.onAllNodes(hasSetTextAction() and hasText("Password"))[0].performScrollTo().performTextReplacement("Example1!")
        compose.onNode(hasSetTextAction() and hasText("Confirm password")).performScrollTo().performTextReplacement("Example1!")
        compose.onNodeWithTag("entry-login-next").performSemanticsAction(SemanticsActions.OnClick)
        compose.waitUntil(10_000) { attempts.size == 1 }
        compose.onNodeWithTag("entry-login-next").performSemanticsAction(SemanticsActions.OnClick)
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-registration-receipt") }
        assertEquals(2, attempts.size)
        assertEquals(attempts[0], attempts[1])
        compose.onNodeWithTag("entry-verified-session").assertDoesNotExist()
    }
}
