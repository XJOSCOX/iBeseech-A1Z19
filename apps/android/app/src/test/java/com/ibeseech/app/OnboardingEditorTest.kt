package com.ibeseech.app

import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.OnboardingDraft
import com.ibeseech.app.feature.entry.OnboardingEditor
import com.ibeseech.app.feature.entry.OnboardingField
import com.ibeseech.app.feature.entry.OnboardingMutation
import com.ibeseech.app.feature.entry.OnboardingProgress
import com.ibeseech.app.feature.entry.heightCentimeters
import com.ibeseech.app.feature.entry.heightInFeetAndInches
import com.ibeseech.app.feature.entry.imperialHeight
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class OnboardingEditorTest {
    @Test
    fun draftResumesAtBiographyAndPreservesDeferredPreferencesAndPrompts() =
        runBlocking {
            val fields =
                listOf(
                    OnboardingField("interests", 400, false),
                    OnboardingField("biography", 1500, false),
                    OnboardingField("prompt1", 350, false),
                    OnboardingField("prompt2", 350, false),
                    OnboardingField("preferredAgeRange", 24, false),
                    OnboardingField("preferredDistance", 40, false),
                )
            val saved =
                mutableMapOf<String, String?>(
                    "interests" to "music",
                    "prompt1" to "Saved prompt",
                    "preferredAgeRange" to "26-40",
                    "preferredDistance" to "25",
                )
            var revision = 3
            val editor =
                OnboardingEditor { mutation ->
                    if (mutation != null) {
                        saved[mutation.field] = mutation.value
                        revision++
                    }
                    val next = fields.firstOrNull { it.key !in saved }?.key
                    OnboardingDraft(1, revision, fields, saved.toMap(), OnboardingProgress(saved.size, fields.size, next, false))
                }
            editor.resume()
            assertEquals("biography", editor.field?.key)
            assertEquals(OnboardingProgress(1, 2, "biography", false), editor.draft?.progress)
            editor.backToAbout()
            assertEquals("interests", editor.field?.key)
            assertEquals("music", editor.text)
            editor.save()
            editor.save(skip = true)
            assertNull(editor.field)
            assertEquals(2, editor.draft?.progress?.answered)
            assertEquals("26-40", saved["preferredAgeRange"])
            assertEquals("25", saved["preferredDistance"])
            assertEquals("Saved prompt", saved["prompt1"])
            assertFalse(saved.containsKey("prompt2"))
        }

    @Test
    fun lifestyleChoicesSaveAndMultipleSelectionsRequireExplicitAdvance() =
        runBlocking {
            val fields =
                listOf(
                    OnboardingField("smoking", 80, false),
                    OnboardingField("drinking", 80, false),
                    OnboardingField("languages", 240, false),
                    OnboardingField("interests", 400, false, listOf("music", "pets"), multiple = true),
                )
            val server = DraftServer(fields)
            val editor = OnboardingEditor(server::exchange)
            editor.resume()
            editor.choose("smoking", "never_smoke")
            assertEquals("drinking", editor.field?.key)
            editor.choose("drinking", "free text")
            assertEquals(1, server.sent.size)
            editor.choose("drinking", "drink_sometimes")
            assertEquals("languages", editor.field?.key)
            editor.choose("languages", "lang_en")
            assertEquals(2, server.sent.size)
            for (invalid in listOf("lang_en,lang_en", "lang_en,unknown", "lang_en,")) {
                editor.edit(invalid)
                assertFalse(editor.validText)
                editor.save()
            }
            assertEquals(2, server.sent.size)
            editor.edit("lang_en,lang_ht")
            assertEquals(2, server.sent.size)
            assertEquals("languages", editor.field?.key)
            editor.save()
            assertEquals("interests", editor.field?.key)
            editor.edit("music,pets")
            editor.save()
            editor.back()
            assertEquals("music,pets", editor.text)
            editor.back()
            assertEquals("lang_en,lang_ht", editor.text)
        }

    @Test
    fun publishedQuestionsUseConfiguredOrderAndKeepTheEditAfterARevisionConflict() =
        runBlocking {
            val languages =
                OnboardingField(
                    "languages",
                    240,
                    true,
                    listOf("lang_fr", "lang_en", "lang_ht"),
                    multiple = true,
                    minSelections = 2,
                    maxSelections = 2,
                )
            val prompt = OnboardingField("prompt1", 100, false)
            var revision = 2
            var fields = listOf(languages, prompt)
            var seen: OnboardingMutation? = null
            val editor =
                OnboardingEditor { mutation ->
                    if (mutation != null) {
                        seen = mutation
                        fields = listOf(OnboardingField("occupation", 60, false), languages, prompt)
                        revision = 3
                        throw AuthException(AuthFailure.Conflict)
                    }
                    OnboardingDraft(1, 1, fields, emptyMap(), OnboardingProgress(0, fields.size, fields.first().key, false), revision)
                }
            editor.resume()
            assertEquals("languages", editor.field?.key)
            assertEquals(listOf("lang_fr", "lang_en", "lang_ht"), editor.field?.options)
            assertEquals("prompt1", checkNotNull(editor.draft).fields.last().key)
            editor.edit("lang_en")
            assertFalse(editor.validText)
            editor.edit("lang_fr,lang_en,lang_ht")
            assertFalse(editor.validText)
            editor.edit("lang_fr,lang_en")
            assertTrue(editor.validText)
            editor.save()
            assertEquals(2, seen?.configurationRevision)
            assertEquals(3, editor.draft?.configurationRevision)
            assertEquals("languages", editor.field?.key)
            assertEquals("lang_fr,lang_en", editor.text)
            assertEquals("occupation", checkNotNull(editor.draft).fields.first().key)
        }

    @Test
    fun heightUsesWholeCentimetersAndNormalizesFeetAndInches() {
        assertEquals(175, imperialHeight("5", "9"))
        assertEquals(5 to 9, heightInFeetAndInches(175))
        assertEquals(175, heightCentimeters("175 cm"))
        assertNull(imperialHeight("5", "12"))
        assertNull(imperialHeight("5", ""))
        assertNull(heightCentimeters("0 cm"))
        assertNull(heightCentimeters("5 - 9"))
    }

    @Test
    fun savesResumesAndAllowsOptionalSkipAndBack() =
        runBlocking {
            val server = DraftServer()
            val first = OnboardingEditor(server::exchange)
            first.resume()
            assertFalse(first.validText)
            first.edit("Synthetic")
            first.save()
            assertEquals("religion", first.field?.key)
            first.back()
            assertEquals("Synthetic", first.text)
            val anotherDevice = OnboardingEditor(server::exchange)
            anotherDevice.resume()
            assertEquals("religion", anotherDevice.field?.key)
            anotherDevice.save(skip = true)
            assertNull(anotherDevice.field)
            assertEquals(2, anotherDevice.draft?.progress?.answered)
            assertFalse(checkNotNull(anotherDevice.draft).progress.discoveryEligible)
        }

    @Test
    fun lostResponseResendsTheSameOperationAndRecoversTheServerDraft() =
        runBlocking {
            val server = DraftServer()
            val editor = OnboardingEditor(server::exchange)
            editor.resume()
            editor.edit("Synthetic")
            server.dropNextReply = true
            editor.save()
            assertTrue(editor.retryPending)
            assertEquals(AuthFailure.Network, editor.failure)
            editor.resume()
            assertFalse(editor.retryPending)
            assertEquals(1, editor.draft?.revision)
            assertEquals("religion", editor.field?.key)
            assertEquals(server.sent[0], server.sent[1])
        }

    @Test
    fun reconnectReloadsAfterOfflineStartAndConflictDoesNotOverwriteAnotherDevice() =
        runBlocking {
            val server = DraftServer()
            server.offline = true
            val first = OnboardingEditor(server::exchange)
            first.resume()
            assertNull(first.draft)
            server.offline = false
            first.resume()
            val second = OnboardingEditor(server::exchange)
            second.resume()
            first.edit("First device")
            first.save()
            second.edit("Second device")
            second.save()
            assertEquals(AuthFailure.Conflict, second.failure)
            assertEquals("First device", second.draft?.answers?.get("firstName"))
            assertFalse(second.retryPending)
        }

    @Test
    fun legacyTextRequiresAChoiceAndRetainsOtherAnswers() =
        runBlocking {
            val fields = listOf(OnboardingField("firstName", 80, true), OnboardingField("sex", 80, true))
            var saved = mapOf<String, String?>("firstName" to "Synthetic", "sex" to "legacy text")
            val editor =
                OnboardingEditor { mutation ->
                    if (mutation != null) saved = saved + (mutation.field to mutation.value)
                    OnboardingDraft(1, 2, fields, saved, OnboardingProgress(2, 2, null, false))
                }
            editor.resume()
            assertEquals("sex", editor.field?.key)
            assertEquals(listOf("man", "woman"), editor.field?.options)
            assertEquals(1, editor.draft?.progress?.answered)
            assertEquals("legacy text", saved["sex"])
            editor.edit("another text")
            editor.save()
            assertEquals("legacy text", saved["sex"])
            editor.edit("man")
            editor.save()
            assertEquals(mapOf("firstName" to "Synthetic", "sex" to "man"), saved)
            assertNull(editor.field)
        }

    @Test
    fun choiceAdvancesAfterSaveAndRetryKeepsItsDestination() =
        runBlocking {
            val server =
                DraftServer(
                    listOf(
                        OnboardingField("sex", 80, true, listOf("man", "woman")),
                        OnboardingField("birthDate", 10, true),
                    ),
                )
            val editor = OnboardingEditor(server::exchange)
            editor.resume()

            editor.choose("sex", "other")
            assertTrue(server.sent.isEmpty())
            server.dropNextReply = true
            editor.choose("sex", "woman")
            assertEquals("sex", editor.field?.key)
            assertTrue(editor.retryPending)
            editor.choose("sex", "man")

            editor.resume()
            assertEquals("birthDate", editor.field?.key)
            assertEquals("woman", editor.draft?.answers?.get("sex"))
            assertEquals(2, server.sent.size)
            assertEquals(server.sent[0], server.sent[1])
            editor.choose("sex", "man")
            assertEquals(2, server.sent.size)
        }

    @Test
    fun schoolOnlyFollowsDegreeChoicesAndBackSkipsItWhenNotApplicable() =
        runBlocking {
            val server =
                DraftServer(
                    listOf(
                        OnboardingField("educationLevel", 100, false),
                        OnboardingField("school", 160, false),
                        OnboardingField("occupation", 160, false),
                    ),
                )
            val editor = OnboardingEditor(server::exchange)
            editor.resume()
            editor.choose("educationLevel", "ged")
            assertEquals("occupation", editor.field?.key)
            assertEquals(listOf("educationLevel"), server.sent.map { it.field })
            val resumed = OnboardingEditor(server::exchange)
            resumed.resume()
            assertEquals("occupation", resumed.field?.key)
            resumed.back()
            assertEquals("educationLevel", resumed.field?.key)
            resumed.choose("educationLevel", "bachelor")
            assertEquals("school", resumed.field?.key)
            val samePage = OnboardingEditor(server::exchange)
            samePage.resume()
            assertEquals("school", samePage.field?.key)
            samePage.edit("Synthetic University")
            samePage.save()
            assertEquals("occupation", samePage.field?.key)
            assertEquals("Synthetic University", samePage.draft?.answers?.get("school"))
        }

    @Test
    fun nextAdvancesWhileSavingAndRetryPreservesTypingOnTheFollowingPage() =
        runBlocking {
            val server = DraftServer(listOf(OnboardingField("firstName", 80, true), OnboardingField("occupation", 160, false)))
            val saving = CompletableDeferred<Unit>()
            val finishSave = CompletableDeferred<Unit>()
            val editor =
                OnboardingEditor { mutation ->
                    if (mutation?.field == "firstName" && !saving.isCompleted) {
                        saving.complete(Unit)
                        finishSave.await()
                    }
                    server.exchange(mutation)
                }
            editor.resume()
            editor.edit("Sam")
            assertTrue(server.sent.isEmpty())
            server.dropNextReply = true
            val save = launch { editor.save() }
            saving.await()
            assertEquals("occupation", editor.field?.key)
            assertTrue(editor.canEditText)
            editor.edit("Designer")
            editor.save()
            assertTrue(server.sent.isEmpty())
            finishSave.complete(Unit)
            save.join()
            assertEquals("firstName", editor.field?.key)
            assertEquals("Sam", editor.text)
            assertEquals(AuthFailure.Network, editor.failure)
            editor.retry()
            assertEquals(server.sent[0].operationId, server.sent[1].operationId)
            assertEquals("Sam", editor.draft?.answers?.get("firstName"))
            assertEquals("occupation", editor.field?.key)
            assertEquals("Designer", editor.text)
            editor.save()
            assertEquals("Designer", editor.draft?.answers?.get("occupation"))
            assertNull(editor.field)
        }

    private class DraftServer(
        private val fields: List<OnboardingField> = listOf(OnboardingField("firstName", 80, true), OnboardingField("religion", 100, false)),
    ) {
        private val answers = mutableMapOf<String, String?>()
        private val applied = mutableSetOf<String>()
        val sent = mutableListOf<OnboardingMutation>()
        var dropNextReply = false
        var offline = false

        fun exchange(mutation: OnboardingMutation?): OnboardingDraft {
            if (offline) throw AuthException(AuthFailure.Network)
            if (mutation != null) {
                sent += mutation
                if (mutation.operationId !in applied) {
                    if (mutation.revision != applied.size) throw AuthException(AuthFailure.Conflict)
                    answers[mutation.field] = mutation.value
                    applied += mutation.operationId
                }
                if (dropNextReply) {
                    dropNextReply = false
                    throw AuthException(AuthFailure.Network)
                }
            }
            val next = fields.firstOrNull { it.key !in answers }?.key
            return OnboardingDraft(1, applied.size, fields, answers.toMap(), OnboardingProgress(answers.size, fields.size, next, false))
        }
    }
}
