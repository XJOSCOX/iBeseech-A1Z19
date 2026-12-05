package com.ibeseech.app

import androidx.test.runner.AndroidJUnitRunner
import com.ibeseech.app.feature.entry.ActiveSession
import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.Availability
import com.ibeseech.app.feature.entry.EmailContinuation
import com.ibeseech.app.feature.entry.EntryAuthApi
import com.ibeseech.app.feature.entry.EntryAuthTestDependencies
import com.ibeseech.app.feature.entry.SessionCredentials

class SyntheticAuthRunner : AndroidJUnitRunner() {
    override fun onStart() {
        EntryAuthTestDependencies.transport = SyntheticEntryAuth
        super.onStart()
    }
}

internal object SyntheticEntryAuth : EntryAuthApi {
    override suspend fun availability() = Availability(true, false, false, false, false)

    override suspend fun email(address: String) = EmailContinuation("credentials", "auth.continue_with_email", true, false)

    override suspend fun signIn(
        address: String,
        password: String,
    ): SessionCredentials = denied()

    override suspend fun restore(access: String): ActiveSession = denied()

    override suspend fun checkRefreshReadiness() = Unit

    override suspend fun refresh(refresh: String): SessionCredentials = denied()

    override suspend fun signOut(
        access: String,
        all: Boolean,
    ): Unit = denied()

    private fun denied(): Nothing = throw AuthException(AuthFailure.Denied)
}
