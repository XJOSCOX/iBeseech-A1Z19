package com.ibeseech.app.feature.entry

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Handler
import android.os.Looper
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.feature.entry.realtime.OkHttpRealtimeTransport
import com.ibeseech.app.feature.entry.realtime.RealtimeConnectionManager
import com.ibeseech.app.feature.entry.realtime.RealtimeFeature
import com.ibeseech.app.feature.entry.realtime.RealtimeFeatureWork
import com.ibeseech.app.feature.entry.realtime.RealtimeScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow

internal class EntryApplicationRuntime private constructor(
    context: Context,
    configuration: AppConfiguration,
) {
    val api = HttpEntryAuthApi.create(configuration)
    val sessions = EntrySessions(api, KeystoreSessionStorage(context, configuration.environment.name))
    private val foreground = MutableStateFlow(false)
    private val network = MutableStateFlow<Any?>(null)
    private val connectivity = context.getSystemService(ConnectivityManager::class.java)
    private val main = Handler(Looper.getMainLooper())

    val realtime =
        RealtimeConnectionManager(
            CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate),
            sessions.realtimeAuthority,
            foreground,
            network,
            OkHttpRealtimeTransport.forEnvironment(configuration),
            sessions::verifyRealtime,
            mapOf(
                // Foundation scope only. The authoritative session read does not
                // refresh credentials or write GPS, presence or feature state.
                RealtimeScope.Account to
                    object : RealtimeFeature {
                        override suspend fun reconcile(work: RealtimeFeatureWork): Boolean {
                            val current = sessions.realtimeAuthority.value ?: return false
                            return current.sessionId == work.sessionId && sessions.verifyRealtime(current)
                        }
                    },
            ),
            onDiscoveryInvalidation = { DiscoveryTiming.start(DiscoveryTiming.Stage.SyncInvalidation) },
        )

    init {
        ProcessLifecycleOwner.get().lifecycle.addObserver(
            object : DefaultLifecycleObserver {
                private var callback: ConnectivityManager.NetworkCallback? = null

                override fun onStart(owner: LifecycleOwner) {
                    foreground.value = true
                    val manager = connectivity ?: return
                    val listener =
                        object : ConnectivityManager.NetworkCallback() {
                            override fun onCapabilitiesChanged(
                                network: Network,
                                capabilities: NetworkCapabilities,
                            ) {
                                if (callback === this && manager.activeNetwork == network) {
                                    this@EntryApplicationRuntime.network.value =
                                        network.takeIf { capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) }
                                }
                            }

                            override fun onLost(network: Network) {
                                if (callback === this && this@EntryApplicationRuntime.network.value == network) {
                                    this@EntryApplicationRuntime.network.value = null
                                }
                            }
                        }
                    val registered = runCatching { manager.registerDefaultNetworkCallback(listener, main) }.isSuccess
                    callback = listener.takeIf { registered }
                    if (registered) {
                        network.value =
                            manager.activeNetwork?.takeIf { active ->
                                manager.getNetworkCapabilities(active)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
                            }
                    }
                }

                override fun onStop(owner: LifecycleOwner) {
                    foreground.value = false
                    network.value = null
                    callback?.let { listener -> connectivity?.unregisterNetworkCallback(listener) }
                    callback = null
                }
            },
        )
    }

    companion object {
        // EntryNavigation calls this on the main thread. The environment is
        // immutable for the build and activity recreation reuses this owner.
        private var instance: EntryApplicationRuntime? = null

        fun get(
            context: Context,
            configuration: AppConfiguration,
        ): EntryApplicationRuntime = instance ?: EntryApplicationRuntime(context.applicationContext, configuration).also { instance = it }
    }
}
