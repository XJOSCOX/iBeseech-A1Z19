package com.ibeseech.app

import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.feature.entry.CurrentLocation
import com.ibeseech.app.feature.entry.DatingLocation
import com.ibeseech.app.feature.entry.DatingMode
import com.ibeseech.app.feature.entry.DatingPreferenceEditor
import com.ibeseech.app.feature.entry.DatingPreferencePolicy
import com.ibeseech.app.feature.entry.DatingPreferences
import com.ibeseech.app.feature.entry.DeviceObservation
import com.ibeseech.app.feature.entry.DiscoveryLocationValues
import com.ibeseech.app.feature.entry.DiscoveryProfile
import com.ibeseech.app.feature.entry.ForegroundLocationDevice
import com.ibeseech.app.feature.entry.HomeLocation
import com.ibeseech.app.feature.entry.LocationCoordinator
import com.ibeseech.app.feature.entry.LocationIssue
import com.ibeseech.app.feature.entry.LocationKind
import com.ibeseech.app.feature.entry.LocationManagementScreen
import com.ibeseech.app.feature.entry.LocationPermission
import com.ibeseech.app.feature.entry.LocationPolicy
import com.ibeseech.app.feature.entry.LocationQuality
import com.ibeseech.app.feature.entry.LocationRadius
import com.ibeseech.app.feature.entry.LocationResult
import com.ibeseech.app.feature.entry.LocationRevisions
import com.ibeseech.app.feature.entry.LocationSnapshot
import com.ibeseech.app.feature.entry.LocationTrip
import com.ibeseech.app.feature.entry.LocationTripPrompt
import com.ibeseech.app.feature.entry.OnboardingDraft
import com.ibeseech.app.feature.entry.OnboardingField
import com.ibeseech.app.feature.entry.OnboardingProgress
import com.ibeseech.app.feature.entry.ProfileReview
import com.ibeseech.app.feature.entry.ProfileReviewScreen
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.time.Instant

class LocationManagementUiTest {
    @get:Rule
    val compose = createComposeRule()
    private val radius = DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, emptyList(), emptyList(), emptyList())
    private val instant = Instant.parse("2026-12-03T10:00:00Z")
    private val saved =
        LocationSnapshot(
            LocationPolicy(15, false, true, false),
            CurrentLocation(LocationQuality.Saved, "Fixture District", 1_850, instant.plusSeconds(82_500).toString(), "approximate"),
            dating = DatingLocation(DatingMode.Ask, LocationKind.Current, "Fixture District"),
            radius = LocationRadius(25, "mi", radius),
            remoteSlots = 0,
            revisions = LocationRevisions(2, 3, 4),
            lastSuccessfulAt = instant.minusSeconds(10).toString(),
        )
    private val devicePermission = mutableStateOf(LocationPermission.Approximate)
    private val device =
        object : ForegroundLocationDevice {
            override fun permission() = devicePermission.value

            override suspend fun acquire(
                startedAt: Long,
                timeoutMillis: Long,
                cacheAllowed: Boolean,
                preciseAllowed: Boolean,
            ) = DeviceObservation.Failure(LocationIssue.NoFix)
        }

    @Test
    fun savedLocationContinuesToReviewAndLocationEditsReturnToCompletion() {
        var stored = saved
        val reviewPage = mutableStateOf(false)
        val done = mutableStateOf(false)
        val requested = mutableListOf<String>()
        val editor =
            DatingPreferenceEditor {
                DatingPreferences(0, radius, emptyMap(), JsonObject(emptyMap()), false, null, false, false)
            }
        val location =
            LocationCoordinator(device, { command ->
                command?.let {
                    requested.add(it.action)
                    when (it.action) {
                        "deferHome" -> {
                            stored = stored.copy(homeDeferred = true, revisions = stored.revisions.copy(choice = 4))
                        }

                        "setMode" -> {
                            assertEquals(JsonPrimitive("home"), it.value["mode"])
                            stored =
                                stored.copy(
                                    dating = stored.dating.copy(mode = DatingMode.Home),
                                    revisions = stored.revisions.copy(choice = 5),
                                )
                        }
                    }
                }
                LocationResult("ok", stored, challenge = "fixture-proof", serverTime = instant)
            }, clock = { 1_000 }, now = { instant })
        val draft =
            OnboardingDraft(
                1,
                1,
                listOf(OnboardingField("firstName", 40, true)),
                mapOf("firstName" to "Fixture"),
                OnboardingProgress(1, 1, null, false),
            )
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme {
                    LaunchedEffect(location) { location.runForeground() }
                    if (reviewPage.value) {
                        ProfileReviewScreen(
                            access = { token ->
                                ProfileReview(
                                    draft,
                                    emptyList(),
                                    2,
                                    2,
                                    "Fixture District",
                                    null,
                                    true,
                                    true,
                                    token != null,
                                    "a".repeat(64),
                                    locationManagement = stored,
                                )
                            },
                            onBack = { reviewPage.value = false },
                            onEditField = { _, _ -> },
                            onLocation = { reviewPage.value = false },
                            onCompleted = { done.value = true },
                            onRecheck = {},
                            location = location,
                        )
                    } else {
                        LocationManagementScreen(location, editor, {}, { reviewPage.value = true }, onRecheck = {})
                    }
                }
            }
        }
        compose.waitUntil(5_000) { location.usable && editor.canEdit && !location.busy }
        compose.onNodeWithTag("location-current-state").assertExists()
        compose.onNodeWithText("Approximate location").assertExists()
        compose.onNodeWithTag("location-last-updated").assertExists()
        compose.onNodeWithTag("location-observation-age").assertExists()
        compose.runOnIdle {
            devicePermission.value = LocationPermission.None
            location.recheckPermission()
        }
        compose.waitUntil(5_000) { location.permission == LocationPermission.None }
        compose.onNodeWithTag("dating-preferences-next").assertIsNotEnabled()
        compose.runOnIdle {
            devicePermission.value = LocationPermission.Approximate
            location.recheckPermission()
        }
        compose.waitUntil(5_000) { location.permission == LocationPermission.Approximate && location.usable && !location.busy }
        compose.onNodeWithTag("location-defer-home").performScrollTo().performClick()
        compose.waitUntil(5_000) { location.snapshot?.homeDeferred == true && !location.busy }
        compose.onNodeWithTag("dating-preferences-next").performClick()
        compose.onNodeWithText("Home area deferred").performScrollTo().assertExists()
        compose.onNodeWithTag("member-edit-dating-location").performScrollTo().performClick()
        compose.onNodeWithTag("location-dating-mode").performScrollTo().performClick()
        compose.onNodeWithTag("location-mode-Ask").assertIsSelected().performClick()
        compose.runOnIdle { assertTrue("setMode" !in requested) }
        compose.onNodeWithTag("location-dating-mode").performClick()
        compose.onNodeWithTag("location-mode-Home").performClick()
        compose.waitUntil(5_000) { location.snapshot?.dating?.mode == DatingMode.Home && !location.busy }
        compose.onNodeWithTag("dating-preferences-next").performClick()
        compose.onNodeWithTag("member-complete-profile").performClick()
        compose.waitUntil(5_000) { done.value }
        assertTrue("deferHome" in requested && "setMode" in requested)
    }

    @Test
    fun permanentMovePreviewsCityAndSavesTheConfirmedPrivateLabel() {
        var stored =
            saved.copy(
                current = saved.current.copy(state = LocationQuality.Fresh, label = "Austin (US-TX)", ageSeconds = 0),
                home = HomeLocation("US"),
            )
        val editor =
            DatingPreferenceEditor {
                DatingPreferences(0, radius, emptyMap(), JsonObject(emptyMap()), false, null, false, false)
            }
        val location =
            LocationCoordinator(device, { command ->
                if (command?.action == "relocateHome") {
                    assertEquals(JsonPrimitive(3), command.value["currentRevision"])
                    stored = stored.copy(home = HomeLocation("Austin (US-TX)"))
                }
                LocationResult("ok", stored, serverTime = instant)
            }, clock = { 1_000 }, now = { instant })
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme {
                    LaunchedEffect(location) { location.runForeground() }
                    LocationManagementScreen(location, editor, {}, onRecheck = {})
                }
            }
        }
        compose.waitUntil(5_000) { location.quality == LocationQuality.Fresh && !location.busy }
        compose.onNodeWithText("United States").performScrollTo().assertExists()
        compose.onNodeWithText("Confirm a permanent move").performScrollTo().performClick()
        compose.onNodeWithText("Set Austin, TX as the area where you normally live?").assertExists()
        compose.runOnIdle {
            stored = stored.copy(revisions = stored.revisions.copy(current = 3))
            location.sync()
        }
        compose.waitUntil(5_000) { location.snapshot?.revisions?.current == 3L && !location.busy }
        compose.onNodeWithTag("location-confirm-home-dialog").assertIsNotEnabled()
        compose.onNodeWithText("Cancel").performClick()
        compose.onNodeWithText("Confirm a permanent move").performScrollTo().performClick()
        compose.onNodeWithTag("location-confirm-home-dialog").performClick()
        compose.waitUntil(5_000) { location.snapshot?.home?.area == "Austin (US-TX)" }
        compose.onNodeWithText("Austin, TX").performScrollTo().assertExists()
    }

    @Test
    fun discoveryShowsOnlyThePublishedDistanceBandBelowTheCity() {
        val distance = mutableStateOf<Int?>(15)
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme {
                    DiscoveryLocationValues(
                        DiscoveryProfile("fixture", "Fixture", 25, emptyList(), "Austin (US-TX)", distance.value),
                        kilometres = false,
                    )
                }
            }
        }
        val city = compose.onNodeWithText("Austin")
        val band = compose.onNodeWithText("Within 15 miles")
        assertTrue(band.getUnclippedBoundsInRoot().top >= city.getUnclippedBoundsInRoot().bottom)
        compose.runOnIdle { distance.value = null }
        city.assertExists()
        band.assertDoesNotExist()
    }

    @Test
    fun travelPromptRecordsTheChosenOriginOnTheAccount() {
        var stored =
            saved.copy(
                current = saved.current.copy(state = LocationQuality.Fresh, ageSeconds = 900),
                home = HomeLocation("Fixture Home"),
                trip = LocationTrip(),
                dating = DatingLocation(DatingMode.Ask, LocationKind.Home, "Fixture Home"),
            )
        val coordinator =
            LocationCoordinator(device, { request ->
                if (request?.action == "chooseTrip") {
                    assertEquals(JsonPrimitive("current"), request.value["mode"])
                    stored =
                        stored.copy(
                            trip = LocationTrip(DatingMode.Current),
                            dating = stored.dating.copy(kind = LocationKind.Current, area = "Fixture District"),
                        )
                }
                LocationResult("ok", stored)
            }, clock = { 1_000 }, now = { instant })
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme {
                    LaunchedEffect(coordinator) { coordinator.runForeground() }
                    LocationTripPrompt(coordinator)
                }
            }
        }
        compose.waitUntil(5_000) { coordinator.snapshot?.trip != null }
        compose.onNodeWithText("Are you traveling?").assertExists()
        compose.onNodeWithTag("location-trip-current").performClick()
        compose.waitUntil(5_000) { coordinator.snapshot?.trip?.choice == DatingMode.Current }
        compose.onNodeWithText("Are you traveling?").assertDoesNotExist()
        assertEquals(LocationKind.Current, coordinator.snapshot?.dating?.kind)
    }
}
