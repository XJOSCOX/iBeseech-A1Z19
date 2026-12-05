package com.ibeseech.app.feature.entry

import android.graphics.Bitmap
import android.graphics.ImageDecoder
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.key
import androidx.compose.runtime.produceState
import androidx.compose.ui.unit.IntSize
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import kotlin.math.roundToInt

internal const val PHOTO_PREVIEW_MAX_SIDE = 1536
internal const val PHOTO_THUMBNAIL_MAX_SIDE = 512

internal data class PhotoPreview(
    val bitmap: Bitmap,
    val originalSize: IntSize,
)

internal data class PhotoPreviewState(
    val photo: PhotoPreview?,
    val complete: Boolean,
)

private val photoPreviewDispatcher = Dispatchers.IO.limitedParallelism(2)

internal suspend fun decodePhotoPreview(
    source: ImageDecoder.Source,
    maximumSide: Int,
): PhotoPreview? {
    var bitmap: Bitmap? = null
    return try {
        withContext(photoPreviewDispatcher) {
            var original = IntSize.Zero
            val decoded =
                ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
                    original = IntSize(info.size.width, info.size.height)
                    val scale = minOf(1.0, maximumSide.toDouble() / maxOf(original.width, original.height))
                    decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                    decoder.setTargetSize(
                        (original.width * scale).roundToInt().coerceAtLeast(1),
                        (original.height * scale).roundToInt().coerceAtLeast(1),
                    )
                }
            bitmap = decoded
            PhotoPreview(decoded, original)
        }
    } catch (cancelled: CancellationException) {
        bitmap?.recycle()
        throw cancelled
    } catch (_: IOException) {
        null
    }
}

@Composable
internal fun rememberPhotoPreview(
    file: File,
    maximumSide: Int,
): State<PhotoPreviewState> =
    key(file, maximumSide) {
        // New selections get a new holder. The canceled decode cannot replace
        // the current selection even if the platform decoder is finishing.
        produceState(PhotoPreviewState(null, false)) {
            value = PhotoPreviewState(decodePhotoPreview(ImageDecoder.createSource(file), maximumSide), true)
        }
    }
