package com.ibeseech.app.feature.entry

import android.graphics.ImageDecoder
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
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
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
import androidx.compose.ui.semantics.clearAndSetSemantics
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
import kotlinx.coroutines.CoroutineStart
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

private class PhotoCropRequest(
    val source: PreparedMedia,
    val deleteSourceOnClose: Boolean = false,
    val onSaved: (PreparedMedia) -> Unit,
)

@Composable
internal fun ProfileMediaScreen(
    editor: ProfileMediaEditor,
    onBack: () -> Unit,
    onRecheck: () -> Unit,
    onReview: (() -> Unit)? = null,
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
    val previewSlots = remember { Semaphore(1) }
    val thumbnails = remember(editor) { mutableStateMapOf<String, ImageBitmap>() }
    var replacement by remember { mutableStateOf<ProfileAsset?>(null) }
    var resumed by remember { mutableStateOf<ProfileAsset?>(null) }
    var selectionError by remember { mutableStateOf(false) }
    var selectionLimit by remember { mutableStateOf(false) }
    var preparing by remember { mutableStateOf(false) }
    var videoPreview by remember { mutableStateOf<File?>(null) }
    var deletion by remember { mutableStateOf<ProfileAsset?>(null) }
    var staged by remember { mutableStateOf<Pair<PreparedMedia, ProfileAsset?>?>(null) }
    var reconnectCheck by remember(editor) { mutableStateOf(0) }
    var cropRequest by remember(editor) { mutableStateOf<PhotoCropRequest?>(null) }
    var sourceMenu by remember(editor) { mutableStateOf<ProfileMediaSelection?>(null) }
    var pendingSource by remember(editor) { mutableStateOf<ProfileMediaSelection?>(null) }
    var cameraCapture by remember(editor) { mutableStateOf<ProfileCameraCapture?>(null) }
    val cameraAvailable = remember(context) { systemProfileCameraAvailable(context) }
    val enabled = pendingSource == null && !editor.busy && !preparing && !editor.hasRetry && staged == null && cropRequest == null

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
            // A result can reach screen state before the corresponding dialog is composed.
            cropRequest
                ?.takeIf { it.deleteSourceOnClose }
                ?.source
                ?.file
                ?.delete()
            videoPreview?.delete()
            drafts.forEach { it.media.file.delete() }
            cameraCapture?.let {
                it.revoke(context)
                it.file.delete()
            }
            editor.discardRetry()
        }
    }

    fun submitAcceptedCrop(
        photo: PreparedMedia,
        replace: ProfileAsset?,
    ) {
        preparing = true
        selectionError = false
        scope.launch(start = CoroutineStart.UNDISPATCHED) {
            var handedOff = false
            try {
                editor.awaitIdle()
                if (editor.hasRetry) {
                    selectionError = true
                    return@launch
                }
                handedOff = true
                editor.submit(photo, replace)
            } finally {
                if (!handedOff) photo.file.delete()
                preparing = false
            }
        }
    }

    fun prepare(
        uri: Uri,
        video: Boolean,
        capture: File? = null,
    ) {
        val policy = editor.snapshot?.policy
        if (policy == null) {
            capture?.delete()
            return
        }
        val replace = replacement
        val resume = resumed
        val draftId = replacingDraft
        replacement = null
        resumed = null
        replacingDraft = null
        preparing = true
        scope.launch(start = CoroutineStart.UNDISPATCHED) {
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
                capture?.delete()
                preparing = false
            }
        }
    }

    val slots = ((snapshot?.availableSlots ?: 0) - drafts.size).coerceAtLeast(0)
    val videoSlots = ((snapshot?.availableVideoSlots ?: 0) - drafts.count { it.media.kind == "video" }).coerceAtLeast(0)
    val photoCount =
        snapshot?.items.orEmpty().count { it.kind == "photo" && it.state != "rejected" } +
            drafts.count { it.media.kind == "photo" }
    val reservedVideos =
        snapshot?.items.orEmpty().count { it.kind == "video" && it.state != "rejected" } +
            drafts.count { it.media.kind == "video" }
    val videoNeeded = ((snapshot?.policy?.minVideos ?: 0) - reservedVideos).coerceAtLeast(0)
    val photoSlots = ((snapshot?.policy?.maxPhotos ?: 0) - photoCount).coerceAtLeast(0)

    fun acceptSelection(
        uris: List<Uri>,
        capture: File? = null,
    ) {
        val current = editor.snapshot
        if (current == null || uris.isEmpty()) {
            capture?.delete()
            return
        }
        val distinct = uris.distinct()
        if (distinct.any { it.scheme != "content" }) {
            capture?.delete()
            selectionError = true
            return
        }
        val selected =
            try {
                distinct.map { uri -> uri to (capture == null && context.contentResolver.getType(uri)?.startsWith("video/") == true) }
            } catch (_: RuntimeException) {
                capture?.delete()
                selectionError = true
                return
            }
        val selectedVideos = selected.count { it.second }
        val selectedPhotos = selected.size - selectedVideos
        selectionLimit =
            selectedVideos > videoSlots || selectedPhotos > photoSlots ||
            selectedPhotos + maxOf(selectedVideos, videoNeeded) > slots
        if (selectionLimit) {
            capture?.delete()
            return
        }
        minimumNotice = true
        preparing = true
        scope.launch(start = CoroutineStart.UNDISPATCHED) {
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
                capture?.delete()
                preparing = false
            }
        }
    }

    fun receive(
        uris: List<Uri>,
        capture: File? = null,
    ) {
        val source = pendingSource
        pendingSource = null
        if (source == null || uris.isEmpty()) {
            capture?.delete()
        } else if (source.adding) {
            acceptSelection(uris, capture)
        } else {
            prepare(uris.first(), source.kind == ProfileMediaKind.Video, capture)
        }
    }

    val single = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { receive(listOfNotNull(it)) }
    val batchContract = remember(slots) { ActivityResultContracts.PickMultipleVisualMedia(slots.coerceAtLeast(2)) }
    val batch = rememberLauncherForActivityResult(batchContract) { receive(it) }
    val oneDocument = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { receive(listOfNotNull(it)) }
    val documents = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { receive(it) }
    val camera =
        rememberLauncherForActivityResult(TakeScopedProfilePhoto()) { taken ->
            val capture = cameraCapture
            cameraCapture = null
            capture?.revoke(context)
            if (taken && capture != null) {
                receive(listOf(capture.uri), capture.file)
            } else {
                receive(emptyList(), capture?.file)
            }
        }

    fun launchSource(
        source: ProfileMediaSelection,
        launch: () -> Unit,
    ) {
        sourceMenu = null
        pendingSource = source
        try {
            launch()
        } catch (cancelled: CancellationException) {
            pendingSource = null
            throw cancelled
        } catch (_: Exception) {
            pendingSource = null
            selectionError = true
        } finally {
            if (pendingSource == null) {
                cameraCapture?.let {
                    it.revoke(context)
                    it.file.delete()
                }
                cameraCapture = null
            }
        }
    }

    fun chooseOne(video: Boolean) {
        selectionError = false
        sourceMenu = ProfileMediaSelection(if (video) ProfileMediaKind.Video else ProfileMediaKind.Photo, adding = false)
    }

    val openGallery = {
        replacement = null
        resumed = null
        replacingDraft = null
        selectionLimit = false
        selectionError = false
        val kind =
            when {
                photoSlots == 0 || slots <= videoNeeded -> ProfileMediaKind.Video
                videoSlots > 0 -> ProfileMediaKind.PhotoOrVideo
                else -> ProfileMediaKind.Photo
            }
        sourceMenu = ProfileMediaSelection(kind, adding = true, multiple = slots > 1)
    }

    sourceMenu?.let { source ->
        ProfileMediaActions(
            title = stringResource(R.string.profile_media_source_title),
            onDismiss = { sourceMenu = null },
        ) {
            PhotoSheetAction(stringResource(R.string.profile_media_source_picker), {
                launchSource(source) {
                    val request = PickVisualMediaRequest(source.kind.pickerType)
                    if (source.multiple) batch.launch(request) else single.launch(request)
                }
            }, enabled = enabled)
            PhotoSheetAction(stringResource(R.string.profile_media_source_files), {
                launchSource(source) {
                    val types = source.kind.documents()
                    if (source.multiple) documents.launch(types) else oneDocument.launch(types)
                }
            }, enabled = enabled)
            if (cameraAvailable && source.kind != ProfileMediaKind.Video) {
                PhotoSheetAction(stringResource(R.string.profile_media_source_camera), {
                    launchSource(source) {
                        val capture = ProfileCameraCapture.create(context)
                        cameraCapture = capture
                        camera.launch(capture.uri)
                    }
                }, enabled = enabled)
            }
        }
    }

    val leavePhotos = { if (!preparing && !editor.busy) onBack() }
    BackHandler(enabled = cropRequest == null, onBack = leavePhotos)
    Box {
        EntryPanel(
            modifier = if (cropRequest == null) Modifier else Modifier.clearAndSetSemantics {},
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
                    onAdd = openGallery.takeIf { slots > 0 && (photoSlots > 0 || videoSlots > 0) },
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
                if (onReview != null && snapshot.videoCount < snapshot.policy.minVideos && drafts.none { it.media.kind == "video" }) {
                    Text(
                        stringResource(R.string.profile_media_video_required),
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
                }
                if (onReview != null && drafts.isEmpty()) {
                    PrimaryButton(
                        stringResource(R.string.member_profile_review),
                        onReview,
                        Modifier.fillMaxWidth().testTag("profile-media-review"),
                        enabled = enabled,
                    )
                }
                val readyPhotos = snapshot.items.filter { it.kind == "photo" && it.state == "review" }
                snapshot.items.firstOrNull { it.id == selectedPhoto }?.let { asset ->
                    val video = asset.kind == "video"
                    val photoIndex = readyPhotos.indexOf(asset)
                    val title =
                        when {
                            video -> R.string.profile_media_video_label
                            photoIndex == 0 -> R.string.profile_media_primary
                            else -> R.string.profile_media_photo
                        }
                    ProfileMediaActions(
                        title = stringResource(title),
                        onDismiss = { selectedPhoto = null },
                    ) {
                        when (asset.state) {
                            "review" -> {
                                if (!video) {
                                    PhotoSheetAction(stringResource(R.string.profile_media_crop), {
                                        if (preparing) return@PhotoSheetAction
                                        selectedPhoto = null
                                        preparing = true
                                        scope.launch {
                                            selectionError = false
                                            try {
                                                val grant = editor.preview(asset) ?: throw AuthException(AuthFailure.Unavailable)
                                                val file = downloadProfilePreview(context, grant, false)
                                                val original = PreparedMedia(file, "photo", "image/jpeg")
                                                cropRequest =
                                                    PhotoCropRequest(original, deleteSourceOnClose = true) { cropped ->
                                                        submitAcceptedCrop(cropped, asset)
                                                    }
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
                                    }, enabled = enabled)
                                }
                                if (video) {
                                    PhotoSheetAction(stringResource(R.string.profile_media_preview), {
                                        if (preparing) return@PhotoSheetAction
                                        preparing = true
                                        scope.launch {
                                            selectionError = false
                                            selectedPhoto = null
                                            try {
                                                val grant = editor.preview(asset) ?: return@launch
                                                videoPreview = downloadProfilePreview(context, grant, true)
                                            } catch (cancelled: CancellationException) {
                                                throw cancelled
                                            } catch (_: Exception) {
                                                selectionError = true
                                            } finally {
                                                preparing = false
                                            }
                                        }
                                    }, enabled = enabled)
                                }
                                if (!video || snapshot.policy.maxVideos > 0) {
                                    PhotoSheetAction(stringResource(R.string.profile_media_replace), {
                                        selectedPhoto = null
                                        replacement = asset
                                        resumed = null
                                        chooseOne(video)
                                    }, enabled = enabled)
                                }
                                if (photoIndex > 0) {
                                    PhotoSheetAction(stringResource(R.string.profile_media_make_primary), {
                                        val old = readyPhotos.map { it.id }
                                        val order = listOf(asset.id) + old.filterNot { it == asset.id }
                                        scope.launch { editor.act(MediaMutation("reorder", order = order, expectedOrder = old)) }
                                    }, enabled = enabled)
                                }
                                for ((shift, label) in listOf(
                                    -1 to R.string.profile_media_move_up,
                                    1 to R.string.profile_media_move_down,
                                )) {
                                    if (photoIndex >= 0 && photoIndex + shift in readyPhotos.indices) {
                                        PhotoSheetAction(stringResource(label), {
                                            val old = readyPhotos.map { it.id }
                                            val order = old.toMutableList().apply { add(photoIndex + shift, removeAt(photoIndex)) }
                                            scope.launch { editor.act(MediaMutation("reorder", order = order, expectedOrder = old)) }
                                        }, enabled = enabled)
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
                                PhotoSheetAction(stringResource(R.string.profile_media_check), {
                                    scope.launch { editor.act(MediaMutation("finalize", asset.id)) }
                                }, enabled = enabled)
                                if (asset.state == "pending") {
                                    PhotoSheetAction(stringResource(R.string.profile_media_resume), {
                                        selectedPhoto = null
                                        replacement = null
                                        resumed = asset
                                        chooseOne(video)
                                    }, enabled = enabled)
                                }
                            }

                            "rejected" -> {
                                Text(stringResource(R.string.profile_media_invalid))
                            }
                        }
                        HorizontalDivider()
                        PhotoSheetAction(stringResource(R.string.profile_media_remove), {
                            selectedPhoto = null
                            deletion = asset
                        }, enabled = enabled, destructive = true)
                    }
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

        cropRequest?.let { request ->
            DisposableEffect(request) {
                onDispose { if (request.deleteSourceOnClose) request.source.file.delete() }
            }
            ProfilePhotoCrop(
                source = request.source,
                maximumBytes = checkNotNull(snapshot).policy.photoTargetMax,
                onCancel = { cropRequest = null },
                onSave = { cropped ->
                    request.onSaved(cropped)
                    cropRequest = null
                },
            )
        }
    }

    drafts.firstOrNull { it.id == selectedDraft }?.let { draft ->
        val video = draft.media.kind == "video"
        ProfileMediaActions(
            title = stringResource(if (video) R.string.profile_media_video_label else R.string.profile_media_photo),
            onDismiss = { selectedDraft = null },
        ) {
            if (!video) {
                PhotoSheetAction(stringResource(R.string.profile_media_crop), {
                    selectedDraft = null
                    cropRequest =
                        PhotoCropRequest(draft.media) { cropped ->
                            drafts = drafts.map { if (it.id == draft.id) it.copy(media = cropped) else it }
                            draft.media.file.delete()
                        }
                }, enabled = enabled)
            }
            PhotoSheetAction(stringResource(R.string.profile_media_replace), {
                selectedDraft = null
                replacingDraft = draft.id
                chooseOne(video)
            }, enabled = enabled)
            HorizontalDivider()
            PhotoSheetAction(stringResource(R.string.profile_media_remove), {
                selectedDraft = null
                drafts = drafts.filterNot { it.id == draft.id }
                draft.media.file.delete()
            }, enabled = enabled, destructive = true)
        }
    }

    staged?.takeIf { cropRequest == null }?.let { (photo, replace) ->
        val dismiss: () -> Unit = {
            photo.file.delete()
            staged = null
        }
        AlertDialog(
            onDismissRequest = { if (!preparing) dismiss() },
            title = { Text(stringResource(R.string.profile_media_preview)) },
            text = {
                val preview by rememberPhotoPreview(photo.file, PHOTO_PREVIEW_MAX_SIDE)
                preview.photo?.let { Image(it.bitmap.asImageBitmap(), stringResource(R.string.profile_media_preview)) }
            },
            confirmButton = {
                FoundationTextButton(stringResource(R.string.profile_media_upload), {
                    preparing = true
                    scope.launch {
                        try {
                            editor.awaitIdle()
                            if (!editor.hasRetry) {
                                staged = null
                                editor.submit(photo, replace)
                            }
                        } finally {
                            preparing = false
                        }
                    }
                }, enabled = !preparing && !editor.hasRetry)
            },
            dismissButton = {
                Row {
                    FoundationTextButton(stringResource(R.string.profile_media_cancel), dismiss, enabled = !preparing)
                    FoundationTextButton(stringResource(R.string.profile_media_crop), {
                        cropRequest =
                            PhotoCropRequest(photo) { cropped ->
                                staged = null
                                photo.file.delete()
                                submitAcceptedCrop(cropped, replace)
                            }
                    }, enabled = !preparing && !editor.hasRetry)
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
    videoPreview?.let { file ->
        DisposableEffect(file) { onDispose { file.delete() } }
        AlertDialog(
            onDismissRequest = { videoPreview = null },
            title = { Text(stringResource(R.string.profile_media_preview)) },
            text = {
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
            },
            confirmButton = { FoundationTextButton(stringResource(R.string.profile_media_close), { videoPreview = null }) },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ProfileMediaActions(
    title: String,
    onDismiss: () -> Unit,
    content: @Composable () -> Unit,
) {
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        sheetMaxWidth = DesignTokens.readableWidth,
        containerColor = MaterialTheme.colorScheme.surface,
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .testTag("profile-media-actions")
                .verticalScroll(rememberScrollState())
                .padding(horizontal = DesignTokens.inset)
                .padding(bottom = DesignTokens.gap),
        ) {
            Text(
                title,
                Modifier.fillMaxWidth().padding(bottom = DesignTokens.gap).semantics { heading() },
                style = MaterialTheme.typography.titleLarge,
            )
            HorizontalDivider()
            content()
        }
    }
}

@Composable
private fun PhotoSheetAction(
    label: String,
    onClick: () -> Unit,
    enabled: Boolean,
    destructive: Boolean = false,
) {
    val colors = MaterialTheme.colorScheme
    TextButton(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth().heightIn(min = DesignTokens.touchTarget),
        enabled = enabled,
        colors = ButtonDefaults.textButtonColors(contentColor = if (destructive) colors.error else colors.onSurface),
    ) {
        Text(label, Modifier.fillMaxWidth(), style = MaterialTheme.typography.bodyLarge)
    }
}

@Composable
private fun ProfilePhotoCarousel(
    assets: List<ProfileAsset>,
    enabled: Boolean,
    editor: ProfileMediaEditor,
    previewSlots: Semaphore,
    thumbnails: MutableMap<String, ImageBitmap>,
    onAdd: (() -> Unit)?,
    onManage: ((ProfileAsset) -> Unit)?,
    drafts: List<ProfileMediaDraft>,
    onDraft: ((ProfileMediaDraft) -> Unit)?,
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
                                    decodePhotoPreview(ImageDecoder.createSource(file), PHOTO_THUMBNAIL_MAX_SIDE)
                                        ?.bitmap
                                        ?.asImageBitmap()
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
                    .aspectRatio(PROFILE_PHOTO_ASPECT_RATIO)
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
    val preview by rememberPhotoPreview(photo.file, PHOTO_THUMBNAIL_MAX_SIDE)
    preview.photo?.let { Image(it.bitmap.asImageBitmap(), description, modifier, contentScale = ContentScale.Crop) }
}
