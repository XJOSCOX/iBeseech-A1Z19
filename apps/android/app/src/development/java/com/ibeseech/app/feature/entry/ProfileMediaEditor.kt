package com.ibeseech.app.feature.entry

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.serialization.Serializable
import java.io.File
import java.io.IOException
import java.util.UUID

@Serializable
internal data class ProfileMediaPolicy(
    val minPhotos: Int,
    val maxPhotos: Int,
    val maxVideos: Int,
    val photoOriginalMax: Int,
    val videoOriginalMax: Int,
    val photoTargetMax: Int,
    val photoMaxSide: Int,
    val photoShortSide: Int,
    val minDurationMs: Int,
    val maxDurationMs: Int,
    val photoTypes: List<String>,
    val videoTypes: List<String>,
)

@Serializable
internal data class ProfileAsset(
    val id: String,
    val kind: String,
    val state: String,
    val position: Int?,
    val mime: String,
    val bytes: Int,
)

@Serializable
internal class MediaUpload(
    val id: String,
    val url: String,
    val headers: Map<String, String>,
) {
    override fun toString() = "MediaUpload(redacted)"
}

@Serializable
internal class MediaPreview(
    val id: String,
    val url: String,
) {
    override fun toString() = "MediaPreview(redacted)"
}

@Serializable
internal data class ProfileMediaSnapshot(
    val items: List<ProfileAsset>,
    val policy: ProfileMediaPolicy,
    val photoCount: Int,
    val mediaComplete: Boolean,
    val discoveryEligible: Boolean,
    val upload: MediaUpload? = null,
    val preview: MediaPreview? = null,
) {
    fun valid() =
        !discoveryEligible && policy.minPhotos in 1..policy.maxPhotos && policy.maxPhotos in 1..10 &&
            policy.maxVideos == 1 && policy.photoOriginalMax in 1..15_000_000 && policy.videoOriginalMax in 1..25_000_000 &&
            photoCount in 0..policy.maxPhotos && mediaComplete == (photoCount >= policy.minPhotos)

    override fun toString() = "ProfileMediaSnapshot(redacted)"
}

@Serializable
internal class MediaMutation(
    val action: String,
    val id: String? = null,
    val kind: String? = null,
    val mime: String? = null,
    val bytes: Int? = null,
    val replaceId: String? = null,
    val order: List<String>? = null,
    val expectedOrder: List<String>? = null,
) {
    override fun toString() = "MediaMutation(redacted)"
}

internal class PreparedMedia(
    val file: File,
    val kind: String,
    val mime: String,
)

internal class ProfileMediaEditor(
    private val api: suspend (MediaMutation?) -> ProfileMediaSnapshot,
    private val upload: suspend (PreparedMedia, MediaUpload, (Float) -> Unit) -> Unit = ::uploadProfileMedia,
) {
    var snapshot by mutableStateOf<ProfileMediaSnapshot?>(null)
        private set
    var failure by mutableStateOf<AuthFailure?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var progress by mutableStateOf<Float?>(null)
        private set

    private var pending: Pair<PreparedMedia, MediaMutation>? = null
    private var awaitingProcessing = false
    val hasRetry get() = pending != null

    suspend fun refresh() =
        run {
            snapshot = api(null)
        }

    suspend fun read() = work { refresh() }

    suspend fun submit(
        media: PreparedMedia,
        replacement: ProfileAsset? = null,
        resume: ProfileAsset? = null,
    ) {
        if (busy || pending != null) {
            media.file.delete()
            return
        }
        val bytes = media.file.length().toInt()
        if (resume != null && (resume.bytes != bytes || resume.mime != media.mime || resume.kind != media.kind)) {
            media.file.delete()
            failure = AuthFailure.Invalid
            return
        }
        val request =
            if (resume == null) {
                MediaMutation("init", UUID.randomUUID().toString(), media.kind, media.mime, bytes, replaceId = replacement?.id)
            } else {
                MediaMutation("grant", resume.id)
            }
        pending = media to request
        awaitingProcessing = false
        retry()
    }

    suspend fun retry() {
        val (media, command) = pending ?: return
        work {
            if (!awaitingProcessing) {
                val response = api(command)
                val grant = response.upload ?: throw AuthException(AuthFailure.Conflict)
                snapshot = response
                progress = 0f
                upload(media, grant) { progress = it }
                progress = null
                awaitingProcessing = true
            }
            complete(checkNotNull(command.id))
            discardRetry()
        }
    }

    fun discardRetry() {
        pending?.first?.file?.delete()
        pending = null
        awaitingProcessing = false
    }

    suspend fun act(command: MediaMutation) =
        work {
            if (command.action == "finalize") {
                complete(checkNotNull(command.id))
            } else {
                snapshot = api(command)
            }
        }

    suspend fun preview(asset: ProfileAsset): MediaPreview? = api(MediaMutation("preview", asset.id)).preview?.takeIf { it.id == asset.id }

    private suspend fun complete(id: String) {
        snapshot = api(MediaMutation("finalize", id))
        repeat(12) {
            if (snapshot?.items?.firstOrNull { it.id == id }?.state != "processing") return
            delay(2500)
            refresh()
        }
    }

    private suspend fun work(action: suspend () -> Unit) {
        if (busy) return
        busy = true
        failure = null
        try {
            action()
        } catch (error: CancellationException) {
            throw error
        } catch (error: AuthException) {
            failure = error.reason
            if (error.reason == AuthFailure.Conflict) runCatching { refresh() }
        } catch (_: IOException) {
            failure = AuthFailure.Network
        } finally {
            busy = false
            progress = null
        }
    }
}
