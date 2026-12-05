package com.ibeseech.app

import com.ibeseech.app.feature.entry.ActiveSession
import com.ibeseech.app.feature.entry.Availability
import com.ibeseech.app.feature.entry.EmailContinuation
import com.ibeseech.app.feature.entry.EntryAuthApi
import com.ibeseech.app.feature.entry.EntrySessions
import com.ibeseech.app.feature.entry.SessionCredentials
import com.ibeseech.app.feature.entry.SessionStorage
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

class R21EntryCancellationProbe {
    @Test
    fun canceledDiscoveryMediaStillHoldsCustodyAheadOfSignOut() =
        runBlocking {
            val credentials = SessionCredentials(
                "audit-access", "audit-refresh", UUID.randomUUID().toString(),
                Instant.now().plusSeconds(60).toString(), Instant.now().plusSeconds(120).toString(),
            )
            val mediaStarted = CompletableDeferred<Unit>()
            val release = CountDownLatch(1)
            val cleared = AtomicBoolean(false)
            val storage =
                object : SessionStorage {
                    override fun read(): SessionCredentials? = credentials.takeUnless { cleared.get() }

                    override fun replace(credentials: SessionCredentials) = error("Unexpected rotation")

                    override fun clear() { cleared.set(true) }
                }
            val client =
                object : EntryAuthApi {
                    override fun availability() = error("Unexpected availability") as Availability

                    override fun email(address: String) = error("Unexpected entry") as EmailContinuation

                    override fun signIn(address: String, password: String) = error("Unexpected sign-in") as SessionCredentials

                    override fun restore(access: String) = error("Unexpected restore") as ActiveSession

                    override fun checkRefreshReadiness() = error("Unexpected health lookup")

                    override fun refresh(refresh: String) = error("Unexpected refresh") as SessionCredentials

                    override fun signOut(access: String, all: Boolean) = Unit

                    override fun discoveryPhoto(access: String, memberId: String, mediaId: String, selectedSlot: Int?): ByteArray? {
                        mediaStarted.complete(Unit)
                        check(release.await(10, TimeUnit.SECONDS))
                        return null
                    }
                }
            val sessions = EntrySessions(client, storage)
            val media = async { sessions.discoveryPhoto(credentials.sessionId, "synthetic-member", "synthetic-photo", null) }
            try {
                withTimeout(5_000) { mediaStarted.await() }
                media.cancel()
                val signOut = async(start = CoroutineStart.UNDISPATCHED) { sessions.signOut(false) }
                assertFalse("Canceled media still owns the custody lock", signOut.isCompleted)
                assertFalse("Sign-out has not cleared local credentials", cleared.get())
                release.countDown()
                assertTrue(withTimeout(5_000) { signOut.await() })
                assertTrue(cleared.get())
            } finally {
                release.countDown()
            }
            Unit
        }
}
