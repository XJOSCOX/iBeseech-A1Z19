package com.ibeseech.app

import android.Manifest
import android.content.ContextWrapper
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.Settings
import androidx.activity.compose.LocalActivityResultRegistryOwner
import androidx.activity.result.ActivityResultRegistry
import androidx.activity.result.ActivityResultRegistryOwner
import androidx.activity.result.contract.ActivityResultContract
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.core.app.ActivityOptionsCompat
import androidx.test.platform.app.InstrumentationRegistry
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.feature.entry.DatingCity
import com.ibeseech.app.feature.entry.DatingPreferenceEditor
import com.ibeseech.app.feature.entry.DatingPreferenceMutation
import com.ibeseech.app.feature.entry.DatingPreferencePolicy
import com.ibeseech.app.feature.entry.DatingPreferences
import com.ibeseech.app.feature.entry.DatingPreferencesScreen
import com.ibeseech.app.feature.entry.OnboardingProgress
import com.ibeseech.app.feature.entry.hasDatingLocationPermission
import com.ibeseech.app.feature.entry.hasPreciseDatingLocationPermission
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.time.Instant

class DatingPreferencesUiTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun onlyAgeAndDistanceAppearInOrderAndChangingUnitPreservesTheRadius() {
        val policy = DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, listOf("radius"), listOf("smoking"), emptyList())
        var state =
            DatingPreferences(
                revision = 0,
                policy = policy,
                answers = mapOf("datingPreference" to "women"),
                preferences = JsonObject(mapOf("ageRange" to JsonArray(listOf(JsonPrimitive(24), JsonPrimitive(40))))),
                syntheticLocation = true,
                location = null,
                usableDatingLocation = false,
                discoveryEligible = false,
            )
        var continued = false
        val editor =
            DatingPreferenceEditor { mutation ->
                if (mutation != null) {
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
                        onNext = { continued = true },
                        progress = OnboardingProgress(17, 23, "biography", false),
                    )
                }
            }
        }
        compose.waitUntil(10_000) { editor.snapshot != null }
        compose.onNodeWithText("Preferences").assertExists()
        compose.onNodeWithText("Progress 17/23").assertExists()
        compose.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsActions.SetProgress)).assertCountEquals(2)
        compose.onNodeWithText("25 mi").assertDoesNotExist()
        val skip = compose.onNodeWithText("Skip for now").fetchSemanticsNode().boundsInRoot
        val next = compose.onNodeWithText("Next").fetchSemanticsNode().boundsInRoot
        assertTrue(skip.top >= next.bottom)
        compose.onNodeWithText("Next").performClick()
        compose.onNodeWithText("Skip for now").assertDoesNotExist()
        compose.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsActions.SetProgress)).assertCountEquals(1)
        compose.onNodeWithText("Preferred age range").assertDoesNotExist()
        compose.onNodeWithText("Women").assertDoesNotExist()
        compose.onNodeWithText("Smoking habits").assertDoesNotExist()
        compose.onNodeWithText("Fixture City").assertDoesNotExist()
        compose.onNodeWithText("Flexible").assertDoesNotExist()
        compose.onNodeWithText("25 mi").assertExists()
        compose.onNodeWithText("Kilometers").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        compose.waitUntil(10_000) { editor.snapshot?.unit == "km" }
        compose.onNodeWithText("40 km").assertExists()
        compose.onNodeWithText("Next").performClick()
        compose.waitUntil(10_000) { continued }
    }

    @Test
    fun onboardingLeavesTheDefaultUnsetAndSavesAnExplicitSliderChoice() {
        val restart = mutableStateOf(false)
        val policy = DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, listOf("radius"), emptyList(), emptyList())
        var server = DatingPreferences(0, policy, emptyMap(), JsonObject(emptyMap()), false, null, false, false)
        val writes = mutableListOf<DatingPreferenceMutation>()
        val transport: suspend (DatingPreferenceMutation?) -> DatingPreferences = { mutation ->
            if (mutation != null) {
                writes.add(mutation)
                server =
                    server.copy(
                        revision = server.revision + 1,
                        preferences = JsonObject(server.preferences + (mutation.field to mutation.value)),
                    )
            }
            server
        }
        val firstVisit = DatingPreferenceEditor(transport = transport)
        val secondVisit = DatingPreferenceEditor(transport = transport)
        var continuations = 0
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme(dark = true) {
                    key(restart.value) {
                        DatingPreferencesScreen(
                            if (restart.value) secondVisit else firstVisit,
                            rememberCoroutineScope(),
                            onBack = {},
                            onRecheck = {},
                            onNext = { continuations++ },
                        )
                    }
                }
            }
        }

        compose.waitUntil(10_000) { firstVisit.snapshot != null }
        compose.onNodeWithText("Next").performClick()
        compose.onNodeWithText("25 mi").assertExists()
        compose.onNodeWithText("Next").performClick()
        compose.runOnIdle {
            assertEquals(1, continuations)
            assertTrue(writes.isEmpty())
            assertNull(server.preferences["radius"])
            restart.value = true
        }

        compose.waitUntil(10_000) { secondVisit.snapshot != null }
        compose.onNodeWithText("Next").performClick()
        compose
            .onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.SetProgress))
            .performSemanticsAction(SemanticsActions.SetProgress) { change -> assertTrue(change(35f)) }
        compose.waitUntil(10_000) { secondVisit.snapshot?.preferences?.get("radius") == JsonPrimitive(35) }
        compose.onNodeWithText("Next").assertIsEnabled().performClick()
        compose.runOnIdle {
            assertEquals(2, continuations)
            assertEquals(1, writes.size)
            assertEquals("radius", writes.single().field)
            assertEquals(0, writes.single().revision)
            assertEquals(policy.version, writes.single().version)
            assertEquals(JsonPrimitive(35), writes.single().value)
            assertEquals(JsonPrimitive(35), server.preferences["radius"])
        }
    }
}
