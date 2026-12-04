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
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.core.app.ActivityCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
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

internal fun automaticallyRequestLocationPermission(
    history: LocationPermissionHistory,
    granted: Boolean,
    rationale: Boolean,
): Boolean = history == LocationPermissionHistory.NeverRequested && !granted && !rationale

internal class LocationPermissionActions(
    val request: () -> Unit,
    val requestPrecision: () -> Unit,
    val requestFromAccessPage: () -> Unit,
    val openSettings: () -> Unit,
    val settingsRequired: Boolean,
    val accessRequestReady: Boolean,
)

@Composable
internal fun rememberLocationPermissionActions(
    coordinator: LocationCoordinator?,
    requestOnEntry: Boolean,
): LocationPermissionActions {
    val activity = LocalActivity.current
    val context = LocalContext.current.applicationContext
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    // This records only OS prompt history. It is local to this installation and
    // excluded from backup and device transfer. Android owns the actual grant.
    val preferences = remember(context) { context.getSharedPreferences("foreground_location_permission", Context.MODE_PRIVATE) }
    var history by remember(preferences) {
        val saved = preferences.getString("history", null)
        mutableStateOf(LocationPermissionHistory.entries.firstOrNull { it.name == saved } ?: LocationPermissionHistory.NeverRequested)
    }
    var requesting by remember { mutableStateOf(false) }
    var precisionRequest by remember { mutableStateOf(false) }
    var showDisclosure by remember(coordinator) { mutableStateOf(false) }

    fun record(value: LocationPermissionHistory) {
        history = value
        preferences.edit().putString("history", value.name).apply()
    }

    fun rationale(): Boolean =
        activity != null && ActivityCompat.shouldShowRequestPermissionRationale(activity, Manifest.permission.ACCESS_COARSE_LOCATION)

    val launcher =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            val granted = hasDatingLocationPermission(context)
            requesting = false
            record(if (granted) LocationPermissionHistory.Granted else LocationPermissionHistory.Denied)
            coordinator?.recheckPermission()
        }

    fun launch(includePrecision: Boolean) {
        if (coordinator == null || activity == null || requesting || !lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return
        requesting = true
        record(LocationPermissionHistory.Requested)
        launcher.launch(
            if (includePrecision && coordinator.supportsOptionalPrecision) {
                arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION)
            } else {
                arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION)
            },
        )
    }

    LaunchedEffect(coordinator, coordinator?.hasCheckedServer, requestOnEntry, lifecycle) {
        if (coordinator != null) {
            lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
                val granted = hasDatingLocationPermission(context)
                if (granted && history != LocationPermissionHistory.Granted) record(LocationPermissionHistory.Granted)
                if (requestOnEntry && coordinator.hasCheckedServer &&
                    automaticallyRequestLocationPermission(history, granted, rationale())
                ) {
                    precisionRequest = false
                    record(LocationPermissionHistory.Requested)
                    showDisclosure = true
                }
            }
        }
    }

    val settings = {
        activity?.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)))
        Unit
    }
    val unavailable = coordinator?.permission == LocationPermission.None
    val action = locationPermissionAction(history, rationale(), unavailable && hasDatingLocationPermission(context))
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
        requestFromAccessPage = {
            if (action == LocationPermissionAction.Settings) {
                settings()
            } else if (coordinator?.hasCheckedServer == true) {
                launch(includePrecision = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
            }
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
        accessRequestReady = action == LocationPermissionAction.Settings || coordinator?.hasCheckedServer == true,
    )
}
