package com.ibeseech.app.feature.entry

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import java.io.File
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.time.Instant
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal interface SessionStorage {
    fun read(): SessionCredentials?

    fun replace(credentials: SessionCredentials)

    fun clear()
}

internal class KeystoreSessionStorage(
    context: Context,
    private val environment: String,
) : SessionStorage {
    private val alias = "ibeseech.session.v1.$environment"
    private val file = AtomicFile(File(context.noBackupFilesDir, "session.v1.$environment"))
    private val keyStore: KeyStore get() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    override fun read(): SessionCredentials? =
        try {
            val bytes =
                file.openRead().use { input ->
                    val size = input.channel.size()
                    require(size in 29..16_384)
                    ByteArray(size.toInt()).also { java.io.DataInputStream(input).readFully(it) }
                }
            require(bytes.size in 29..16_384)
            val key = keyStore.getKey(alias, null) as? SecretKey ?: throw GeneralSecurityException()
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
            cipher.updateAAD(alias.toByteArray())
            val record = Json.decodeFromString<SessionCredentials>(cipher.doFinal(bytes, 12, bytes.size - 12).decodeToString())
            record.takeIf(SessionCredentials::valid) ?: throw GeneralSecurityException()
        } catch (_: Exception) {
            clear()
            null
        }

    override fun replace(credentials: SessionCredentials) {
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
        cipher.updateAAD(alias.toByteArray())
        val payload = cipher.iv + cipher.doFinal(Json.encodeToString(credentials).toByteArray())
        require(cipher.iv.size == 12 && payload.size <= 16_384)
        val output = file.startWrite()
        try {
            output.write(payload)
            file.finishWrite(output)
        } catch (failure: IOException) {
            file.failWrite(output)
            throw failure
        }
        // AtomicFile can log a rename failure internally. Confirm the stored record before proceeding.
        if (read() != credentials) throw IOException()
    }

    override fun clear() {
        file.delete()
        if (file.baseFile.exists() || File(file.baseFile.path + ".bak").exists()) {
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
    private companion object {
        val custodyMutex = Mutex()
    }

    suspend fun restore(): ActiveSession? =
        serialized {
            val credentials = storage.read() ?: return@serialized null
            try {
                verify(current(credentials))
            } catch (failure: AuthException) {
                if (failure.reason == AuthFailure.Denied) {
                    storage.clear()
                    throw AuthException(AuthFailure.SessionEnded)
                }
                throw failure
            }
        }

    suspend fun signIn(
        email: String,
        password: String,
    ): ActiveSession =
        serialized {
            val credentials = api.signIn(email, password)
            val verified =
                try {
                    verify(credentials)
                } catch (failure: AuthException) {
                    if (failure.reason == AuthFailure.Denied) throw AuthException(AuthFailure.SessionEnded)
                    throw failure
                }
            replace(credentials)
            verified
        }

    suspend fun signOut(all: Boolean): Boolean =
        serialized {
            val credentials = storage.read()
            storage.clear()
            if (credentials == null) return@serialized false
            try {
                val usable =
                    if (Instant.parse(credentials.accessExpiresAt) <= Instant.now()) {
                        rotated(credentials)
                    } else {
                        credentials
                    }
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

    suspend fun discoveryCapabilities(expectedSessionId: String): DiscoveryCapabilities =
        onboardingAccess(expectedSessionId) { access -> api.discoveryCapabilities(access) }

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
    ): DiscoveryPage = onboardingAccess(expectedSessionId) { access -> api.discoveryQuery(access, query) }

    suspend fun discoveryPhoto(
        expectedSessionId: String,
        memberId: String,
        mediaId: String,
        selectedSlot: Int?,
    ): ByteArray? = onboardingAccess(expectedSessionId) { access -> api.discoveryPhoto(access, memberId, mediaId, selectedSlot) }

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
    ): LocationResult {
        val access = serialized { onboardingCredentials(expectedSessionId).accessToken }
        return api.location(access, command)
    }

    private suspend fun <T> onboardingAccess(
        expectedSessionId: String,
        action: (String) -> T,
    ): T = serialized { action(onboardingCredentials(expectedSessionId).accessToken) }

    private fun onboardingCredentials(expectedSessionId: String): SessionCredentials {
        val stored = storage.read()
        if (stored == null || stored.sessionId != expectedSessionId) throw AuthException(AuthFailure.SessionEnded)
        return try {
            current(stored)
        } catch (failure: AuthException) {
            if (failure.reason == AuthFailure.Denied) {
                storage.clear()
                throw AuthException(AuthFailure.SessionEnded)
            }
            throw failure
        }
    }

    private fun current(credentials: SessionCredentials): SessionCredentials {
        val now = Instant.now()
        if (Instant.parse(credentials.sessionExpiresAt) <= now) throw AuthException(AuthFailure.Denied)
        if (Instant.parse(credentials.accessExpiresAt) > now) return credentials
        // Wake an unavailable backend without presenting a rotating credential.
        api.checkRefreshReadiness()
        if (Instant.parse(credentials.sessionExpiresAt) <= Instant.now()) throw AuthException(AuthFailure.Denied)
        return try {
            rotated(credentials).also(::replace)
        } catch (failure: AuthException) {
            if (failure.safeToRetryRefresh) throw failure
            // A lost or invalid rotation reply may have spent the old credential.
            storage.clear()
            throw AuthException(AuthFailure.SessionEnded)
        }
    }

    private fun rotated(credentials: SessionCredentials): SessionCredentials {
        val updated = api.refresh(credentials.refreshToken)
        if (!updated.valid() || updated.sessionId != credentials.sessionId ||
            updated.accessToken == credentials.accessToken || updated.refreshToken == credentials.refreshToken ||
            Instant.parse(updated.accessExpiresAt) <= Instant.now()
        ) {
            throw AuthException(AuthFailure.Invalid)
        }
        return updated
    }

    private fun verify(credentials: SessionCredentials): ActiveSession {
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
            storage.clear()
            throw AuthException(AuthFailure.Unavailable)
        }
    }

    private suspend fun <T> serialized(action: () -> T): T =
        custodyMutex.withLock {
            // Finish custody changes even if Android recreates the current UI.
            withContext(Dispatchers.IO + NonCancellable) {
                try {
                    action()
                } catch (failure: AuthException) {
                    throw failure
                } catch (_: Exception) {
                    throw AuthException(AuthFailure.Unavailable)
                }
            }
        }
}
