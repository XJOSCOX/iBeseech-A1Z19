package com.ibeseech.app

import android.content.res.AssetFileDescriptor
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.util.Log
import android.view.Choreographer
import androidx.compose.material3.Text
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.test.platform.app.InstrumentationRegistry
import com.ibeseech.app.feature.entry.PHOTO_PREVIEW_MAX_SIDE
import com.ibeseech.app.feature.entry.decodePhotoPreview
import com.ibeseech.app.feature.entry.rememberPhotoPreview
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.io.File
import java.io.IOException
import java.util.concurrent.Callable
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

class PhotoPreviewPerformanceTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun replacesPreviewStateWhenTheSelectionChangesAndCloses() {
        val first = syntheticPhoto(4000, 3200)
        val second = syntheticPhoto(3600, 2400)
        val selection = mutableStateOf<File?>(first)
        try {
            compose.setContent {
                selection.value?.let { selected ->
                    val result = rememberPhotoPreview(selected, PHOTO_PREVIEW_MAX_SIDE).value
                    result.photo?.let { Text("preview-${it.originalSize.width}") }
                }
            }
            repeat(8) { index ->
                compose.runOnIdle { selection.value = if (index % 2 == 0) second else first }
                compose.runOnIdle { selection.value = null }
                compose.onNodeWithText("preview-4000").assertDoesNotExist()
                compose.onNodeWithText("preview-3600").assertDoesNotExist()
            }
            compose.runOnIdle { selection.value = second }
            compose.waitUntil(5_000) { compose.onAllNodesWithText("preview-3600").fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText("preview-4000").assertDoesNotExist()
            compose.runOnIdle { selection.value = null }
            compose.onNodeWithText("preview-3600").assertDoesNotExist()
        } finally {
            first.delete()
            second.delete()
        }
    }

    @Test
    fun canceledNativeDecodesRemainBoundedAndReleaseTheirPhotoSources() =
        runBlocking<Unit> {
            val photo = syntheticPhoto(4000, 3200)
            try {
                repeat(4) {
                    val gate = CountDownLatch(1)
                    val entered = Channel<Unit>(Channel.UNLIMITED)
                    val descriptors = CopyOnWriteArrayList<ParcelFileDescriptor>()
                    val work = AtomicInteger()
                    val peak = AtomicInteger()
                    val delivered = AtomicInteger()
                    val source =
                        ImageDecoder.createSource(
                            Callable {
                                val descriptor = ParcelFileDescriptor.open(photo, ParcelFileDescriptor.MODE_READ_ONLY)
                                descriptors.add(descriptor)
                                val count = work.incrementAndGet()
                                peak.accumulateAndGet(count, ::maxOf)
                                entered.trySend(Unit)
                                try {
                                    if (!gate.await(10, TimeUnit.SECONDS)) {
                                        descriptor.close()
                                        throw IOException("Fixture decoder gate did not open")
                                    }
                                    AssetFileDescriptor(descriptor, 0, photo.length())
                                } finally {
                                    work.decrementAndGet()
                                }
                            },
                        )
                    val jobs =
                        List(8) {
                            launch(start = CoroutineStart.UNDISPATCHED) {
                                decodePhotoPreview(source, PHOTO_PREVIEW_MAX_SIDE)?.let { photo ->
                                    delivered.incrementAndGet()
                                    photo.bitmap.recycle()
                                }
                            }
                        }
                    try {
                        withTimeout(5_000) { repeat(2) { entered.receive() } }
                        jobs.forEach { it.cancel() }
                        assertEquals(2, descriptors.size)
                    } finally {
                        gate.countDown()
                    }
                    withTimeout(5_000) { jobs.forEach { it.join() } }
                    assertEquals(2, peak.get())
                    assertEquals(2, descriptors.size)
                    assertEquals(0, delivered.get())
                    assertTrue(descriptors.none { it.fileDescriptor.valid() })
                }
            } finally {
                photo.delete()
            }
        }

    @Test
    fun comparesFullMainThreadDecodeWithBoundedPreview() =
        runBlocking<Unit> {
            val photo = syntheticPhoto(4000, 3200)
            try {
                repeat(7) { sample ->
                    for (full in if (sample % 2 == 0) listOf(true, false) else listOf(false, true)) {
                        val nextFrame = CompletableDeferred<Long>()
                        var mainWork = 0L
                        val started = SystemClock.elapsedRealtimeNanos()
                        val bitmap =
                            withContext(Dispatchers.Main) {
                                val scheduled = SystemClock.elapsedRealtimeNanos()
                                Choreographer.getInstance().postFrameCallback {
                                    nextFrame.complete(SystemClock.elapsedRealtimeNanos() - scheduled)
                                }
                                if (full) {
                                    BitmapFactory.decodeFile(photo.absolutePath).also {
                                        mainWork = SystemClock.elapsedRealtimeNanos() - scheduled
                                    }
                                } else {
                                    val decoded =
                                        requireNotNull(decodePhotoPreview(ImageDecoder.createSource(photo), PHOTO_PREVIEW_MAX_SIDE))
                                    assertEquals(4000, decoded.originalSize.width)
                                    assertEquals(3200, decoded.originalSize.height)
                                    decoded.bitmap
                                }
                            }
                        val elapsed = SystemClock.elapsedRealtimeNanos() - started
                        try {
                            assertEquals(if (full) 4000 else PHOTO_PREVIEW_MAX_SIDE, bitmap.width)
                            assertTrue(
                                bitmap.allocationByteCount <=
                                    (if (full) 4000 * 3200 else PHOTO_PREVIEW_MAX_SIDE * PHOTO_PREVIEW_MAX_SIDE) * 4,
                            )
                            val frame = withTimeout(5_000) { nextFrame.await() }
                            Log.i(
                                "R23BPhotoPreview",
                                "sample=$sample full=$full wallNs=$elapsed mainDecodeNs=$mainWork " +
                                    "nextFrameNs=$frame bitmapBytes=${bitmap.allocationByteCount}",
                            )
                        } finally {
                            bitmap.recycle()
                        }
                    }
                }
            } finally {
                photo.delete()
            }
        }

    private fun syntheticPhoto(
        width: Int,
        height: Int,
    ): File {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val file = File.createTempFile("r23b-photo-", ".jpg", context.cacheDir)
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        try {
            val row = IntArray(width)
            for (y in 0 until height) {
                for (x in 0 until width) {
                    row[x] = 0xff000000.toInt() or ((x * 8191 + y * 131071 + x * y) and 0xffffff)
                }
                bitmap.setPixels(row, 0, width, 0, y, width, 1)
            }
            file.outputStream().use { assertTrue(bitmap.compress(Bitmap.CompressFormat.JPEG, 88, it)) }
        } finally {
            bitmap.recycle()
        }
        return file
    }
}
