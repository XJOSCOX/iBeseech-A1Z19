package com.ibeseech.app

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.net.Uri
import android.provider.MediaStore
import androidx.activity.compose.LocalActivityResultRegistryOwner
import androidx.activity.result.ActivityResultRegistry
import androidx.activity.result.ActivityResultRegistryOwner
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContract
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.isDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pinch
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.test.swipeRight
import androidx.compose.ui.unit.dp
import androidx.core.app.ActivityOptionsCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.test.espresso.Espresso.pressBack
import androidx.test.platform.app.InstrumentationRegistry
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.feature.entry.MediaUpload
import com.ibeseech.app.feature.entry.PreparedMedia
import com.ibeseech.app.feature.entry.ProfileAsset
import com.ibeseech.app.feature.entry.ProfileCameraCapture
import com.ibeseech.app.feature.entry.ProfileMediaEditor
import com.ibeseech.app.feature.entry.ProfileMediaKind
import com.ibeseech.app.feature.entry.ProfileMediaPolicy
import com.ibeseech.app.feature.entry.ProfileMediaScreen
import com.ibeseech.app.feature.entry.ProfileMediaSnapshot
import com.ibeseech.app.feature.entry.ProfilePhotoCrop
import com.ibeseech.app.feature.entry.TakeScopedProfilePhoto
import com.ibeseech.app.feature.entry.prepareProfileMedia
import com.ibeseech.app.feature.entry.profileMediaCache
import com.ibeseech.app.feature.entry.systemProfileCameraAvailable
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.io.File

class ProfileMediaUiTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun systemPickerContractsStayScopedWithAndWithoutPlatformSupport() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val single =
            ActivityResultContracts.PickVisualMedia().createIntent(
                context,
                PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.VideoOnly),
            )
        val multiple =
            ActivityResultContracts.PickMultipleVisualMedia(3).createIntent(
                context,
                PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo),
            )
        if (ActivityResultContracts.PickVisualMedia.isPhotoPickerAvailable(context)) {
            assertTrue(single.action.orEmpty().endsWith(".PICK_IMAGES"))
            assertTrue(multiple.action.orEmpty().endsWith(".PICK_IMAGES"))
        } else {
            assertEquals(Intent.ACTION_OPEN_DOCUMENT, single.action)
            assertEquals(Intent.ACTION_OPEN_DOCUMENT, multiple.action)
            assertEquals("video/*", single.type)
        }
    }

    @Test
    fun documentAndCameraIntentsRequestOnlySelectedMedia() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val documents =
            ActivityResultContracts.OpenMultipleDocuments().createIntent(
                context,
                ProfileMediaKind.PhotoOrVideo.documents(),
            )
        assertEquals(Intent.ACTION_OPEN_DOCUMENT, documents.action)
        assertTrue(documents.getBooleanExtra(Intent.EXTRA_ALLOW_MULTIPLE, false))
        assertTrue(checkNotNull(documents.getStringArrayExtra(Intent.EXTRA_MIME_TYPES)).contentEquals(arrayOf("image/*", "video/*")))

        val capture = ProfileCameraCapture.create(context)
        try {
            val intent = TakeScopedProfilePhoto().createIntent(context, capture.uri)
            val readWrite = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            assertEquals(MediaStore.ACTION_IMAGE_CAPTURE, intent.action)
            assertEquals(1, intent.clipData?.itemCount)
            assertEquals(capture.uri, intent.clipData?.getItemAt(0)?.uri)
            assertEquals(readWrite, intent.flags and readWrite)
            assertEquals(0, intent.flags and (Intent.FLAG_GRANT_PREFIX_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION))
        } finally {
            capture.revoke(context)
            capture.file.delete()
        }
    }

    @Test
    fun cameraCancellationCleansOutputAndCapturedPhotoEntersDraft() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val cache = profileMediaCache(context)
        val originalFiles = cache.list().orEmpty().toSet()
        var cameraRequest: Pair<Int, Uri>? = null
        val results =
            object : ActivityResultRegistry() {
                override fun <I, O> onLaunch(
                    requestCode: Int,
                    contract: ActivityResultContract<I, O>,
                    input: I,
                    options: ActivityOptionsCompat?,
                ) {
                    assertTrue(contract is TakeScopedProfilePhoto)
                    cameraRequest = requestCode to (input as Uri)
                }
            }
        val owner =
            object : ActivityResultRegistryOwner {
                override val activityResultRegistry = results
            }
        val editor = ProfileMediaEditor(api = { ProfileMediaSnapshot(emptyList(), policy, 10, false, false) })
        compose.setContent {
            CompositionLocalProvider(LocalActivityResultRegistryOwner provides owner) {
                FoundationLocale(AppLanguage.ENGLISH) {
                    IbeseechTheme(dark = true) { ProfileMediaScreen(editor, onBack = {}, onRecheck = {}) }
                }
            }
        }
        compose.waitUntil(10_000) { editor.snapshot != null }

        fun openSources() = compose.onNodeWithText("Select").performScrollTo().performClick()
        openSources()
        val camera = compose.onNodeWithText("Take a photo")
        if (!systemProfileCameraAvailable(context)) {
            camera.assertDoesNotExist()
            return
        }
        camera.performClick()
        compose.runOnIdle {
            assertTrue(cache.list().orEmpty().any { it.startsWith("camera-") && it !in originalFiles })
            results.dispatchResult(checkNotNull(cameraRequest).first, false)
        }
        compose.runOnIdle { assertEquals(originalFiles, cache.list().orEmpty().toSet()) }

        openSources()
        camera.performClick()
        compose.runOnIdle {
            val (requestCode, uri) = checkNotNull(cameraRequest)
            val bitmap = Bitmap.createBitmap(120, 150, Bitmap.Config.ARGB_8888)
            try {
                checkNotNull(context.contentResolver.openOutputStream(uri)).use {
                    assertTrue(bitmap.compress(Bitmap.CompressFormat.JPEG, 85, it))
                }
            } finally {
                bitmap.recycle()
            }
            results.dispatchResult(requestCode, true)
        }
        compose.waitUntil(10_000) {
            val files = cache.list().orEmpty().filterNot { it in originalFiles }
            files.any { it.startsWith("upload-") } && files.none { it.startsWith("camera-") }
        }
        compose.onNodeWithContentDescription("Profile photo").assertExists()
    }

    @Test
    fun selectedMediaFailureClearsTemporaryCopiesAndRetainsNoUriPermission() =
        runBlocking {
            val context = InstrumentationRegistry.getInstrumentation().targetContext
            val cache = profileMediaCache(context)
            val picked = File.createTempFile("selected-malformed-", ".jpg", cache)
            try {
                picked.writeText("invalid image fixture")
                val source = FileProvider.getUriForFile(context, context.packageName + ".profile-media", picked)
                val before = cache.list().orEmpty().toSet()
                val grants =
                    context.contentResolver.persistedUriPermissions
                        .map { it.uri }
                        .toSet()
                assertTrue(runCatching { prepareProfileMedia(context, Uri.fromFile(picked), false, policy) }.isFailure)
                assertEquals(before, cache.list().orEmpty().toSet())
                context.contentResolver.openInputStream(source)?.use { assertTrue(it.read() >= 0) } ?: error("Missing fixture")
                assertTrue(runCatching { prepareProfileMedia(context, source, false, policy) }.isFailure)
                assertEquals(before, cache.list().orEmpty().toSet())
                assertEquals(
                    grants,
                    context.contentResolver.persistedUriPermissions
                        .map { it.uri }
                        .toSet(),
                )
            } finally {
                picked.delete()
            }
        }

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
        compose.onNodeWithText("Crop photo").assertExists()
        compose.onNodeWithText("Replace").assertExists()
        compose.onNodeWithText("Remove").assertExists()
        compose.onNodeWithText("Close").assertDoesNotExist()
        compose.onNodeWithText("Preview").assertDoesNotExist()
        compose.onNodeWithText("Make primary").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        compose.waitUntil(10_000) {
            editor.snapshot
                ?.items
                ?.firstOrNull()
                ?.id == second.id
        }
        pressBack()
        compose.onNodeWithTag("profile-media-actions").assertDoesNotExist()
        compose.onNodeWithText("Review profile media").assertDoesNotExist()
    }

    @Test
    fun cropSavesTheVisiblePortraitFramingAfterZoomAndPan() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val source = File.createTempFile("fixture-crop-", ".jpg", profileMediaCache(context))
        var result: PreparedMedia? = null
        try {
            val bitmap = Bitmap.createBitmap(400, 250, Bitmap.Config.ARGB_8888)
            try {
                for (x in 0 until bitmap.width) {
                    for (y in 0 until bitmap.height) {
                        bitmap.setPixel(x, y, if (x < 200) Color.RED else Color.BLUE)
                    }
                }
                check(source.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 95, it) })
            } finally {
                bitmap.recycle()
            }
            compose.setContent {
                FoundationLocale(AppLanguage.ENGLISH) {
                    IbeseechTheme(dark = true) {
                        ProfilePhotoCrop(PreparedMedia(source, "photo", "image/jpeg"), 500_000, {}) { result = it }
                    }
                }
            }
            val frame = compose.onNodeWithTag("profile-photo-crop-frame")
            compose.waitUntil(10_000) { frame.isDisplayed() }
            val bounds = frame.getUnclippedBoundsInRoot()
            val cancel = compose.onNodeWithText("Cancel").getUnclippedBoundsInRoot()
            val accept = compose.onNodeWithText("Accept").getUnclippedBoundsInRoot()
            assertTrue(cancel.bottom < bounds.top && accept.bottom < bounds.top)
            assertTrue(accept.left - cancel.right >= 16.dp)
            val groupCenter = (cancel.left + accept.right) / 2
            val previewCenter = (bounds.left + bounds.right) / 2
            assertTrue(groupCenter in (previewCenter - 2.dp)..(previewCenter + 2.dp))
            val preview = frame.captureToImage().toPixelMap()
            val outside = preview[preview.width / 20, preview.height / 2]
            val inside = preview[preview.width / 5, preview.height / 2]
            assertTrue(outside.red in 0.15f..0.7f && outside.blue < 0.1f)
            assertTrue(inside.red > 0.9f && inside.blue < 0.1f)
            frame.performTouchInput {
                pinch(
                    start0 = center - Offset(width * 0.15f, 0f),
                    start1 = center + Offset(width * 0.15f, 0f),
                    end0 = center - Offset(width * 0.4f, 0f),
                    end1 = center + Offset(width * 0.4f, 0f),
                )
            }
            frame.performTouchInput { swipeRight() }
            compose.onNodeWithText("Accept").performSemanticsAction(SemanticsActions.OnClick)
            compose.waitUntil(10_000) { result != null }
            val saved = checkNotNull(result).file
            val cropped = checkNotNull(BitmapFactory.decodeFile(saved.absolutePath))
            try {
                assertTrue(cropped.width in 64..120)
                assertEquals(cropped.width * 5, cropped.height * 4)
                val center = cropped.getPixel(cropped.width / 2, cropped.height / 2)
                assertTrue(Color.red(center) > 200 && Color.blue(center) < 50)
                assertTrue(saved.length() <= 500_000)
                assertTrue(source.isFile)
            } finally {
                cropped.recycle()
            }
        } finally {
            source.delete()
            result?.file?.delete()
        }
    }

    @Test
    fun acceptingReplacementCropUploadsWithoutAnotherPreview() {
        val original = ProfileAsset("original", "photo", "review", 0, "image/jpeg", 32_000)
        var snapshot = ProfileMediaSnapshot(listOf(original), policy, 1, false, false)
        var uploaded = false
        var pickerRequest: Int? = null
        val picker =
            object : ActivityResultRegistry() {
                override fun <I, O> onLaunch(
                    requestCode: Int,
                    contract: ActivityResultContract<I, O>,
                    input: I,
                    options: ActivityOptionsCompat?,
                ) {
                    assertTrue(contract is ActivityResultContracts.OpenDocument)
                    assertTrue((input as Array<*>).contentEquals(arrayOf("image/*")))
                    pickerRequest = requestCode
                }
            }
        val pickerOwner =
            object : ActivityResultRegistryOwner {
                override val activityResultRegistry = picker
            }
        val editor =
            ProfileMediaEditor(
                api = { mutation ->
                    when (mutation?.action) {
                        "init" -> {
                            assertEquals(original.id, mutation.replaceId)
                            val id = checkNotNull(mutation.id)
                            snapshot.copy(upload = MediaUpload(id, "https://127.0.0.1/upload", emptyMap()))
                        }

                        "finalize" -> {
                            snapshot = snapshot.copy(items = listOf(original.copy(id = checkNotNull(mutation.id))))
                            snapshot
                        }

                        else -> {
                            snapshot
                        }
                    }
                },
                upload = { media, _, _ ->
                    val bitmap = checkNotNull(BitmapFactory.decodeFile(media.file.absolutePath))
                    try {
                        assertEquals(120, bitmap.width)
                        assertEquals(150, bitmap.height)
                        uploaded = true
                    } finally {
                        bitmap.recycle()
                    }
                },
            )
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val source = File.createTempFile("replacement-test-", ".jpg", profileMediaCache(context))
        try {
            val bitmap = Bitmap.createBitmap(200, 150, Bitmap.Config.ARGB_8888)
            try {
                check(source.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 85, it) })
            } finally {
                bitmap.recycle()
            }
            val uri = FileProvider.getUriForFile(context, context.packageName + ".profile-media", source)
            compose.setContent {
                CompositionLocalProvider(LocalActivityResultRegistryOwner provides pickerOwner) {
                    FoundationLocale(AppLanguage.ENGLISH) {
                        IbeseechTheme(dark = false) { ProfileMediaScreen(editor, onBack = {}, onRecheck = {}) }
                    }
                }
            }
            compose.waitUntil(10_000) { editor.snapshot != null }
            compose.onNodeWithText("Primary photo").performScrollTo().performClick()
            compose.onNodeWithText("Replace").performClick()
            compose.onNodeWithText("Browse files").performClick()
            compose.runOnIdle { picker.dispatchResult(checkNotNull(pickerRequest), uri) }
            val crop = compose.onNodeWithText("Crop photo")
            compose.waitUntil(10_000) { crop.isDisplayed() }
            crop.performClick()
            val accept = compose.onNodeWithText("Accept")
            compose.waitUntil(10_000) { compose.onNodeWithTag("profile-photo-crop-frame").isDisplayed() }
            accept.performClick()
            compose.waitUntil(10_000) {
                uploaded && editor.snapshot
                    ?.items
                    ?.single()
                    ?.id != original.id
            }
            compose.onNodeWithText("Preview").assertDoesNotExist()
            compose.onNodeWithTag("profile-media-carousel").assertExists()
        } finally {
            source.delete()
        }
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
