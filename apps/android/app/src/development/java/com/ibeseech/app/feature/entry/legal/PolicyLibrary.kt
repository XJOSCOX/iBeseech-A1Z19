package com.ibeseech.app.feature.entry.legal

import androidx.annotation.Keep
import androidx.annotation.StringRes
import com.ibeseech.app.R
import kotlinx.serialization.Serializable
import java.io.IOException
import java.nio.ByteBuffer
import java.security.MessageDigest

@Keep
@Serializable
internal enum class PolicyId(
    val identifier: String,
    @StringRes val label: Int,
) {
    TERMS("terms-of-service", R.string.entry_terms),
    PRIVACY("privacy-policy", R.string.entry_privacy),
    COOKIES("cookie-policy", R.string.entry_cookies),
}

internal data class LegalPolicy(
    val title: String,
    val language: String,
    val version: String,
    val sha256: String,
    val blocks: List<LegalBlock>,
    val approved: Boolean = false,
)

internal class PolicyLibrary private constructor(
    private val policies: Map<Pair<PolicyId, String>, LegalPolicy>,
) {
    val requiredAvailable: Boolean
        get() = PolicyId.entries.all { (it to DEFAULT_LOCALE) in policies }

    fun find(
        id: PolicyId,
        language: String,
    ): LegalPolicy? = policies[id to language] ?: policies[id to DEFAULT_LOCALE]

    fun approved(
        id: PolicyId,
        language: String,
        version: String,
        digest: String,
    ): LegalPolicy? = policies[id to language]?.takeIf { it.approved && it.version == version && it.sha256 == digest }

    companion object {
        private const val DEFAULT_LOCALE = "en"
        private const val MAX_POLICY_SIZE = 262_144
        private val languagePattern = Regex("[a-z]{2,3}")
        private val versionPattern = Regex("[0-9]+(?:\\.[0-9]+)+")
        private val hashPattern = Regex("[0-9a-f]{64}")

        fun load(readAsset: (String) -> ByteArray): PolicyLibrary {
            val index = readText("policies/index.tsv", 8_192, readAsset) ?: return PolicyLibrary(emptyMap())
            val rows =
                index
                    .lineSequence()
                    .filter(String::isNotBlank)
                    .map { it.split('\t') }
                    .toList()
            val policies =
                rows
                    .filter { it.size == 6 }
                    .groupBy { it[0] to it[1] }
                    .mapNotNull { (_, matches) -> matches.singleOrNull()?.let { policy(it, readAsset) } }
                    .toMap()
            return PolicyLibrary(policies)
        }

        private fun policy(
            row: List<String>,
            readAsset: (String) -> ByteArray,
        ): Pair<Pair<PolicyId, String>, LegalPolicy>? {
            val (name, language, version, status, hash) = row
            val title = row[5]
            val id = PolicyId.entries.firstOrNull { it.identifier == name } ?: return null
            if (!languagePattern.matches(language) || !versionPattern.matches(version) ||
                status !in setOf("draft", "approved") || !hashPattern.matches(hash) || title.isBlank()
            ) {
                return null
            }
            val path = "policies/$name-$language.md"
            val bytes = readBytes(path, MAX_POLICY_SIZE, readAsset) ?: return null
            val actual = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
            if (actual != hash) return null
            val markdown = decode(bytes) ?: return null
            val lead =
                markdown
                    .lineSequence()
                    .filter(String::isNotBlank)
                    .take(3)
                    .toList()
            if (lead.size != 3 || lead[0] != "# $title" || !lead[1].startsWith("**Version $version | ") ||
                !lead[1].endsWith("**")
            ) {
                return null
            }
            val blocks = parseLegalMarkdown(markdown)
            if (blocks.size < 3) return null
            return (id to language) to LegalPolicy(title, language, version, hash, blocks, status == "approved")
        }

        private fun readBytes(
            path: String,
            limit: Int,
            readAsset: (String) -> ByteArray,
        ): ByteArray? =
            try {
                readAsset(path).takeIf { it.size in 1..limit }
            } catch (_: IOException) {
                null
            }

        private fun readText(
            path: String,
            limit: Int,
            readAsset: (String) -> ByteArray,
        ): String? = readBytes(path, limit, readAsset)?.let(::decode)

        private fun decode(bytes: ByteArray): String? =
            try {
                Charsets.UTF_8
                    .newDecoder()
                    .decode(ByteBuffer.wrap(bytes))
                    .toString()
                    .takeUnless { '\u0000' in it }
            } catch (_: IOException) {
                null
            }
    }
}
