package com.ibeseech.app.feature.entry

import com.ibeseech.app.feature.entry.legal.LegalPolicy
import com.ibeseech.app.feature.entry.legal.PolicyId
import com.ibeseech.app.feature.entry.legal.PolicyLibrary
import java.util.UUID

internal data class RegistrationPolicy(
    val id: PolicyId,
    val document: LegalPolicy,
    val evidence: LegalEvidence,
)

internal fun matchRegistrationPolicies(
    requirements: LegalRequirements,
    language: String,
    library: PolicyLibrary?,
): List<RegistrationPolicy> {
    if (library == null || requirements.language != language ||
        requirements.policies.isEmpty() || requirements.policies.size > PolicyId.entries.size
    ) {
        throw AuthException(AuthFailure.Legal)
    }
    val checked =
        requirements.policies.map { policy ->
            val id =
                when (policy.policyId) {
                    "terms", "terms-of-service" -> PolicyId.TERMS
                    "privacy", "privacy-policy" -> PolicyId.PRIVACY
                    "cookies", "cookie-policy" -> PolicyId.COOKIES
                    else -> throw AuthException(AuthFailure.Legal)
                }
            val kind = if (id == PolicyId.TERMS) "ACCEPTANCE" else "ACKNOWLEDGMENT"
            if (!policy.required || policy.language != language || policy.kind != kind ||
                runCatching { UUID.fromString(policy.referenceId).toString() }.getOrNull() != policy.referenceId
            ) {
                throw AuthException(AuthFailure.Legal)
            }
            val document = library.approved(id, language, policy.version, policy.digest) ?: throw AuthException(AuthFailure.Legal)
            RegistrationPolicy(id, document, LegalEvidence(policy.referenceId, policy.digest, policy.kind))
        }
    if (checked.map { it.id }.distinct().size != checked.size ||
        checked.map { it.evidence.referenceId }.distinct().size != checked.size ||
        checked.none { it.id == PolicyId.TERMS }
    ) {
        throw AuthException(AuthFailure.Legal)
    }
    return checked
}
