package com.ibeseech.app.feature.entry.legal

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationDivider
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import com.ibeseech.app.feature.entry.EntryPanel

@Composable
internal fun LegalViewer(
    id: PolicyId,
    policies: PolicyLibrary,
    onBack: () -> Unit,
) {
    val language = LocalConfiguration.current.locales[0]?.language ?: "en"
    val policy = policies.find(id, language)
    EntryPanel(Modifier.testTag("legal-viewer"), reading = true, header = {
        FoundationTextButton(stringResource(R.string.entry_back), onBack, modifier = Modifier.testTag("entry-back"))
    }) {
        if (policy == null) {
            Text(stringResource(id.label), style = MaterialTheme.typography.headlineMedium)
            Text(stringResource(R.string.entry_documents_unavailable), color = MaterialTheme.colorScheme.error)
            return@EntryPanel
        }
        Text(
            stringResource(R.string.entry_draft_version, policy.version),
            modifier = Modifier.testTag("legal-document-" + id.identifier),
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.primary,
        )
        val documentLanguage = if (policy.language == "en") stringResource(R.string.language_en) else policy.language
        Text(
            stringResource(
                if (policy.language == language) R.string.entry_document_language else R.string.entry_document_fallback,
                documentLanguage,
            ),
        )
        policy.blocks.forEach { block ->
            when (block) {
                is LegalBlock.Heading -> {
                    Text(
                        legalEmphasis(block.text),
                        modifier = Modifier.semantics { heading() },
                        style = if (block.level == 1) MaterialTheme.typography.headlineMedium else MaterialTheme.typography.titleMedium,
                    )
                }

                is LegalBlock.Paragraph -> {
                    Text(legalEmphasis(block.text))
                }

                is LegalBlock.Item -> {
                    Row(horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
                        Text(block.marker)
                        Text(legalEmphasis(block.text), Modifier.weight(1f))
                    }
                }

                is LegalBlock.Table -> {
                    LegalTable(block)
                }

                LegalBlock.Divider -> {
                    FoundationDivider()
                }
            }
        }
    }
}

@Composable
private fun LegalTable(table: LegalBlock.Table) {
    Column(Modifier.horizontalScroll(rememberScrollState()).testTag("legal-table")) {
        val columnCount = table.rows.maxOf { it.size }
        table.rows.forEachIndexed { index, row ->
            Row(verticalAlignment = Alignment.Top) {
                repeat(columnCount) { column ->
                    Text(
                        legalEmphasis(row.getOrElse(column) { "" }),
                        Modifier.width(192.dp).padding(DesignTokens.compact),
                        fontWeight = if (index == 0) FontWeight.SemiBold else null,
                    )
                }
            }
            FoundationDivider()
        }
    }
}
