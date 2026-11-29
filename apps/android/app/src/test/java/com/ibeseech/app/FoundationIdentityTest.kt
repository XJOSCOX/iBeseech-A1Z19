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
        when (configuration.environment) {
            AppEnvironment.LOCAL -> {
                assertEquals("com.ibeseech.app.local", BuildConfig.APPLICATION_ID)
                assertTrue(configuration.apiBaseUrl.port > 0)
            }

            AppEnvironment.DEVELOPMENT -> {
                assertEquals("com.ibeseech.app.dev", BuildConfig.APPLICATION_ID)
                assertEquals("https://api-dev.ibeseech.com", configuration.apiBaseUrl.toString())
            }
        }
        assertTrue(BuildConfig.DEBUG)
        assertEquals("1.0", configuration.versionName)
        assertEquals(1, configuration.versionCode)
    }

    @Test
    fun unavailableEnvironmentsAreRejected() {
        for (environment in listOf("staging", "production", "unknown")) {
            assertThrows(IllegalStateException::class.java) {
                AppConfiguration.fromBuild(environment, "https://example.invalid", "1.0", 1)
            }
        }
    }

    @Test
    fun invalidOriginsAndDevelopmentCleartextAreRejected() {
        for (url in listOf("http://example.invalid", "https://example.invalid/path", "https://example.invalid?hidden=true")) {
            assertThrows(IllegalArgumentException::class.java) {
                AppConfiguration.fromBuild("development", url, "1.0", 1)
            }
        }
    }
}
