package com.ibeseech.app

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.util.Log
import android.view.accessibility.AccessibilityNodeInfo
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.platform.app.InstrumentationRegistry
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.feature.entry.AccountRouting
import com.ibeseech.app.feature.entry.ActiveSession
import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.CurrentLocation
import com.ibeseech.app.feature.entry.DatingLocation
import com.ibeseech.app.feature.entry.DatingMode
import com.ibeseech.app.feature.entry.DatingPreferencePolicy
import com.ibeseech.app.feature.entry.DeviceObservation
import com.ibeseech.app.feature.entry.EntryAuthApi
import com.ibeseech.app.feature.entry.EntrySessions
import com.ibeseech.app.feature.entry.ForegroundFix
import com.ibeseech.app.feature.entry.ForegroundLocationDevice
import com.ibeseech.app.feature.entry.LocationCommand
import com.ibeseech.app.feature.entry.LocationCoordinator
import com.ibeseech.app.feature.entry.LocationKind
import com.ibeseech.app.feature.entry.LocationPermission
import com.ibeseech.app.feature.entry.LocationPolicy
import com.ibeseech.app.feature.entry.LocationQuality
import com.ibeseech.app.feature.entry.LocationRadius
import com.ibeseech.app.feature.entry.LocationResult
import com.ibeseech.app.feature.entry.LocationRevisions
import com.ibeseech.app.feature.entry.LocationSnapshot
import com.ibeseech.app.feature.entry.LoginPreview
import com.ibeseech.app.feature.entry.OnboardingDraft
import com.ibeseech.app.feature.entry.OnboardingField
import com.ibeseech.app.feature.entry.OnboardingLocationStep
import com.ibeseech.app.feature.entry.OnboardingProgress
import com.ibeseech.app.feature.entry.OnboardingSection
import com.ibeseech.app.feature.entry.OnboardingSectionStore
import com.ibeseech.app.feature.entry.ProfileReview
import com.ibeseech.app.feature.entry.SessionCredentials
import com.ibeseech.app.feature.entry.SessionStorage
import com.ibeseech.app.feature.entry.hasDatingLocationPermission
import com.ibeseech.app.feature.entry.hasPreciseDatingLocationPermission
import com.ibeseech.app.feature.entry.rememberLocationPermissionActions
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import java.time.Instant
import java.util.UUID
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicInteger

class LocationPermissionNativeTest {
    @get:Rule
    val compose = createComposeRule()
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext

    @Test
    fun restoredMemberOnACleanInstallRequestsNativePermissionFromTheBlocker() {
        assertFalse(hasDatingLocationPermission(context))
        showRestoredMember()
        compose.onNodeWithTag("location-disclosure-dismiss").assertDoesNotExist()
        val summary = compose.onNodeWithText(context.getString(R.string.location_permission_disclosure_summary))
        val disclosure = compose.onNodeWithText(context.getString(R.string.location_permission_disclosure))
        disclosure.assertDoesNotExist()
        summary.performScrollTo().assertIsDisplayed()
        compose.onNodeWithTag("location-privacy-notice").assertDoesNotExist()
        compose.onNodeWithTag("location-privacy-help").performClick()
        compose.onNodeWithTag("location-privacy-notice").assertIsDisplayed()
        disclosure.performScrollTo().assertIsDisplayed()
        compose.onNodeWithText(context.getString(R.string.location_permission_details)).performScrollTo().assertIsDisplayed()
        assertTrue(findNative("permission_deny_button", "Don’t allow", "Don't allow") == null)
        compose.onNodeWithTag("location-privacy-confirm").performScrollTo().performClick()
        compose.onNodeWithTag("location-privacy-notice").assertDoesNotExist()
        compose.onNodeWithTag("discovery-location-enable").performScrollTo().performClick()
        tapNative("permission_deny_button", "Don’t allow", "Don't allow")
        compose.waitUntil(5_000) {
            findNative("permission_deny_button", "Don’t allow", "Don't allow") == null
        }
        compose.waitForIdle()
        assertFalse(hasDatingLocationPermission(context))
        assertTrue(findNative("permission_deny_button", "Don’t allow", "Don't allow") == null)
        compose.onNodeWithTag("discovery-location-access-required").assertIsDisplayed()
        val firstDenial = coarsePermissionFlags()
        assertTrue("Expected USER_SET after an explicit denial: $firstDenial", firstDenial.contains("USER_SET"))
        assertFalse("First denial must remain retryable: $firstDenial", firstDenial.contains("USER_FIXED"))

        // The permission activity can disappear before the requesting activity reaches RESUMED.
        val allowTag = "discovery-location-enable"
        compose.waitUntil(5_000) {
            compose.onAllNodes(hasTestTag(allowTag) and isEnabled()).fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithTag(allowTag).performScrollTo().performClick()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            tapNative("permission_deny_button", "Don’t allow", "Don't allow", "Deny", "Don’t allow again", "Don't allow again")
            compose.waitUntil(5_000) { coarsePermissionFlags().contains("USER_FIXED") }
            compose.waitUntil(5_000) {
                compose.onAllNodes(hasTestTag("location-access-open-settings")).fetchSemanticsNodes().isNotEmpty()
            }
            val settings = compose.onNodeWithTag("location-access-open-settings")
            settings.performScrollTo().assertIsDisplayed()
            compose.onNodeWithTag(allowTag).assertExists()
            assertFalse(hasDatingLocationPermission(context))
            settings.performClick()
            compose.waitUntil(5_000) {
                instrumentation.uiAutomation.rootInActiveWindow?.packageName == "com.android.settings"
            }
            // Simulate the OS grant while Settings is in front. Foreground resume must
            // observe the new grant without requiring another in-app permission attempt.
            instrumentation.uiAutomation.grantRuntimePermission(context.packageName, "android.permission.ACCESS_COARSE_LOCATION")
            pressNativeBack()
            compose.waitUntil(5_000) { compose.onAllNodes(hasTestTag("member-navigation")).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithTag("discovery-location-access-required").assertDoesNotExist()
        } else {
            tapNative("permission_allow_foreground_only_button", "Allow only while using the app", "While using the app")
            compose.waitUntil(5_000) { hasDatingLocationPermission(context) }
        }
    }

    private fun pressNativeBack() {
        val automation = instrumentation.uiAutomation
        automation.waitForIdle(100, 5_000)
        assertTrue("Android could not dispatch Back", automation.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK))
    }

    private fun coarsePermissionFlags(): String {
        val descriptor = instrumentation.uiAutomation.executeShellCommand("dumpsys package ${context.packageName}")
        return ParcelFileDescriptor.AutoCloseInputStream(descriptor).bufferedReader().useLines { lines ->
            lines
                .first { it.contains("android.permission.ACCESS_COARSE_LOCATION: granted=") }
                .trim()
                .also { Log.i("R2PermissionFixture", it) }
        }
    }

    @Test
    fun returningMemberWithRevokedPermissionGetsTheDedicatedDiscoveryGate() {
        assertFalse(hasDatingLocationPermission(context))
        showRestoredMember()
        compose.onNodeWithTag("discovery-location-access-required").assertIsDisplayed()
        compose.onNodeWithTag("dating-preferences-next").assertDoesNotExist()
        compose.onNodeWithTag("member-navigation").assertDoesNotExist()
        compose.onNodeWithTag("member-tab-Profile").assertDoesNotExist()
        compose.onNodeWithTag("discovery-location-enable").performScrollTo().performClick()
        compose.onNodeWithTag("location-privacy-notice").assertDoesNotExist()
        tapNative("permission_allow_foreground_only_button", "Allow only while using the app", "While using the app")
        compose.waitUntil(5_000) { hasDatingLocationPermission(context) }
        compose.waitForIdle()
        compose.onNodeWithTag("discovery-location-access-required").assertDoesNotExist()
        compose.onNodeWithTag("member-navigation").assertIsDisplayed()
    }

    @Test
    fun returningMemberWaitsForLocationProtocolThenOffersBothScopes() {
        assumeTrue(Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
        assertFalse(hasDatingLocationPermission(context))
        val response = CompletableDeferred<LocationResult>()
        showRestoredMember { response.await() }

        val allow = compose.onNodeWithTag("discovery-location-enable")
        allow.performScrollTo().assertIsNotEnabled()
        assertTrue(findNative("permission_deny_button", "Don’t allow", "Don't allow") == null)
        response.complete(LocationResult("ok", observationProtocol = 3))
        compose.waitUntil(5_000) {
            compose.onAllNodes(hasTestTag("discovery-location-enable") and isEnabled()).fetchSemanticsNodes().isNotEmpty()
        }

        allow.performClick()
        tapNative("precision_radio_fine", "Precise")
        assertNotNull(findNative("precision_radio_coarse", "Approximate"))
        tapNative("permission_allow_foreground_only_button", "Allow only while using the app", "While using the app")
        compose.waitUntil(5_000) { hasPreciseDatingLocationPermission(context) }
    }

    @Test
    fun savedPhotosWaitForLocationPermissionThenResumePhotos() =
        verifyResumedOnboardingLocation(OnboardingSection.Photos, "profile-media-back")

    @Test
    fun savedReviewWaitsForLocationPermissionThenResumesReview() =
        verifyResumedOnboardingLocation(OnboardingSection.Review, "member-profile-review")

    private fun verifyResumedOnboardingLocation(
        section: OnboardingSection,
        restoredTag: String,
    ) {
        assertFalse(hasDatingLocationPermission(context))
        val policy = DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, emptyList(), emptyList(), emptyList())
        val snapshot =
            LocationSnapshot(
                LocationPolicy(15, true, true, true),
                CurrentLocation(
                    LocationQuality.Fresh,
                    "Test area",
                    ageSeconds = 0,
                    expiresAt = Instant.now().plusSeconds(600).toString(),
                    precision = "approximate",
                ),
                dating = DatingLocation(DatingMode.Ask, LocationKind.Current, "Test area"),
                radius = LocationRadius(25, "mi", policy),
                remoteSlots = 0,
                revisions = LocationRevisions(1, 0, 0),
            )
        showRestoredMember(section) { LocationResult("ok", snapshot, observationProtocol = 3) }
        val handoff = hasTestTag("entry-continue-onboarding")
        compose.waitUntil(5_000) { compose.onAllNodes(handoff).fetchSemanticsNodes().isNotEmpty() }
        compose.onNode(handoff).performClick()
        val allow = hasTestTag("discovery-location-enable") and isEnabled()
        compose.waitUntil(5_000) { compose.onAllNodes(allow).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("onboarding-location-access-required").assertIsDisplayed()
        compose.onNodeWithTag(restoredTag).assertDoesNotExist()
        compose.onNodeWithTag("location-management").assertDoesNotExist()
        compose.onNode(allow).performScrollTo().performClick()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) tapNative("precision_radio_coarse", "Approximate")
        tapNative("permission_allow_foreground_only_button", "Allow only while using the app", "While using the app")
        compose.waitUntil(5_000) { compose.onAllNodes(hasTestTag(restoredTag)).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("onboarding-location-access-required").assertDoesNotExist()
        compose.onNodeWithTag("location-management").assertDoesNotExist()
        if (section == OnboardingSection.Review) {
            val recover = hasTestTag("member-fix-dating-location")
            compose.waitUntil(5_000) { compose.onAllNodes(recover).fetchSemanticsNodes().isNotEmpty() }
            compose.onNode(recover).performScrollTo().performClick()
            compose.onNodeWithTag("onboarding-location-acquisition").assertIsDisplayed()
            compose.onNodeWithTag("location-management").assertDoesNotExist()
        }
    }

    private fun showRestoredMember(
        savedSection: OnboardingSection? = null,
        readLocation: suspend () -> LocationResult = { LocationResult("ok") },
    ) {
        val expires = Instant.now().plusSeconds(1_200).toString()
        val credentials = SessionCredentials("fixture-access", "fixture-refresh", UUID.randomUUID().toString(), expires, expires)
        val member = UUID.randomUUID().toString()
        val sections =
            savedSection?.let { section ->
                OnboardingSectionStore(context.getSharedPreferences("test-onboarding-$member", Context.MODE_PRIVATE)).also {
                    runBlocking { it.save(member, section) }
                }
            }
        val storage =
            object : SessionStorage {
                override fun read() = credentials

                override fun replace(credentials: SessionCredentials) = Unit

                override fun clear() = Unit
            }
        val api =
            object : EntryAuthApi by SyntheticEntryAuth {
                override suspend fun restore(access: String) =
                    ActiveSession(
                        "active",
                        member,
                        credentials.sessionId,
                        expires,
                        if (savedSection == null) AccountRouting.Dashboard else AccountRouting.Onboarding,
                    )

                override suspend fun onboarding(access: String) =
                    OnboardingDraft(
                        1,
                        1,
                        listOf(OnboardingField("firstName", 80, true)),
                        mapOf("firstName" to "Fixture name"),
                        OnboardingProgress(1, 1, null, false),
                    )

                override suspend fun profileReview(
                    access: String,
                    reviewToken: String?,
                ) = ProfileReview(onboarding(access), emptyList(), 2, 2, null, null, false, false, false, "a".repeat(64))

                override suspend fun location(
                    access: String,
                    command: LocationCommand?,
                ) = readLocation()
            }
        val sessions = EntrySessions(api, storage)
        compose.setContent {
            IbeseechTheme {
                LoginPreview(
                    documentsAvailable = true,
                    onPolicy = {},
                    onOpenPreview = {},
                    api = api,
                    sessions = sessions,
                    onboardingSections = sections,
                )
            }
        }
    }

    @Test
    fun onboardingLocationAcquiresAfterNativeApproximateGrant() {
        verifyModernOnboarding(precise = false)
    }

    @Test
    fun onboardingLocationAcquiresAfterNativePreciseGrant() {
        verifyModernOnboarding(precise = true)
    }

    private fun verifyModernOnboarding(precise: Boolean) {
        assertFalse(hasDatingLocationPermission(context))
        if (!precise) {
            // Simulate the saved history from an older app that misclassified a cancellation.
            assertTrue(
                context
                    .getSharedPreferences("foreground_location_permission", Context.MODE_PRIVATE)
                    .edit()
                    .putString("history", "Denied")
                    .commit(),
            )
        }
        val submitted = ConcurrentLinkedQueue<LocationCommand>()
        val device =
            object : ForegroundLocationDevice {
                override fun permission() =
                    when {
                        hasPreciseDatingLocationPermission(context) -> LocationPermission.Precise
                        hasDatingLocationPermission(context) -> LocationPermission.Approximate
                        else -> LocationPermission.None
                    }

                override suspend fun acquire(
                    startedAt: Long,
                    timeoutMillis: Long,
                    cacheAllowed: Boolean,
                    preciseAllowed: Boolean,
                ) = DeviceObservation.Fix(ForegroundFix(30.0, -97.0, 70f, startedAt, permission()))
            }
        val acceptObservation = CompletableDeferred<Unit>()
        val completeFirstRead = CompletableDeferred<Unit>()
        val policyReads = AtomicInteger()
        val policy = DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, emptyList(), emptyList(), emptyList())
        val coordinator =
            LocationCoordinator(device, { command ->
                if (precise && command == null) {
                    val attempt = policyReads.incrementAndGet()
                    if (attempt == 1) completeFirstRead.await()
                    if (attempt <= 2) throw AuthException(AuthFailure.Timeout)
                }
                if (command?.action == "submitObservation") {
                    submitted.add(command)
                    acceptObservation.await()
                    val current =
                        CurrentLocation(
                            LocationQuality.Fresh,
                            "Test area",
                            ageSeconds = 0,
                            expiresAt = Instant.now().plusSeconds(600).toString(),
                            precision = if (precise) "precise" else "approximate",
                        )
                    LocationResult(
                        "ok",
                        LocationSnapshot(
                            LocationPolicy(15, true, true, true),
                            current,
                            dating = DatingLocation(DatingMode.Ask, LocationKind.Current, "Test area"),
                            radius = LocationRadius(25, "mi", policy),
                            remoteSlots = 0,
                            revisions = LocationRevisions(0, 1, 0),
                        ),
                        observationProtocol = 3,
                    )
                } else {
                    LocationResult("ok", challenge = "synthetic-challenge", observationProtocol = 3)
                }
            }, clock = { 100L })
        val advanced = mutableStateOf(false)
        compose.setContent {
            IbeseechTheme {
                val permissions = rememberLocationPermissionActions(coordinator)
                LaunchedEffect(coordinator) { coordinator.runForeground() }
                if (advanced.value) {
                    Text("Next onboarding step", Modifier.testTag("onboarding-next-step"))
                } else {
                    OnboardingLocationStep(coordinator, permissions) { advanced.value = true }
                }
            }
        }
        compose.onNodeWithTag("onboarding-location-access-required").assertIsDisplayed()
        compose.onNodeWithTag("location-disclosure-dismiss").assertDoesNotExist()
        compose.onNodeWithText("Not now").assertDoesNotExist()
        compose.onNodeWithTag("dating-preferences-next").assertDoesNotExist()
        assertTrue(findNative("permission_deny_button", "Don’t allow", "Don't allow") == null)

        if (!precise) {
            compose.onNodeWithTag("location-access-open-settings").assertExists()
            compose.onNodeWithText("Allow location").assertExists()
            compose.onNodeWithTag("location-privacy-help").performClick()
            compose
                .onNodeWithText(
                    context.getString(R.string.location_permission_disclosure_precision),
                ).performScrollTo()
                .assertIsDisplayed()
            compose.onNodeWithTag("location-privacy-confirm").performScrollTo().performClick()
            val allow = compose.onNodeWithTag("discovery-location-enable")
            allow.performScrollTo().performClick()
            compose.waitUntil(5_000) { findNative("permission_deny_button", "Don’t allow", "Don't allow") != null }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                assertNotNull(findNative("precision_radio_fine", "Precise"))
                assertNotNull(findNative("precision_radio_coarse", "Approximate"))
            }
            pressNativeBack()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                compose.waitUntil(5_000) { findNative("permission_deny_button", "Don’t allow", "Don't allow") == null }
                compose.onNodeWithTag("onboarding-location-access-required").assertIsDisplayed()
                compose.onNodeWithTag("location-management").assertDoesNotExist()
                compose.onNodeWithTag("dating-preferences-next").assertDoesNotExist()

                compose.waitUntil(5_000) {
                    compose.onAllNodes(hasTestTag("discovery-location-enable") and isEnabled()).fetchSemanticsNodes().isNotEmpty()
                }
                val dismissal = coarsePermissionFlags()
                assertFalse("Dismissal must leave native retry available: $dismissal", dismissal.contains("USER_FIXED"))
                allow.performScrollTo().performClick()
            } else {
                // Android 10 consumes Back while its request is visible.
                instrumentation.uiAutomation.waitForIdle(100, 5_000)
                assertNotNull(findNative("permission_deny_button", "Don’t allow", "Don't allow"))
                val pending = coarsePermissionFlags()
                assertFalse("Back must leave the Android 10 request unanswered: $pending", pending.contains("USER_SET"))
            }
            tapNative("permission_deny_button", "Don’t allow", "Don't allow")
            compose.waitUntil(5_000) { findNative("permission_deny_button", "Don’t allow", "Don't allow") == null }
            assertTrue(coarsePermissionFlags().contains("USER_SET"))
            compose.onNodeWithTag("onboarding-location-access-required").assertIsDisplayed()
            compose.onNodeWithTag("location-management").assertDoesNotExist()
            compose.onNodeWithTag("dating-preferences-next").assertDoesNotExist()
            assertFalse(hasDatingLocationPermission(context))
        }

        if (precise && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            completeFirstRead.complete(Unit)
            compose.waitUntil(5_000) { compose.onAllNodes(hasTestTag("location-access-retry-check")).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithTag("location-access-retry-check").performScrollTo().performClick()
        }
        val button =
            if (precise && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) "onboarding-location-use-precise" else "discovery-location-enable"
        compose.waitUntil(5_000) { compose.onAllNodes(hasTestTag(button) and isEnabled()).fetchSemanticsNodes().isNotEmpty() }
        val allow = compose.onNodeWithTag(button)
        allow.performScrollTo().assertIsEnabled().performClick()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (precise) tapNative("precision_radio_fine", "Precise") else tapNative("precision_radio_coarse", "Approximate")
            assertNotNull(findNative("precision_radio_fine", "Precise"))
            assertNotNull(findNative("precision_radio_coarse", "Approximate"))
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            tapNative("permission_allow_one_time_button", "Only this time")
        } else {
            tapNative("permission_allow_foreground_only_button", "Allow only while using the app", "While using the app")
        }
        if (precise && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            assertTrue(submitted.isEmpty())
            completeFirstRead.complete(Unit)
        }
        compose.waitUntil(5_000) { submitted.isNotEmpty() }
        compose.onNodeWithTag("onboarding-location-access-required").assertDoesNotExist()
        compose.onNodeWithTag("onboarding-location-acquisition").assertIsDisplayed()
        compose.onNodeWithTag("onboarding-next-step").assertDoesNotExist()
        compose.onNodeWithTag("location-management").assertDoesNotExist()
        acceptObservation.complete(Unit)
        compose.waitUntil(5_000) {
            compose.onAllNodes(hasTestTag("onboarding-next-step")).fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithTag("onboarding-location-acquisition").assertDoesNotExist()
        assertTrue(hasDatingLocationPermission(context))
        if (precise) {
            assertTrue(hasPreciseDatingLocationPermission(context))
            assertTrue("latitudeE5" in submitted.first().value)
        } else {
            assertFalse(hasPreciseDatingLocationPermission(context))
            assertTrue("latitudeCell" in submitted.first().value)
        }
    }

    private fun tapNative(
        id: String,
        vararg labels: String,
    ) {
        val end = SystemClock.elapsedRealtime() + 8_000
        while (SystemClock.elapsedRealtime() < end) {
            val node = findNative(id, *labels)
            if (node != null && click(node)) return
            Thread.sleep(100)
        }
        assertNotNull(
            "Expected native Android permission control $id. Active window: ${nativePermissionControls()}",
            findNative(id, *labels),
        )
        error("Could not click native Android permission control $id")
    }

    private fun click(node: AccessibilityNodeInfo): Boolean =
        generateSequence(node) { it.parent }.take(4).any { it.performAction(AccessibilityNodeInfo.ACTION_CLICK) }

    private fun nativePermissionControls(): List<String> = nativePermissionNodes().map { "${it.viewIdResourceName}=${it.text}" }.toList()

    private fun findNative(
        id: String,
        vararg labels: String,
    ): AccessibilityNodeInfo? =
        nativePermissionNodes().firstOrNull { node ->
            val resource = node.viewIdResourceName?.substringAfterLast('/')
            resource == id ||
                (id == "permission_deny_button" && resource == "permission_deny_and_dont_ask_again_button") ||
                labels.any { it == node.text?.toString() }
        }

    private fun nativePermissionNodes(): Sequence<AccessibilityNodeInfo> =
        sequence {
            val root = instrumentation.uiAutomation.rootInActiveWindow ?: return@sequence
            val nodes = ArrayDeque<AccessibilityNodeInfo>()
            nodes.add(root)
            while (nodes.isNotEmpty()) {
                val node = nodes.removeFirst()
                if (node.packageName?.endsWith(".permissioncontroller") == true) yield(node)
                repeat(node.childCount) { index -> node.getChild(index)?.let(nodes::addLast) }
            }
        }
}
