package com.ibeseech.app.feature.entry.legal

import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle

internal sealed interface LegalBlock {
    data class Heading(
        val level: Int,
        val text: String,
    ) : LegalBlock

    data class Paragraph(
        val text: String,
    ) : LegalBlock

    data class Item(
        val marker: String,
        val text: String,
    ) : LegalBlock

    data class Table(
        val rows: List<List<String>>,
    ) : LegalBlock

    data object Divider : LegalBlock
}

private val heading = Regex("^(#{1,6})\\s+(.+)$")
private val list = Regex("^(\\d+[.)]|[-*+])\\s+(.+)$")
private val separator = Regex("^:?-{3,}:?$")
private val divider = Regex("^(?:-{3,}|\\*{3,}|_{3,})$")
private val emphasis = Regex("\\*\\*([^*]+)\\*\\*|\\*([^*]+)\\*|__([^_]+)__|_([^_]+)_")

internal fun parseLegalMarkdown(markdown: String): List<LegalBlock> =
    buildList {
        val lines = markdown.lines()
        val paragraph = mutableListOf<String>()

        fun flush() {
            if (paragraph.isNotEmpty()) add(LegalBlock.Paragraph(paragraph.joinToString(" ")))
            paragraph.clear()
        }
        var index = 0
        while (index < lines.size) {
            val line = lines[index].trim()
            val headingMatch = heading.matchEntire(line)
            val item = list.matchEntire(line)
            val header = cells(line)
            val rule = lines.getOrNull(index + 1)?.trim()?.let(::cells)
            when {
                line.isEmpty() -> {
                    flush()
                }

                divider.matches(line) -> {
                    flush()
                    add(LegalBlock.Divider)
                }

                headingMatch != null -> {
                    flush()
                    add(LegalBlock.Heading(headingMatch.groupValues[1].length, headingMatch.groupValues[2]))
                }

                item != null -> {
                    flush()
                    val marker = item.groupValues[1]
                    add(LegalBlock.Item(if (marker in listOf("-", "*", "+")) "•" else marker, item.groupValues[2]))
                }

                header != null && rule != null && header.size == rule.size && rule.all(separator::matches) -> {
                    flush()
                    val rows = mutableListOf(header)
                    index += 2
                    while (index < lines.size) {
                        val row = cells(lines[index].trim()) ?: break
                        // Keep irregular rows visible instead of dropping source content.
                        rows.add(row)
                        index++
                    }
                    add(LegalBlock.Table(rows))
                    continue
                }

                else -> {
                    paragraph.add(line)
                }
            }
            index++
        }
        flush()
    }

private fun cells(line: String): List<String>? =
    line
        .takeIf { it.startsWith('|') && it.endsWith('|') && it.length > 2 }
        ?.substring(1, line.length - 1)
        ?.split('|')
        ?.map(String::trim)

internal fun legalEmphasis(text: String) =
    buildAnnotatedString {
        var cursor = 0
        for (match in emphasis.findAll(text)) {
            append(text.substring(cursor, match.range.first))
            val bold = match.groups[1]?.value ?: match.groups[3]?.value
            val italic = match.groups[2]?.value ?: match.groups[4]?.value
            if (bold != null) withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append(bold) }
            if (italic != null) withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { append(italic) }
            cursor = match.range.last + 1
        }
        append(text.substring(cursor))
    }
