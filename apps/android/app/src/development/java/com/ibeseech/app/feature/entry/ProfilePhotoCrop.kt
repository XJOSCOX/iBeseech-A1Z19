package com.ibeseech.app.feature.entry

import android.graphics.BitmapFactory
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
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
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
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
    Dialog(onDismissRequest = { if (!saving) onCancel() }) {
        BoxWithConstraints(contentAlignment = Alignment.Center) {
            val previewHeight = maxHeight * 0.48f
            Surface(
                modifier = Modifier.widthIn(max = 344.dp).fillMaxWidth().testTag("profile-photo-crop-popup"),
                shape = MaterialTheme.shapes.large,
                color = MaterialTheme.colorScheme.surface,
            ) {
                Column(
                    Modifier.padding(DesignTokens.gap),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                ) {
                    Text(
                        title,
                        Modifier.semantics { heading() },
                        style = MaterialTheme.typography.headlineSmall,
                        textAlign = TextAlign.Center,
                    )
                    Box(
                        Modifier.fillMaxWidth(),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (bitmap != null) {
                            val bounds = framing.bounds(bitmap.width, bitmap.height)
                            Canvas(
                                Modifier
                                    .widthIn(max = 200.dp)
                                    .heightIn(max = previewHeight)
                                    .aspectRatio(PROFILE_PHOTO_ASPECT_RATIO)
                                    .clip(MaterialTheme.shapes.small)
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
                                                val previous = framing.bounds(bitmap.width, bitmap.height)
                                                val ratio = (framing.zoom * zoom).coerceIn(1f, maxZoom) / framing.zoom
                                                val relative = Offset(centroid.x / size.width - 0.5f, centroid.y / size.height - 0.5f)
                                                val center =
                                                    framing.center +
                                                        Offset(
                                                            (relative.x * (1 - 1 / ratio) - pan.x / size.width / ratio) * previous.width,
                                                            (relative.y * (1 - 1 / ratio) - pan.y / size.height / ratio) * previous.height,
                                                        )
                                                val updated = PhotoFraming(center, framing.zoom * ratio)
                                                framing = updated.constrained(bitmap.width, bitmap.height)
                                            }
                                        }
                                    },
                            ) {
                                drawImage(
                                    bitmap,
                                    srcOffset = IntOffset(bounds.left, bounds.top),
                                    srcSize = IntSize(bounds.width, bounds.height),
                                    dstSize = IntSize(size.width.roundToInt(), size.height.roundToInt()),
                                    filterQuality = FilterQuality.Medium,
                                )
                            }
                        } else if (loaded) {
                            Text(stringResource(R.string.profile_media_invalid), textAlign = TextAlign.Center)
                        }
                    }
                    if (bitmap != null) {
                        if (saveFailed) {
                            Text(
                                stringResource(R.string.profile_media_invalid),
                                textAlign = TextAlign.Center,
                                color = MaterialTheme.colorScheme.error,
                            )
                        }
                        Text(
                            stringResource(R.string.profile_media_crop_hint),
                            textAlign = TextAlign.Center,
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact, Alignment.End),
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
                }
            }
        }
    }
}
