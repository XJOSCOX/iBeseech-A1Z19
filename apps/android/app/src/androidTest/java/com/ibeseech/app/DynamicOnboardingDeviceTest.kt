package com.ibeseech.app

import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.feature.entry.HttpEntryAuthApi
import com.ibeseech.app.feature.entry.OnboardingEditor
import com.ibeseech.app.feature.entry.OnboardingScreen
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import java.security.KeyStore
import java.security.cert.CertificateFactory
import java.util.Base64
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager

class DynamicOnboardingDeviceTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun installedApplicationReadsThePublishedOrRestoredPolicyFromTheLocalBackend() {
        val arguments = InstrumentationRegistry.getArguments()
        val endpoint = arguments.getString("origin")
        assumeTrue(endpoint != null)
        val origin = checkNotNull(endpoint).toHttpUrl()
        require(origin.isHttps && origin.host == "127.0.0.1")
        val decoder = Base64.getUrlDecoder()
        val expected = JSONObject(decoder.decode(arguments.getString("expectations")).decodeToString())
        val certificate =
            CertificateFactory.getInstance("X.509").generateCertificate(
                decoder.decode(arguments.getString("fixtureCertificate")).inputStream(),
            )
        val trustStore =
            KeyStore.getInstance(KeyStore.getDefaultType()).apply {
                load(null, null)
                setCertificateEntry("fixture", certificate)
            }
        val trustFactory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
        trustFactory.init(trustStore)
        val trust = trustFactory.trustManagers.filterIsInstance<X509TrustManager>().single()
        val tls = SSLContext.getInstance("TLS")
        tls.init(null, arrayOf(trust), null)
        val api = HttpEntryAuthApi(origin, OkHttpClient.Builder().sslSocketFactory(tls.socketFactory, trust).build())
        val token = checkNotNull(arguments.getString("fixtureMember"))

        runBlocking(Dispatchers.IO) {
            val draft = api.onboarding(token)
            assertTrue(draft.valid())
            assertEquals(expected.getInt("revision"), draft.configurationRevision)
            assertEquals(expected.getString("answer"), draft.answers["firstName"])
            assertEquals(expected.getBoolean("occupationRequired"), draft.fields.first { it.key == "occupation" }.required)
            assertEquals(expected.getString("first"), draft.fields.first().key)
            val delivery = api.datingPreferences(token, null)
            assertTrue(delivery.valid())
            assertEquals(expected.getInt("radiusDefault"), delivery.policy.defaultMiles)
            assertEquals(25, delivery.miles)
            val media = api.profileMedia(token, null)
            assertTrue(media.valid())
            assertEquals(expected.getInt("minPhotos"), media.policy.minPhotos)
            assertEquals(expected.getInt("minVideos"), media.policy.minVideos)
            assertEquals(expected.getInt("photoCount"), media.photoCount)
        }
        val editor =
            OnboardingEditor { mutation ->
                withContext(Dispatchers.IO) {
                    if (mutation == null) api.onboarding(token) else api.saveOnboarding(token, mutation)
                }
            }
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme {
                    OnboardingScreen(editor, onExit = {}, onRecheck = {})
                }
            }
        }
        compose.waitUntil(10_000) { editor.draft != null }
        val heading = SemanticsMatcher.keyIsDefined(SemanticsProperties.Heading)
        compose.onNode(heading and hasText(expected.getString("title"))).assertExists()
    }
}
