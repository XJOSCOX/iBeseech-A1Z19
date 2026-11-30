package com.ibeseech.app

import android.os.Process
import androidx.test.platform.app.InstrumentationRegistry
import com.ibeseech.app.feature.entry.AccountRouting
import com.ibeseech.app.feature.entry.ActiveSession
import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.EntryAuthApi
import com.ibeseech.app.feature.entry.EntrySessions
import com.ibeseech.app.feature.entry.KeystoreSessionStorage
import com.ibeseech.app.feature.entry.SessionCredentials
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.security.KeyStore
import java.time.Instant
import java.util.UUID

class AuthProcessRecoveryTest {
    @Test
    fun persistsSyntheticSessionAcrossTheIsolatedProcessBoundary() =
        runBlocking {
            val context = InstrumentationRegistry.getInstrumentation().targetContext
            val phase = InstrumentationRegistry.getArguments().getString("custodyPhase")
            val name = if (phase == null) "recovery-${UUID.randomUUID()}" else "recovery-t004a-fixture"
            val store = KeystoreSessionStorage(context, name)
            val marker = File(context.noBackupFilesDir, "$name.pid")
            val end = Instant.now().plusSeconds(900).toString()
            val credentials =
                SessionCredentials(
                    "fixture-access",
                    "fixture-refresh",
                    "01463d6b-0a53-4e4d-a6f7-17c91bf21abe",
                    end,
                    end,
                )
            val accountId = "1b67f13f-dbb7-4ee9-ac96-d02aeb087018"
            val api =
                object : EntryAuthApi by SyntheticEntryAuth {
                    override fun signIn(
                        address: String,
                        password: String,
                    ) = credentials

                    override fun restore(access: String): ActiveSession {
                        if (access != credentials.accessToken) throw AuthException(AuthFailure.Denied)
                        return ActiveSession("active", accountId, credentials.sessionId, end, AccountRouting.Onboarding)
                    }

                    override fun signOut(
                        access: String,
                        all: Boolean,
                    ) {
                        assertEquals(credentials.accessToken, access)
                    }
                }
            val sessions = EntrySessions(api, store)
            var keepFixtureForNextProcess = false
            try {
                if (phase != "restore") {
                    assertEquals(AccountRouting.Onboarding, sessions.signIn("fixture@example.test", "fixture").routing)
                    if (phase == "seed") {
                        marker.writeText(Process.myPid().toString())
                        keepFixtureForNextProcess = true
                        return@runBlocking
                    }
                }
                if (phase == "restore") assertNotEquals(marker.readText().toInt(), Process.myPid())
                val recovered = EntrySessions(api, KeystoreSessionStorage(context, name))
                assertEquals(AccountRouting.Onboarding, recovered.restore()?.routing)
                assertTrue(recovered.signOut(false))
                assertNull(recovered.restore())
            } finally {
                if (!keepFixtureForNextProcess) {
                    marker.delete()
                    store.clear()
                    KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry("ibeseech.session.v1.$name")
                }
            }
        }
}
