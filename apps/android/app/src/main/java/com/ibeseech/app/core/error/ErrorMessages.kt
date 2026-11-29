package com.ibeseech.app.core.error

import androidx.annotation.StringRes
import com.ibeseech.app.R

@StringRes
internal fun AppFailure.labelResource(): Int =
    when (this) {
        is AppFailure.Backend -> {
            code.label
        }

        is AppFailure.Http -> {
            when (status) {
                429 -> R.string.error_rate_limit_exceeded
                502, 503, 504 -> R.string.error_service_unavailable
                else -> R.string.error_unexpected_response
            }
        }

        is AppFailure.Transport -> {
            when (kind) {
                TransportFailure.OFFLINE -> R.string.error_offline
                TransportFailure.CONNECTION -> R.string.error_connection
                TransportFailure.DNS -> R.string.error_dns
                TransportFailure.TLS -> R.string.error_tls
                TransportFailure.TIMEOUT -> R.string.error_timeout
            }
        }

        AppFailure.Serialization -> {
            R.string.error_unexpected_response
        }

        AppFailure.Unexpected -> {
            R.string.error_unknown
        }

        AppFailure.SessionExpired -> {
            R.string.error_session_expired
        }
    }
