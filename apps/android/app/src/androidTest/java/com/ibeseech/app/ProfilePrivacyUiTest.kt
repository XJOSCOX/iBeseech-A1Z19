package com.ibeseech.app

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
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
    fun pauseAndOptionalFieldsAreReflectedInPrivatePreview() {
        var server = ProfilePrivacy(1, 0, "standard", false, false, emptySet(), listOf("occupation"), emptyMap(), false)
        val editor =
            ProfilePrivacyEditor { change ->
                if (change != null) {
                    val preview = if ("occupation" in change.shown) mapOf("occupation" to "Fixture role") else emptyMap()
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
        compose.onNodeWithText("Fixture role").assertExists()
    }
}
