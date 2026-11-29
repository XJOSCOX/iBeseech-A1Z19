package com.ibeseech.app.core.error

import com.ibeseech.app.core.network.client.UnexpectedPayload
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import java.io.IOException
import java.io.InterruptedIOException
import java.net.UnknownHostException
import javax.net.ssl.SSLException

internal fun classifyFailure(
    error: Exception,
    hasNetwork: () -> Boolean,
): AppFailure =
    when (error) {
        is CancellationException -> {
            throw error
        }

        is SerializationException, is UnexpectedPayload -> {
            AppFailure.Serialization
        }

        is SSLException -> {
            AppFailure.Transport(TransportFailure.TLS)
        }

        is InterruptedIOException -> {
            AppFailure.Transport(TransportFailure.TIMEOUT)
        }

        is IOException -> {
            AppFailure.Transport(
                when {
                    !hasNetwork() -> TransportFailure.OFFLINE
                    error is UnknownHostException -> TransportFailure.DNS
                    else -> TransportFailure.CONNECTION
                },
            )
        }

        else -> {
            AppFailure.Unexpected
        }
    }
