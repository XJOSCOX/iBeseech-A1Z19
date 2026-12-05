package com.ibeseech.app

import android.content.res.Configuration
import android.graphics.Bitmap
import android.os.LocaleList
import android.os.SystemClock
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.test.platform.app.InstrumentationRegistry
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.feature.entry.DiscoveryFilter
import com.ibeseech.app.feature.entry.DiscoveryFilterEditor
import com.ibeseech.app.feature.entry.PasswordRetryFeedback
import com.ibeseech.app.feature.entry.discoveryDistanceLabel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Rule
import org.junit.Test
import java.io.File
import java.util.Locale

class LocalizationUiTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun readsLocalizedResourcesOnRecomposition() {
        val language = mutableStateOf(AppLanguage.ENGLISH)
        compose.setContent {
            FoundationLocale(language.value) {
                IbeseechTheme(dark = true) { Text(stringResource(R.string.foundation_loading)) }
            }
        }
        compose.onNodeWithText("Loading…").assertExists()
        compose.runOnIdle { language.value = AppLanguage.HAITIAN_CREOLE }
        compose.onNodeWithText("Ap chaje…").assertExists()
    }

    @Test
    fun compiledDiscoveryStringsMatchApprovedTextInAllEightLanguages() {
        val expected =
            mapOf(
                "en" to ("Verified" to "Discovery is temporarily unavailable."),
                "de" to ("Verifiziert" to "Entdecken ist vorübergehend nicht verfügbar."),
                "es" to ("Verificado" to "Descubrir no está disponible temporalmente."),
                "fr" to ("Vérifié" to "Découverte temporairement indisponible."),
                "ht" to ("Verifye" to "Dekouvèt pa disponib pou kounye a."),
                "it" to ("Verificato" to "Scopri è temporaneamente non disponibile."),
                "nl" to ("Geverifieerd" to "Ontdekken is tijdelijk niet beschikbaar."),
                "pt" to ("Verificado" to "A descoberta está temporariamente indisponível."),
            )
        for ((language, strings) in expected) {
            val resources = localizedResources(language)
            assertEquals(language, strings.first, resources.getString(R.string.discovery_verified))
            assertEquals(language, strings.second, resources.getString(R.string.discovery_unavailable))
            val loading = resources.getString(R.string.discovery_loading_nearby)
            assertFalse(loading.contains('�'))
            assertFalse(loading.contains("â€"))
            assertEquals("Avery, 32", resources.getString(R.string.discovery_profile_name_age, "Avery", 32))
            assertFalse(resources.getQuantityString(R.plurals.auth_password_retry_seconds, 7, "7").contains("%1\$s"))
        }
        val en = localizedResources("en")
        assertEquals("Within 1 mile", en.getQuantityString(R.plurals.discovery_within_miles, 1, 1))
        assertEquals("Within 2 miles", en.getQuantityString(R.plurals.discovery_within_miles, 2, 2))
        assertEquals("Within 3 km", en.getString(R.string.discovery_within_km, 3))
        assertEquals(
            "Too many attempts. Try again in 1 second.",
            en.getQuantityString(R.plurals.auth_password_retry_seconds, 1, "1"),
        )
        assertEquals(
            "Too many attempts. Try again in 2 seconds.",
            en.getQuantityString(R.plurals.auth_password_retry_seconds, 2, "2"),
        )
    }

    @Test
    fun compactLargeTextFiltersRenderExpandedAndRtlPseudolocales() {
        val english = localizedResources("en")
        val tags = listOf("en-XA", "ar-XB", "fr-FR")
        val active = mutableStateOf(tags.first())
        compose.setContent {
            val tag = active.value
            val resources = localizedResources(tag)
            CompositionLocalProvider(
                LocalResources provides resources,
                LocalConfiguration provides resources.configuration,
                LocalLayoutDirection provides if (tag == "ar-XB") LayoutDirection.Rtl else LayoutDirection.Ltr,
                LocalDensity provides Density(LocalDensity.current.density, 1.5f),
            ) {
                IbeseechTheme {
                    Column(Modifier.widthIn(max = 320.dp).verticalScroll(rememberScrollState())) {
                        for (filter in listOf("minimumPhotos", "hasBiography", "height")) {
                            DiscoveryFilterEditor(
                                DiscoveryFilter(filter, true, emptyList(), "number", emptyList(), 1),
                                null,
                                listOf(5, 25),
                                false,
                                showLabel = false,
                            ) {}
                        }
                        Text(discoveryDistanceLabel(2, false))
                    }
                }
            }
        }
        for (tag in tags) {
            compose.runOnIdle { active.value = tag }
            val resources = localizedResources(tag)
            for (id in listOf(
                R.string.discovery_filter_photo_count,
                R.string.discovery_filter_yes,
                R.string.discovery_filter_from_cm,
                R.string.discovery_filter_to_cm,
            )) {
                val translated = resources.getString(id)
                if (tag != "fr-FR") assertNotEquals(english.getString(id), translated)
                compose.onNodeWithText(translated).performScrollTo().assertIsDisplayed()
            }
        }
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        if (InstrumentationRegistry.getArguments().getString("captureLocalizedFilters") == "true") {
            val screenshot = compose.onRoot().captureToImage().asAndroidBitmap()
            File(instrumentation.targetContext.cacheDir, "r23c-compact-fr.png").outputStream().use {
                screenshot.compress(Bitmap.CompressFormat.PNG, 100, it)
            }
        }
    }

    @Test
    fun retryAdviceRecomputesElapsedTimeWhenTheScreenResumes() {
        val owner =
            object : LifecycleOwner {
                override val lifecycle = LifecycleRegistry.createUnsafe(this)
            }
        compose.runOnUiThread { owner.lifecycle.currentState = Lifecycle.State.RESUMED }
        val deadline = SystemClock.elapsedRealtime() + 3_000
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme {
                    CompositionLocalProvider(LocalLifecycleOwner provides owner) { PasswordRetryFeedback(deadline) }
                }
            }
        }
        compose.onNodeWithText("Too many attempts.", substring = true).assertExists()
        compose.runOnIdle { owner.lifecycle.currentState = Lifecycle.State.CREATED }
        // The deadline uses elapsed real time, independently of the Compose test clock.
        SystemClock.sleep((deadline - SystemClock.elapsedRealtime() + 100).coerceAtLeast(0L))
        compose.onNodeWithText("You can try signing in again.").assertDoesNotExist()
        compose.runOnIdle { owner.lifecycle.currentState = Lifecycle.State.RESUMED }
        compose.waitUntil(5_000) {
            compose.onAllNodesWithText("You can try signing in again.").fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun localizedResources(tag: String): android.content.res.Resources {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val config = Configuration(context.resources.configuration)
        val locale = Locale.forLanguageTag(tag)
        config.setLocales(LocaleList(locale))
        config.setLayoutDirection(locale)
        return context.createConfigurationContext(config).resources
    }
}
