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
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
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
    fun tighterPolicyRetainsExistingPhotosAndRecognizesRequiredVideo() {
        val photos =
            List(3) { index ->
                ProfileAsset("photo-$index", "photo", "review", index, "image/jpeg", 1_000)
            }
        val video = ProfileAsset("video", "video", "review", 0, "video/mp4", 1_000)
        val policy = testProfileMediaPolicy().copy(maxPhotos = 2, maxItems = 3, minVideos = 1)
        val review = ProfileMediaSnapshot(photos, policy, 3, false, false)
        assertTrue(review.valid())
        assertEquals(0, review.availableSlots)
        assertTrue(review.copy(items = photos + video, mediaComplete = true).valid())
        assertFalse(review.copy(mediaComplete = true).valid())
    }

    @Test
    fun aBusyProcessorRetriesOnlyTheSecondFinalizationAndHonorsItsRetryDelay() =
        runBlocking {
            val firstFile = File.createTempFile("ibeseech-batch-first-", ".jpg")
            val secondFile = File.createTempFile("ibeseech-batch-second-", ".jpg")
            try {
                val uploaded = mutableListOf<String>()
                val finalizations = mutableListOf<String>()
                val waits = mutableListOf<Long>()
                var firstId: String? = null
                var workerBusy = false
                val editor =
                    ProfileMediaEditor(
                        api = { mutation ->
                            val command = checkNotNull(mutation)
                            val id = checkNotNull(command.id)
                            when (command.action) {
                                "init" -> {
                                    mediaSnapshot("pending", id).copy(upload = MediaUpload(id, "fixture", emptyMap()))
                                }

                                "finalize" -> {
                                    finalizations.add(id)
                                    if (firstId == null) {
                                        firstId = id
                                        workerBusy = true
                                        mediaSnapshot("processing", id)
                                    } else if (workerBusy) {
                                        throw AuthException(AuthFailure.RateLimited, retryAfterSeconds = 5)
                                    } else {
                                        val ready = mediaSnapshot("review", id)
                                        ready.copy(
                                            items = mediaSnapshot("review", checkNotNull(firstId)).items + ready.items,
                                            photoCount = 2,
                                            mediaComplete = true,
                                        )
                                    }
                                }

                                else -> {
                                    error("Unexpected media command")
                                }
                            }
                        },
                        upload = { _, grant, _ -> uploaded.add(grant.id) },
                        waitForFinalizeRetry = { wait ->
                            waits.add(wait)
                            workerBusy = false
                        },
                    )
                editor.submit(PreparedMedia(firstFile, "photo", "image/jpeg"))
                editor.submit(PreparedMedia(secondFile, "photo", "image/jpeg"))

                assertEquals(2, uploaded.distinct().size)
                assertEquals(uploaded + uploaded.last(), finalizations)
                assertEquals(listOf(5_000L), waits)
                assertEquals(2, editor.snapshot?.photoCount)
                assertEquals(true, editor.snapshot?.mediaComplete)
                assertEquals(null, editor.failure)
                assertFalse(editor.hasRetry)
                assertFalse(firstFile.exists())
                assertFalse(secondFile.exists())
            } finally {
                firstFile.delete()
                secondFile.delete()
            }
        }

    @Test
    fun nextForegroundCheckReconcilesCompletionRejectionAndRetryAfterPollingEnds() =
        runBlocking {
            for (result in listOf("review", "rejected", "pending")) {
                var serverState = "processing"
                var reads = 0
                val editor =
                    ProfileMediaEditor(
                        api = { mutation ->
                            if (mutation == null) reads++ else assertEquals("finalize", mutation.action)
                            mediaSnapshot(serverState)
                        },
                        waitForProcessing = {},
                    )
                editor.act(MediaMutation("finalize", "fixture"))
                editor.reconcile()
                assertEquals(13, reads)
                val processing = editor.snapshot?.items?.single()
                assertEquals("processing", processing?.state)

                serverState = result
                editor.reconcile()
                assertEquals(14, reads)
                val reconciled = editor.snapshot?.items?.single()
                assertEquals(result, reconciled?.state)
                assertEquals(if (result == "review") 1 else 0, editor.snapshot?.photoCount)
            }
        }

    @Test
    fun reconnectAfterLostFinalizeResponseReconcilesWithoutRepeatingTheMutation() =
        runBlocking {
            val file = File.createTempFile("ibeseech-test-photo-", ".jpg")
            try {
                val finalizeInFlight = CompletableDeferred<Unit>()
                val connectionLost = CompletableDeferred<Unit>()
                var mutations = 0
                var reads = 0
                var intentId = ""
                val editor =
                    ProfileMediaEditor(
                        api = { mutation ->
                            when (mutation?.action) {
                                "init" -> {
                                    mutations++
                                    intentId = checkNotNull(mutation.id)
                                    mediaSnapshot("pending", intentId).copy(upload = MediaUpload(intentId, "fixture", emptyMap()))
                                }

                                "finalize" -> {
                                    mutations++
                                    finalizeInFlight.complete(Unit)
                                    connectionLost.await()
                                    throw AuthException(AuthFailure.Network)
                                }

                                else -> {
                                    reads++
                                    mediaSnapshot("review", intentId)
                                }
                            }
                        },
                        upload = { _, _, _ -> },
                    )
                val submitting = async { editor.submit(PreparedMedia(file, "photo", "image/jpeg")) }
                finalizeInFlight.await()
                val reconnect = async { editor.reconcile() }
                connectionLost.complete(Unit)
                submitting.await()
                reconnect.await()

                assertEquals(2, mutations)
                assertEquals(1, reads)
                assertEquals(null, editor.failure)
                assertFalse(editor.hasRetry)
                assertFalse(file.exists())
            } finally {
                file.delete()
            }
        }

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

    private fun mediaSnapshot(
        state: String,
        id: String = "fixture",
    ) = ProfileMediaSnapshot(
        listOf(ProfileAsset(id, "photo", state, null, "image/jpeg", 17)),
        testProfileMediaPolicy(),
        if (state == "review") 1 else 0,
        false,
        false,
    )
}
