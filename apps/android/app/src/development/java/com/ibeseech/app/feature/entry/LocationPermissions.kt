package com.ibeseech.app.feature.entry

import android.Manifest
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.core.app.ActivityCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.ibeseech.app.R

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
    val request: (precise: Boolean) -> Unit,
    val openSettings: () -> Unit,
    val settingsRequired: Boolean,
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
    var disclosureForPrecise by remember(coordinator) { mutableStateOf<Boolean?>(null) }

    fun record(value: LocationPermissionHistory) {
        history = value
        preferences.edit().putString("history", value.name).apply()
    }

    fun rationale(precise: Boolean = false): Boolean =
        activity != null &&
            (
                ActivityCompat.shouldShowRequestPermissionRationale(activity, Manifest.permission.ACCESS_FINE_LOCATION) ||
                    (!precise && ActivityCompat.shouldShowRequestPermissionRationale(activity, Manifest.permission.ACCESS_COARSE_LOCATION))
            )

    val launcher =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { grants ->
            requesting = false
            when {
                hasDatingLocationPermission(context) -> record(LocationPermissionHistory.Granted)
                grants.isNotEmpty() -> record(LocationPermissionHistory.Denied)
            }
            coordinator?.recheckPermission()
        }

    fun launch(precise: Boolean) {
        if (coordinator == null || activity == null || requesting || !lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return
        requesting = true
        if (!hasDatingLocationPermission(context)) record(LocationPermissionHistory.Requested)
        launcher.launch(
            if (precise) {
                arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
            } else {
                arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION)
            },
        )
    }

    LaunchedEffect(coordinator, requestOnEntry, lifecycle) {
        if (coordinator != null) {
            lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
                val granted = hasDatingLocationPermission(context)
                if (granted && history != LocationPermissionHistory.Granted) record(LocationPermissionHistory.Granted)
                if (requestOnEntry && automaticallyRequestLocationPermission(history, granted, rationale())) {
                    record(LocationPermissionHistory.Requested)
                    disclosureForPrecise = false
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
    val preciseRequest = disclosureForPrecise
    if (preciseRequest != null && coordinator != null) {
        AlertDialog(
            onDismissRequest = { disclosureForPrecise = null },
            title = { Text(stringResource(R.string.location_current)) },
            text = { Text(stringResource(R.string.location_permission_disclosure)) },
            confirmButton = {
                TextButton(modifier = Modifier.testTag("location-disclosure-continue"), onClick = {
                    disclosureForPrecise = null
                    launch(preciseRequest)
                }) { Text(stringResource(R.string.dating_location_device)) }
            },
            dismissButton = {
                TextButton(onClick = {
                    disclosureForPrecise = null
                }) { Text(stringResource(android.R.string.cancel)) }
            },
        )
    }
    return LocationPermissionActions(
        request = { precise ->
            if (precise) {
                disclosureForPrecise = true
            } else {
                when (action) {
                    LocationPermissionAction.Request, LocationPermissionAction.Explain -> disclosureForPrecise = false
                    LocationPermissionAction.Settings -> settings()
                }
            }
        },
        openSettings = settings,
        settingsRequired = action == LocationPermissionAction.Settings,
    )
}
