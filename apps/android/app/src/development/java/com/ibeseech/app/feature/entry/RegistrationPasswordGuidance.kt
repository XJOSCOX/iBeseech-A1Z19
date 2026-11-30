package com.ibeseech.app.feature.entry

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.tokens.DesignTokens

private val passwordChips =
    listOf(
        PasswordRequirement.Length to R.string.auth_rule_length,
        PasswordRequirement.Uppercase to R.string.auth_rule_upper,
        PasswordRequirement.Lowercase to R.string.auth_rule_lower,
        PasswordRequirement.Number to R.string.auth_rule_number,
        PasswordRequirement.Symbol to R.string.auth_rule_symbol,
    )

@Composable
internal fun RegistrationPasswordGuidance(
    unmet: Set<PasswordRequirement>,
    confirmationEntered: Boolean,
) {
    val colors = MaterialTheme.colorScheme
    Column(verticalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
            verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
        ) {
            passwordChips.forEach { (requirement, label) ->
                val met = requirement !in unmet
                val text = stringResource(label)
                val status = stringResource(if (met) R.string.auth_rule_met else R.string.auth_rule_pending, text)
                Surface(
                    modifier = Modifier.semantics(mergeDescendants = true) { stateDescription = status },
                    shape = MaterialTheme.shapes.small,
                    color = if (met) colors.primaryContainer else colors.surfaceContainerLow,
                    contentColor = if (met) colors.onPrimaryContainer else colors.onSurfaceVariant,
                    border = BorderStroke(DesignTokens.borderWidth, if (met) colors.primary else colors.outlineVariant),
                ) {
                    Row(
                        Modifier.padding(horizontal = DesignTokens.compact, vertical = DesignTokens.compact / 2),
                        horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (met) Text("✓", Modifier.clearAndSetSemantics { }, style = MaterialTheme.typography.labelSmall)
                        Text(text, style = MaterialTheme.typography.labelMedium)
                    }
                }
            }
        }
        if (PasswordRequirement.Bytes in unmet) {
            Text(stringResource(R.string.auth_rule_bytes), color = colors.error, style = MaterialTheme.typography.bodySmall)
        }
        if (confirmationEntered && PasswordRequirement.Match in unmet) {
            Text(stringResource(R.string.auth_password_mismatch), color = colors.error, style = MaterialTheme.typography.bodySmall)
        }
    }
}
