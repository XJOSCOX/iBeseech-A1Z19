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
import com.ibeseech.app.feature.entry.OnboardingSection
import com.ibeseech.app.feature.entry.OnboardingSectionStore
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
            val checkpoints = context.getSharedPreferences("$name.onboarding", 0)
            val section = OnboardingSectionStore(checkpoints)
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
                    override suspend fun signIn(
                        address: String,
                        password: String,
                    ) = credentials

                    override suspend fun restore(access: String): ActiveSession {
                        if (access != credentials.accessToken) throw AuthException(AuthFailure.Denied)
                        return ActiveSession("active", accountId, credentials.sessionId, end, AccountRouting.Onboarding)
                    }

                    override suspend fun signOut(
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
                    section.save(accountId, OnboardingSection.Photos)
                    if (phase == "seed") {
                        marker.writeText(Process.myPid().toString())
                        keepFixtureForNextProcess = true
                        return@runBlocking
                    }
                }
                if (phase == "restore") assertNotEquals(marker.readText().toInt(), Process.myPid())
                val recovered = EntrySessions(api, KeystoreSessionStorage(context, name))
                val restored = requireNotNull(recovered.restore())
                assertEquals(AccountRouting.Onboarding, restored.routing)
                assertEquals(accountId, restored.accountId)
                assertEquals(OnboardingSection.Photos, OnboardingSectionStore(checkpoints).read(restored.accountId))
                assertNull(section.read("a7beb183-bf95-416c-b991-330292089bcc"))
                assertTrue(recovered.signOut(false))
                assertNull(recovered.restore())
            } finally {
                if (!keepFixtureForNextProcess) {
                    marker.delete()
                    context.deleteSharedPreferences("$name.onboarding")
                    store.clear()
                    KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry("ibeseech.session.v1.$name")
                }
            }
        }
}
