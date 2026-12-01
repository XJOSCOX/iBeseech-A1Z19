package com.ibeseech.app

import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.feature.entry.DatingCity
import com.ibeseech.app.feature.entry.DatingPreferenceEditor
import com.ibeseech.app.feature.entry.DatingPreferencePolicy
import com.ibeseech.app.feature.entry.DatingPreferences
import com.ibeseech.app.feature.entry.DatingPreferencesScreen
import com.ibeseech.app.feature.entry.OnboardingProgress
import kotlinx.serialization.json.JsonObject
import org.junit.Rule
import org.junit.Test

class DatingPreferencesUiTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun manualCityIsUsableWithoutPermissionAndChangingUnitPreservesTheRadius() {
        val policy = DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, listOf("radius"), emptyList(), emptyList())
        val city = DatingCity("fixture-city", "Fixture City")
        var state = DatingPreferences(0, policy, emptyMap(), JsonObject(emptyMap()), true, null, false, listOf(city), false)
        val editor =
            DatingPreferenceEditor { mutation ->
                if (mutation?.field == "city") {
                    state = state.copy(revision = state.revision + 1, location = city.copy(source = "manual"), usableDatingLocation = true)
                } else if (mutation != null) {
                    state =
                        state.copy(
                            revision = state.revision + 1,
                            preferences = JsonObject(state.preferences + (mutation.field to mutation.value)),
                        )
                }
                state
            }
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme(dark = true) {
                    DatingPreferencesScreen(
                        editor,
                        rememberCoroutineScope(),
                        onBack = {},
                        onRecheck = {},
                        progress = OnboardingProgress(17, 23, "biography", false),
                    )
                }
            }
        }
        compose.waitUntil(10_000) { editor.snapshot != null }
        compose.onNodeWithText("Preferences").assertExists()
        compose.onNodeWithText("Progress 17/23").assertExists()
        compose.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsActions.SetProgress)).assertCountEquals(2)
        compose.onNodeWithText("Fixture City").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        compose.waitUntil(10_000) { editor.snapshot?.usableDatingLocation == true }
        compose.onNodeWithText("Current city: Fixture City").assertExists()
        compose.onNodeWithText("25 mi").assertExists()
        compose.onNodeWithText("Kilometers").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        compose.waitUntil(10_000) { editor.snapshot?.unit == "km" }
        compose.onNodeWithText("40 km").assertExists()
    }
}
