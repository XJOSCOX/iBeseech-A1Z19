package com.ibeseech.app

import androidx.test.platform.app.InstrumentationRegistry
import com.ibeseech.app.feature.entry.KeystoreSessionStorage
import com.ibeseech.app.feature.entry.SessionCredentials
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.File
import java.security.KeyStore
import java.time.Instant
import java.util.UUID

class SessionStorageTest {
    @Test
    fun restoresAcrossNewStoreInstancesAndFailsClosedAfterCorruptionOrKeyLoss() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val environment = "fixture-${UUID.randomUUID()}"
        val alias = "ibeseech.session.v1.$environment"
        val file = File(context.noBackupFilesDir, "session.v1.$environment")
        val store = KeystoreSessionStorage(context, environment)
        val credential =
            SessionCredentials(
                "sample-access",
                "sample-refresh",
                UUID.randomUUID().toString(),
                Instant.now().plusSeconds(100).toString(),
                Instant.now().plusSeconds(900).toString(),
            )
        val keys = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        try {
            assertNull(store.read())
            store.replace(credential)
            assertFalse(file.readBytes().decodeToString().contains(credential.refreshToken))
            assertNull(keys.getKey(alias, null).encoded)
            assertEquals(credential, KeystoreSessionStorage(context, environment).read())
            file.writeBytes(ByteArray(40))
            assertNull(store.read())
            assertFalse(file.exists())
            store.replace(credential)
            keys.deleteEntry(alias)
            assertNull(KeystoreSessionStorage(context, environment).read())
            assertFalse(file.exists())
        } finally {
            store.clear()
            keys.deleteEntry(alias)
        }
    }
}
