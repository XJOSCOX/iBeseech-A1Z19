package com.ibeseech.app.feature.entry

import android.graphics.BitmapFactory
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException
import kotlin.math.roundToInt

private const val CROP_WIDTH = 4
private const val CROP_HEIGHT = 5
internal const val PROFILE_PHOTO_ASPECT_RATIO = CROP_WIDTH.toFloat() / CROP_HEIGHT

private data class PhotoFraming(
    val center: Offset,
    val zoom: Float = 1f,
) {
    private fun cropSize(
        width: Int,
        height: Int,
    ): IntSize {
        val units = (minOf(width / CROP_WIDTH, height / CROP_HEIGHT) / zoom).roundToInt().coerceAtLeast(1)
        return IntSize(units * CROP_WIDTH, units * CROP_HEIGHT)
    }

    fun constrained(
        width: Int,
        height: Int,
    ): PhotoFraming {
        val crop = cropSize(width, height)
        return copy(
            center =
                Offset(
                    center.x.coerceIn(crop.width / 2f, width - crop.width / 2f),
                    center.y.coerceIn(crop.height / 2f, height - crop.height / 2f),
                ),
        )
    }

    fun bounds(
        width: Int,
        height: Int,
    ): IntRect {
        val (cropWidth, cropHeight) = cropSize(width, height)
        val left = (center.x - cropWidth / 2f).roundToInt().coerceIn(0, width - cropWidth)
        val top = (center.y - cropHeight / 2f).roundToInt().coerceIn(0, height - cropHeight)
        return IntRect(left, top, left + cropWidth, top + cropHeight)
    }
}

@Composable
internal fun ProfilePhotoCrop(
    source: PreparedMedia,
    maximumBytes: Int,
    onCancel: () -> Unit,
    onSave: (PreparedMedia) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var saving by remember(source.file) { mutableStateOf(false) }
    var saveFailed by remember(source.file) { mutableStateOf(false) }
    var loaded by remember(source.file) { mutableStateOf(false) }
    val image by produceState<ImageBitmap?>(null, source.file) {
        value =
            withContext(Dispatchers.IO) {
                BitmapFactory
                    .decodeFile(source.file.absolutePath)
                    ?.takeIf { it.width >= CROP_WIDTH && it.height >= CROP_HEIGHT }
                    ?.asImageBitmap()
            }
        loaded = true
    }
    val bitmap = image
    val maxZoom = 3f
    var framing by remember(bitmap) {
        mutableStateOf(PhotoFraming(Offset((bitmap?.width ?: 0) / 2f, (bitmap?.height ?: 0) / 2f)))
    }
    val title = stringResource(R.string.profile_media_crop)
    Dialog(
        onDismissRequest = { if (!saving) onCancel() },
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.surface) {
            Column(
                Modifier
                    .fillMaxSize()
                    .padding(horizontal = DesignTokens.gap, vertical = DesignTokens.compact),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    FoundationTextButton(stringResource(R.string.profile_media_cancel), onCancel, enabled = !saving)
                    FoundationTextButton(
                        stringResource(R.string.profile_media_crop_save),
                        {
                            val photo = bitmap ?: return@FoundationTextButton
                            val bounds = framing.bounds(photo.width, photo.height)
                            saving = true
                            saveFailed = false
                            scope.launch {
                                try {
                                    val cropped = cropProfilePhoto(source, bounds, maximumBytes)
                                    onSave(cropped)
                                } catch (cancelled: CancellationException) {
                                    throw cancelled
                                } catch (_: IOException) {
                                    saveFailed = true
                                } catch (_: AuthException) {
                                    saveFailed = true
                                } finally {
                                    saving = false
                                }
                            }
                        },
                        enabled = bitmap != null && !saving,
                    )
                }
                Box(
                    Modifier.weight(1f).fillMaxWidth(),
                    contentAlignment = Alignment.Center,
                ) {
                    if (bitmap != null) {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(DesignTokens.gap),
                        ) {
                            val bounds = framing.bounds(bitmap.width, bitmap.height)
                            val stageColor = MaterialTheme.colorScheme.surfaceVariant
                            val shade = MaterialTheme.colorScheme.scrim.copy(alpha = 0.55f)
                            val accent = MaterialTheme.colorScheme.primary
                            Canvas(
                                Modifier
                                    .weight(1f, fill = false)
                                    .widthIn(max = 352.dp)
                                    .aspectRatio(PROFILE_PHOTO_ASPECT_RATIO)
                                    .clip(MaterialTheme.shapes.medium)
                                    .testTag("profile-photo-crop-frame")
                                    .semantics {
                                        contentDescription = title
                                        progressBarRangeInfo = ProgressBarRangeInfo(framing.zoom, 1f..maxZoom)
                                        if (!saving) {
                                            setProgress { zoom ->
                                                framing =
                                                    framing
                                                        .copy(zoom = zoom.coerceIn(1f, maxZoom))
                                                        .constrained(bitmap.width, bitmap.height)
                                                true
                                            }
                                        }
                                    }.pointerInput(bitmap, saving) {
                                        if (!saving) {
                                            detectTransformGestures { centroid, pan, zoom, _ ->
                                                val window = photoCropWindow(size.width.toFloat(), size.height.toFloat())
                                                val previous = framing.bounds(bitmap.width, bitmap.height)
                                                val ratio = (framing.zoom * zoom).coerceIn(1f, maxZoom) / framing.zoom
                                                val relative = centroid - window.center
                                                val movement = relative * (1f - 1f / ratio) - pan / ratio
                                                val center =
                                                    framing.center +
                                                        Offset(
                                                            movement.x * previous.width / window.width,
                                                            movement.y * previous.height / window.height,
                                                        )
                                                val updated = PhotoFraming(center, framing.zoom * ratio)
                                                framing = updated.constrained(bitmap.width, bitmap.height)
                                            }
                                        }
                                    },
                            ) {
                                drawRect(stageColor)
                                val window = photoCropWindow(size.width, size.height)
                                drawCropPreview(bitmap, bounds, window, shade, accent)
                            }
                            Text(
                                stringResource(if (saveFailed) R.string.profile_media_invalid else R.string.profile_media_crop_hint),
                                textAlign = TextAlign.Center,
                                style = MaterialTheme.typography.bodyMedium,
                                color = if (saveFailed) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    } else if (loaded) {
                        Text(stringResource(R.string.profile_media_invalid), textAlign = TextAlign.Center)
                    }
                }
            }
        }
    }
}

private fun photoCropWindow(
    width: Float,
    height: Float,
): Rect {
    val cropWidth = minOf(width, height * PROFILE_PHOTO_ASPECT_RATIO) * 0.82f
    val cropHeight = cropWidth / PROFILE_PHOTO_ASPECT_RATIO
    return Rect(
        left = (width - cropWidth) / 2f,
        top = (height - cropHeight) / 2f,
        right = (width + cropWidth) / 2f,
        bottom = (height + cropHeight) / 2f,
    )
}

private fun DrawScope.drawCropPreview(
    bitmap: ImageBitmap,
    bounds: IntRect,
    window: Rect,
    shade: Color,
    accent: Color,
) {
    val scale = window.width / bounds.width
    val imageLeft = window.left - bounds.left * scale
    val imageTop = window.top - bounds.top * scale
    // Keep the pixels outside the crop visible at the same scale as the selection.
    clipRect {
        translate(imageLeft, imageTop) {
            drawImage(
                bitmap,
                dstSize = IntSize((bitmap.width * scale).roundToInt(), (bitmap.height * scale).roundToInt()),
                filterQuality = FilterQuality.Medium,
            )
        }
    }
    clipRect(0f, 0f, size.width, window.top) { drawRect(shade) }
    clipRect(0f, window.bottom, size.width, size.height) { drawRect(shade) }
    clipRect(0f, window.top, window.left, window.bottom) { drawRect(shade) }
    clipRect(window.right, window.top, size.width, window.bottom) { drawRect(shade) }
    drawRect(Color.Black.copy(alpha = 0.7f), window.topLeft, window.size, style = Stroke(3.dp.toPx()))
    drawRect(
        Color.White,
        window.topLeft,
        window.size,
        style = Stroke(1.5.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 4.dp.toPx()))),
    )
    val cornerLength = 14.dp.toPx()
    for (corner in listOf(window.topLeft, window.topRight, window.bottomLeft, window.bottomRight)) {
        val inwardX = if (corner.x == window.left) cornerLength else -cornerLength
        val inwardY = if (corner.y == window.top) cornerLength else -cornerLength
        drawLine(accent, corner, corner + Offset(inwardX, 0f), 3.dp.toPx())
        drawLine(accent, corner, corner + Offset(0f, inwardY), 3.dp.toPx())
    }
}
