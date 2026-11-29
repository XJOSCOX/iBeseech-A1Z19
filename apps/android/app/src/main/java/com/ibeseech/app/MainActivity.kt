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
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import com.ibeseech.app.core.preferences.AppearanceControls
import com.ibeseech.app.core.preferences.FoundationPreferences
import com.ibeseech.app.core.preferences.LocalAppearanceControls
import kotlinx.coroutines.launch
import java.io.IOException

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val preferences = FoundationPreferences(this)
        setContent {
            val appearance by preferences.appearance.collectAsStateWithLifecycle(initialValue = null)
            val mode = appearance ?: return@setContent
            val dark = mode.isDark(isSystemInDarkTheme())
            var saveFailed by remember { mutableStateOf(false) }
            SideEffect {
                val detectDark: (Resources) -> Boolean = { dark }
                enableEdgeToEdge(
                    statusBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT, detectDark),
                    navigationBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT, detectDark),
                )
            }
            CompositionLocalProvider(
                LocalAppearanceControls provides
                    AppearanceControls(mode) { selected ->
                        lifecycleScope.launch {
                            saveFailed =
                                try {
                                    preferences.setAppearance(selected)
                                    false
                                } catch (_: IOException) {
                                    true
                                }
                        }
                    },
            ) {
                IbeseechApp(dark = dark, saveFailed = saveFailed)
            }
        }
    }
}
