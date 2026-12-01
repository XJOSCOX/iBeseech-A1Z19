package com.ibeseech.app.feature.entry

import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.launch

@Composable
internal fun ObserveSessionConnection(
    enabled: Boolean,
    checkOnResume: Boolean = true,
    onCheck: () -> Unit,
) {
    if (!enabled) return
    val currentCheck = rememberUpdatedState(onCheck)
    val manager = LocalContext.current.getSystemService(ConnectivityManager::class.java)
    val owner = LocalLifecycleOwner.current
    val scope = rememberCoroutineScope()

    if (checkOnResume) {
        LifecycleEventEffect(Lifecycle.Event.ON_RESUME, owner) { currentCheck.value() }
    }
    DisposableEffect(manager, owner) {
        if (manager == null) return@DisposableEffect onDispose {}
        var lastValidated =
            manager.activeNetwork?.takeIf { network ->
                manager.getNetworkCapabilities(network)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
            }
        val callback =
            object : ConnectivityManager.NetworkCallback() {
                override fun onCapabilitiesChanged(
                    network: Network,
                    capabilities: NetworkCapabilities,
                ) {
                    val validated = capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
                    scope.launch {
                        if (validated && network != lastValidated) {
                            lastValidated = network
                            if (owner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) currentCheck.value()
                        } else if (!validated && network == lastValidated) {
                            lastValidated = null
                        }
                    }
                }

                override fun onLost(network: Network) {
                    scope.launch { if (network == lastValidated) lastValidated = null }
                }
            }
        val registered = runCatching { manager.registerDefaultNetworkCallback(callback) }.isSuccess
        onDispose { if (registered) manager.unregisterNetworkCallback(callback) }
    }
}
