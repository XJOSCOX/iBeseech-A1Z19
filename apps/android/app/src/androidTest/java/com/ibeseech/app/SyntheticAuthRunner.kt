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
    override fun availability() = Availability(true, false, false, false, false)

    override fun email(address: String) = EmailContinuation("credentials", "auth.continue_with_email", true, false)

    override fun signIn(
        address: String,
        password: String,
    ): SessionCredentials = denied()

    override fun restore(access: String): ActiveSession = denied()

    override fun checkRefreshReadiness() = Unit

    override fun refresh(refresh: String): SessionCredentials = denied()

    override fun signOut(
        access: String,
        all: Boolean,
    ): Unit = denied()

    private fun denied(): Nothing = throw AuthException(AuthFailure.Denied)
}
