package com.ibeseech.app

import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.MediaMutation
import com.ibeseech.app.feature.entry.MediaUpload
import com.ibeseech.app.feature.entry.PreparedMedia
import com.ibeseech.app.feature.entry.ProfileAsset
import com.ibeseech.app.feature.entry.ProfileMediaEditor
import com.ibeseech.app.feature.entry.ProfileMediaPolicy
import com.ibeseech.app.feature.entry.ProfileMediaSnapshot
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

internal fun testProfileMediaPolicy() =
    ProfileMediaPolicy(2, 10, 1, 15_000_000, 25_000_000, 500_000, 1920, 1080, 5000, 10000, listOf("image/jpeg"), listOf("video/mp4"))

class ProfileMediaEditorTest {
    @Test
    fun ambiguousUploadRetriesTheSameIntentAndCleansThePreparedFile() =
        runBlocking {
            val file = File.createTempFile("ibeseech-test-photo-", ".jpg")
            try {
                file.writeText("synthetic fixture")
                val commands = mutableListOf<MediaMutation>()
                var uploadCalls = 0
                val policy = testProfileMediaPolicy()
                val editor =
                    ProfileMediaEditor(
                        api = { mutation ->
                            val state = ProfileMediaSnapshot(emptyList(), policy, 0, false, false)
                            if (mutation == null) {
                                state
                            } else {
                                commands.add(mutation)
                                val id = checkNotNull(mutation.id)
                                if (mutation.action == "init") {
                                    state.copy(upload = MediaUpload(id, "fixture", emptyMap()))
                                } else {
                                    state.copy(items = listOf(ProfileAsset(id, "photo", "review", 0, "image/jpeg", 17)), photoCount = 1)
                                }
                            }
                        },
                        upload = { _, _, onProgress ->
                            uploadCalls++
                            onProgress(0.5f)
                            if (uploadCalls == 1) throw AuthException(AuthFailure.Network)
                            onProgress(1f)
                        },
                    )
                editor.read()
                editor.submit(PreparedMedia(file, "photo", "image/jpeg"))
                assertTrue(editor.hasRetry)
                assertEquals(AuthFailure.Network, editor.failure)
                editor.retry()
                assertEquals(listOf("init", "init", "finalize"), commands.map { it.action })
                assertEquals(1, commands.map { it.id }.distinct().size)
                assertFalse(editor.hasRetry)
                assertFalse(file.exists())
                assertEquals(1, editor.snapshot?.photoCount)
                assertEquals(false, editor.snapshot?.mediaComplete)
            } finally {
                file.delete()
            }
        }
}
