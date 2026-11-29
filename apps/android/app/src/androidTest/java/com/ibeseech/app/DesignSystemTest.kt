package com.ibeseech.app

import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.platform.app.InstrumentationRegistry
import com.ibeseech.app.core.designsystem.components.FoundationPasswordField
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import org.junit.Rule
import org.junit.Test

class DesignSystemTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun passwordVisibilityUsesAnActionDescription() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        compose.setContent { IbeseechTheme { FoundationPasswordField("sample", {}, "Example") } }
        compose.onNodeWithContentDescription(context.getString(R.string.foundation_show_password)).performClick()
        compose.onNodeWithContentDescription(context.getString(R.string.foundation_hide_password)).assertExists()
    }

    @Test
    fun loadingButtonCannotBeActivated() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        compose.setContent {
            IbeseechTheme {
                Column { PrimaryButton("Example", { error("Unexpected activation") }, loading = true) }
            }
        }
        compose.onNodeWithText(context.getString(R.string.foundation_loading)).assertIsNotEnabled()
    }
}
