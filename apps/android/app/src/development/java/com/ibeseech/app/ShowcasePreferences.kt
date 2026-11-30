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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import com.ibeseech.app.core.designsystem.components.FoundationCard
import com.ibeseech.app.core.designsystem.theme.AppearanceMode
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.preferences.LocalAppearanceControls

@Composable
internal fun AppearancePicker() {
    val controls = LocalAppearanceControls.current ?: return
    ShowcasePicker(stringResource(R.string.appearance_title), AppearanceMode.entries, controls.mode, controls.select) { mode ->
        stringResource(
            when (mode) {
                AppearanceMode.SYSTEM -> R.string.appearance_system
                AppearanceMode.LIGHT -> R.string.appearance_light
                AppearanceMode.DARK -> R.string.appearance_dark
            },
        )
    }
}

@Composable
internal fun LanguagePicker() {
    val controls = LocalLanguageControls.current ?: return
    ShowcasePicker(stringResource(R.string.language_title), AppLanguage.entries, controls.language, controls.select) { language ->
        stringResource(language.labelResource())
    }
}

internal fun AppLanguage.labelResource(): Int =
    when (this) {
        AppLanguage.SYSTEM -> R.string.language_system
        AppLanguage.ENGLISH -> R.string.language_en
        AppLanguage.FRENCH -> R.string.language_fr
        AppLanguage.HAITIAN_CREOLE -> R.string.language_ht
        AppLanguage.SPANISH -> R.string.language_es
        AppLanguage.PORTUGUESE -> R.string.language_pt
        AppLanguage.GERMAN -> R.string.language_de
        AppLanguage.ITALIAN -> R.string.language_it
        AppLanguage.DUTCH -> R.string.language_nl
    }

@Composable
private fun <T> ShowcasePicker(
    title: String,
    options: List<T>,
    selected: T,
    onSelect: (T) -> Unit,
    label: @Composable (T) -> String,
) {
    FoundationCard {
        Text(title, style = MaterialTheme.typography.titleMedium)
        Column(Modifier.selectableGroup()) {
            options.forEach { option ->
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = DesignTokens.touchTarget)
                        .clip(MaterialTheme.shapes.extraSmall)
                        .selectable(
                            selected = selected == option,
                            role = Role.RadioButton,
                            onClick = { onSelect(option) },
                        ),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                ) {
                    RadioButton(selected = selected == option, onClick = null)
                    Text(label(option))
                }
            }
        }
    }
}
