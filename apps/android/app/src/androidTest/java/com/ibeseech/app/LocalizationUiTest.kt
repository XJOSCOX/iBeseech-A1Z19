package com.ibeseech.app

import androidx.compose.material3.Text
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import org.junit.Rule
import org.junit.Test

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
}
