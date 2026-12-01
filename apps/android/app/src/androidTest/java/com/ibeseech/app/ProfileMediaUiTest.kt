package com.ibeseech.app

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.test.swipeRight
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.feature.entry.ProfileAsset
import com.ibeseech.app.feature.entry.ProfileMediaEditor
import com.ibeseech.app.feature.entry.ProfileMediaPolicy
import com.ibeseech.app.feature.entry.ProfileMediaScreen
import com.ibeseech.app.feature.entry.ProfileMediaSnapshot
import kotlinx.coroutines.awaitCancellation
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class ProfileMediaUiTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun backgroundStopsStatusChecksAndReturningReconcilesAnExistingUpload() {
        val asset = ProfileAsset("fixture-video", "video", "processing", null, "video/mp4", 32_000)
        var serverAsset = asset
        var reads = 0
        val owner =
            object : LifecycleOwner {
                override val lifecycle = LifecycleRegistry.createUnsafe(this)
            }
        val editor =
            ProfileMediaEditor(
                api = { mutation ->
                    assertEquals(null, mutation)
                    reads++
                    ProfileMediaSnapshot(listOf(serverAsset), policy, 0, false, false)
                },
                waitForProcessing = { awaitCancellation() },
            )
        compose.runOnUiThread { owner.lifecycle.currentState = Lifecycle.State.RESUMED }
        compose.setContent {
            CompositionLocalProvider(LocalLifecycleOwner provides owner) {
                FoundationLocale(AppLanguage.ENGLISH) {
                    IbeseechTheme(dark = false) { ProfileMediaScreen(editor, onBack = {}, onRecheck = {}) }
                }
            }
        }
        compose.waitUntil(10_000) {
            val item = editor.snapshot?.items?.singleOrNull()
            item?.state == "processing"
        }
        compose.runOnIdle {
            owner.lifecycle.currentState = Lifecycle.State.STARTED
            serverAsset = asset.copy(state = "pending")
        }
        compose.runOnIdle {
            assertEquals(1, reads)
            val stillProcessing = editor.snapshot?.items?.single()
            assertEquals("processing", stillProcessing?.state)
            owner.lifecycle.currentState = Lifecycle.State.RESUMED
        }
        compose.waitUntil(10_000) {
            val item = editor.snapshot?.items?.singleOrNull()
            item?.state == "pending"
        }
        compose.runOnIdle { assertEquals(2, reads) }
    }

    @Test
    fun carouselShowsOneItemWithSwipePositionAndKeepsPrimarySelection() {
        val first = ProfileAsset("fixture-first", "photo", "review", 0, "image/jpeg", 32000)
        val second = first.copy(id = "fixture-second", position = 1)
        val video = ProfileAsset("fixture-video", "video", "review", 0, "video/mp4", 32_000)
        var snapshot = ProfileMediaSnapshot(listOf(first, second, video), policy, 2, true, false)
        val editor =
            ProfileMediaEditor(api = { mutation ->
                if (mutation?.action == "reorder") {
                    assertEquals("reorder", mutation.action)
                    assertEquals(listOf(first.id, second.id), mutation.expectedOrder)
                    assertEquals(listOf(second.id, first.id), mutation.order)
                    snapshot = snapshot.copy(items = listOf(second, first, video))
                }
                snapshot
            })
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme(dark = false) { ProfileMediaScreen(editor, onBack = {}, onRecheck = {}) }
            }
        }
        compose.waitUntil(10_000) { editor.snapshot != null }
        val pager = compose.onNodeWithTag("profile-media-carousel").performScrollTo()
        val dots = compose.onNodeWithTag("profile-media-slide-position")
        dots.assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Item 1 of 3"))
        compose.onNodeWithText("Choose a video").assertDoesNotExist()
        compose.onNodeWithText("Review profile media").assertDoesNotExist()
        pager.performTouchInput { swipeLeft() }
        dots.assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Item 2 of 3"))
        pager.performTouchInput { swipeLeft() }
        dots.assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Item 3 of 3"))
        compose.onNodeWithText("Profile video").assertExists()
        pager.performTouchInput { swipeRight() }
        dots.assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Item 2 of 3"))
        compose.onNodeWithText("Profile photo").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        compose.onNodeWithTag("profile-media-actions").assertExists()
        compose.onNodeWithText("Crop square").assertExists()
        compose.onNodeWithText("Replace").assertExists()
        compose.onNodeWithText("Remove").assertExists()
        compose.onNodeWithText("Make primary").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        compose.waitUntil(10_000) {
            editor.snapshot
                ?.items
                ?.firstOrNull()
                ?.id == second.id
        }
        compose.onNodeWithText("Close").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        compose.onNodeWithTag("profile-media-actions").assertDoesNotExist()
        compose.onNodeWithText("Review profile media").assertDoesNotExist()
    }

    private val policy =
        ProfileMediaPolicy(
            2,
            10,
            1,
            15_000_000,
            25_000_000,
            500_000,
            1920,
            1080,
            5000,
            10000,
            listOf("image/jpeg"),
            listOf("video/mp4"),
        )
}
