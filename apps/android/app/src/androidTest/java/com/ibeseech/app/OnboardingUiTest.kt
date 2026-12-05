package com.ibeseech.app

import androidx.compose.material3.Text
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextReplacement
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.feature.entry.EntryPanel
import com.ibeseech.app.feature.entry.OnboardingDraft
import com.ibeseech.app.feature.entry.OnboardingEditor
import com.ibeseech.app.feature.entry.OnboardingField
import com.ibeseech.app.feature.entry.OnboardingProgress
import com.ibeseech.app.feature.entry.OnboardingScreen
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class OnboardingUiTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun localizedBirthdayEntrySavesTheIntendedGregorianDay() {
        val written =
            java.util.concurrent.atomic
                .AtomicReference<String>()
        val field = OnboardingField("birthDate", 10, true)
        val editor =
            OnboardingEditor { mutation ->
                if (mutation != null) written.set(mutation.value)
                val answers = if (mutation == null) emptyMap() else mapOf("birthDate" to checkNotNull(mutation.value))
                OnboardingDraft(
                    1,
                    answers.size,
                    listOf(field),
                    answers,
                    OnboardingProgress(answers.size, 1, if (answers.isEmpty()) "birthDate" else null, false),
                )
            }
        compose.setContent {
            FoundationLocale(AppLanguage.FRENCH) {
                IbeseechTheme { OnboardingScreen(editor, onExit = {}, onRecheck = {}) }
            }
        }
        val birthday = compose.onNodeWithTag("onboarding-birthday-input")
        compose.waitUntil(10_000) { compose.onAllNodes(hasTestTag("onboarding-birthday-input")).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("JJ / MM / AAAA").assertExists()
        birthday.performTextReplacement("29021900")
        compose.onNodeWithTag("onboarding-next").assertIsNotEnabled()
        birthday.performTextReplacement("05042000")
        compose.onNodeWithTag("onboarding-next").performClick()
        compose.waitUntil(10_000) { written.get() != null }
        assertEquals("2000-04-05", written.get())
    }

    @Test
    fun briefLoadingStaysInvisibleAndLongerProgressDoesNotMovePageContent() {
        val loading = mutableStateOf(false)
        compose.mainClock.autoAdvance = false
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme {
                    EntryPanel(showLoading = loading.value) { Text("Page contents") }
                }
            }
        }
        val contents = compose.onNodeWithText("Page contents")
        val initialPosition = contents.fetchSemanticsNode().boundsInRoot
        val indicator = compose.onNodeWithContentDescription("Loading…")
        compose.runOnIdle { loading.value = true }
        compose.mainClock.advanceTimeBy(500)
        indicator.assertDoesNotExist()
        compose.runOnIdle { loading.value = false }
        compose.mainClock.advanceTimeBy(750)
        indicator.assertDoesNotExist()
        compose.runOnIdle { loading.value = true }
        compose.mainClock.advanceTimeBy(1_150)
        indicator.assertExists()
        compose.onNodeWithText("Loading…").assertDoesNotExist()
        assertEquals(initialPosition, contents.fetchSemanticsNode().boundsInRoot)
        compose.runOnIdle { loading.value = false }
        compose.mainClock.advanceTimeByFrame()
        indicator.assertDoesNotExist()
    }

    @Test
    fun requiredFieldSavesOnKeyboardNextAndOptionalFieldCanBeSkipped() {
        val fields = listOf(OnboardingField("firstName", 80, true), OnboardingField("religion", 100, false))
        val answers = mutableMapOf<String, String?>()
        val editor =
            OnboardingEditor { mutation ->
                if (mutation != null) answers[mutation.field] = mutation.value
                val next = fields.firstOrNull { it.key !in answers }?.key
                OnboardingDraft(1, answers.size, fields, answers.toMap(), OnboardingProgress(answers.size, fields.size, next, false))
            }
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme(dark = true) {
                    OnboardingScreen(editor, onExit = {}, onRecheck = {})
                }
            }
        }
        compose.waitUntil(10_000) { compose.hasEntryNode("onboarding-next") }
        compose.onNodeWithTag("onboarding-next").assertIsNotEnabled()
        compose.onNodeWithText("My name is").assertExists()
        compose.onNodeWithText("This is the name other members will see on your profile.").assertExists()
        compose.onNodeWithText("Set up your profile").assertDoesNotExist()
        compose.onNodeWithTag("onboarding-skip").assertDoesNotExist()
        val firstName = compose.onNode(hasSetTextAction() and hasText("First name"))
        firstName.performTextReplacement("Synthetic")
        compose.mainClock.advanceTimeBy(1_200)
        compose.runOnIdle { assertEquals(0, editor.draft?.revision) }
        compose.onNodeWithTag("onboarding-next").assertIsEnabled()
        firstName.performImeAction()
        compose.waitUntil(10_000) { editor.draft?.revision == 1 && compose.hasEntryNode("onboarding-skip") }
        compose.onNodeWithText("Other").performScrollTo().assertIsEnabled()
        compose.onNodeWithTag("onboarding-skip").performSemanticsAction(SemanticsActions.OnClick)
        compose.waitUntil(10_000) { editor.draft?.revision == 2 && editor.field == null }
        compose.onNodeWithText("Your answers are saved").assertExists()
        compose.onNodeWithText("Dating location, profile photos, verification and final review still need to be completed.").assertExists()
        compose.onNodeWithTag("onboarding-back").performSemanticsAction(SemanticsActions.OnClick)
        compose.onNodeWithTag("onboarding-skip").assertExists()
    }

    @Test
    fun religionLastChoiceRemainsAccessibleAndSavesWithOneTap() {
        val fields = listOf(OnboardingField("religion", 100, false), OnboardingField("drinking", 80, false))
        val editor =
            OnboardingEditor { mutation ->
                val answers = if (mutation == null) emptyMap() else mapOf(mutation.field to mutation.value)
                val next = fields.firstOrNull { it.key !in answers }?.key
                OnboardingDraft(1, answers.size, fields, answers, OnboardingProgress(answers.size, fields.size, next, false))
            }
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme(dark = true) {
                    OnboardingScreen(editor, onExit = {}, onRecheck = {})
                }
            }
        }
        compose.waitUntil(10_000) { editor.field?.key == "religion" }
        compose.onNodeWithText("Other").performScrollTo().performClick()
        compose.waitUntil(10_000) { editor.field?.key == "drinking" && editor.draft?.answers?.get("religion") == "other" }
        compose.onNodeWithText("Never").assertIsEnabled()
        compose.onNodeWithTag("onboarding-next").assertDoesNotExist()
    }

    @Test
    fun languagePickerKeepsBothChoicesUntilNext() {
        val fields = listOf(OnboardingField("languages", 240, false))
        val editor =
            OnboardingEditor { mutation ->
                val answers = if (mutation == null) emptyMap() else mapOf(mutation.field to mutation.value)
                val next = if (answers.isEmpty()) "languages" else null
                OnboardingDraft(1, answers.size, fields, answers, OnboardingProgress(answers.size, fields.size, next, false))
            }
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme(dark = true) {
                    OnboardingScreen(editor, onExit = {}, onRecheck = {})
                }
            }
        }
        compose.waitUntil(10_000) { compose.hasEntryNode("onboarding-next") }
        compose.onNodeWithText("English").performScrollTo().performClick()
        compose.onNodeWithText("Other").performScrollTo().performClick()
        compose.onNodeWithText("Other").assertIsSelected()
        compose.onNodeWithText("English").performScrollTo().assertIsSelected()
        compose.mainClock.advanceTimeBy(1_200)
        compose.runOnIdle { assertEquals(0, editor.draft?.revision) }
        compose.onNode(hasTestTag("onboarding-next") and hasText("Next")).performClick()
        compose.waitUntil(10_000) { editor.field == null && editor.draft?.answers?.get("languages") == "lang_en,other" }
    }

    @Test
    fun legacySexAnswerRequiresSelectingOneOfTwoChoices() {
        val fields = listOf(OnboardingField("firstName", 80, true), OnboardingField("sex", 80, true))
        var answers = mapOf<String, String?>("firstName" to "Synthetic", "sex" to "legacy text")
        val editor =
            OnboardingEditor { mutation ->
                if (mutation != null) answers = answers + (mutation.field to mutation.value)
                OnboardingDraft(1, if (mutation == null) 1 else 2, fields, answers, OnboardingProgress(2, 2, null, false))
            }
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme(dark = true) {
                    OnboardingScreen(editor, onExit = {}, onRecheck = {})
                }
            }
        }
        compose.waitUntil(10_000) { compose.onAllNodes(hasText("Man")).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("Man").assertExists()
        compose.onNode(hasSetTextAction() and hasText("Sex")).assertDoesNotExist()
        compose.onNodeWithTag("onboarding-next").assertDoesNotExist()
        compose.onNodeWithText("Woman").performClick()
        compose.waitUntil(10_000) { editor.draft?.revision == 2 }
        compose.onNodeWithText("Your answers are saved").assertExists()
    }

    @Test
    fun degreeSelectionShowsSchoolUnderTheEducationHeading() {
        val fields = listOf(OnboardingField("educationLevel", 100, false), OnboardingField("school", 160, false))
        val answers = mutableMapOf<String, String?>()
        val editor =
            OnboardingEditor { mutation ->
                if (mutation != null) answers[mutation.field] = mutation.value
                val next = fields.firstOrNull { it.key !in answers }?.key
                OnboardingDraft(1, answers.size, fields, answers.toMap(), OnboardingProgress(answers.size, fields.size, next, false))
            }
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme(dark = true) {
                    OnboardingScreen(editor, onExit = {}, onRecheck = {})
                }
            }
        }
        val bachelor = "Bachelor’s degree"
        compose.waitUntil(10_000) { compose.onAllNodes(hasText(bachelor)).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText(bachelor).performScrollTo().performClick()
        compose.waitUntil(10_000) { compose.hasEntryNode("onboarding-change-education") }
        compose.onNodeWithText("Education level").assertExists()
        compose.onNode(hasSetTextAction() and hasText("School or university")).assertExists()
        compose.onNodeWithTag("onboarding-skip").assertExists()
    }
}
