package com.ibeseech.app.feature.entry

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.media.MediaMetadataRetriever
import android.net.Uri
import androidx.compose.ui.unit.IntRect
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.Response
import okio.BufferedSink
import okio.source
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.math.max
import kotlin.math.min

internal val profileMediaClient =
    OkHttpClient
        .Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        .callTimeout(45, TimeUnit.SECONDS)
        .build()

internal fun trustedStorageUrl(raw: String) =
    raw.toHttpUrlOrNull()?.takeIf {
        it.scheme == "https" && it.username.isEmpty() && it.password.isEmpty() && it.fragment == null &&
            (it.host == "127.0.0.1" || it.host.matches(Regex("[a-z0-9]+\\.storage\\.supabase\\.co")))
    } ?: throw AuthException(AuthFailure.Invalid)

private suspend fun Call.await(): Response =
    suspendCancellableCoroutine { continuation ->
        continuation.invokeOnCancellation { cancel() }
        enqueue(
            object : Callback {
                override fun onFailure(
                    call: Call,
                    e: IOException,
                ) {
                    if (continuation.isActive) continuation.resumeWithException(AuthException(AuthFailure.Network))
                }

                override fun onResponse(
                    call: Call,
                    response: Response,
                ) {
                    if (continuation.isActive) {
                        continuation.resume(response) { _, lost, _ -> lost.close() }
                    } else {
                        response.close()
                    }
                }
            },
        )
    }

internal suspend fun uploadProfileMedia(
    media: PreparedMedia,
    grant: MediaUpload,
    progress: (Float) -> Unit,
) {
    val bytes = media.file.length()
    if (grant.headers["Content-Length"] != bytes.toString() || grant.headers["Content-Type"] != media.mime ||
        grant.headers["Cache-Control"] != "private, no-store"
    ) {
        throw AuthException(AuthFailure.Invalid)
    }
    val body =
        object : RequestBody() {
            override fun contentType() = media.mime.toMediaType()

            override fun contentLength() = bytes

            override fun writeTo(sink: BufferedSink) {
                media.file.source().use { source ->
                    var sent = 0L
                    while (sent < bytes) {
                        val size = source.read(sink.buffer, min(65_536L, bytes - sent))
                        if (size <= 0) throw IOException()
                        sink.emitCompleteSegments()
                        sent += size
                        progress((sent.toDouble() / bytes).toFloat())
                    }
                }
            }
        }
    val request =
        Request
            .Builder()
            .url(trustedStorageUrl(grant.url))
            .header("Cache-Control", "private, no-store")
            .put(body)
            .build()
    profileMediaClient.newCall(request).await().use {
        if (!it.isSuccessful) throw AuthException(if (it.code in 400..499) AuthFailure.Conflict else AuthFailure.Network)
    }
}

internal suspend fun downloadProfilePreview(
    context: Context,
    preview: MediaPreview,
    video: Boolean,
): File =
    withContext(Dispatchers.IO) {
        val request = Request.Builder().url(trustedStorageUrl(preview.url)).build()
        profileMediaClient.newCall(request).await().use { response ->
            if (!response.isSuccessful) throw AuthException(AuthFailure.Unavailable)
            val file = File.createTempFile("preview-", if (video) ".mp4" else ".jpg", profileMediaCache(context))
            try {
                val body = response.body ?: throw IOException()
                body.byteStream().use { input ->
                    file.outputStream().use { output ->
                        copyAtMost(input, output, if (video) 3_000_000 else 500_000)
                    }
                }
                file
            } catch (error: Exception) {
                file.delete()
                throw error
            }
        }
    }

internal fun profileMediaCache(context: Context): File =
    File(context.cacheDir, "profile-media").also { if (!it.isDirectory && !it.mkdirs()) throw IOException() }

internal suspend fun cropProfilePhoto(
    source: PreparedMedia,
    bounds: IntRect,
    maximum: Int,
): PreparedMedia {
    var result: File? = null
    try {
        return withContext(Dispatchers.IO) {
            if (source.kind != "photo") throw AuthException(AuthFailure.Invalid)
            val bitmap = BitmapFactory.decodeFile(source.file.absolutePath) ?: throw IOException()
            try {
                if (
                    bounds.left < 0 || bounds.top < 0 || bounds.right > bitmap.width || bounds.bottom > bitmap.height ||
                    bounds.width < 1 || bounds.height < 1
                ) {
                    throw AuthException(AuthFailure.Invalid)
                }
                val crop = Bitmap.createBitmap(bitmap, bounds.left, bounds.top, bounds.width, bounds.height)
                try {
                    val file = File.createTempFile("upload-crop-", ".jpg", checkNotNull(source.file.parentFile))
                    result = file
                    for (quality in listOf(88, 73, 55, 35, 18)) {
                        if (!file.outputStream().use { crop.compress(Bitmap.CompressFormat.JPEG, quality, it) }) throw IOException()
                        if (file.length() <= maximum) return@withContext PreparedMedia(file, "photo", "image/jpeg")
                    }
                    throw AuthException(AuthFailure.Invalid)
                } finally {
                    if (crop !== bitmap) crop.recycle()
                }
            } finally {
                bitmap.recycle()
            }
        }
    } catch (error: Exception) {
        result?.delete()
        throw error
    }
}

internal suspend fun prepareProfileMedia(
    context: Context,
    uri: Uri,
    video: Boolean,
    policy: ProfileMediaPolicy,
): PreparedMedia {
    var prepared: File? = null
    try {
        return withContext(Dispatchers.IO) {
            if (uri.scheme != "content") throw AuthException(AuthFailure.Invalid)
            val file = File.createTempFile("upload-", if (video) ".video" else ".jpg", profileMediaCache(context))
            prepared = file
            if (video) {
                val mime =
                    context.contentResolver.getType(uri)?.takeIf { it in policy.videoTypes } ?: throw AuthException(AuthFailure.Invalid)
                context.contentResolver.openInputStream(uri)?.use { input ->
                    file.outputStream().use { output -> copyAtMost(input, output, policy.videoOriginalMax) }
                } ?: throw IOException()
                val retrieve = MediaMetadataRetriever()
                try {
                    retrieve.setDataSource(file.absolutePath)
                    val time = retrieve.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()
                    if (time == null || time !in policy.minDurationMs.toLong()..policy.maxDurationMs.toLong()) {
                        throw AuthException(AuthFailure.Invalid)
                    }
                } finally {
                    retrieve.release()
                }
                PreparedMedia(file, "video", mime)
            } else {
                val source = File.createTempFile("photo-source-", ".image", profileMediaCache(context))
                try {
                    context.contentResolver.openInputStream(uri)?.use { input ->
                        source.outputStream().use { output -> copyAtMost(input, output, policy.photoOriginalMax) }
                    } ?: throw IOException()
                    val bitmap =
                        ImageDecoder.decodeBitmap(ImageDecoder.createSource(source)) { decoder, info, _ ->
                            val longest = max(info.size.width, info.size.height)
                            val shortest = min(info.size.width, info.size.height)
                            if (longest < 1 || shortest < 1) throw AuthException(AuthFailure.Invalid)
                            val ratio = minOf(1.0, policy.photoMaxSide.toDouble() / longest, policy.photoShortSide.toDouble() / shortest)
                            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                            decoder.setTargetSize(max(1, (info.size.width * ratio).toInt()), max(1, (info.size.height * ratio).toInt()))
                        }
                    try {
                        for (quality in listOf(88, 73, 55, 35, 18)) {
                            if (!file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, quality, it) }) throw IOException()
                            if (file.length() <= policy.photoTargetMax) break
                        }
                        if (file.length() > policy.photoTargetMax) throw AuthException(AuthFailure.Invalid)
                    } finally {
                        bitmap.recycle()
                    }
                } finally {
                    source.delete()
                }
                PreparedMedia(file, "photo", "image/jpeg")
            }
        }
    } catch (error: Exception) {
        prepared?.delete()
        throw error
    }
}

private suspend fun copyAtMost(
    input: java.io.InputStream,
    output: java.io.OutputStream,
    maximum: Int,
) {
    val buffer = ByteArray(64 * 1024)
    var total = 0
    while (true) {
        currentCoroutineContext().ensureActive()
        val count = input.read(buffer)
        if (count == -1) break
        total += count
        if (total > maximum) throw AuthException(AuthFailure.Invalid)
        output.write(buffer, 0, count)
    }
    if (total == 0) throw AuthException(AuthFailure.Invalid)
}
