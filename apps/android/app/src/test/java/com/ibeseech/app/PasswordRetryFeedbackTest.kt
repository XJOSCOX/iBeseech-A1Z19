package com.ibeseech.app

import com.ibeseech.app.feature.entry.passwordRetryDeadline
import com.ibeseech.app.feature.entry.passwordRetryRemainingSeconds
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PasswordRetryFeedbackTest {
    @Test
    fun elapsedTimeAndExpiryRoundUpWithoutExtendingTheServerWindow() {
        val deadline = requireNotNull(passwordRetryDeadline(10_000, 61))
        assertEquals(71_000L, deadline)
        assertEquals(61L, passwordRetryRemainingSeconds(10_999, deadline))
        assertEquals(60L, passwordRetryRemainingSeconds(11_000, deadline))
        assertEquals(1L, passwordRetryRemainingSeconds(70_999, deadline))
        assertEquals(0L, passwordRetryRemainingSeconds(71_000, deadline))
        assertEquals(0L, passwordRetryRemainingSeconds(80_000, deadline))
        assertNull(passwordRetryDeadline(1, 0))
        assertNull(passwordRetryDeadline(10_000, Long.MAX_VALUE))
    }
}
