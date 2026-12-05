package com.ibeseech.app.feature.entry

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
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
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.pageFrame
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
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
    val preview by rememberPhotoPreview(source.file, PHOTO_PREVIEW_MAX_SIDE)
    val loaded = preview.complete
    val bitmap =
        remember(preview) {
            preview.photo
                ?.bitmap
                ?.takeIf { it.width >= CROP_WIDTH && it.height >= CROP_HEIGHT }
                ?.asImageBitmap()
        }
    val maxZoom = 3f
    var framing by remember(bitmap) {
        mutableStateOf(PhotoFraming(Offset((bitmap?.width ?: 0) / 2f, (bitmap?.height ?: 0) / 2f)))
    }
    val title = stringResource(R.string.profile_media_crop)
    BackHandler { if (!saving) onCancel() }
    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.surface) {
        Column(
            Modifier
                .fillMaxSize()
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top))
                .pageFrame()
                .padding(vertical = DesignTokens.compact),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(
                Modifier.weight(1f).fillMaxWidth(),
                contentAlignment = Alignment.Center,
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(DesignTokens.gap),
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(DesignTokens.inset),
                    ) {
                        CropToolbarButton(
                            R.drawable.profile_crop_cancel,
                            stringResource(R.string.profile_media_cancel),
                            onCancel,
                            enabled = !saving,
                        )
                        CropToolbarButton(
                            R.drawable.profile_crop_accept,
                            stringResource(R.string.profile_media_crop_accept),
                            {
                                val photo = bitmap ?: return@CropToolbarButton
                                val original = preview.photo?.originalSize ?: return@CropToolbarButton
                                val sourceFraming =
                                    framing.copy(
                                        center =
                                            Offset(
                                                framing.center.x * original.width / photo.width,
                                                framing.center.y * original.height / photo.height,
                                            ),
                                    )
                                val bounds = sourceFraming.bounds(original.width, original.height)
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
                    if (bitmap != null) {
                        val bounds = framing.bounds(bitmap.width, bitmap.height)
                        val surfaceColor = MaterialTheme.colorScheme.surface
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
                            val window = photoCropWindow(size.width, size.height)
                            drawCropPreview(bitmap, bounds, window, shade, accent, surfaceColor)
                        }
                        Text(
                            stringResource(if (saveFailed) R.string.profile_media_invalid else R.string.profile_media_crop_hint),
                            textAlign = TextAlign.Center,
                            style = MaterialTheme.typography.bodyMedium,
                            color = if (saveFailed) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    } else if (loaded) {
                        Text(stringResource(R.string.profile_media_invalid), textAlign = TextAlign.Center)
                    }
                }
            }
        }
    }
}

@Composable
private fun CropToolbarButton(
    drawable: Int,
    label: String,
    onClick: () -> Unit,
    enabled: Boolean,
) {
    TextButton(
        onClick = onClick,
        modifier = Modifier.sizeIn(minWidth = DesignTokens.touchTarget, minHeight = DesignTokens.touchTarget),
        enabled = enabled,
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Image(
                painter = painterResource(drawable),
                contentDescription = null,
                modifier = Modifier.size(36.dp).alpha(if (enabled) 1f else 0.45f),
            )
            Text(label, textAlign = TextAlign.Center)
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
    surface: Color,
) {
    val scale = window.width / bounds.width
    val imageLeft = window.left - bounds.left * scale
    val imageTop = window.top - bounds.top * scale
    // Keep the pixels outside the crop visible at the same scale as the selection.
    val imageSize = IntSize((bitmap.width * scale).roundToInt(), (bitmap.height * scale).roundToInt())
    clipRect {
        translate(imageLeft, imageTop) {
            drawImage(bitmap, dstSize = imageSize, filterQuality = FilterQuality.Medium)
        }
        clipRect(imageLeft, imageTop, imageLeft + imageSize.width, imageTop + imageSize.height) {
            clipRect(0f, 0f, size.width, window.top) { drawRect(shade) }
            clipRect(0f, window.bottom, size.width, size.height) { drawRect(shade) }
            clipRect(0f, window.top, window.left, window.bottom) { drawRect(shade) }
            clipRect(window.right, window.top, size.width, window.bottom) { drawRect(shade) }
        }
    }
    val cornerLength = minOf(13.dp.toPx(), window.width / 4f)
    val marks = Path()
    for (corner in listOf(window.topLeft, window.topRight, window.bottomLeft, window.bottomRight)) {
        val inwardX = if (corner.x == window.left) cornerLength else -cornerLength
        val inwardY = if (corner.y == window.top) cornerLength else -cornerLength
        marks.moveTo(corner.x + inwardX, corner.y)
        marks.lineTo(corner.x, corner.y)
        marks.lineTo(corner.x, corner.y + inwardY)
    }
    drawPath(marks, surface.copy(alpha = 0.85f), style = Stroke(4.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
    drawPath(marks, accent, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
}
