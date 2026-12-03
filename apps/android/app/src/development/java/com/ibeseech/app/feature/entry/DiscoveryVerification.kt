package com.ibeseech.app.feature.entry

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import com.ibeseech.app.R

internal const val IDENTITY_VERIFICATION_FILTER = "identityVerified"

internal enum class GenuineVerification(
    val label: Int,
    val eligibility: Int,
) {
    Unverified(R.string.verification_unverified, R.string.verification_unverified_discovery),
    PhotoAndVideo(R.string.verification_photo_video, R.string.verification_verified_discovery),
    Identity(R.string.verification_identity, R.string.verification_verified_discovery),
    ;

    companion object {
        fun fromApi(level: Int?): GenuineVerification? =
            when (level) {
                0 -> Unverified
                1 -> PhotoAndVideo
                2 -> Identity
                else -> null
            }
    }
}

internal fun GenuineVerification?.canEditIdentityOnly(checked: Boolean) = checked || this != GenuineVerification.Unverified

@Composable
internal fun DiscoveryVerificationStatus(verification: GenuineVerification) {
    Text(stringResource(verification.label), style = MaterialTheme.typography.titleSmall)
    Text(
        stringResource(verification.eligibility),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}
