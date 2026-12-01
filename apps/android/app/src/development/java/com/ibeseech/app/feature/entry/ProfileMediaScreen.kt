package com.ibeseech.app.feature.entry

import android.graphics.BitmapFactory
import android.net.Uri
import android.widget.MediaController
import android.widget.VideoView
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.util.UUID

private data class ProfileMediaDraft(
    val id: String,
    val media: PreparedMedia,
)

@Composable
internal fun ProfileMediaScreen(
    editor: ProfileMediaEditor,
    onBack: () -> Unit,
    onRecheck: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val snapshot = editor.snapshot
    var drafts by remember(editor) { mutableStateOf(emptyList<ProfileMediaDraft>()) }
    var selectedDraft by remember(editor) { mutableStateOf<String?>(null) }
    var replacingDraft by remember(editor) { mutableStateOf<String?>(null) }
    var minimumNotice by remember(editor) { mutableStateOf(false) }
    var selectedPhoto by remember { mutableStateOf<String?>(null) }
    var reviewPhotos by remember { mutableStateOf(false) }
    val previewSlots = remember { Semaphore(1) }
    val thumbnails = remember(editor) { mutableStateMapOf<String, ImageBitmap>() }
    var replacement by remember { mutableStateOf<ProfileAsset?>(null) }
    var resumed by remember { mutableStateOf<ProfileAsset?>(null) }
    var selectionError by remember { mutableStateOf(false) }
    var selectionLimit by remember { mutableStateOf(false) }
    var preparing by remember { mutableStateOf(false) }
    var preview by remember { mutableStateOf<Pair<File, Boolean>?>(null) }
    var deletion by remember { mutableStateOf<ProfileAsset?>(null) }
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
    LaunchedEffect(snapshot?.items) {
        val activePhotos = snapshot?.items.orEmpty().filter { it.kind == "photo" && it.state == "review" }
        thumbnails.keys.retainAll(activePhotos.map { it.id }.toSet())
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
            drafts.forEach { it.media.file.delete() }
            editor.discardRetry()
        }
    }

    fun prepare(
        uri: Uri,
        video: Boolean,
    ) {
        val policy = editor.snapshot?.policy ?: return
        val replace = replacement
        val resume = resumed
        val draftId = replacingDraft
        replacement = null
        resumed = null
        replacingDraft = null
        preparing = true
        scope.launch {
            selectionError = false
            try {
                val media = prepareProfileMedia(context, uri, video, policy)
                if (draftId != null) {
                    val original = drafts.firstOrNull { it.id == draftId }
                    if (original == null) {
                        media.file.delete()
                    } else {
                        drafts = drafts.map { if (it.id == draftId) it.copy(media = media) else it }
                        original.media.file.delete()
                    }
                } else if (!video && resume == null) {
                    staged = media to replace
                } else {
                    editor.submit(media, replace, resume)
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                selectionError = true
            } finally {
                preparing = false
            }
        }
    }

    fun crop(
        photo: PreparedMedia,
        onCropped: (PreparedMedia) -> Unit,
    ) {
        val policy = editor.snapshot?.policy ?: return
        preparing = true
        scope.launch {
            try {
                val cropped = cropProfilePhoto(photo, policy.photoTargetMax)
                onCropped(cropped)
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
    }

    val photos = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { it?.let { prepare(it, false) } }
    val slots = ((snapshot?.availableSlots ?: 0) - drafts.size).coerceAtLeast(0)
    val videoSlots = ((snapshot?.availableVideoSlots ?: 0) - drafts.count { it.media.kind == "video" }).coerceAtLeast(0)
    val photoCount =
        snapshot?.items.orEmpty().count { it.kind == "photo" && it.state != "rejected" } +
            drafts.count { it.media.kind == "photo" }
    val acceptSelection: (List<Uri>) -> Unit = { uris ->
        val current = editor.snapshot
        if (current != null && uris.isNotEmpty()) {
            val selected = uris.distinct().map { uri -> uri to (context.contentResolver.getType(uri)?.startsWith("video/") == true) }
            selectionLimit = selected.size > slots || selected.count { it.second } > videoSlots
            if (!selectionLimit) {
                minimumNotice = true
                preparing = true
                scope.launch {
                    try {
                        for ((uri, video) in selected) {
                            try {
                                val media = prepareProfileMedia(context, uri, video, current.policy)
                                drafts = drafts + ProfileMediaDraft(UUID.randomUUID().toString(), media)
                            } catch (cancelled: CancellationException) {
                                throw cancelled
                            } catch (_: Exception) {
                                selectionError = true
                            }
                        }
                    } finally {
                        preparing = false
                    }
                }
            }
        }
    }
    val single = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { it?.let { acceptSelection(listOf(it)) } }
    val batchContract = remember(slots) { ActivityResultContracts.PickMultipleVisualMedia(slots.coerceAtLeast(2)) }
    val batch = rememberLauncherForActivityResult(batchContract, acceptSelection)
    val videos = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { it?.let { prepare(it, true) } }
    val openGallery = {
        replacement = null
        resumed = null
        replacingDraft = null
        selectionLimit = false
        selectionError = false
        val mediaType =
            if (videoSlots > 0) {
                ActivityResultContracts.PickVisualMedia.ImageAndVideo
            } else {
                ActivityResultContracts.PickVisualMedia.ImageOnly
            }
        val request = PickVisualMediaRequest(mediaType)
        if (slots == 1) single.launch(request) else batch.launch(request)
    }

    val leavePhotos = { if (!preparing && !editor.busy) onBack() }
    BackHandler(onBack = leavePhotos)
    EntryPanel(
        header = { EntryBackToolbar(leavePhotos, "profile-media-back") },
        showBackdrop = false,
        contentAlignment = BiasAlignment.Vertical(-0.42f),
        showLoading = preparing || (editor.busy && editor.progress == null),
    ) { compact ->
        Text(
            stringResource(R.string.onboarding_photos_section),
            Modifier.fillMaxWidth().semantics { heading() },
            textAlign = TextAlign.Center,
            style = loginHeadingStyle(compact),
        )
        if (snapshot != null) {
            Text(
                stringResource(R.string.profile_media_photo_intro),
                Modifier.fillMaxWidth(),
                textAlign = TextAlign.Center,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            ProfilePhotoCarousel(
                snapshot.items,
                enabled,
                editor,
                previewSlots,
                thumbnails,
                onAdd = openGallery.takeIf { slots > 0 },
                onManage = { selectedPhoto = it.id },
                drafts = drafts,
                onDraft = { selectedDraft = it.id },
            )
            if (minimumNotice && photoCount < snapshot.policy.minPhotos) {
                Text(
                    stringResource(R.string.profile_media_photo_minimum, snapshot.policy.minPhotos),
                    Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
                    textAlign = TextAlign.Center,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (drafts.isNotEmpty()) {
                PrimaryButton(
                    stringResource(R.string.profile_media_upload),
                    {
                        preparing = true
                        selectionError = false
                        scope.launch {
                            try {
                                while (drafts.isNotEmpty()) {
                                    editor.awaitIdle()
                                    if (editor.hasRetry) break
                                    val draft = drafts.first()
                                    drafts = drafts.drop(1)
                                    editor.submit(draft.media)
                                    if (editor.failure != null) break
                                }
                            } finally {
                                preparing = false
                            }
                        }
                    },
                    Modifier.align(Alignment.CenterHorizontally),
                    enabled = enabled && photoCount >= snapshot.policy.minPhotos,
                )
            } else if (snapshot.mediaComplete) {
                FoundationTextButton(
                    stringResource(R.string.profile_media_review),
                    { reviewPhotos = true },
                    Modifier.align(Alignment.CenterHorizontally),
                    enabled = enabled,
                )
            }
            val readyPhotos = snapshot.items.filter { it.kind == "photo" && it.state == "review" }
            snapshot.items.firstOrNull { it.id == selectedPhoto }?.let { asset ->
                val video = asset.kind == "video"
                val photoIndex = readyPhotos.indexOf(asset)
                val controls: @Composable () -> Unit = {
                    Column {
                        thumbnails[asset.id]?.let { image ->
                            Image(
                                image,
                                null,
                                Modifier.fillMaxWidth().aspectRatio(4f / 3f).clip(RoundedCornerShape(10.dp)),
                                contentScale = ContentScale.Crop,
                            )
                        }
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
                                if (!video) {
                                    FoundationTextButton(stringResource(R.string.profile_media_crop), {
                                        selectedPhoto = null
                                        preparing = true
                                        scope.launch {
                                            var original: File? = null
                                            try {
                                                val grant = editor.preview(asset) ?: return@launch
                                                original = downloadProfilePreview(context, grant, false)
                                                val source = PreparedMedia(original, "photo", "image/jpeg")
                                                staged = cropProfilePhoto(source, snapshot.policy.photoTargetMax) to asset
                                            } catch (cancelled: CancellationException) {
                                                throw cancelled
                                            } catch (_: IOException) {
                                                selectionError = true
                                            } catch (_: AuthException) {
                                                selectionError = true
                                            } finally {
                                                original?.delete()
                                                preparing = false
                                            }
                                        }
                                    }, enabled = enabled)
                                }
                                FoundationTextButton(stringResource(R.string.profile_media_preview), {
                                    scope.launch {
                                        selectionError = false
                                        selectedPhoto = null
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
                                    selectedPhoto = null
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
                                    for ((shift, label) in listOf(
                                        -1 to R.string.profile_media_move_up,
                                        1 to R.string.profile_media_move_down,
                                    )) {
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
                                        selectedPhoto = null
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
                        FoundationTextButton(stringResource(R.string.profile_media_remove), {
                            selectedPhoto = null
                            deletion = asset
                        }, enabled = enabled)
                    }
                }
                AlertDialog(
                    onDismissRequest = { selectedPhoto = null },
                    text = { Column(Modifier.verticalScroll(rememberScrollState())) { controls() } },
                    shape = RoundedCornerShape(18.dp),
                    confirmButton = {
                        FoundationTextButton(stringResource(R.string.profile_media_close), { selectedPhoto = null })
                    },
                )
            }
        }
        editor.progress?.let { LinearProgressIndicator(progress = { it }, modifier = Modifier.fillMaxWidth()) }
        if (selectionLimit) {
            Text(
                stringResource(R.string.profile_media_selection_limit, slots),
                Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
                textAlign = TextAlign.Center,
            )
        }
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
                selectionError = false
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

    drafts.firstOrNull { it.id == selectedDraft }?.let { draft ->
        val video = draft.media.kind == "video"
        AlertDialog(
            onDismissRequest = { if (!preparing) selectedDraft = null },
            shape = RoundedCornerShape(18.dp),
            title = { Text(stringResource(if (video) R.string.profile_media_video_label else R.string.profile_media_photo)) },
            text = {
                Column(
                    Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    if (!video) {
                        DraftPhotoImage(
                            draft.media,
                            Modifier.fillMaxWidth().aspectRatio(4f / 3f).clip(RoundedCornerShape(10.dp)),
                            stringResource(R.string.profile_media_photo),
                        )
                        FoundationTextButton(
                            stringResource(R.string.profile_media_crop),
                            {
                                crop(draft.media) { cropped ->
                                    drafts = drafts.map { if (it.id == draft.id) it.copy(media = cropped) else it }
                                }
                            },
                            Modifier.fillMaxWidth(),
                            enabled = enabled,
                        )
                    }
                    FoundationTextButton(
                        stringResource(R.string.profile_media_replace),
                        {
                            selectedDraft = null
                            replacingDraft = draft.id
                            if (video) videos.launch("video/*") else photos.launch("image/*")
                        },
                        Modifier.fillMaxWidth(),
                        enabled = enabled,
                    )
                    FoundationTextButton(
                        stringResource(R.string.profile_media_remove),
                        {
                            selectedDraft = null
                            drafts = drafts.filterNot { it.id == draft.id }
                            draft.media.file.delete()
                        },
                        Modifier.fillMaxWidth(),
                        enabled = enabled,
                    )
                }
            },
            confirmButton = {
                FoundationTextButton(stringResource(R.string.profile_media_close), { selectedDraft = null }, enabled = !preparing)
            },
        )
    }

    if (reviewPhotos) {
        AlertDialog(
            onDismissRequest = { reviewPhotos = false },
            title = { Text(stringResource(R.string.profile_media_review)) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
                    Text(stringResource(R.string.profile_media_review_pending))
                    ProfilePhotoCarousel(
                        snapshot?.items.orEmpty().filter { it.kind == "photo" && it.state == "review" },
                        false,
                        editor,
                        previewSlots,
                        thumbnails,
                    )
                }
            },
            confirmButton = { FoundationTextButton(stringResource(R.string.profile_media_close), { reviewPhotos = false }) },
        )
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
                        crop(photo) { cropped -> staged = cropped to replace }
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

@Composable
private fun ProfilePhotoCarousel(
    assets: List<ProfileAsset>,
    enabled: Boolean,
    editor: ProfileMediaEditor,
    previewSlots: Semaphore,
    thumbnails: MutableMap<String, ImageBitmap>,
    onAdd: (() -> Unit)? = null,
    onManage: ((ProfileAsset) -> Unit)? = null,
    drafts: List<ProfileMediaDraft> = emptyList(),
    onDraft: ((ProfileMediaDraft) -> Unit)? = null,
) {
    val context = LocalContext.current
    val count = assets.size + drafts.size
    val pager = rememberPagerState { (count + if (onAdd != null) 1 else 0).coerceAtLeast(1) }
    val frameShape = RoundedCornerShape(12.dp)
    Column(
        Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        HorizontalPager(
            state = pager,
            modifier = Modifier.widthIn(max = 336.dp).fillMaxWidth().testTag("profile-media-carousel"),
            key = { index -> assets.getOrNull(index)?.id ?: drafts.getOrNull(index - assets.size)?.id ?: "add-$count" },
        ) { index ->
            val asset = assets.getOrNull(index)
            val draft = drafts.getOrNull(index - assets.size)
            val label =
                when {
                    draft?.media?.kind == "photo" -> R.string.profile_media_photo
                    draft != null -> R.string.profile_media_video_label
                    asset == null -> R.string.profile_media_select
                    asset.state == "processing" -> R.string.profile_media_processing
                    asset.state == "pending" -> R.string.profile_media_pending
                    asset.state == "rejected" -> R.string.profile_media_invalid
                    asset.kind == "video" -> R.string.profile_media_video_label
                    asset.position == 0 -> R.string.profile_media_primary
                    else -> R.string.profile_media_photo
                }
            LaunchedEffect(asset?.id, asset?.state) {
                if (asset?.kind == "photo" && asset.state == "review") {
                    previewSlots.withPermit {
                        if (asset.id in thumbnails) return@withPermit
                        try {
                            val grant = editor.preview(asset) ?: return@withPermit
                            val file = downloadProfilePreview(context, grant, false)
                            try {
                                val image =
                                    withContext(Dispatchers.IO) {
                                        val options = BitmapFactory.Options().apply { inSampleSize = 2 }
                                        BitmapFactory.decodeFile(file.absolutePath, options)?.asImageBitmap()
                                    }
                                if (image != null) thumbnails[asset.id] = image
                            } finally {
                                file.delete()
                            }
                        } catch (cancelled: CancellationException) {
                            throw cancelled
                        } catch (_: IOException) {
                            // An unavailable thumbnail leaves the management actions available.
                        } catch (_: AuthException) {
                            // The member can retry the full preview from the frame.
                        }
                    }
                }
            }
            val action: (() -> Unit)? =
                when {
                    draft != null -> onDraft?.let { { it(draft) } }
                    asset == null -> onAdd
                    onManage != null -> ({ onManage(asset) })
                    else -> null
                }
            val bitmap = asset?.id?.let(thumbnails::get)
            val description = stringResource(label)
            Box(
                Modifier
                    .fillMaxWidth()
                    .aspectRatio(4f / 5f)
                    .clip(frameShape)
                    .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.42f))
                    .border(1.dp, MaterialTheme.colorScheme.outlineVariant, frameShape)
                    .then(if (draft?.media?.kind == "photo") Modifier.semantics { contentDescription = description } else Modifier)
                    .then(if (action == null) Modifier else Modifier.clickable(enabled = enabled, role = Role.Button, onClick = action)),
                contentAlignment = Alignment.Center,
            ) {
                val imageFrame = Modifier.matchParentSize().padding(7.dp).clip(RoundedCornerShape(7.dp))
                if (draft?.media?.kind == "photo") {
                    DraftPhotoImage(draft.media, imageFrame, null)
                } else if (bitmap != null) {
                    Image(bitmap, description, imageFrame, contentScale = ContentScale.Crop)
                } else {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                    ) {
                        if (asset == null && draft == null) {
                            Box(
                                Modifier
                                    .size(60.dp)
                                    .border(1.dp, MaterialTheme.colorScheme.outlineVariant, CircleShape),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text("+", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.headlineLarge)
                            }
                        }
                        Text(
                            description,
                            Modifier.padding(horizontal = DesignTokens.compact),
                            textAlign = TextAlign.Center,
                            style = MaterialTheme.typography.labelLarge,
                        )
                    }
                }
            }
        }
        if (count > 0) {
            val page = pager.currentPage
            val indicator =
                if (page < count) {
                    stringResource(R.string.profile_media_slide_position, page + 1, count)
                } else {
                    stringResource(R.string.profile_media_select)
                }
            Row(
                Modifier.testTag("profile-media-slide-position").semantics { stateDescription = indicator },
                horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                repeat(count) { index ->
                    val current = page == index
                    Box(
                        Modifier
                            .size(width = if (current) 18.dp else 7.dp, height = 7.dp)
                            .background(
                                if (current) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant,
                                CircleShape,
                            ),
                    )
                }
            }
        }
    }
}

@Composable
private fun DraftPhotoImage(
    photo: PreparedMedia,
    modifier: Modifier,
    description: String?,
) {
    val image by produceState<ImageBitmap?>(null, photo.file) {
        value =
            withContext(Dispatchers.IO) {
                val options = BitmapFactory.Options().apply { inSampleSize = 2 }
                BitmapFactory.decodeFile(photo.file.absolutePath, options)?.asImageBitmap()
            }
    }
    if (image != null) Image(checkNotNull(image), description, modifier, contentScale = ContentScale.Crop)
}
