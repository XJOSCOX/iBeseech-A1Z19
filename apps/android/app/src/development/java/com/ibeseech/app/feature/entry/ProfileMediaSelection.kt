package com.ibeseech.app.feature.entry

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.MediaStore
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import java.io.File

private const val CAPTURE_FLAGS = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION

internal enum class ProfileMediaKind(
    val pickerType: ActivityResultContracts.PickVisualMedia.VisualMediaType,
    private vararg val mimeTypes: String,
) {
    Photo(ActivityResultContracts.PickVisualMedia.ImageOnly, "image/*"),
    Video(ActivityResultContracts.PickVisualMedia.VideoOnly, "video/*"),
    PhotoOrVideo(ActivityResultContracts.PickVisualMedia.ImageAndVideo, "image/*", "video/*"),
    ;

    fun documents(): Array<String> = arrayOf(*mimeTypes)
}

internal data class ProfileMediaSelection(
    val kind: ProfileMediaKind,
    val adding: Boolean,
    val multiple: Boolean = false,
)

internal data class ProfileCameraCapture(
    val file: File,
    val uri: Uri,
) {
    fun revoke(context: Context) {
        context.revokeUriPermission(uri, CAPTURE_FLAGS)
    }

    companion object {
        fun create(context: Context): ProfileCameraCapture {
            val file = File.createTempFile("camera-", ".jpg", profileMediaCache(context))
            try {
                return ProfileCameraCapture(file, FileProvider.getUriForFile(context, context.packageName + ".profile-media", file))
            } catch (error: Exception) {
                file.delete()
                throw error
            }
        }
    }
}

internal class TakeScopedProfilePhoto : ActivityResultContracts.TakePicture() {
    override fun createIntent(
        context: Context,
        input: Uri,
    ): Intent =
        super.createIntent(context, input).apply {
            clipData = ClipData.newRawUri(null, input)
            addFlags(CAPTURE_FLAGS)
        }
}

internal fun systemProfileCameraAvailable(context: Context): Boolean =
    Intent(MediaStore.ACTION_IMAGE_CAPTURE).resolveActivity(context.packageManager) != null
