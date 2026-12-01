package com.ibeseech.app.feature.entry

import android.graphics.BitmapFactory
import android.net.Uri
import android.widget.MediaController
import android.widget.VideoView
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.LoadingIndicator
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException

@Composable
internal fun ProfileMediaScreen(
    editor: ProfileMediaEditor,
    onBack: () -> Unit,
    onRecheck: () -> Unit,
    progress: OnboardingProgress? = null,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val snapshot = editor.snapshot
    var replacement by remember { mutableStateOf<ProfileAsset?>(null) }
    var resumed by remember { mutableStateOf<ProfileAsset?>(null) }
    var selectionError by remember { mutableStateOf(false) }
    var preparing by remember { mutableStateOf(false) }
    var preview by remember { mutableStateOf<Pair<File, Boolean>?>(null) }
    var deletion by remember { mutableStateOf<ProfileAsset?>(null) }
    var captured by rememberSaveable { mutableStateOf<String?>(null) }
    var staged by remember { mutableStateOf<Pair<PreparedMedia, ProfileAsset?>?>(null) }
    var reconnectCheck by remember(editor) { mutableStateOf(0) }
    val enabled = !editor.busy && !preparing && !editor.hasRetry && staged == null

    LaunchedEffect(editor) {
        withContext(Dispatchers.IO) {
            val cutoff = System.currentTimeMillis() - 3_600_000
            runCatching {
                profileMediaCache(context).listFiles()?.filter { it.lastModified() < cutoff }?.forEach(File::delete)
            }
        }
    }
    ObserveSessionConnection(enabled = true, checkOnResume = false) { reconnectCheck++ }
    LaunchedEffect(editor, lifecycleOwner, reconnectCheck, editor.processingCheck) {
        lifecycleOwner.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            editor.reconcile()
        }
    }
    DisposableEffect(editor) {
        onDispose {
            staged?.first?.file?.delete()
            editor.discardRetry()
        }
    }

    fun prepare(
        uri: Uri,
        video: Boolean,
        capturedFile: File? = null,
    ) {
        val policy = editor.snapshot?.policy ?: return
        val replace = replacement
        val resume = resumed
        replacement = null
        resumed = null
        scope.launch {
            preparing = true
            selectionError = false
            try {
                val media = prepareProfileMedia(context, uri, video, policy)
                if (!video && resume == null) {
                    staged = media to replace
                } else {
                    editor.submit(media, replace, resume)
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                selectionError = true
            } finally {
                capturedFile?.delete()
                preparing = false
            }
        }
    }

    val photos = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { it?.let { prepare(it, false) } }
    val videos = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { it?.let { prepare(it, true) } }
    val authority = context.packageName + ".profile-media"
    val camera =
        rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { success ->
            val file = captured?.let(::File)
            captured = null
            if (file != null) {
                if (success) {
                    prepare(FileProvider.getUriForFile(context, authority, file), false, file)
                } else {
                    file.delete()
                }
            }
        }

    BackHandler(onBack = onBack)
    EntryPanel(header = {
        EntryBackToolbar(onBack, "profile-media-back")
        if (progress != null) OnboardingProgressBar(progress, R.string.onboarding_photos_section)
    }, showBackdrop = false) {
        Text(
            stringResource(R.string.profile_media_title),
            Modifier.semantics { heading() },
            style = MaterialTheme.typography.headlineMedium,
        )
        Text(stringResource(R.string.profile_media_notice))
        if (snapshot != null) {
            Text(stringResource(R.string.profile_media_progress, snapshot.photoCount, snapshot.policy.minPhotos))
            if (snapshot.mediaComplete) Text(stringResource(R.string.profile_media_review_pending))
            val active = snapshot.items.filter { it.state != "rejected" }
            if (active.count { it.kind == "photo" } < snapshot.policy.maxPhotos) {
                FoundationTextButton(stringResource(R.string.profile_media_gallery), {
                    replacement = null
                    resumed = null
                    photos.launch("image/*")
                }, enabled = enabled)
                FoundationTextButton(stringResource(R.string.profile_media_camera), {
                    replacement = null
                    resumed = null
                    val file = runCatching { File.createTempFile("camera-", ".jpg", profileMediaCache(context)) }.getOrNull()
                    if (file == null) {
                        selectionError = true
                    } else {
                        captured = file.absolutePath
                        try {
                            camera.launch(FileProvider.getUriForFile(context, authority, file))
                        } catch (_: Exception) {
                            captured = null
                            file.delete()
                            selectionError = true
                        }
                    }
                }, enabled = enabled)
            }
            if (active.count { it.kind == "video" } < snapshot.policy.maxVideos) {
                FoundationTextButton(stringResource(R.string.profile_media_video), {
                    replacement = null
                    resumed = null
                    videos.launch("video/*")
                }, enabled = enabled)
            }
            val readyPhotos = snapshot.items.filter { it.kind == "photo" && it.state == "review" }
            snapshot.items.forEach { asset ->
                val video = asset.kind == "video"
                val photoIndex = readyPhotos.indexOf(asset)
                Text(
                    stringResource(
                        if (video) {
                            R.string.profile_media_video_label
                        } else if (photoIndex == 0) {
                            R.string.profile_media_primary
                        } else {
                            R.string.profile_media_photo
                        },
                    ),
                    style = MaterialTheme.typography.titleMedium,
                )
                when (asset.state) {
                    "review" -> {
                        FoundationTextButton(stringResource(R.string.profile_media_preview), {
                            scope.launch {
                                selectionError = false
                                try {
                                    val grant = editor.preview(asset) ?: return@launch
                                    preview = downloadProfilePreview(context, grant, video) to video
                                } catch (cancelled: CancellationException) {
                                    throw cancelled
                                } catch (_: Exception) {
                                    selectionError = true
                                }
                            }
                        }, enabled = enabled)
                        FoundationTextButton(stringResource(R.string.profile_media_replace), {
                            replacement = asset
                            resumed = null
                            if (video) videos.launch("video/*") else photos.launch("image/*")
                        }, enabled = enabled)
                        if (photoIndex > 0) {
                            FoundationTextButton(stringResource(R.string.profile_media_make_primary), {
                                val old = readyPhotos.map { it.id }
                                val order = listOf(asset.id) + old.filterNot { it == asset.id }
                                scope.launch { editor.act(MediaMutation("reorder", order = order, expectedOrder = old)) }
                            }, enabled = enabled)
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
                            for ((shift, label) in listOf(-1 to R.string.profile_media_move_up, 1 to R.string.profile_media_move_down)) {
                                if (photoIndex >= 0 && photoIndex + shift in readyPhotos.indices) {
                                    FoundationTextButton(stringResource(label), {
                                        val old = readyPhotos.map { it.id }
                                        val order = old.toMutableList().apply { add(photoIndex + shift, removeAt(photoIndex)) }
                                        scope.launch { editor.act(MediaMutation("reorder", order = order, expectedOrder = old)) }
                                    }, enabled = enabled)
                                }
                            }
                        }
                    }

                    "processing", "pending" -> {
                        Text(
                            stringResource(
                                if (asset.state ==
                                    "processing"
                                ) {
                                    R.string.profile_media_processing
                                } else {
                                    R.string.profile_media_pending
                                },
                            ),
                        )
                        FoundationTextButton(stringResource(R.string.profile_media_check), {
                            scope.launch { editor.act(MediaMutation("finalize", asset.id)) }
                        }, enabled = enabled)
                        if (asset.state == "pending") {
                            FoundationTextButton(stringResource(R.string.profile_media_resume), {
                                replacement = null
                                resumed = asset
                                if (video) videos.launch("video/*") else photos.launch("image/*")
                            }, enabled = enabled)
                        }
                    }

                    "rejected" -> {
                        Text(stringResource(R.string.profile_media_invalid))
                    }
                }
                FoundationTextButton(stringResource(R.string.profile_media_remove), { deletion = asset }, enabled = enabled)
            }
        }
        editor.progress?.let { LinearProgressIndicator(progress = { it }, modifier = Modifier.fillMaxWidth()) }
        if (preparing || (editor.busy && editor.progress == null)) LoadingIndicator()
        if (selectionError || editor.failure != null) {
            val message =
                when (editor.failure) {
                    AuthFailure.SessionEnded, AuthFailure.Denied -> R.string.onboarding_recheck
                    AuthFailure.Conflict -> R.string.onboarding_conflict
                    AuthFailure.Network, AuthFailure.Timeout -> R.string.auth_network
                    AuthFailure.RateLimited -> R.string.auth_rate_limited
                    AuthFailure.Invalid -> R.string.profile_media_invalid
                    else -> if (selectionError) R.string.profile_media_invalid else R.string.auth_unavailable
                }
            Text(stringResource(message), Modifier.semantics { liveRegion = LiveRegionMode.Polite })
        }
        if (selectionError || editor.failure != null || (editor.hasRetry && !editor.busy)) {
            FoundationTextButton(stringResource(R.string.auth_retry), {
                scope.launch {
                    when {
                        editor.hasRetry -> editor.retry()
                        editor.failure == AuthFailure.SessionEnded || editor.failure == AuthFailure.Denied -> onRecheck()
                        else -> editor.read()
                    }
                }
            }, enabled = !editor.busy)
            if (editor.hasRetry) {
                FoundationTextButton(stringResource(R.string.profile_media_cancel), { editor.discardRetry() }, enabled = !editor.busy)
            }
        }
    }

    staged?.let { (photo, replace) ->
        val dismiss: () -> Unit = {
            photo.file.delete()
            staged = null
        }
        AlertDialog(
            onDismissRequest = { if (!preparing) dismiss() },
            title = { Text(stringResource(R.string.profile_media_preview)) },
            text = {
                val image = remember(photo.file) { BitmapFactory.decodeFile(photo.file.absolutePath) }
                if (image != null) Image(image.asImageBitmap(), stringResource(R.string.profile_media_preview))
            },
            confirmButton = {
                FoundationTextButton(stringResource(R.string.profile_media_upload), {
                    staged = null
                    scope.launch { editor.submit(photo, replace) }
                }, enabled = !preparing)
            },
            dismissButton = {
                Row {
                    FoundationTextButton(stringResource(R.string.profile_media_cancel), dismiss, enabled = !preparing)
                    FoundationTextButton(stringResource(R.string.profile_media_crop), {
                        val policy = snapshot?.policy ?: return@FoundationTextButton
                        scope.launch {
                            preparing = true
                            try {
                                val cropped = cropProfilePhoto(photo, policy.photoTargetMax)
                                staged = cropped to replace
                                photo.file.delete()
                            } catch (cancelled: CancellationException) {
                                throw cancelled
                            } catch (_: IOException) {
                                selectionError = true
                            } catch (_: AuthException) {
                                selectionError = true
                            } finally {
                                preparing = false
                            }
                        }
                    }, enabled = !preparing)
                }
            },
        )
    }

    deletion?.let { asset ->
        AlertDialog(
            onDismissRequest = { deletion = null },
            title = { Text(stringResource(R.string.profile_media_remove)) },
            text = { Text(stringResource(R.string.profile_media_remove_confirm)) },
            confirmButton = {
                FoundationTextButton(stringResource(R.string.profile_media_remove), {
                    deletion = null
                    scope.launch { editor.act(MediaMutation("delete", asset.id)) }
                })
            },
            dismissButton = { FoundationTextButton(stringResource(R.string.profile_media_cancel), { deletion = null }) },
        )
    }
    preview?.let { (file, video) ->
        DisposableEffect(file) { onDispose { file.delete() } }
        AlertDialog(
            onDismissRequest = { preview = null },
            title = { Text(stringResource(R.string.profile_media_preview)) },
            text = {
                if (video) {
                    AndroidView(
                        factory = { ctx ->
                            VideoView(ctx).apply {
                                setMediaController(MediaController(ctx))
                                setVideoPath(file.absolutePath)
                                setOnPreparedListener { start() }
                            }
                        },
                        onReset = null,
                        onRelease = { it.stopPlayback() },
                        modifier = Modifier.fillMaxWidth().heightIn(min = 240.dp),
                    )
                } else {
                    val image = remember(file) { BitmapFactory.decodeFile(file.absolutePath) }
                    if (image != null) Image(image.asImageBitmap(), stringResource(R.string.profile_media_preview))
                }
            },
            confirmButton = { FoundationTextButton(stringResource(R.string.profile_media_close), { preview = null }) },
        )
    }
}
