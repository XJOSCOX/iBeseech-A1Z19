package com.ibeseech.app

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import com.ibeseech.app.core.designsystem.theme.AppearanceMode
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.preferences.FoundationPreferences
import com.ibeseech.app.feature.entry.WelcomePreference
import com.ibeseech.app.feature.entry.legal.LegalBlock
import com.ibeseech.app.feature.entry.legal.PolicyId
import com.ibeseech.app.feature.entry.legal.PolicyLibrary
import com.ibeseech.app.feature.entry.legal.legalEmphasis
import com.ibeseech.app.feature.entry.legal.parseLegalMarkdown
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.FileNotFoundException
import java.security.MessageDigest

class LegalDraftTest {
    @get:Rule
    val temporary = TemporaryFolder()

    @Test
    fun threeVerifiedDraftsLoadAndFallBackToEnglish() {
        val library = open(assets())
        assertTrue(library.requiredAvailable)
        for (id in PolicyId.entries) {
            val policy = checkNotNull(library.find(id, "ht"))
            assertEquals("en", policy.language)
            assertEquals("0.1", policy.version)
            assertTrue(policy.blocks.any { it is LegalBlock.Paragraph })
        }
    }

    @Test
    fun missingOrChangedBytesFailClosedForRequiredDrafts() {
        val valid = assets()
        val index = "policies/index.tsv"
        val terms = "policies/terms-of-service-en.md"
        assertFalse(open(valid - index).requiredAvailable)
        assertFalse(open(valid - terms).requiredAvailable)
        val changed = open(valid + (terms to "tampered".toByteArray()))
        assertFalse(changed.requiredAvailable)
        assertNull(changed.find(PolicyId.TERMS, "en"))
        assertTrue(changed.find(PolicyId.COOKIES, "en") != null)
    }

    @Test
    fun duplicateMetadataAndStructurallyInvalidContentDoNotLoad() {
        val originals = assets()
        val path = "policies/index.tsv"
        val manifest = originals.getValue(path).decodeToString()
        val duplicated = originals + (path to (manifest + manifest.lineSequence().first() + "\n").toByteArray())
        assertFalse(open(duplicated).requiredAvailable)
        assertFalse(open(assets(titleLine = "Broken metadata")).requiredAvailable)
    }

    @Test
    fun supportedFormattingRetainsTextAndTableRows() {
        val blocks =
            parseLegalMarkdown(
                "# Title\n\n## Section\nText with **bold** and *italic*.\n- First\n2. Second\n\n---\n\n| A | B |\n|---|---|\n|C|D|",
            )
        assertEquals(LegalBlock.Heading(1, "Title"), blocks[0])
        assertEquals(LegalBlock.Heading(2, "Section"), blocks[1])
        val annotated = legalEmphasis((blocks[2] as LegalBlock.Paragraph).text)
        assertEquals("Text with bold and italic.", annotated.text)
        assertEquals(2, annotated.spanStyles.size)
        assertEquals(LegalBlock.Item("•", "First"), blocks[3])
        assertEquals(LegalBlock.Item("2.", "Second"), blocks[4])
        assertEquals(LegalBlock.Divider, blocks[5])
        assertEquals(LegalBlock.Table(listOf(listOf("A", "B"), listOf("C", "D"))), blocks[6])
    }

    @Test
    fun welcomeCompletionSurvivesStorageReopeningAndDraftChanges() =
        runBlocking {
            val file = temporary.root.resolve("welcome.preferences_pb")
            val firstJob = SupervisorJob()
            try {
                val first = WelcomePreference(PreferenceDataStoreFactory.create(scope = CoroutineScope(Dispatchers.IO + firstJob)) { file })
                assertFalse(first.completed.first())
                first.setCompleted(true)
            } finally {
                firstJob.cancelAndJoin()
            }
            val secondJob = SupervisorJob()
            try {
                val reopened =
                    WelcomePreference(PreferenceDataStoreFactory.create(scope = CoroutineScope(Dispatchers.IO + secondJob)) { file })
                val before = open(assets()).find(PolicyId.TERMS, "en")
                val after = open(assets(version = "0.2")).find(PolicyId.TERMS, "en")
                assertEquals("0.2", after?.version)
                assertNotEquals(before?.sha256, after?.sha256)
                assertTrue(reopened.completed.first())
            } finally {
                secondJob.cancelAndJoin()
            }
        }

    @Test
    fun previewResetPreservesIndependentDisplayPreferences() =
        runBlocking {
            val file = temporary.root.resolve("reset.preferences_pb")
            val job = SupervisorJob()
            try {
                val store = PreferenceDataStoreFactory.create(scope = CoroutineScope(Dispatchers.IO + job)) { file }
                val display = FoundationPreferences(store)
                val preview = WelcomePreference(store)
                display.setAppearance(AppearanceMode.DARK)
                display.setLanguage(AppLanguage.HAITIAN_CREOLE)
                preview.setCompleted(true)
                preview.setCompleted(false)
                assertFalse(preview.completed.first())
                assertEquals(AppearanceMode.DARK, display.display.first().appearance)
                assertEquals(AppLanguage.HAITIAN_CREOLE, display.display.first().language)
            } finally {
                job.cancelAndJoin()
            }
        }

    private fun assets(
        version: String = "0.1",
        titleLine: String = "# Title",
    ): Map<String, ByteArray> {
        val bytes = "$titleLine\n\n**Version $version | English | Draft test**\n\nPolicy text.\n".toByteArray()
        val hash = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
        val index = PolicyId.entries.joinToString("\n", postfix = "\n") { "${it.identifier}\ten\t$version\tdraft\t$hash\tTitle" }
        val documents = PolicyId.entries.associate { "policies/${it.identifier}-en.md" to bytes }
        return documents + ("policies/index.tsv" to index.toByteArray())
    }

    private fun open(assets: Map<String, ByteArray>): PolicyLibrary =
        PolicyLibrary.load { path -> assets[path] ?: throw FileNotFoundException() }
}
