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
import com.ibeseech.app.feature.entry.DeviceLocationRefresh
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
    fun approximatePermissionClearsAFreshPreciseLocationBeforeRefreshCooldown() {
        runBlocking {
            val instrumentation = InstrumentationRegistry.getInstrumentation()
            val context = instrumentation.targetContext
            instrumentation.uiAutomation.grantRuntimePermission(context.packageName, Manifest.permission.ACCESS_COARSE_LOCATION)
            assertTrue(hasDatingLocationPermission(context))
            assertFalse(hasPreciseDatingLocationPermission(context))

            val now = Instant.now()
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
                    location = deviceCity,
                    usableDatingLocation = true,
                    discoveryEligible = false,
                    realLocation = true,
                    preciseLocation = true,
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
                        state.copy(revision = 4, deviceCity = null, location = null, usableDatingLocation = false)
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
            assertNull(editor.snapshot?.location)
        }
    }

    @Test
    fun explicitRefreshKeepsTheSavedDeviceCityDuringCooldown() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        instrumentation.uiAutomation.grantRuntimePermission(context.packageName, Manifest.permission.ACCESS_COARSE_LOCATION)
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
        val state =
            DatingPreferences(
                revision = 3,
                policy = DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, listOf("radius"), emptyList(), emptyList()),
                answers = emptyMap(),
                preferences = JsonObject(emptyMap()),
                syntheticLocation = false,
                location = device,
                usableDatingLocation = true,
                discoveryEligible = false,
                realLocation = true,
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
                        continueWhenLocated = autoContinue.value,
                    )
                }
            }
        }
        compose.waitUntil(10_000) { editor.snapshot != null }
        compose.onNodeWithText("Current location: Device City").assertExists()
        compose.onNodeWithText("Refresh location").performScrollTo().performClick()
        val message = "Your device location is saved. You can continue, or try refreshing again in a few minutes."
        compose.waitUntil(10_000) { compose.onAllNodesWithText(message).fetchSemanticsNodes().size == 1 }
        compose.onNodeWithText("Next").assertIsEnabled()
        compose.runOnIdle { assertEquals(listOf("deviceChallenge"), mutations) }
        compose.runOnIdle { autoContinue.value = true }
        compose.onNodeWithText("Refresh location").performScrollTo().performClick()
        compose.runOnIdle { assertTrue(continued) }
    }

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
                server = server.copy(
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

    @Test
    fun deniedPermissionOffersAppSettingsAndNoCityOverride() {
        val app = InstrumentationRegistry.getInstrumentation().targetContext
        var opened: Intent? = null
        var grantApproximate = false
        var permissionGranted = false
        val permissionContext =
            object : ContextWrapper(app) {
                override fun checkPermission(
                    permission: String,
                    pid: Int,
                    uid: Int,
                ): Int = checkSelfPermission(permission)

                override fun checkSelfPermission(permission: String): Int =
                    if (permissionGranted && permission == Manifest.permission.ACCESS_COARSE_LOCATION) {
                        PackageManager.PERMISSION_GRANTED
                    } else {
                        PackageManager.PERMISSION_DENIED
                    }

                override fun startActivity(intent: Intent) {
                    opened = intent
                }
            }
        val resultOwner =
            object : ActivityResultRegistryOwner {
                override val activityResultRegistry =
                    object : ActivityResultRegistry() {
                        override fun <I, O> onLaunch(
                            requestCode: Int,
                            contract: ActivityResultContract<I, O>,
                            input: I,
                            options: ActivityOptionsCompat?,
                        ) {
                            assertEquals(
                                listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION),
                                (input as Array<*>).toList(),
                            )
                            permissionGranted = grantApproximate
                            dispatchResult(
                                requestCode,
                                mapOf(
                                    Manifest.permission.ACCESS_FINE_LOCATION to false,
                                    Manifest.permission.ACCESS_COARSE_LOCATION to grantApproximate,
                                ),
                            )
                        }
                    }
            }
        val policy = DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, listOf("radius"), emptyList(), emptyList())
        val snapshot = DatingPreferences(0, policy, emptyMap(), JsonObject(emptyMap()), false, null, false, false, realLocation = true)
        val city =
            DatingCity(
                "device-city",
                "Device City",
                source = "foreground",
                observedAt = Instant.now().toString(),
                expiresAt = Instant.now().plusSeconds(3600).toString(),
                precision = "approximate",
            )
        val fix = JsonObject(mapOf("challenge" to JsonPrimitive("fixture-nonce")))
        val editor =
            DatingPreferenceEditor(acquireFix = { _, nonce, precise ->
                assertEquals("fixture-nonce", nonce)
                assertFalse(precise)
                fix
            }) { mutation ->
                when (mutation?.field) {
                    null -> snapshot
                    "deviceChallenge" -> snapshot.copy(challenge = "fixture-nonce")
                    "deviceFix" -> snapshot.copy(deviceCity = city, location = city, usableDatingLocation = true)
                    else -> error("Unexpected mutation")
                }
            }
        compose.setContent {
            CompositionLocalProvider(LocalContext provides permissionContext, LocalActivityResultRegistryOwner provides resultOwner) {
                FoundationLocale(AppLanguage.ENGLISH) {
                    IbeseechTheme(dark = true) {
                        DatingPreferencesScreen(
                            editor,
                            rememberCoroutineScope(),
                            onBack = {},
                            onRecheck = {},
                            onNext = {},
                            locationOnly = true,
                        )
                    }
                }
            }
        }
        compose.waitUntil(10_000) { editor.snapshot != null }
        compose.onNodeWithText("Use device location").performScrollTo().performClick()
        compose.onNodeWithText("Next").assertDoesNotExist()
        compose.onNodeWithText("Search cities").assertDoesNotExist()
        compose.onNodeWithTag("dating-location-permission-settings").performScrollTo().performClick()
        compose.runOnIdle {
            assertEquals(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, opened?.action)
            grantApproximate = true
        }
        compose.onNodeWithText("Use device location").performScrollTo().performClick()
        compose.waitUntil(10_000) { editor.snapshot?.deviceCity == city }
        compose.onNodeWithTag("dating-location-permission-settings").assertDoesNotExist()
        compose.onNodeWithText("Next").assertIsEnabled()
    }

    @Test
    fun staleLocationRequestsADeviceFixAndLeavesAFreshFixAlone() =
        runBlocking {
            val instrumentation = InstrumentationRegistry.getInstrumentation()
            val context = instrumentation.targetContext
            instrumentation.uiAutomation.grantRuntimePermission(context.packageName, Manifest.permission.ACCESS_COARSE_LOCATION)
            val now = Instant.now()
            val stale =
                DatingCity(
                    "device-city",
                    "Device City",
                    "foreground",
                    now.minusSeconds(1).toString(),
                    now.minusSeconds(86_401).toString(),
                    "approximate",
                )
            val fresh =
                stale.copy(expiresAt = now.plusSeconds(82_800).toString(), observedAt = now.minusSeconds(3600).toString())
            val policy = DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, listOf("radius"), emptyList(), emptyList())
            var state =
                DatingPreferences(
                    0,
                    policy,
                    emptyMap(),
                    JsonObject(emptyMap()),
                    false,
                    stale,
                    true,
                    false,
                    realLocation = true,
                    deviceCity = stale,
                )
            val mutations = mutableListOf<String>()
            val fix = JsonObject(mapOf("challenge" to JsonPrimitive("fixture-nonce")))
            val editor =
                DatingPreferenceEditor(acquireFix = { _, nonce, _ ->
                    assertEquals("fixture-nonce", nonce)
                    fix
                }) { mutation ->
                    if (mutation != null) {
                        mutations.add(mutation.field)
                        state =
                            when (mutation.field) {
                                "deviceChallenge" -> {
                                    assertEquals(JsonPrimitive("automatic"), mutation.value)
                                    state.copy(challenge = "fixture-nonce")
                                }

                                "deviceFix" -> {
                                    assertEquals(fix, mutation.value)
                                    state.copy(location = fresh, deviceCity = fresh, challenge = null)
                                }

                                else -> {
                                    error("Unexpected command")
                                }
                            }
                    }
                    state
                }
            editor.resume()
            assertEquals(DeviceLocationRefresh.Updated, editor.refreshDevice(context, explicit = false))
            assertEquals(DeviceLocationRefresh.Deferred, editor.refreshDevice(context, explicit = false))
            assertEquals(listOf("deviceChallenge", "deviceFix"), mutations)
            assertTrue(editor.snapshot?.hasUsableDeviceLocation(context) == true)
        }
}
