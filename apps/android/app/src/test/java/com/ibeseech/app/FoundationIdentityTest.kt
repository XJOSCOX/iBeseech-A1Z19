package com.ibeseech.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class FoundationIdentityTest {
    @Test
    fun debugBuildPreservesApplicationIdentity() {
        assertEquals("com.ibeseech.app", BuildConfig.APPLICATION_ID)
        assertTrue(BuildConfig.DEBUG)
    }
}
