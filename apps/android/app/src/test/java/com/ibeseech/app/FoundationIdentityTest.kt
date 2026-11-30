package com.ibeseech.app

import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.core.config.AppEnvironment
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class FoundationIdentityTest {
    @Test
    fun debugBuildPreservesApplicationIdentity() {
        val configuration = AppConfiguration.current
        assertEquals(AppEnvironment.DEVELOPMENT, configuration.environment)
        assertEquals("com.ibeseech.app.dev", BuildConfig.APPLICATION_ID)
        assertEquals("https://api-dev.ibeseech.com", configuration.apiBaseUrl.toString())
        assertTrue(BuildConfig.DEBUG)
        assertEquals(BuildConfig.VERSION_NAME, configuration.versionName)
        assertEquals(BuildConfig.VERSION_CODE, configuration.versionCode)
    }

    @Test
    fun unavailableEnvironmentsAreRejected() {
        for (environment in listOf("local", "staging", "production", "unknown")) {
            assertThrows(IllegalStateException::class.java) {
                AppConfiguration.fromBuild(environment, "https://example.invalid", "1.0", 1)
            }
        }
    }

    @Test
    fun invalidOriginsAndDevelopmentCleartextAreRejected() {
        for (url in listOf(
            "http://api-dev.ibeseech.com",
            "https://api-dev.ibeseech.com/path",
            "https://api-dev.ibeseech.com?hidden=true",
            "https://example.invalid",
        )) {
            assertThrows(IllegalArgumentException::class.java) {
                AppConfiguration.fromBuild("development", url, "1.0", 1)
            }
        }
    }
}
