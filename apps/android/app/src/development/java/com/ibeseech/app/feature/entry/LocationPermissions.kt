package com.ibeseech.app.feature.entry

import android.Manifest
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.core.app.ActivityCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.currentStateAsState
import androidx.lifecycle.repeatOnLifecycle

internal enum class LocationPermissionHistory { NeverRequested, Requested, Granted, Denied }

internal enum class LocationPermissionAction { Request, Explain, Settings }

internal fun locationPermissionAction(
    history: LocationPermissionHistory,
    rationale: Boolean,
    systemGrantedButBlocked: Boolean,
): LocationPermissionAction =
    when {
        systemGrantedButBlocked -> LocationPermissionAction.Settings
        rationale -> LocationPermissionAction.Explain
        history == LocationPermissionHistory.Denied -> LocationPermissionAction.Settings
        else -> LocationPermissionAction.Request
    }

internal class LocationPermissionActions(
    val request: () -> Unit,
    val requestPrecision: () -> Unit,
    val requestFromAccessPage: (Boolean) -> Unit,
    val requestPreciseFromAccessPage: (() -> Unit)?,
    val openSettings: () -> Unit,
    val settingsRequired: Boolean,
    val accessRequestReady: (Boolean) -> Boolean,
    val accessCheckIssue: LocationIssue?,
    val accessCheckRetrySeconds: Long?,
    val retryAccessCheck: (() -> Unit)?,
    val accessSettingsAvailable: Boolean,
)

@Composable
internal fun rememberLocationPermissionActions(coordinator: LocationCoordinator?): LocationPermissionActions {
    val activity = LocalActivity.current
    val context = LocalContext.current.applicationContext
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val lifecycleState by lifecycle.currentStateAsState()
    // This records only OS prompt history. It is local to this installation and
    // excluded from backup and device transfer. Android owns the actual grant.
    val preferences = remember(context) { context.getSharedPreferences("foreground_location_permission", Context.MODE_PRIVATE) }
    var history by remember(preferences) {
        val saved = preferences.getString("history", null)
        mutableStateOf(LocationPermissionHistory.entries.firstOrNull { it.name == saved } ?: LocationPermissionHistory.NeverRequested)
    }
    var requesting by remember { mutableStateOf(false) }
    var hasRationale by remember { mutableStateOf(false) }
    var requestedWithRationale by rememberSaveable { mutableStateOf(false) }
    var precisionRequest by remember { mutableStateOf(false) }
    var showDisclosure by remember(coordinator) { mutableStateOf(false) }

    fun record(value: LocationPermissionHistory) {
        history = value
        preferences.edit().putString("history", value.name).apply()
    }

    fun rationale(): Boolean =
        activity != null && ActivityCompat.shouldShowRequestPermissionRationale(activity, Manifest.permission.ACCESS_COARSE_LOCATION)

    val launcher =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
            val granted = hasDatingLocationPermission(context)
            requesting = false
            hasRationale = rationale()
            if (granted) {
                record(LocationPermissionHistory.Granted)
            } else if (result.isNotEmpty() && (hasRationale || requestedWithRationale)) {
                // Back can report all false, too. The system rationale still permits a retry
                // after dismissal, and only a transition out of rationale indicates a fixed denial.
                record(LocationPermissionHistory.Denied)
            }
            requestedWithRationale = false
            coordinator?.recheckPermission()
        }

    fun launch(
        includePrecision: Boolean,
        onboardingAccuracyChoice: Boolean = false,
    ) {
        if (coordinator == null || activity == null || requesting || !lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return
        requesting = true
        requestedWithRationale = rationale()
        if (history != LocationPermissionHistory.Denied) record(LocationPermissionHistory.Requested)
        launcher.launch(
            if (includePrecision && (onboardingAccuracyChoice || coordinator.supportsOptionalPrecision)) {
                arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION)
            } else {
                arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION)
            },
        )
    }

    LaunchedEffect(coordinator, lifecycle) {
        if (coordinator != null) {
            lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
                hasRationale = rationale()
                val granted = hasDatingLocationPermission(context)
                if (granted && history != LocationPermissionHistory.Granted) record(LocationPermissionHistory.Granted)
            }
        }
    }

    val settings = {
        activity?.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)))
        Unit
    }
    val unavailable = coordinator?.permission == LocationPermission.None
    val action = locationPermissionAction(history, hasRationale, unavailable && hasDatingLocationPermission(context))
    if (showDisclosure && coordinator != null) {
        LocationPermissionScreen(
            optionalPrecision = coordinator.supportsOptionalPrecision,
            onContinue = {
                showDisclosure = false
                launch(includePrecision = true)
            },
            onApproximate =
                if (coordinator.supportsOptionalPrecision && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
                    {
                        showDisclosure = false
                        launch(includePrecision = false)
                    }
                } else {
                    null
                },
            onDismiss = { showDisclosure = false },
        )
    }
    return LocationPermissionActions(
        request = {
            when (action) {
                LocationPermissionAction.Request, LocationPermissionAction.Explain -> {
                    precisionRequest = false
                    showDisclosure = true
                }

                LocationPermissionAction.Settings -> {
                    settings()
                }
            }
        },
        requestFromAccessPage = { onboardingAccuracyChoice ->
            if (onboardingAccuracyChoice || coordinator?.hasCheckedServer == true) {
                launch(includePrecision = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S, onboardingAccuracyChoice)
            }
        },
        requestPreciseFromAccessPage =
            if (coordinator?.supportsOptionalPrecision == true &&
                coordinator.hasCheckedServer && Build.VERSION.SDK_INT < Build.VERSION_CODES.S
            ) {
                { launch(includePrecision = true) }
            } else {
                null
            },
        requestPrecision = {
            if (coordinator?.supportsOptionalPrecision == true && !precisionRequest) {
                precisionRequest = true
                showDisclosure = true
            } else {
                settings()
            }
        },
        openSettings = settings,
        settingsRequired = action == LocationPermissionAction.Settings,
        accessRequestReady = { onboardingAccuracyChoice ->
            coordinator != null && (onboardingAccuracyChoice || coordinator.hasCheckedServer) &&
                !requesting && lifecycleState.isAtLeast(Lifecycle.State.RESUMED)
        },
        accessCheckIssue = coordinator?.issue?.takeUnless { coordinator.hasCheckedServer || coordinator.busy },
        accessCheckRetrySeconds = coordinator?.retrySeconds,
        retryAccessCheck =
            if (coordinator != null && !coordinator.hasCheckedServer && !coordinator.busy && coordinator.retrySeconds == null) {
                coordinator::sync
            } else {
                null
            },
        accessSettingsAvailable =
            action == LocationPermissionAction.Settings ||
                (unavailable && history == LocationPermissionHistory.Requested && !hasRationale && !requesting),
    )
}
