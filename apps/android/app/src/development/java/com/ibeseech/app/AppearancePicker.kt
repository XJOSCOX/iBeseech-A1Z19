package com.ibeseech.app

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import com.ibeseech.app.core.designsystem.components.FoundationCard
import com.ibeseech.app.core.designsystem.theme.AppearanceMode
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import com.ibeseech.app.core.preferences.LocalAppearanceControls

@Composable
internal fun AppearancePicker() {
    val controls = LocalAppearanceControls.current ?: return
    FoundationCard {
        Text(stringResource(R.string.appearance_title), style = MaterialTheme.typography.titleMedium)
        Column(Modifier.selectableGroup()) {
            AppearanceMode.entries.forEach { mode ->
                val label =
                    when (mode) {
                        AppearanceMode.SYSTEM -> R.string.appearance_system
                        AppearanceMode.LIGHT -> R.string.appearance_light
                        AppearanceMode.DARK -> R.string.appearance_dark
                    }
                Row(
                    Modifier.fillMaxWidth().heightIn(min = DesignTokens.touchTarget).selectable(
                        selected = controls.mode == mode,
                        role = Role.RadioButton,
                        onClick = { controls.select(mode) },
                    ),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                ) {
                    RadioButton(selected = controls.mode == mode, onClick = null)
                    Text(stringResource(label))
                }
            }
        }
    }
}
