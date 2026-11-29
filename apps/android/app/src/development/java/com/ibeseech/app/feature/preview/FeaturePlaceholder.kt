package com.ibeseech.app.feature.preview

import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.tokens.DesignTokens

@Composable
internal fun FeaturePlaceholder(
    @StringRes title: Int,
    @StringRes description: Int,
    @DrawableRes icon: Int,
) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
        Column(
            Modifier
                .widthIn(max = DesignTokens.readableWidth)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(DesignTokens.inset),
            verticalArrangement = Arrangement.spacedBy(DesignTokens.gap),
        ) {
            Icon(
                painterResource(icon),
                contentDescription = null,
                modifier = Modifier.size(DesignTokens.iconSize),
                tint = MaterialTheme.colorScheme.primary,
            )
            Text(
                stringResource(title),
                style = MaterialTheme.typography.headlineMedium,
                modifier = Modifier.semantics { heading() },
            )
            Text(stringResource(description))
            Text(stringResource(R.string.nav_placeholder), color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
