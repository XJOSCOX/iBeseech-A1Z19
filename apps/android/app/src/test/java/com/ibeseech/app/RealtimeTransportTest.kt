package com.ibeseech.app

import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.feature.entry.realtime.OkHttpRealtimeTransport
import com.ibeseech.app.feature.entry.realtime.REALTIME_PROTOCOL
import com.ibeseech.app.feature.entry.realtime.RealtimeCredential
import com.ibeseech.app.feature.entry.realtime.SocketInput
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import okhttp3.OkHttpClient
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetAddress
import java.time.Instant
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class RealtimeTransportTest {
    @Test
    fun rejectsRedirectWithoutSendingCredentialsToItsDestination() =
        runBlocking {
            withServer { origin ->
                withServer { target ->
                    origin.enqueue(MockResponse().setResponseCode(307).addHeader("Location", target.url("/target")))
                    val socket = transport(origin).open(credential)
                    try {
                        val response = withTimeout(4_000) { socket.input.receive() }
                        assertEquals(SocketInput.Failed(307, null), response)
                        val request = origin.takeRequest(2, TimeUnit.SECONDS)!!
                        assertEquals("/auth/realtime", request.path)
                        assertEquals("Bearer fixture-token", request.getHeader("Authorization"))
                        assertEquals(REALTIME_PROTOCOL, request.getHeader("Sec-WebSocket-Protocol"))
                        assertNull(target.takeRequest(200, TimeUnit.MILLISECONDS))
                    } finally {
                        socket.cancel()
                    }
                }
            }
        }

    @Test
    fun verifiesExactlyTheNegotiatedSubprotocolBeforeDeliveringFrames() =
        runBlocking {
            withServer { server ->
                server.enqueue(
                    MockResponse()
                        .addHeader("Sec-WebSocket-Protocol", "ibeseech.rt.v2")
                        .withWebSocketUpgrade(
                            object : WebSocketListener() {
                                override fun onOpen(
                                    webSocket: WebSocket,
                                    response: Response,
                                ) {
                                    webSocket.send("must not be delivered")
                                }
                            },
                        ),
                )
                val socket = transport(server).open(credential)
                try {
                    assertEquals(SocketInput.Invalid, withTimeout(4_000) { socket.input.receive() })
                    assertTrue(withTimeout(4_000) { socket.input.receiveCatching().isClosed })
                } finally {
                    socket.cancel()
                }
            }
        }

    @Test
    fun abortsSaturatedInboundQueueAndIgnoresRetiredSocketFrames() =
        runBlocking {
            withServer { server ->
                val disconnected = CountDownLatch(1)
                server.enqueue(
                    MockResponse()
                        .addHeader("Sec-WebSocket-Protocol", REALTIME_PROTOCOL)
                        .withWebSocketUpgrade(
                            object : WebSocketListener() {
                                override fun onOpen(
                                    webSocket: WebSocket,
                                    response: Response,
                                ) {
                                    repeat(40) { webSocket.send("frame-$it") }
                                }

                                override fun onFailure(
                                    webSocket: WebSocket,
                                    t: Throwable,
                                    response: Response?,
                                ) {
                                    disconnected.countDown()
                                }
                            },
                        ),
                )
                val socket = transport(server).open(credential)
                try {
                    assertTrue(disconnected.await(4, TimeUnit.SECONDS))
                    assertTrue(withTimeout(4_000) { socket.input.receiveCatching().isClosed })
                } finally {
                    socket.cancel()
                }
                server.enqueue(
                    MockResponse()
                        .addHeader("Sec-WebSocket-Protocol", REALTIME_PROTOCOL)
                        .withWebSocketUpgrade(
                            object : WebSocketListener() {
                                override fun onOpen(
                                    webSocket: WebSocket,
                                    response: Response,
                                ) {
                                    webSocket.send("new connection")
                                }
                            },
                        ),
                )
                val next = transport(server).open(credential)
                try {
                    assertEquals(SocketInput.Text("new connection"), withTimeout(4_000) { next.input.receive() })
                    assertTrue(socket.input.receiveCatching().isClosed)
                } finally {
                    next.cancel()
                }
            }
        }

    @Test
    fun approvedBuildConfigurationRejectsOriginAndCredentialOverrides() {
        val approved =
            AppConfiguration.current.apiBaseUrl
                .toASCIIString()
                .trimEnd('/')
        OkHttpRealtimeTransport.forEnvironment(AppConfiguration.current)
        for (invalid in listOf(
            "http://localhost",
            "https://localhost",
            "$approved:444",
            "$approved/?access=fixture",
            "$approved/#fixture",
        )) {
            assertThrows(IllegalArgumentException::class.java) {
                AppConfiguration.fromBuild("development", invalid, "fixture", 1)
            }
        }
    }

    private fun transport(server: MockWebServer) =
        OkHttpRealtimeTransport.loopbackFixture(
            server
                .url("/")
                .newBuilder()
                .host("127.0.0.1")
                .build(),
            OkHttpClient(),
        )

    private suspend fun withServer(block: suspend (MockWebServer) -> Unit) {
        MockWebServer().use { server ->
            server.start(InetAddress.getByName("127.0.0.1"), 0)
            block(server)
        }
    }

    private val credential = RealtimeCredential("fixture", "fixture-token", Instant.now().plusSeconds(60))
}
