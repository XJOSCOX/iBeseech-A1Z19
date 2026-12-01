package com.ibeseech.app

import android.Manifest
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.test.platform.app.InstrumentationRegistry
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.feature.entry.DatingCity
import com.ibeseech.app.feature.entry.DatingPreferenceEditor
import com.ibeseech.app.feature.entry.DatingPreferencePolicy
import com.ibeseech.app.feature.entry.DatingPreferences
import com.ibeseech.app.feature.entry.DatingPreferencesScreen
import com.ibeseech.app.feature.entry.DeviceLocationRefresh
import com.ibeseech.app.feature.entry.OnboardingProgress
import com.ibeseech.app.feature.entry.hasDatingLocationPermission
import com.ibeseech.app.feature.entry.hasPreciseDatingLocationPermission
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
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
    fun approximatePermissionClearsAFreshPreciseLocationBeforeRefreshCooldown() {
        runBlocking {
            val instrumentation = InstrumentationRegistry.getInstrumentation()
            val context = instrumentation.targetContext
            instrumentation.uiAutomation.grantRuntimePermission(context.packageName, Manifest.permission.ACCESS_COARSE_LOCATION)
            assertTrue(hasDatingLocationPermission(context))
            assertFalse(hasPreciseDatingLocationPermission(context))

            val now = Instant.now()
            val manualCity = DatingCity("manual-city", "Manual City", source = "manual")
            val deviceCity =
                DatingCity(
                    "device-city",
                    "Device City",
                    observedAt = now.toString(),
                    expiresAt = now.plusSeconds(3600).toString(),
                    precision = "precise",
                )
            val state =
                DatingPreferences(
                    revision = 3,
                    policy = DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, listOf("radius"), emptyList(), emptyList()),
                    answers = emptyMap(),
                    preferences = JsonObject(emptyMap()),
                    syntheticLocation = false,
                    location = manualCity,
                    usableDatingLocation = true,
                    cities = emptyList(),
                    discoveryEligible = false,
                    realLocation = true,
                    preciseLocation = true,
                    manualCity = manualCity,
                    deviceCity = deviceCity,
                    automaticRefreshAfter = now.plusSeconds(900).toString(),
                )
            val mutations = mutableListOf<String>()
            val editor =
                DatingPreferenceEditor { mutation ->
                    if (mutation == null) {
                        state
                    } else {
                        mutations.add(mutation.field)
                        assertEquals(JsonPrimitive(true), mutation.value)
                        state.copy(revision = 4, deviceCity = null)
                    }
                }

            editor.resume()
            assertFalse(state.hasUsableDeviceLocation(context))
            assertTrue(state.copy(deviceCity = deviceCity.copy(precision = "approximate")).hasUsableDeviceLocation(context))
            assertFalse(
                state
                    .copy(deviceCity = deviceCity.copy(precision = "approximate", expiresAt = now.minusSeconds(1).toString()))
                    .hasUsableDeviceLocation(context),
            )
            assertEquals(DeviceLocationRefresh.Deferred, editor.refreshDevice(context, explicit = false))
            assertEquals(listOf("clearDevice"), mutations)
            assertNull(editor.snapshot?.deviceCity)
            assertEquals(manualCity, editor.snapshot?.location)
        }
    }

    @Test
    fun explicitRefreshAdoptsTheSavedDeviceCityDuringCooldownAndKeepsNextEnabled() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        instrumentation.uiAutomation.grantRuntimePermission(context.packageName, Manifest.permission.ACCESS_COARSE_LOCATION)
        val manual = DatingCity("manual-city", "Manual City", source = "manual")
        val device =
            DatingCity(
                "device-city",
                "Device City",
                source = "device",
                expiresAt = Instant.now().plusSeconds(3600).toString(),
                precision = "approximate",
            )
        val autoContinue = mutableStateOf(false)
        var continued = false
        var state =
            DatingPreferences(
                revision = 3,
                policy = DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, listOf("radius"), emptyList(), emptyList()),
                answers = emptyMap(),
                preferences = JsonObject(emptyMap()),
                syntheticLocation = false,
                location = manual,
                usableDatingLocation = true,
                cities = emptyList(),
                discoveryEligible = false,
                realLocation = true,
                manualCity = manual,
                deviceCity = device,
            )
        val mutations = mutableListOf<String>()
        val editor =
            DatingPreferenceEditor { mutation ->
                if (mutation != null) {
                    mutations.add(mutation.field)
                    when (mutation.field) {
                        "deviceChallenge" -> {
                            assertEquals(JsonPrimitive("explicit"), mutation.value)
                        }

                        "manualCity" -> {
                            assertEquals(JsonNull, mutation.value)
                            state = state.copy(revision = 4, location = device, manualCity = null)
                        }

                        else -> {
                            error("Unexpected mutation")
                        }
                    }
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
                        locationOnly = true,
                        deviceOnly = true,
                        continueWhenLocated = autoContinue.value,
                    )
                }
            }
        }
        compose.waitUntil(10_000) { editor.snapshot != null }
        compose.onNodeWithText("Current city: Manual City").assertExists()
        compose.onNodeWithText("Refresh location").performScrollTo().performClick()
        compose.waitUntil(10_000) { editor.snapshot?.location == device }
        compose.onNodeWithText("Current city: Device City").assertExists()
        compose.onNodeWithText("Refresh location").performScrollTo().performClick()
        val message = "Your device location is saved. You can continue, or try refreshing again in a few minutes."
        compose.waitUntil(10_000) { compose.onAllNodesWithText(message).fetchSemanticsNodes().size == 1 }
        compose.onNodeWithText("Next").assertIsEnabled()
        compose.runOnIdle { assertEquals(listOf("deviceChallenge", "manualCity", "deviceChallenge"), mutations) }
        compose.runOnIdle { autoContinue.value = true }
        compose.onNodeWithText("Refresh location").performScrollTo().performClick()
        compose.runOnIdle { assertTrue(continued) }
    }

    @Test
    fun onlyAgeAndDistanceAppearInOrderAndChangingUnitPreservesTheRadius() {
        val policy = DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, listOf("radius"), listOf("smoking"), emptyList())
        val city = DatingCity("fixture-city", "Fixture City")
        var state =
            DatingPreferences(
                revision = 0,
                policy = policy,
                answers = mapOf("datingPreference" to "women"),
                preferences = JsonObject(mapOf("ageRange" to JsonArray(listOf(JsonPrimitive(24), JsonPrimitive(40))))),
                syntheticLocation = true,
                location = null,
                usableDatingLocation = false,
                cities = listOf(city),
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
    fun manualCityCanBeSetOnTheSeparateLocationScreen() {
        val policy = DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, listOf("radius"), emptyList(), emptyList())
        val city = DatingCity("fixture-city", "Fixture City")
        var state = DatingPreferences(0, policy, emptyMap(), JsonObject(emptyMap()), true, null, false, listOf(city), false)
        val editor =
            DatingPreferenceEditor { mutation ->
                if (mutation?.field == "city") {
                    state = state.copy(revision = state.revision + 1, location = city.copy(source = "manual"), usableDatingLocation = true)
                }
                state
            }
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme(dark = true) {
                    DatingPreferencesScreen(editor, rememberCoroutineScope(), onBack = {}, onRecheck = {}, locationOnly = true)
                }
            }
        }
        compose.waitUntil(10_000) { editor.snapshot != null }
        compose.onNodeWithText("Preferred age range").assertDoesNotExist()
        compose.onNodeWithText("25 mi").assertDoesNotExist()
        compose.onNodeWithText("Fixture City").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        compose.waitUntil(10_000) { editor.snapshot?.usableDatingLocation == true }
        compose.onNodeWithText("Current city: Fixture City").assertExists()
    }
}
