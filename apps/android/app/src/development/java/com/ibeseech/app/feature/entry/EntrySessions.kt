package com.ibeseech.app.feature.entry

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import com.ibeseech.app.feature.entry.realtime.RealtimeCredential
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.job
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.time.Instant
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal interface SessionStorage {
    val custodyKey: Any get() = this

    fun read(): SessionCredentials?

    fun replace(credentials: SessionCredentials)

    fun clear()

    val supportsStartupProgress: Boolean get() = false

    fun <T> updateStartup(
        expected: SessionCredentials,
        transition: (StartupProgress?) -> Pair<StartupProgress?, T>,
    ): T = error("Startup progress is unavailable")
}

internal class KeystoreSessionStorage(
    context: Context,
    private val environment: String,
) : SessionStorage {
    private val alias = "ibeseech.session.v1.$environment"
    private val file = AtomicFile(File(context.noBackupFilesDir, "session.v1.$environment"))
    private val startupFile = AtomicFile(File(context.noBackupFilesDir, "startup.v1.$environment"))
    private val startupAad = "$alias.startup.v1"
    override val custodyKey: Any = file.baseFile.absolutePath
    private val keyStore: KeyStore get() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    override val supportsStartupProgress: Boolean = true

    @Serializable
    private data class StartupRecord(
        val sessionId: String,
        val progress: StartupProgress?,
    )

    override fun read(): SessionCredentials? =
        try {
            val record = Json.decodeFromString<SessionCredentials>(decrypt(file, alias))
            record.takeIf(SessionCredentials::valid) ?: throw GeneralSecurityException()
        } catch (_: Exception) {
            clear()
            null
        }

    private fun readStartupRecord(): StartupRecord? =
        try {
            Json.decodeFromString<StartupRecord>(decrypt(startupFile, startupAad))
        } catch (missing: FileNotFoundException) {
            if (hasFiles(startupFile)) throw missing
            null
        }

    override fun <T> updateStartup(
        expected: SessionCredentials,
        transition: (StartupProgress?) -> Pair<StartupProgress?, T>,
    ): T {
        if (read() != expected) throw AuthException(AuthFailure.SessionEnded)
        val current = readStartupRecord()?.takeIf { it.sessionId == expected.sessionId }?.progress
        val (progress, result) = transition(current)
        if (progress != current) {
            val record = StartupRecord(expected.sessionId, progress)
            encrypt(startupFile, startupAad, Json.encodeToString(record))
            if (readStartupRecord() != record) throw IOException()
        }
        return result
    }

    private fun decrypt(
        target: AtomicFile,
        aad: String,
    ): String {
        val bytes =
            target.openRead().use { input ->
                val size = input.channel.size()
                require(size in 29..16_384)
                ByteArray(size.toInt()).also { java.io.DataInputStream(input).readFully(it) }
            }
        val key = keyStore.getKey(alias, null) as? SecretKey ?: throw GeneralSecurityException()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
        cipher.updateAAD(aad.toByteArray())
        return cipher.doFinal(bytes, 12, bytes.size - 12).decodeToString()
    }

    override fun replace(credentials: SessionCredentials) {
        encrypt(file, alias, Json.encodeToString(credentials))
        if (read() != credentials) throw IOException()
    }

    private fun encrypt(
        target: AtomicFile,
        aad: String,
        body: String,
    ) {
        val existing = keyStore.getKey(alias, null) as? SecretKey
        val key =
            existing ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
                init(
                    KeyGenParameterSpec
                        .Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                        .setKeySize(256)
                        .build(),
                )
                generateKey()
            }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key)
        cipher.updateAAD(aad.toByteArray())
        val payload = cipher.iv + cipher.doFinal(body.toByteArray())
        require(cipher.iv.size == 12 && payload.size <= 16_384)
        val output = target.startWrite()
        try {
            output.write(payload)
            target.finishWrite(output)
        } catch (failure: IOException) {
            target.failWrite(output)
            throw failure
        }
    }

    private fun hasFiles(target: AtomicFile): Boolean =
        target.baseFile.exists() || File(target.baseFile.path + ".bak").exists() || File(target.baseFile.path + ".new").exists()

    override fun clear() {
        file.delete()
        startupFile.delete()
        if (hasFiles(file) || hasFiles(startupFile)) {
            // Invalidate any ciphertext that the filesystem could not remove.
            keyStore.deleteEntry(alias)
            if (keyStore.containsAlias(alias)) throw IOException()
        }
    }
}

internal class EntrySessions(
    private val api: EntryAuthApi,
    private val storage: SessionStorage,
) {
    private class Rotation(
        val sessionId: String,
        val result: CompletableDeferred<SessionCredentials?> = CompletableDeferred(),
    )

    private companion object {
        val custodyMutex = Mutex()
        val rotationMutex = Mutex()
        val operations = mutableMapOf<Any, MutableSet<Job>>()
        val rotations = mutableMapOf<Any, Rotation>()
    }

    private val socketCredential = MutableStateFlow<RealtimeCredential?>(null)
    val realtimeAuthority: StateFlow<RealtimeCredential?> = socketCredential
    private val rejectedSession = MutableStateFlow<String?>(null)
    val realtimeRejection: StateFlow<String?> = rejectedSession

    private fun publishRealtime(
        credentials: SessionCredentials,
        routing: AccountRouting,
    ) {
        if (routing != AccountRouting.Dashboard && routing != AccountRouting.Member) {
            socketCredential.value = null
            return
        }
        publishRealtime(credentials)
    }

    private fun publishRealtime(credentials: SessionCredentials) {
        rejectedSession.value = null
        val deadline = minOf(Instant.parse(credentials.accessExpiresAt), Instant.parse(credentials.sessionExpiresAt))
        val current = socketCredential.value
        if (current == null || current.sessionId != credentials.sessionId || current.access != credentials.accessToken ||
            current.deadline != deadline
        ) {
            socketCredential.value = RealtimeCredential(credentials.sessionId, credentials.accessToken, deadline)
        }
    }

    private fun clearRealtime(rejected: String? = null) {
        if (rejected != null) rejectedSession.value = rejected
        socketCredential.value = null
    }

    // A socket only uses custody already verified by REST. This read does not
    // ask for refresh or touch the member's foreground/presence lease.
    suspend fun verifyRealtime(reference: RealtimeCredential): Boolean =
        try {
            owned { owner ->
                val credentials =
                    custody {
                        if (socketCredential.value !== reference || !reference.deadline.isAfter(Instant.now())) return@custody null
                        checkedCredentials(reference.sessionId, owner).takeIf { it.accessToken == reference.access }
                    } ?: return@owned false
                try {
                    val verified = verify(credentials)
                    custody {
                        owner.ensureActive()
                        if (socketCredential.value !== reference || storage.read() != credentials) return@custody false
                        publishRealtime(credentials, verified.routing)
                        socketCredential.value === reference
                    }
                } catch (failure: AuthException) {
                    if (failure.reason == AuthFailure.Denied) reject(credentials, owner)
                    false
                }
            }
        } catch (_: AuthException) {
            false
        }

    suspend fun restore(): ActiveSession? = restoreUsing { StartupContext(version = 1, session = verify(it)) }?.session

    suspend fun restoreStartup(permission: LocationPermission): StartupContext? =
        restoreUsing { credentials ->
            val context =
                restoreFull(credentials, permission) ?: api.startupContext(credentials.accessToken, permission)
                    ?: return@restoreUsing StartupContext(version = 1, session = verify(credentials))
            if (context.version != 1 || !context.session.verifies(credentials)) throw AuthException(AuthFailure.Unavailable)
            context
        }

    private suspend fun restoreFull(
        credentials: SessionCredentials,
        permission: LocationPermission,
    ): StartupContext? {
        if (!storage.supportsStartupProgress) return null
        val scope = permission.name.lowercase(java.util.Locale.ROOT)
        val (intent, recovering) =
            custody {
                storage.updateStartup(credentials) { current ->
                    val progress = current ?: StartupProgress()
                    val pending = progress.pending
                    when {
                        pending != null -> {
                            val action =
                                if (pending.permission == scope &&
                                    permission != LocationPermission.None
                                ) {
                                    "bootstrap"
                                } else {
                                    "abandon"
                                }
                            progress to (pending.copy(action = action) to true)
                        }

                        permission == LocationPermission.None || progress.ordinal == Int.MAX_VALUE -> {
                            current to null
                        }

                        else -> {
                            val created = StartupIntent(scope, progress.ordinal + 1, UUID.randomUUID().toString())
                            progress.copy(pending = created) to (created to false)
                        }
                    }
                }
            } ?: return null

        val full = api.fullStartup(credentials.accessToken, intent, recovering)
        if (full == null && recovering) throw AuthException(AuthFailure.Unavailable)
        if (full != null && (
                full.version != 2 || full.context.version != 1 || !full.context.session.verifies(credentials) ||
                    full.outcome !in setOf("page", "empty", "context_only", "history_unavailable", "sequence_conflict", "fallback_allowed")
            )
        ) {
            throw AuthException(AuthFailure.Unavailable)
        }
        custody {
            storage.updateStartup(credentials) { pending ->
                if (pending?.pending?.operationId != intent.operationId) throw AuthException(AuthFailure.Unavailable)
                val next =
                    when (full?.outcome) {
                        null -> {
                            StartupProgress(pending.ordinal)
                        }

                        "context_only" -> {
                            pending
                        }

                        else -> {
                            val ordinal = full.ordinal ?: throw AuthException(AuthFailure.Unavailable)
                            val delivered = full.outcome in setOf("page", "empty", "fallback_allowed")
                            if (ordinal < pending.ordinal || (delivered && ordinal != intent.ordinal)) {
                                throw AuthException(AuthFailure.Unavailable)
                            }
                            StartupProgress(ordinal)
                        }
                    }
                next to Unit
            }
        }
        return full?.context?.copy(full = full)
    }

    private suspend fun restoreUsing(read: suspend (SessionCredentials) -> StartupContext): StartupContext? =
        owned { owner ->
            val stored =
                custody {
                    val saved = storage.read()
                    if (saved == null) clearRealtime()
                    saved?.let { requireUnexpiredSession(it, owner) }
                } ?: return@owned null
            val credentials = currentAccess(stored, owner)
            try {
                read(credentials).also { context ->
                    custody {
                        owner.ensureActive()
                        if (storage.read() == credentials) {
                            publishRealtime(credentials, context.session.routing)
                        } else if (context.location != null || context.capabilities != null || context.full != null) {
                            throw AuthException(AuthFailure.Unavailable)
                        }
                    }
                }
            } catch (failure: AuthException) {
                if (failure.reason == AuthFailure.Denied) reject(credentials, owner)
                throw failure
            }
        }

    suspend fun signIn(
        email: String,
        password: String,
    ): ActiveSession =
        owned { owner ->
            val credentials = api.signIn(email, password)
            val verified =
                try {
                    verify(credentials)
                } catch (failure: AuthException) {
                    if (failure.reason == AuthFailure.Denied) throw AuthException(AuthFailure.SessionEnded)
                    throw failure
                }
            custody {
                owner.ensureActive()
                invalidate(except = owner)
                replace(credentials)
                publishRealtime(credentials, verified.routing)
            }
            verified
        }

    suspend fun signOut(all: Boolean): Boolean =
        withContext(NonCancellable + Dispatchers.IO) {
            val (credentials, inFlight) =
                custody {
                    val stored = storage.read()
                    invalidate()
                    clearRealtime()
                    storage.clear()
                    stored to rotations[storage.custodyKey]?.takeIf { it.sessionId == stored?.sessionId }
                }
            if (credentials == null) return@withContext false
            try {
                val candidate = if (inFlight == null) credentials else inFlight.result.await() ?: return@withContext false
                val usable =
                    if (Instant.parse(candidate.accessExpiresAt) <= Instant.now()) rotated(candidate) else candidate
                api.signOut(usable.accessToken, all)
                true
            } catch (_: AuthException) {
                false
            }
        }

    suspend fun onboarding(
        expectedSessionId: String,
        mutation: OnboardingMutation? = null,
    ): OnboardingDraft =
        onboardingAccess(expectedSessionId) { access ->
            val result = if (mutation == null) api.onboarding(access) else api.saveOnboarding(access, mutation)
            if (!result.valid()) throw AuthException(AuthFailure.Unavailable)
            result
        }

    suspend fun profileReview(
        expectedSessionId: String,
        reviewToken: String?,
    ): ProfileReview =
        onboardingAccess(expectedSessionId) { access ->
            api.profileReview(access, reviewToken).also {
                if (!it.valid() || (reviewToken != null && !it.completed)) throw AuthException(AuthFailure.Unavailable)
            }
        }

    suspend fun datingPreferences(
        expectedSessionId: String,
        mutation: DatingPreferenceMutation?,
    ): DatingPreferences =
        onboardingAccess(expectedSessionId) { access ->
            api.datingPreferences(access, mutation).also { result ->
                if (!result.valid()) throw AuthException(AuthFailure.Unavailable)
            }
        }

    suspend fun profileMedia(
        expectedSessionId: String,
        mutation: MediaMutation?,
    ): ProfileMediaSnapshot =
        onboardingAccess(expectedSessionId) { access ->
            api.profileMedia(access, mutation).also {
                if (!it.valid()) throw AuthException(AuthFailure.Unavailable)
            }
        }

    suspend fun profilePrivacy(
        expectedSessionId: String,
        change: PrivacyChange?,
    ): ProfilePrivacy =
        onboardingAccess(expectedSessionId) { access ->
            api.profilePrivacy(access, change).also {
                if (!it.valid()) throw AuthException(AuthFailure.Unavailable)
            }
        }

    suspend fun updatePresence(
        expectedSessionId: String,
        foreground: Boolean,
    ): PresenceSettings = onboardingAccess(expectedSessionId) { access -> api.updatePresence(access, foreground) }

    suspend fun discoveryCapabilities(
        expectedSessionId: String,
        observeOnly: Boolean = false,
    ): DiscoveryCapabilities = discoveryRead(expectedSessionId, observeOnly, api::discoveryCapabilities)

    suspend fun discoveryCities(
        expectedSessionId: String,
        query: String,
    ): DiscoveryCityResults = onboardingAccess(expectedSessionId) { access -> api.discoveryCities(access, query) }

    suspend fun discoveryLocations(
        expectedSessionId: String,
        change: DiscoveryLocationChange,
    ): DiscoveryCapabilities = onboardingAccess(expectedSessionId) { access -> api.discoveryLocations(access, change) }

    suspend fun discoverySavedFilters(
        expectedSessionId: String,
        command: JsonObject,
    ): DiscoverySavedFilters = onboardingAccess(expectedSessionId) { access -> api.discoverySavedFilters(access, command) }

    suspend fun discoveryQuery(
        expectedSessionId: String,
        query: DiscoveryQuery,
        observeOnly: Boolean = query.live,
    ): DiscoveryPage = discoveryRead(expectedSessionId, observeOnly) { access -> api.discoveryQuery(access, query) }

    private suspend fun <T> discoveryRead(
        expectedSessionId: String,
        observeOnly: Boolean,
        action: suspend (String) -> T,
    ): T = onboardingAccess(expectedSessionId, renew = !observeOnly, action)

    suspend fun discoveryPhoto(
        expectedSessionId: String,
        memberId: String,
        mediaId: String,
        selectedSlot: Int?,
    ): DiscoveryPhotoDownload? =
        onboardingAccess(expectedSessionId) { access -> api.discoveryPhoto(access, memberId, mediaId, selectedSlot) }

    suspend fun redeemStartupPortrait(
        expectedSessionId: String,
        grant: StartupPortraitGrant,
    ): DiscoveryPhotoDownload? = onboardingAccess(expectedSessionId, renew = false) { access -> api.redeemStartupPortrait(access, grant) }

    suspend fun discoveryMediaGrant(
        expectedSessionId: String,
        memberId: String,
        mediaId: String,
        selectedSlot: Int?,
    ): DiscoveryPhotoGrant =
        onboardingAccess(expectedSessionId) { access ->
            api.discoveryMediaGrant(access, memberId, mediaId, selectedSlot)
        }

    suspend fun location(
        expectedSessionId: String,
        command: LocationCommand?,
    ): LocationResult = onboardingAccess(expectedSessionId) { access -> api.location(access, command) }

    private suspend fun <T> onboardingAccess(
        expectedSessionId: String,
        renew: Boolean = true,
        action: suspend (String) -> T,
    ): T =
        owned { owner ->
            val credentials =
                if (renew) {
                    current(expectedSessionId, owner)
                } else {
                    custody {
                        checkedCredentials(expectedSessionId, owner).also {
                            if (Instant.parse(it.accessExpiresAt) <= Instant.now()) throw AuthException(AuthFailure.Unavailable)
                        }
                    }
                }
            owner.ensureActive()
            try {
                action(credentials.accessToken).also { owner.ensureActive() }
            } catch (failure: AuthException) {
                if (failure.reason == AuthFailure.Denied) reject(credentials, owner)
                throw failure
            }
        }

    private suspend fun reject(
        credentials: SessionCredentials,
        owner: Job,
    ): Nothing {
        custody {
            owner.ensureActive()
            // A concurrent valid rotation may have replaced the rejected access token.
            if (storage.read() != credentials) throw AuthException(AuthFailure.Unavailable)
            clearRealtime(credentials.sessionId)
            storage.clear()
            invalidate(except = owner)
        }
        throw AuthException(AuthFailure.SessionEnded)
    }

    private fun checkedCredentials(
        expectedSessionId: String,
        owner: Job,
    ): SessionCredentials {
        val stored = storage.read()?.takeIf { it.sessionId == expectedSessionId }
        if (stored == null) {
            if (socketCredential.value?.sessionId == expectedSessionId) clearRealtime(expectedSessionId)
            throw AuthException(AuthFailure.SessionEnded)
        }
        return requireUnexpiredSession(stored, owner)
    }

    private fun requireUnexpiredSession(
        stored: SessionCredentials,
        owner: Job,
    ): SessionCredentials {
        if (Instant.parse(stored.sessionExpiresAt) <= Instant.now()) {
            clearRealtime(stored.sessionId)
            storage.clear()
            invalidate(except = owner)
            throw AuthException(AuthFailure.SessionEnded)
        }
        return stored
    }

    private suspend fun current(
        expectedSessionId: String,
        owner: Job,
    ): SessionCredentials {
        val stored = custody { checkedCredentials(expectedSessionId, owner) }
        return currentAccess(stored, owner)
    }

    private suspend fun currentAccess(
        stored: SessionCredentials,
        owner: Job,
    ): SessionCredentials {
        if (Instant.parse(stored.accessExpiresAt) > Instant.now()) return stored
        val expectedSessionId = stored.sessionId
        return rotationMutex.withLock {
            val latest = custody { checkedCredentials(expectedSessionId, owner) }
            if (Instant.parse(latest.accessExpiresAt) > Instant.now()) return@withLock latest
            // Readiness is cancellable and does not send the rotating credential.
            api.checkRefreshReadiness()
            val pending = Rotation(latest.sessionId)
            // Finalize an attempted rotation even if its requesting screen goes away.
            // Sign-out is free to clear locally, then use this result for server revocation.
            withContext(NonCancellable) {
                custody {
                    owner.ensureActive()
                    if (checkedCredentials(expectedSessionId, owner) != latest) throw AuthException(AuthFailure.SessionEnded)
                    rotations[storage.custodyKey] = pending
                }
                var updated: SessionCredentials? = null
                try {
                    val next = rotated(latest)
                    updated = next
                    custody {
                        if (storage.read() == latest) {
                            replace(next)
                            if (socketCredential.value?.sessionId == latest.sessionId) {
                                // The existing rotation owner atomically replaces the verified
                                // token for the same session. The socket never initiates it.
                                publishRealtime(next)
                            }
                        }
                    }
                    next
                } catch (failure: AuthException) {
                    if (failure.safeToRetryRefresh) {
                        updated = latest
                        throw failure
                    }
                    custody {
                        if (storage.read() == latest) {
                            clearRealtime(latest.sessionId)
                            storage.clear()
                            invalidate(except = owner)
                        }
                    }
                    throw AuthException(AuthFailure.SessionEnded)
                } finally {
                    custody { rotations.remove(storage.custodyKey) }
                    pending.result.complete(updated)
                }
            }
        }
    }

    private fun invalidate(except: Job? = null) {
        operations[storage.custodyKey]?.forEach { job ->
            if (job !== except) job.cancel()
        }
    }

    private suspend fun <T> owned(action: suspend (Job) -> T): T =
        coroutineScope {
            val owner = coroutineContext.job
            try {
                custody {
                    owner.ensureActive()
                    operations.getOrPut(storage.custodyKey, ::mutableSetOf).add(owner)
                }
                withContext(Dispatchers.IO) { action(owner).also { owner.ensureActive() } }
            } finally {
                withContext(NonCancellable) {
                    custody {
                        val key = storage.custodyKey
                        operations[key]?.let { jobs ->
                            jobs.remove(owner)
                            if (jobs.isEmpty()) operations.remove(key)
                        }
                    }
                }
            }
        }

    private suspend fun rotated(credentials: SessionCredentials): SessionCredentials {
        val updated = api.refresh(credentials.refreshToken)
        if (!updated.valid() || updated.sessionId != credentials.sessionId ||
            updated.accessToken == credentials.accessToken || updated.refreshToken == credentials.refreshToken ||
            Instant.parse(updated.accessExpiresAt) <= Instant.now()
        ) {
            throw AuthException(AuthFailure.Invalid)
        }
        return updated
    }

    private suspend fun verify(credentials: SessionCredentials): ActiveSession {
        if (!credentials.valid()) throw AuthException(AuthFailure.Invalid)
        if (Instant.parse(credentials.sessionExpiresAt) <= Instant.now()) throw AuthException(AuthFailure.Denied)
        val status =
            try {
                api.restore(credentials.accessToken)
            } catch (failure: AuthException) {
                if (failure.reason == AuthFailure.Invalid) throw AuthException(AuthFailure.Unavailable)
                throw failure
            }
        if (!status.verifies(credentials)) throw AuthException(AuthFailure.Unavailable)
        return status
    }

    private fun replace(credentials: SessionCredentials) {
        try {
            storage.replace(credentials)
        } catch (_: Exception) {
            clearRealtime()
            storage.clear()
            throw AuthException(AuthFailure.Unavailable)
        }
    }

    private suspend fun <T> custody(action: () -> T): T =
        withContext(Dispatchers.IO) {
            custodyMutex.withLock {
                try {
                    action()
                } catch (failure: AuthException) {
                    throw failure
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Exception) {
                    throw AuthException(AuthFailure.Unavailable)
                }
            }
        }
}
