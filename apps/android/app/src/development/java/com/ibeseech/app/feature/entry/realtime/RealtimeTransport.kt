package com.ibeseech.app.feature.entry.realtime

import com.ibeseech.app.BuildConfig
import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.core.network.client.HealthHttpClient
import com.ibeseech.app.core.network.diagnostics.retryAfterSeconds
import com.ibeseech.app.feature.entry.DiscoveryTiming
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.ReceiveChannel
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import java.time.Instant

internal class RealtimeCredential(
    val sessionId: String,
    val access: String,
    val deadline: Instant,
)

internal sealed interface SocketInput {
    data class Text(
        val value: String,
    ) : SocketInput

    data class Closed(
        val code: Int,
    ) : SocketInput

    data class Failed(
        val status: Int?,
        val retrySeconds: Long?,
    ) : SocketInput

    data object Invalid : SocketInput
}

internal interface RealtimeSocket {
    val input: ReceiveChannel<SocketInput>

    fun send(text: String): Boolean

    fun cancel()
}

internal fun interface RealtimeTransport {
    fun open(credential: RealtimeCredential): RealtimeSocket
}

internal class OkHttpRealtimeTransport private constructor(
    private val endpoint: HttpUrl,
    client: OkHttpClient,
    private val onTextFrame: () -> Unit = {},
) : RealtimeTransport {
    private val client =
        client
            .newBuilder()
            .followRedirects(false)
            .followSslRedirects(false)
            .build()

    override fun open(credential: RealtimeCredential): RealtimeSocket {
        val inbox = Channel<SocketInput>(16)
        val request =
            Request
                .Builder()
                .url(endpoint)
                .header("Authorization", "Bearer " + credential.access)
                .header("Sec-WebSocket-Protocol", REALTIME_PROTOCOL)
                .header("X-iBeseech-Android-Build", BuildConfig.VERSION_NAME)
                .build()
        val socket =
            client.newWebSocket(
                request,
                object : WebSocketListener() {
                    private fun offer(
                        webSocket: WebSocket,
                        value: SocketInput,
                    ) {
                        if (inbox.trySend(value).isFailure) {
                            inbox.cancel()
                            webSocket.cancel()
                        }
                    }

                    override fun onOpen(
                        webSocket: WebSocket,
                        response: Response,
                    ) {
                        if (response.headers("Sec-WebSocket-Protocol") != listOf(REALTIME_PROTOCOL)) {
                            offer(webSocket, SocketInput.Invalid)
                            inbox.close()
                            webSocket.cancel()
                        }
                    }

                    override fun onMessage(
                        webSocket: WebSocket,
                        text: String,
                    ) {
                        if (text.length > REALTIME_FRAME_BYTES || text.toByteArray().size > REALTIME_FRAME_BYTES) {
                            offer(webSocket, SocketInput.Invalid)
                            inbox.close()
                            webSocket.cancel()
                        } else {
                            onTextFrame()
                            offer(webSocket, SocketInput.Text(text))
                        }
                    }

                    override fun onMessage(
                        webSocket: WebSocket,
                        bytes: ByteString,
                    ) {
                        offer(webSocket, SocketInput.Invalid)
                        inbox.close()
                        webSocket.cancel()
                    }

                    override fun onClosing(
                        webSocket: WebSocket,
                        code: Int,
                        reason: String,
                    ) {
                        offer(webSocket, SocketInput.Closed(code))
                        inbox.close()
                        webSocket.close(1000, null)
                    }

                    override fun onFailure(
                        webSocket: WebSocket,
                        t: Throwable,
                        response: Response?,
                    ) {
                        response.use {
                            offer(
                                webSocket,
                                SocketInput.Failed(
                                    it?.code,
                                    retryAfterSeconds(it?.header("Retry-After"))?.toLong(),
                                ),
                            )
                            inbox.close()
                        }
                    }
                },
            )
        return object : RealtimeSocket {
            override val input: ReceiveChannel<SocketInput> = inbox

            override fun send(text: String): Boolean = socket.queueSize() + text.toByteArray().size <= 32_768 && socket.send(text)

            override fun cancel() {
                inbox.cancel()
                socket.cancel()
            }
        }
    }

    companion object {
        fun forEnvironment(configuration: AppConfiguration): OkHttpRealtimeTransport {
            val origin = configuration.apiBaseUrl.toString().toHttpUrl()
            require(origin.isHttps && origin.host in setOf("api-dev.ibeseech.com", "ibeseech-api-dev.onrender.com") && origin.port == 443)
            val endpoint = origin.newBuilder().encodedPath("/auth/realtime").build()
            return OkHttpRealtimeTransport(endpoint, HealthHttpClient.builder(origin).build()) {
                DiscoveryTiming.start(DiscoveryTiming.Stage.SocketFrame)
            }
        }

        internal fun loopbackFixture(
            origin: HttpUrl,
            client: OkHttpClient,
        ): OkHttpRealtimeTransport {
            require(origin.host == "127.0.0.1")
            return OkHttpRealtimeTransport(origin.newBuilder().encodedPath("/auth/realtime").build(), client)
        }
    }
}
