package com.ibeseech.app

import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.test.assertIsDisplayed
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
import com.ibeseech.app.feature.entry.DatingPreferenceEditor
import com.ibeseech.app.feature.entry.DatingPreferencePolicy
import com.ibeseech.app.feature.entry.DatingPreferences
import com.ibeseech.app.feature.entry.DeviceObservation
import com.ibeseech.app.feature.entry.EntryAuthApi
import com.ibeseech.app.feature.entry.EntrySessions
import com.ibeseech.app.feature.entry.ForegroundFix
import com.ibeseech.app.feature.entry.ForegroundLocationDevice
import com.ibeseech.app.feature.entry.LocationCommand
import com.ibeseech.app.feature.entry.LocationCoordinator
import com.ibeseech.app.feature.entry.LocationManagementScreen
import com.ibeseech.app.feature.entry.LocationPermission
import com.ibeseech.app.feature.entry.LocationResult
import com.ibeseech.app.feature.entry.LoginPreview
import com.ibeseech.app.feature.entry.SessionCredentials
import com.ibeseech.app.feature.entry.SessionStorage
import com.ibeseech.app.feature.entry.hasDatingLocationPermission
import com.ibeseech.app.feature.entry.hasPreciseDatingLocationPermission
import com.ibeseech.app.feature.entry.rememberLocationPermissionActions
import kotlinx.coroutines.CompletableDeferred
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import java.time.Instant
import java.util.UUID
import java.util.concurrent.ConcurrentLinkedQueue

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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            compose.onNodeWithText("Allow location").performScrollTo().performClick()
            tapNative("permission_deny_button", "Don’t allow", "Don't allow")
            compose.waitUntil(5_000) { findNative("permission_deny_button", "Don’t allow", "Don't allow") == null }
            compose.onNodeWithTag("location-access-open-settings").assertExists()
            compose.onNodeWithText("Allow location").assertExists()
            assertFalse(hasDatingLocationPermission(context))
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

    private fun showRestoredMember(readLocation: suspend () -> LocationResult = { LocationResult("ok") }) {
        val expires = Instant.now().plusSeconds(1_200).toString()
        val credentials = SessionCredentials("fixture-access", "fixture-refresh", UUID.randomUUID().toString(), expires, expires)
        val member = UUID.randomUUID().toString()
        val storage =
            object : SessionStorage {
                override fun read() = credentials

                override fun replace(credentials: SessionCredentials) = Unit

                override fun clear() = Unit
            }
        val api =
            object : EntryAuthApi by SyntheticEntryAuth {
                override fun restore(access: String) =
                    ActiveSession("active", member, credentials.sessionId, expires, AccountRouting.Dashboard)

                override suspend fun location(
                    access: String,
                    command: LocationCommand?,
                ) = readLocation()
            }
        val sessions = EntrySessions(api, storage)
        compose.setContent {
            IbeseechTheme {
                LoginPreview(documentsAvailable = true, onPolicy = {}, onOpenPreview = {}, api = api, sessions = sessions)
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
        val coordinator =
            LocationCoordinator(device, { command ->
                if (command?.action == "submitObservation") submitted.add(command)
                LocationResult("ok", challenge = "synthetic-challenge", observationProtocol = 3)
            }, clock = { 100L })
        val policy = DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, emptyList(), emptyList(), emptyList())
        val editor =
            DatingPreferenceEditor {
                DatingPreferences(0, policy, emptyMap(), JsonObject(emptyMap()), false, null, false, false)
            }
        compose.setContent {
            IbeseechTheme {
                val permissions = rememberLocationPermissionActions(coordinator)
                LaunchedEffect(coordinator) { coordinator.runForeground() }
                LocationManagementScreen(coordinator, editor, onBack = {}, onNext = {}, onRecheck = {}, permissionActions = permissions)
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
            instrumentation.uiAutomation.executeShellCommand("input keyevent KEYCODE_BACK").close()
            compose.waitUntil(5_000) { findNative("permission_deny_button", "Don’t allow", "Don't allow") == null }
            compose.onNodeWithTag("onboarding-location-access-required").assertIsDisplayed()
            compose.onNodeWithTag("location-management").assertDoesNotExist()
            compose.onNodeWithTag("dating-preferences-next").assertDoesNotExist()

            allow.performScrollTo().performClick()
            tapNative("permission_deny_button", "Don’t allow", "Don't allow")
            compose.waitUntil(5_000) { findNative("permission_deny_button", "Don’t allow", "Don't allow") == null }
            compose.onNodeWithTag("onboarding-location-access-required").assertIsDisplayed()
            compose.onNodeWithTag("dating-preferences-next").assertDoesNotExist()
            assertFalse(hasDatingLocationPermission(context))
        }

        val button =
            if (precise && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) "onboarding-location-use-precise" else "discovery-location-enable"
        compose.waitUntil(5_000) { compose.onAllNodes(hasTestTag(button) and isEnabled()).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag(button).performScrollTo().performClick()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (precise) tapNative("precision_radio_fine", "Precise") else tapNative("precision_radio_coarse", "Approximate")
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            tapNative("permission_allow_one_time_button", "Only this time")
        } else {
            tapNative("permission_allow_foreground_only_button", "Allow only while using the app", "While using the app")
        }
        compose.waitUntil(5_000) { submitted.isNotEmpty() }
        compose.onNodeWithTag("onboarding-location-access-required").assertDoesNotExist()
        compose.onNodeWithTag("location-current-state").assertExists()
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
        assertNotNull("Expected native Android permission control $id", findNative(id, *labels))
        error("Could not click native Android permission control $id")
    }

    private fun click(node: AccessibilityNodeInfo): Boolean =
        generateSequence(node) { it.parent }.take(4).any { it.performAction(AccessibilityNodeInfo.ACTION_CLICK) }

    private fun findNative(
        id: String,
        vararg labels: String,
    ): AccessibilityNodeInfo? {
        val root = instrumentation.uiAutomation.rootInActiveWindow ?: return null
        val nodes = ArrayDeque<AccessibilityNodeInfo>()
        nodes.add(root)
        while (nodes.isNotEmpty()) {
            val node = nodes.removeFirst()
            val native = node.packageName?.endsWith(".permissioncontroller") == true
            if (native && (node.viewIdResourceName?.endsWith("/$id") == true || labels.any { it == node.text?.toString() })) return node
            repeat(node.childCount) { index -> node.getChild(index)?.let(nodes::addLast) }
        }
        return null
    }
}
