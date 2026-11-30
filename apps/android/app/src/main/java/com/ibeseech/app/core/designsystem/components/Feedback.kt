package com.ibeseech.app.core.designsystem.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.tokens.DesignTokens

@Composable
internal fun FoundationCard(content: @Composable () -> Unit) {
    Card(
        elevation = CardDefaults.cardElevation(defaultElevation = DesignTokens.cardElevation),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
    ) {
        Column(Modifier.padding(DesignTokens.gap), verticalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
            content()
        }
    }
}

@Composable
internal fun LoadingIndicator() {
    Text(
        text = stringResource(R.string.foundation_loading),
        modifier = Modifier.semantics { progressBarRangeInfo = ProgressBarRangeInfo.Indeterminate },
    )
}

@Composable
internal fun EmptyState(
    title: String,
    detail: String,
) {
    FoundationCard {
        Text(title, style = MaterialTheme.typography.titleMedium)
        Text(detail, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
internal fun ErrorState(
    title: String,
    detail: String,
) {
    FoundationCard {
        Text(title, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.titleMedium)
        Text(detail)
    }
}

@Composable
internal fun FoundationDialog(
    title: String,
    detail: String,
    onDismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = { Text(detail) },
        confirmButton = { FoundationTextButton(stringResource(R.string.foundation_close), onDismiss) },
    )
}

@Composable
internal fun FoundationDivider() {
    HorizontalDivider(thickness = DesignTokens.borderWidth)
}
