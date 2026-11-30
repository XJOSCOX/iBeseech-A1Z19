package com.ibeseech.app

import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.LegalRequirement
import com.ibeseech.app.feature.entry.LegalRequirements
import com.ibeseech.app.feature.entry.legal.PolicyLibrary
import com.ibeseech.app.feature.entry.matchRegistrationPolicies
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.IOException
import java.security.MessageDigest
import java.util.UUID

class RegistrationPolicyTest {
    private val bytes =
        "# Synthetic Terms\n\n**Version 1.0 | Fixture only**\n\n## Body\n\nSynthetic text.\n".toByteArray()
    private val hash = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
    private val terms = LegalRequirement("terms", UUID.randomUUID().toString(), "1.0", "en", hash, "ACCEPTANCE", true)

    @Test
    fun matchesExactApprovedBytesAndDistinguishesAcceptanceFromAcknowledgment() {
        val policies = matchRegistrationPolicies(LegalRequirements("en", listOf(terms)), "en", library("approved"))
        assertEquals(terms.referenceId, policies.single().evidence.referenceId)
        assertEquals("ACCEPTANCE", policies.single().evidence.kind)
        assertBlocked(LegalRequirements("en", listOf(terms.copy(kind = "ACKNOWLEDGMENT"))))
        assertBlocked(LegalRequirements("en", listOf(terms.copy(required = false))))
    }

    @Test
    fun refusesDraftsStaleBytesVersionsFallbackAndDuplicateEvidence() {
        assertBlocked(LegalRequirements("en", listOf(terms)), library("draft"))
        assertBlocked(LegalRequirements("en", listOf(terms.copy(digest = "0".repeat(64)))))
        assertBlocked(LegalRequirements("en", listOf(terms.copy(version = "2.0"))))
        assertBlocked(LegalRequirements("fr", listOf(terms)))
        assertBlocked(LegalRequirements("en", listOf(terms, terms)))
    }

    private fun assertBlocked(
        requirements: LegalRequirements,
        library: PolicyLibrary = library("approved"),
    ) {
        val error = assertThrows(AuthException::class.java) { matchRegistrationPolicies(requirements, "en", library) }
        assertEquals(AuthFailure.Legal, error.reason)
    }

    private fun library(status: String) =
        PolicyLibrary.load { path ->
            when (path) {
                "policies/index.tsv" -> "terms-of-service\ten\t1.0\t$status\t$hash\tSynthetic Terms".toByteArray()
                "policies/terms-of-service-en.md" -> bytes
                else -> throw IOException()
            }
        }
}
