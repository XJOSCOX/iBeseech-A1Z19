package com.ibeseech.app

import android.content.res.Resources
import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.core.preferences.AppearanceControls
import com.ibeseech.app.core.preferences.FoundationPreferences
import com.ibeseech.app.core.preferences.LocalAppearanceControls
import kotlinx.coroutines.launch
import java.io.IOException

internal data class LanguageControls(
    val language: AppLanguage,
    val select: (AppLanguage) -> Unit,
)

internal val LocalLanguageControls = staticCompositionLocalOf<LanguageControls?> { null }

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val preferences = FoundationPreferences(this)
        setContent {
            val display by preferences.display.collectAsStateWithLifecycle(initialValue = null)
            val selection = display ?: return@setContent
            val dark = selection.appearance.isDark(isSystemInDarkTheme())
            var saveFailed by remember { mutableStateOf(false) }

            fun save(write: suspend () -> Unit) {
                lifecycleScope.launch {
                    saveFailed =
                        try {
                            write()
                            false
                        } catch (_: IOException) {
                            true
                        }
                }
            }
            CompositionLocalProvider(
                LocalAppearanceControls provides
                    AppearanceControls(selection.appearance) { mode ->
                        save { preferences.setAppearance(mode) }
                    },
                LocalLanguageControls provides
                    LanguageControls(selection.language) { language ->
                        save { preferences.setLanguage(language) }
                    },
            ) {
                FoundationLocale(selection.language) {
                    IbeseechApp(dark = dark, saveFailed = saveFailed) { memberEdgeToEdge ->
                        val detectDark: (Resources) -> Boolean = { dark }
                        enableEdgeToEdge(
                            statusBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT, detectDark),
                            navigationBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT, detectDark),
                        )
                        window.isNavigationBarContrastEnforced = !memberEdgeToEdge
                    }
                }
            }
        }
    }
}
