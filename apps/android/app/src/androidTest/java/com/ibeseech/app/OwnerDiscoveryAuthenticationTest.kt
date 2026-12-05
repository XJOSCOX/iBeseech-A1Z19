package com.ibeseech.app

import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import androidx.test.platform.app.InstrumentationRegistry
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.feature.entry.EntrySessions
import com.ibeseech.app.feature.entry.HttpEntryAuthApi
import com.ibeseech.app.feature.entry.KeystoreSessionStorage
import com.ibeseech.app.feature.entry.LoginPreview
import com.ibeseech.app.feature.entry.legal.LegalViewer
import com.ibeseech.app.feature.entry.legal.PolicyId
import com.ibeseech.app.feature.entry.legal.PolicyLibrary
import com.ibeseech.app.feature.entry.realtime.OkHttpRealtimeTransport
import com.ibeseech.app.feature.entry.realtime.RealtimeConnectionManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.launch
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import java.io.ByteArrayInputStream
import java.security.KeyStore
import java.security.cert.CertificateFactory
import java.util.Base64
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager

/**
 * Interactive, test-APK-only entry point. The owner types the password in the real
 * UI. Only the public loopback certificate is supplied to instrumentation.
 */
class OwnerDiscoveryAuthenticationTest {
    @get:Rule val compose = createComposeRule()

    @Test
    fun ownerSignsInThroughIsolatedBuild18() {
        val arguments = InstrumentationRegistry.getArguments()
        val certificate = arguments.getString("rt4CertificateDer")
        assumeTrue("Owner-only isolated Android fixture", certificate != null)
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext.applicationContext
        val origin =
            HttpUrl
                .Builder()
                .scheme("https")
                .host("127.0.0.1")
                .port(38443)
                .build()
        val tls = trustedLoopback(checkNotNull(certificate))
        val api = HttpEntryAuthApi(origin, tls)
        val sessions = EntrySessions(api, KeystoreSessionStorage(context, "rt4-owner-isolated"))
        val library = PolicyLibrary.load { path -> context.assets.open(path).use { it.readBytes() } }
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
        val foreground = MutableStateFlow(false)
        val connectivity = context.getSystemService(ConnectivityManager::class.java)
        val network = MutableStateFlow<Network?>(null)
        val observer =
            object : DefaultLifecycleObserver {
                override fun onStart(owner: LifecycleOwner) {
                    foreground.value = true
                }

                override fun onStop(owner: LifecycleOwner) {
                    foreground.value = false
                }
            }
        val callback =
            object : ConnectivityManager.NetworkCallback() {
                override fun onCapabilitiesChanged(
                    observed: Network,
                    capabilities: NetworkCapabilities,
                ) {
                    if (connectivity?.activeNetwork == observed) {
                        network.value = observed.takeIf { capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) }
                    }
                }

                override fun onLost(observed: Network) {
                    if (network.value == observed) network.value = null
                }
            }
        val authenticated = CountDownLatch(1)
        lateinit var realtime: RealtimeConnectionManager
        instrumentation.runOnMainSync {
            ProcessLifecycleOwner.get().lifecycle.addObserver(observer)
            connectivity?.registerDefaultNetworkCallback(callback, Handler(Looper.getMainLooper()))
            realtime =
                RealtimeConnectionManager(
                    scope,
                    sessions.realtimeAuthority,
                    foreground,
                    network,
                    OkHttpRealtimeTransport.loopbackFixture(origin, tls),
                    sessions::verifyRealtime,
                )
            scope.launch {
                sessions.realtimeAuthority.filterNotNull().collect {
                    if (authenticated.count != 0L) {
                        authenticated.countDown()
                        instrumentation.sendStatus(0, Bundle().apply { putString("rt4_owner", "isolated-session-established") })
                    }
                }
            }
        }
        try {
            compose.setContent {
                IbeseechTheme {
                    var policy by remember { mutableStateOf<PolicyId?>(null) }
                    val selected = policy
                    if (selected != null) {
                        LegalViewer(id = selected, policies = library, onBack = { policy = null })
                    } else {
                        LoginPreview(
                            documentsAvailable = true,
                            onPolicy = { policy = it },
                            onOpenPreview = {},
                            api = api,
                            sessions = sessions,
                            library = library,
                            realtime = realtime,
                        )
                    }
                }
            }
            // Keep the interactive app surface mounted at the owner checkpoint.
            CountDownLatch(1).await(45, TimeUnit.MINUTES)
            assertEquals("No owner sign-in occurred in the fixture window", 0L, authenticated.count)
        } finally {
            instrumentation.runOnMainSync {
                realtime.cancel()
                connectivity?.unregisterNetworkCallback(callback)
                ProcessLifecycleOwner.get().lifecycle.removeObserver(observer)
                scope.cancel()
            }
            tls.dispatcher.cancelAll()
            tls.connectionPool.evictAll()
        }
    }

    private fun trustedLoopback(encoded: String): OkHttpClient {
        require(encoded.length <= 4096)
        val certificate =
            CertificateFactory.getInstance("X.509").generateCertificate(ByteArrayInputStream(Base64.getDecoder().decode(encoded)))
        val store =
            KeyStore.getInstance(KeyStore.getDefaultType()).apply {
                load(null)
                setCertificateEntry("rt4-loopback", certificate)
            }
        val manager = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm()).apply { init(store) }
        val trust = manager.trustManagers.single() as X509TrustManager
        val tls = SSLContext.getInstance("TLS").apply { init(null, arrayOf(trust), null) }
        return OkHttpClient
            .Builder()
            .sslSocketFactory(tls.socketFactory, trust)
            .followRedirects(false)
            .followSslRedirects(false)
            .build()
    }
}
