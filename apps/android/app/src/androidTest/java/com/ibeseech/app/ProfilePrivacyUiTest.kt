package com.ibeseech.app

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.feature.entry.GenuineVerification
import com.ibeseech.app.feature.entry.ProfilePrivacy
import com.ibeseech.app.feature.entry.ProfilePrivacyEditor
import com.ibeseech.app.feature.entry.ProfilePrivacyScreen
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class ProfilePrivacyUiTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun verificationLossKeepsStrictVisibilityUntilTheMemberTurnsItOff() {
        var server = ProfilePrivacy(1, 0, "standard", true, false, setOf("online"), listOf("online"), emptyMap(), false)
        val editor =
            ProfilePrivacyEditor { change ->
                if (change != null) server = server.copy(revision = server.revision + 1, verifiedOnly = change.verifiedOnly)
                server
            }
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme(dark = false) {
                    ProfilePrivacyScreen(editor, verificationStatus = { GenuineVerification.Unverified }) {}
                }
            }
        }
        val control = compose.onNodeWithText("Only identity-verified members can see me")
        control.performScrollTo()
        compose.onNodeWithText("This limit is still on.", substring = true).assertExists()
        compose.runOnIdle {
            assertTrue(server.verifiedOnly)
            assertEquals(0, server.revision)
        }
        control.performSemanticsAction(SemanticsActions.OnClick)
        control.assertIsNotEnabled()
        compose.runOnIdle {
            assertEquals(false, server.verifiedOnly)
            assertEquals(setOf("online"), server.shown)
        }
    }

    @Test
    fun pauseAndOptionalFieldsAreReflectedInPrivatePreview() {
        val prompts = (1..5).map { "prompt$it" }.toSet()
        var server =
            ProfilePrivacy(
                1,
                0,
                "standard",
                false,
                false,
                prompts + setOf("languages", "height"),
                listOf("occupation", "languages", "height") + prompts,
                mapOf("languages" to "lang_en", "height" to "175 cm", "firstName" to "Fixture Name") +
                    prompts.associateWith { "Saved prompt" },
                false,
            )
        val editor =
            ProfilePrivacyEditor { change ->
                if (change != null) {
                    val preview = server.preview + if ("occupation" in change.shown) mapOf("occupation" to "Fixture role") else emptyMap()
                    server =
                        server.copy(
                            revision = server.revision + 1,
                            mode = change.mode,
                            verifiedOnly = change.verifiedOnly,
                            paused = change.paused,
                            shown = change.shown,
                            preview = preview,
                        )
                }
                server
            }
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme(dark = true) { ProfilePrivacyScreen(editor) {} }
            }
        }
        compose.onNodeWithText("Profile prompt", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Matches only").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        compose.onNodeWithText("Verified only").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        compose.runOnIdle {
            assertEquals("matches", editor.snapshot?.mode)
            assertTrue(editor.snapshot?.verifiedOnly == true)
        }
        compose.onNodeWithText("Pause profile").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        compose.onNodeWithText("Resume profile").assertExists()
        compose.onNodeWithText("Occupation").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        compose.onNodeWithText("Profile preview").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        val positions =
            listOf("Fixture Name", "175 cm", "English", "Fixture role").map {
                compose.onNodeWithText(it).getUnclippedBoundsInRoot().top
            }
        assertTrue(positions.zipWithNext().all { (above, below) -> above < below })
        compose.onNodeWithText("Saved prompt").assertDoesNotExist()
        compose.runOnIdle { assertTrue(server.shown.containsAll(prompts)) }
    }
}
