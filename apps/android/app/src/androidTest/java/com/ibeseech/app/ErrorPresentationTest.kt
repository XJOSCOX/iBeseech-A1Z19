package com.ibeseech.app

import androidx.compose.material3.Text
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.error.AppFailure
import com.ibeseech.app.core.error.TransportFailure
import com.ibeseech.app.core.error.labelResource
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import org.junit.Rule
import org.junit.Test

class ErrorPresentationTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun darkThemeRendersOneLocalizedOfflineMessage() {
        compose.setContent {
            FoundationLocale(AppLanguage.HAITIAN_CREOLE) {
                IbeseechTheme(dark = true) {
                    Text(stringResource(AppFailure.Transport(TransportFailure.OFFLINE).labelResource()))
                }
            }
        }
        compose.onAllNodesWithText("Pa gen rezo ki disponib.").assertCountEquals(1)
    }
}
