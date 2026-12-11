package com.ibeseech.app

import com.ibeseech.app.feature.entry.AccountRouting
import com.ibeseech.app.feature.entry.ActiveSession
import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.Availability
import com.ibeseech.app.feature.entry.DiscoveryPhotoDownload
import com.ibeseech.app.feature.entry.EmailContinuation
import com.ibeseech.app.feature.entry.EntryAuthApi
import com.ibeseech.app.feature.entry.EntrySessions
import com.ibeseech.app.feature.entry.FullStartup
import com.ibeseech.app.feature.entry.LocationPermission
import com.ibeseech.app.feature.entry.LocationResult
import com.ibeseech.app.feature.entry.MediaMutation
import com.ibeseech.app.feature.entry.OnboardingDraft
import com.ibeseech.app.feature.entry.OnboardingField
import com.ibeseech.app.feature.entry.OnboardingMutation
import com.ibeseech.app.feature.entry.OnboardingProgress
import com.ibeseech.app.feature.entry.PasswordRequirement
import com.ibeseech.app.feature.entry.ProfileMediaSnapshot
import com.ibeseech.app.feature.entry.SessionCredentials
import com.ibeseech.app.feature.entry.SessionStorage
import com.ibeseech.app.feature.entry.StartupContext
import com.ibeseech.app.feature.entry.StartupIntent
import com.ibeseech.app.feature.entry.StartupProgress
import com.ibeseech.app.feature.entry.unmetPasswordRequirements
import com.ibeseech.app.feature.entry.validEntryEmail
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger

class EntryAuthTest {
    @Test
    fun validatesEscapedAndMalformedEmails() {
        assertTrue(validEntryEmail("  valid@example.test  "))
        assertFalse(validEntryEmail("split address@example.test"))
        assertFalse(validEntryEmail("person@example"))
        assertFalse(validEntryEmail("${"a".repeat(250)}@example.test"))
    }

    @Test
    fun validatesUnicodeCodePointsAndByteLimits() {
        val valid = "\u00C9\u00E9\u2167!\uD83D\uDE00abc"
        assertEquals(emptySet<PasswordRequirement>(), unmetPasswordRequirements(valid, valid))
        val short = "\u00C9\u00E9\u2167!\uD83D\uDE00ab"
        assertEquals(setOf(PasswordRequirement.Length), unmetPasswordRequirements(short, short))
        val limit = "Aa1!" + "\uD83D\uDE00".repeat(17)
        assertTrue(unmetPasswordRequirements(limit, limit).isEmpty())
        assertEquals(setOf(PasswordRequirement.Bytes, PasswordRequirement.Match), unmetPasswordRequirements(limit + " ", limit))
        assertTrue(PasswordRequirement.Symbol in unmetPasswordRequirements("Valid123", "Valid123"))
    }

    @Test
    fun signInPassesExistingPasswordUnchangedAndPersistsOnlyAfterVerification() =
        runBlocking {
            val storage = MemoryStorage()
            val api = AuthFixture()
            val original = " x "
            val result = EntrySessions(api, storage).signIn("member@example.test", original)
            assertEquals(original, api.passwordReceived)
            assertEquals(api.current.sessionId, result.sessionId)
            assertEquals(api.current, storage.record)
            assertEquals("SessionCredentials(redacted)", storage.record.toString())
        }

    @Test
    fun concurrentRestorationSerializesAndRotatesOnce() =
        runBlocking {
            val api = AuthFixture()
            val old = api.current.copy(accessExpiresAt = Instant.now().minusSeconds(2).toString())
            val storage = MemoryStorage(old)
            val sessions = EntrySessions(api, storage)
            val first = async { sessions.restore() }
            val second = async { sessions.restore() }
            assertEquals(first.await(), second.await())
            assertEquals(1, api.refreshes)
            assertEquals(api.current, storage.record)
            assertTrue(old.refreshToken != storage.record?.refreshToken)
        }

    @Test
    fun revokedAndExpiredSessionsDoNotRestore() =
        runBlocking {
            val api = AuthFixture()
            val storage = MemoryStorage(api.current)
            val sessions = EntrySessions(api, storage)
            api.denied = true
            assertEquals(AuthFailure.SessionEnded, (runCatching { sessions.restore() }.exceptionOrNull() as AuthException).reason)
            assertNull(storage.record)
            storage.record =
                api.current.copy(
                    accessExpiresAt = Instant.now().minusSeconds(2).toString(),
                    sessionExpiresAt = Instant.now().minusSeconds(1).toString(),
                )
            assertEquals(AuthFailure.SessionEnded, (runCatching { sessions.restore() }.exceptionOrNull() as AuthException).reason)
            assertEquals(0, api.refreshes)
        }

    @Test
    fun uncertainRefreshDoesNotRetryAnAmbiguouslySpentCredential() =
        runBlocking {
            val api = AuthFixture().apply { interrupted = true }
            val storage = MemoryStorage(api.current.copy(accessExpiresAt = Instant.now().minusSeconds(2).toString()))
            val sessions = EntrySessions(api, storage)
            val error = runCatching { sessions.restore() }.exceptionOrNull() as AuthException
            assertEquals(AuthFailure.SessionEnded, error.reason)
            assertNull(storage.record)
            assertNull(sessions.restore())
            assertEquals(1, api.refreshes)
        }

    @Test
    fun currentAndAccountWideSignOutClearLocalCredentialsBeforeConfirmation() =
        runBlocking {
            val api = AuthFixture()
            val storage = MemoryStorage(api.current)
            val sessions = EntrySessions(api, storage)
            assertTrue(sessions.signOut(false))
            assertNull(storage.record)
            storage.record = api.current
            api.interrupted = true
            assertFalse(sessions.signOut(true))
            assertNull(storage.record)
            assertEquals(listOf(false, true), api.signOuts)
            assertNull(sessions.restore())
        }

    private class MemoryStorage(
        @Volatile var record: SessionCredentials? = null,
    ) : SessionStorage {
        override fun read() = record

        override fun replace(credentials: SessionCredentials) {
            record = credentials
        }

        override fun clear() {
            record = null
        }
    }

    @Test
    fun delayedOnboardingReadAndWriteCannotUseReplacementSession() =
        runBlocking {
            val api = AuthFixture()
            val first = api.current
            val storage = MemoryStorage(first)
            val sessions = EntrySessions(api, storage)
            val delayed = CompletableDeferred<Unit>()
            val change =
                OnboardingMutation(UUID.randomUUID().toString(), version = 1, revision = 0, field = "firstName", value = "Synthetic")
            val oldEditor =
                async {
                    delayed.await()
                    listOf(null, change).map { mutation ->
                        (runCatching { sessions.onboarding(first.sessionId, mutation) }.exceptionOrNull() as AuthException).reason
                    }
                }
            api.current =
                first.copy(
                    sessionId = UUID.randomUUID().toString(),
                    accessToken = "replacement-access",
                    refreshToken = "replacement-refresh",
                )
            sessions.signIn("other@example.test", "Synthetic")
            delayed.complete(Unit)

            assertEquals(listOf(AuthFailure.SessionEnded, AuthFailure.SessionEnded), oldEditor.await())
            assertTrue(api.onboardingCalls.isEmpty())
            assertEquals(0, api.refreshes)
            assertEquals(api.current, storage.record)
            sessions.onboarding(api.current.sessionId, change)
            assertEquals(listOf(api.current.accessToken to change), api.onboardingCalls)
        }

    @Test
    fun mediaStatusReconciliationCannotUseReplacementSession() =
        runBlocking {
            val api = AuthFixture()
            val first = api.current
            val sessions = EntrySessions(api, MemoryStorage(first))
            api.current = first.copy(sessionId = UUID.randomUUID().toString(), accessToken = "replacement-access")
            sessions.signIn("other@example.test", "Synthetic")

            val error = runCatching { sessions.profileMedia(first.sessionId, null) }.exceptionOrNull() as AuthException
            assertEquals(AuthFailure.SessionEnded, error.reason)
            assertTrue(api.mediaCalls.isEmpty())
            sessions.profileMedia(api.current.sessionId, null)
            assertEquals(listOf(api.current.accessToken), api.mediaCalls)
        }

    @Test
    fun onboardingUsesRotatedAccessForTheSameSession() =
        runBlocking {
            val api = AuthFixture()
            val initial = api.current
            val storage = MemoryStorage(initial.copy(accessExpiresAt = Instant.now().minusSeconds(2).toString()))
            val sessions = EntrySessions(api, storage)
            sessions.onboarding(initial.sessionId)
            assertEquals(1, api.refreshes)
            assertEquals(listOf(api.current.accessToken to null), api.onboardingCalls)
            assertEquals(initial.sessionId, storage.record?.sessionId)
        }

    @Test
    fun backendOutagePreservesExpiredAccessUntilSafeRotation() =
        runBlocking {
            val api = AuthFixture().apply { outage = AuthFailure.Unavailable }
            val expiredAccess = api.current.copy(accessExpiresAt = Instant.now().minusSeconds(2).toString())
            val storage = MemoryStorage(expiredAccess)
            val sessions = EntrySessions(api, storage)
            assertEquals(AuthFailure.Unavailable, (runCatching { sessions.restore() }.exceptionOrNull() as AuthException).reason)
            assertEquals(expiredAccess, storage.record)
            assertEquals(0, api.refreshes)

            api.outage = null
            api.beforeSendFailure = true
            assertEquals(AuthFailure.Network, (runCatching { sessions.restore() }.exceptionOrNull() as AuthException).reason)
            assertEquals(expiredAccess, storage.record)
            api.beforeSendFailure = false
            assertEquals(AccountRouting.Member, sessions.restore()?.routing)
            assertEquals(api.current, storage.record)
        }

    @Test
    fun unexpiredRestorePreservesCustodyAndRereadsServerAuthorization() =
        runBlocking {
            val api = AuthFixture().apply { restoreFailure = AuthFailure.Network }
            val storage = MemoryStorage(api.current)
            val sessions = EntrySessions(api, storage)
            for (failure in listOf(AuthFailure.Network, AuthFailure.Timeout, AuthFailure.Invalid, AuthFailure.Unavailable)) {
                api.restoreFailure = failure
                val expected = if (failure == AuthFailure.Invalid) AuthFailure.Unavailable else failure
                assertEquals(expected, (runCatching { sessions.restore() }.exceptionOrNull() as AuthException).reason)
                assertEquals(api.current, storage.record)
            }
            api.restoreFailure = null
            for (routing in AccountRouting.entries) {
                api.routing = routing
                assertEquals(routing, sessions.restore()?.routing)
            }
            assertEquals(0, api.refreshes)
        }

    @Test
    fun lateProtectedBodyCannotPaintAfterAnotherAccountTakesCustody() =
        runBlocking<Unit> {
            val auth = AuthFixture()
            val old = auth.current
            val storage = MemoryStorage(old)
            val entered = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Unit>()
            val api =
                object : EntryAuthApi by auth {
                    override suspend fun discoveryPhoto(
                        access: String,
                        memberId: String,
                        mediaId: String,
                        selectedSlot: Int?,
                    ): DiscoveryPhotoDownload =
                        withContext(NonCancellable) {
                            entered.complete(Unit)
                            release.await()
                            DiscoveryPhotoDownload(byteArrayOf(1, 2, 3), 60)
                        }
                }
            val sessions = EntrySessions(api, storage)
            var published = false
            val read =
                async {
                    sessions.discoveryPhoto(old.sessionId, "member", "media", null)
                    published = true
                }
            try {
                withTimeout(2_000) { entered.await() }
                auth.current = old.copy(sessionId = UUID.randomUUID().toString(), accessToken = "new-access", refreshToken = "new-refresh")
                withTimeout(2_000) { EntrySessions(api, storage).signIn("other@example.test", "Synthetic") }
                assertEquals(auth.current, storage.record)
            } finally {
                release.complete(Unit)
            }
            withTimeout(2_000) { read.join() }
            assertTrue(read.isCancelled)
            assertFalse(published)
            assertEquals(AuthFailure.SessionEnded, expectAuthFailure { sessions.discoveryPhoto(old.sessionId, "m", "p", null) }.reason)
        }

    @Test
    fun unexpiredStartupReadsStoredCredentialsOnceBeforeDispatchAndRechecksAfterResponse() =
        runBlocking {
            val auth = AuthFixture()
            val storage = MemoryStorage(auth.current)
            val reads = AtomicInteger()
            val observed =
                object : SessionStorage by storage {
                    override fun read(): SessionCredentials? {
                        reads.incrementAndGet()
                        return storage.read()
                    }
                }
            val api =
                object : EntryAuthApi by auth {
                    override suspend fun startupContext(
                        access: String,
                        permission: LocationPermission,
                    ): StartupContext {
                        assertEquals(1, reads.get())
                        return StartupContext(1, auth.restore(access))
                    }
                }
            val context = EntrySessions(api, observed).restoreStartup(LocationPermission.Approximate)
            assertEquals(auth.current.sessionId, context?.session?.sessionId)
            assertEquals(2, reads.get())
        }

    @Test
    fun fullStartupRecoversSameIntentAndAbandonsItWhenPermissionChanges() =
        runBlocking {
            val auth = AuthFixture()
            val storage = MemoryStorage(auth.current)
            var progress: StartupProgress? = null
            val durable =
                object : SessionStorage by storage {
                    override val supportsStartupProgress = true

                    override fun <T> updateStartup(
                        expected: SessionCredentials,
                        transition: (StartupProgress?) -> Pair<StartupProgress?, T>,
                    ): T {
                        assertEquals(expected, storage.read())
                        val (replacement, result) = transition(progress)
                        progress = replacement
                        return result
                    }
                }
            val requests = mutableListOf<Pair<StartupIntent, Boolean>>()
            var legacy = 0
            val api =
                object : EntryAuthApi by auth {
                    override suspend fun fullStartup(
                        access: String,
                        intent: StartupIntent,
                        recovering: Boolean,
                    ): FullStartup? {
                        requests += intent to recovering
                        return when (requests.size) {
                            1 -> throw AuthException(AuthFailure.Network)
                            2 -> null
                            3 -> FullStartup(2, StartupContext(1, auth.restore(access)), "history_unavailable", intent.ordinal)
                            else -> FullStartup(2, StartupContext(1, auth.restore(access)), "empty", intent.ordinal)
                        }
                    }

                    override suspend fun startupContext(
                        access: String,
                        permission: LocationPermission,
                    ): StartupContext? {
                        legacy++
                        return null
                    }
                }

            assertEquals(
                AuthFailure.Network,
                expectAuthFailure {
                    EntrySessions(api, durable).restoreStartup(LocationPermission.Approximate)
                }.reason,
            )
            assertEquals(
                AuthFailure.Unavailable,
                expectAuthFailure {
                    EntrySessions(api, durable).restoreStartup(LocationPermission.Approximate)
                }.reason,
            )
            assertEquals(0, legacy)
            val abandoned = EntrySessions(api, durable).restoreStartup(LocationPermission.None)
            assertEquals("history_unavailable", abandoned?.full?.outcome)
            assertEquals(requests[0].first, requests[1].first)
            assertEquals(requests[0].first.copy(action = "abandon"), requests[2].first)
            assertEquals(listOf(false, true, true), requests.map { it.second })
            assertEquals(StartupProgress(1), progress)
            EntrySessions(api, durable).restoreStartup(LocationPermission.Precise)
            assertEquals(2, requests.last().first.ordinal)
            assertEquals("precise", requests.last().first.permission)
            assertEquals(StartupProgress(2), progress)
        }

    @Test
    fun delayedStartupContextCannotPublishAfterAccountSwitch() =
        runBlocking<Unit> {
            val auth = AuthFixture()
            val old = auth.current
            val storage = MemoryStorage(old)
            val entered = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Unit>()
            val api =
                object : EntryAuthApi by auth {
                    override suspend fun startupContext(
                        access: String,
                        permission: LocationPermission,
                    ): StartupContext {
                        val oldSession = auth.restore(access)
                        return withContext(NonCancellable) {
                            entered.complete(Unit)
                            release.await()
                            StartupContext(1, oldSession, LocationResult("ok"))
                        }
                    }
                }
            val sessions = EntrySessions(api, storage)
            var published = false
            val read =
                async {
                    sessions.restoreStartup(LocationPermission.Approximate)
                    published = true
                }
            try {
                withTimeout(2_000) { entered.await() }
                auth.current = old.copy(sessionId = UUID.randomUUID().toString(), accessToken = "new-access", refreshToken = "new-refresh")
                withTimeout(2_000) { EntrySessions(api, storage).signIn("other@example.test", "Synthetic") }
            } finally {
                release.complete(Unit)
            }
            withTimeout(2_000) { read.join() }
            assertTrue(read.isCancelled)
            assertFalse(published)
            assertEquals(auth.current, storage.record)
        }

    @Test
    fun signOutClearsDuringRotationAndRevokesWithItsResultWithoutRestoringCustody() =
        runBlocking<Unit> {
            val auth = AuthFixture()
            val old = auth.current.copy(accessExpiresAt = Instant.now().minusSeconds(2).toString())
            val storage = MemoryStorage(old)
            val entered = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Unit>()
            val revoked = CompletableDeferred<String>()
            val api =
                object : EntryAuthApi by auth {
                    override suspend fun refresh(refresh: String): SessionCredentials {
                        entered.complete(Unit)
                        release.await()
                        return auth.refresh(refresh)
                    }

                    override suspend fun signOut(
                        access: String,
                        all: Boolean,
                    ) {
                        revoked.complete(access)
                    }
                }
            val sessions = EntrySessions(api, storage)
            val read = async { sessions.restore() }
            val signOut =
                try {
                    withTimeout(2_000) { entered.await() }
                    async { EntrySessions(api, storage).signOut(true) }.also {
                        withTimeout(2_000) {
                            while (storage.record != null) kotlinx.coroutines.yield()
                        }
                        assertFalse(it.isCompleted)
                        assertFalse(withTimeout(2_000) { sessions.signOut(true) })
                    }
                } finally {
                    release.complete(Unit)
                }
            assertTrue(withTimeout(2_000) { signOut.await() })
            withTimeout(2_000) { read.join() }
            assertTrue(read.isCancelled)
            assertEquals("rotated-access", withTimeout(2_000) { revoked.await() })
            assertEquals(1, auth.refreshes)
            assertNull(storage.record)
        }

    @Test
    fun protectedDenialClearsCurrentCustodyAndDiscardsConcurrentResults() =
        runBlocking<Unit> {
            val fixture = AuthFixture()
            val storage = MemoryStorage(fixture.current)
            val entered = CompletableDeferred<Unit>()
            val api =
                object : EntryAuthApi by fixture {
                    override suspend fun discoveryPhoto(
                        access: String,
                        memberId: String,
                        mediaId: String,
                        selectedSlot: Int?,
                    ): DiscoveryPhotoDownload {
                        entered.complete(Unit)
                        kotlinx.coroutines.awaitCancellation()
                    }

                    override suspend fun onboarding(access: String): OnboardingDraft = throw AuthException(AuthFailure.Denied)
                }
            val sessions = EntrySessions(api, storage)
            val id = fixture.current.sessionId
            val outstanding = async { sessions.discoveryPhoto(id, "member", "media", null) }
            withTimeout(2_000) { entered.await() }
            assertEquals(AuthFailure.SessionEnded, expectAuthFailure { sessions.onboarding(id) }.reason)
            withTimeout(2_000) { outstanding.join() }
            assertTrue(outstanding.isCancelled)
            assertNull(storage.record)
        }

    @Test
    fun repeatedSignOutAndAccountReplacementDrainEveryProtectedOperation() =
        runBlocking<Unit> {
            val fixture = AuthFixture()
            val storage = MemoryStorage(fixture.current)
            val active =
                java.util.concurrent.atomic
                    .AtomicInteger()
            val started = kotlinx.coroutines.channels.Channel<Unit>(kotlinx.coroutines.channels.Channel.UNLIMITED)
            val api =
                object : EntryAuthApi by fixture {
                    override suspend fun discoveryPhoto(
                        access: String,
                        memberId: String,
                        mediaId: String,
                        selectedSlot: Int?,
                    ): DiscoveryPhotoDownload {
                        active.incrementAndGet()
                        try {
                            started.send(Unit)
                            kotlinx.coroutines.awaitCancellation()
                        } finally {
                            active.decrementAndGet()
                        }
                    }
                }
            val sessions = EntrySessions(api, storage)
            repeat(12) { cycle ->
                val id = checkNotNull(storage.record).sessionId
                val pending = List(3) { async { sessions.discoveryPhoto(id, "member", "media", null) } }
                withTimeout(5_000) { repeat(3) { started.receive() } }
                assertEquals(3, active.get())
                if (cycle % 2 == 0) {
                    assertTrue(withTimeout(5_000) { sessions.signOut(false) })
                    assertFalse(withTimeout(5_000) { sessions.signOut(false) })
                    assertNull(storage.record)
                }
                val replacement =
                    fixture.current.copy(
                        sessionId = UUID.randomUUID().toString(),
                        accessToken = "replacement-access-$cycle",
                        refreshToken = "replacement-refresh-$cycle",
                    )
                fixture.current = replacement
                withTimeout(5_000) { EntrySessions(api, storage).signIn("other@example.test", "Synthetic") }
                withTimeout(5_000) { pending.forEach { it.join() } }
                assertTrue(pending.all { it.isCancelled })
                assertEquals(0, active.get())
                assertEquals(replacement, storage.record)
            }
            assertEquals(6, fixture.signOuts.size)
        }

    private class AuthFixture : EntryAuthApi {
        private val accountId = UUID.randomUUID().toString()
        var current =
            SessionCredentials(
                "synthetic-access",
                "synthetic-refresh",
                UUID.randomUUID().toString(),
                Instant.now().plusSeconds(900).toString(),
                Instant.now().plusSeconds(3600).toString(),
            )
        var passwordReceived: String? = null
        var denied = false
        var interrupted = false
        var outage: AuthFailure? = null
        var restoreFailure: AuthFailure? = null
        var beforeSendFailure = false
        var routing = AccountRouting.Member
        var refreshes = 0
        val signOuts = mutableListOf<Boolean>()
        val onboardingCalls = mutableListOf<Pair<String, OnboardingMutation?>>()
        val mediaCalls = mutableListOf<String>()

        override suspend fun profileMedia(
            access: String,
            mutation: MediaMutation?,
        ): ProfileMediaSnapshot {
            mediaCalls.add(access)
            return ProfileMediaSnapshot(emptyList(), testProfileMediaPolicy(), 0, false, false)
        }

        override suspend fun onboarding(access: String): OnboardingDraft = onboardingResult(access, null)

        override suspend fun saveOnboarding(
            access: String,
            mutation: OnboardingMutation,
        ): OnboardingDraft = onboardingResult(access, mutation)

        private fun onboardingResult(
            access: String,
            mutation: OnboardingMutation?,
        ): OnboardingDraft {
            onboardingCalls.add(access to mutation)
            val fields = listOf(OnboardingField("firstName", 80, true))
            val answers = if (mutation == null) emptyMap() else mapOf(mutation.field to mutation.value)
            val next = fields.firstOrNull { it.key !in answers }?.key
            return OnboardingDraft(1, answers.size, fields, answers, OnboardingProgress(answers.size, fields.size, next, false))
        }

        override suspend fun availability() = Availability(true, false, false, false, false)

        override suspend fun email(address: String) = EmailContinuation("credentials", "auth.continue_with_email", true, false)

        override suspend fun signIn(
            address: String,
            password: String,
        ): SessionCredentials {
            passwordReceived = password
            return current
        }

        override suspend fun restore(access: String): ActiveSession {
            restoreFailure?.let { throw AuthException(it) }
            if (denied || access != current.accessToken) throw AuthException(AuthFailure.Denied)
            return ActiveSession("active", accountId, current.sessionId, current.sessionExpiresAt, routing)
        }

        override suspend fun checkRefreshReadiness() {
            outage?.let { throw AuthException(it) }
        }

        override suspend fun refresh(refresh: String): SessionCredentials {
            refreshes++
            if (beforeSendFailure) throw AuthException(AuthFailure.Network, safeToRetryRefresh = true)
            if (interrupted) throw AuthException(AuthFailure.Timeout)
            if (refresh != current.refreshToken) throw AuthException(AuthFailure.Denied)
            current = current.copy(accessToken = "rotated-access", refreshToken = "rotated-refresh")
            return current
        }

        override suspend fun signOut(
            access: String,
            all: Boolean,
        ) {
            signOuts.add(all)
            if (interrupted) throw AuthException(AuthFailure.Network)
        }
    }
}
