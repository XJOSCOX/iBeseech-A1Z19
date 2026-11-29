package com.ibeseech.app

import com.ibeseech.app.core.network.client.HealthHttpClient
import com.ibeseech.app.core.network.model.DiagnosticCategory
import com.ibeseech.app.core.network.model.HealthState
import com.ibeseech.app.data.repository.HealthRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Request
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.io.IOException
import java.util.concurrent.TimeUnit

class HealthRepositoryTest {
    @get:Rule
    val server = MockWebServer()

    private val origin = "https://health.example.invalid/".toHttpUrl()
    private val requestId = "6d76b601-8b86-4a44-9b04-4d795f99e437"

    @Test
    fun requestsAllThreeEndpointsAndValidatesTheirStatuses() =
        runBlocking {
            enqueueReady()
            val repo = repository()
            repo.check()
            val state = repo.state.value
            assertEquals(HealthState.AVAILABLE, state.state)
            assertTrue(state.reachable)
            assertEquals(true, state.live)
            assertEquals(true, state.ready)
            assertEquals(requestId, state.diagnostic?.requestId)
            assertEquals(listOf("/health", "/health/live", "/health/ready"), List(3) { server.takeRequest().path })
        }

    @Test
    fun serverCanBeReachableAndLiveWithoutReadiness() =
        runBlocking {
            server.enqueue(json("""{"status":"alive"}"""))
            server.enqueue(json("""{"status":"alive"}"""))
            server.enqueue(
                json(
                    """{"statusCode":503,"code":"SERVICE_UNAVAILABLE","messageKey":"service_unavailable","message":"Service unavailable.","requestId":"$requestId","retryable":false}""",
                    503,
                ),
            )
            val repo = repository()
            repo.check()
            assertEquals(HealthState.NOT_READY, repo.state.value.state)
            assertTrue(repo.state.value.reachable)
            assertEquals(true, repo.state.value.live)
            assertEquals(false, repo.state.value.ready)
        }

    @Test
    fun unexpectedStatusTerminatesProbe() =
        runBlocking {
            server.enqueue(json("""{"status":"alive"}""", 201))
            val repo = repository()
            repo.check()
            assertEquals(HealthState.UNEXPECTED_RESPONSE, repo.state.value.state)
            assertNull(repo.state.value.ready)
            assertEquals(1, server.requestCount)
        }

    @Test
    fun invalidJsonMissingStatusAndUnexpectedValueAreRejected() =
        runBlocking {
            val repo = repository()
            for (body in listOf("{", "{}", """{"status":"ready"}""", """{"status":42}""")) {
                server.enqueue(json(body))
                repo.check()
                assertEquals(
                    DiagnosticCategory.PAYLOAD,
                    repo.state.value.diagnostic
                        ?.category,
                )
            }
            assertEquals(4, server.requestCount)
        }

    @Test
    fun responseSizeIsBounded() =
        runBlocking {
            server.enqueue(json(" ".repeat(16_385)).setChunkedBody(" ".repeat(16_385), 128))
            val repo = repository()
            repo.check()
            assertEquals(
                DiagnosticCategory.PAYLOAD,
                repo.state.value.diagnostic
                    ?.category,
            )
            assertEquals(1, server.requestCount)
        }

    @Test
    fun connectionFailureIsNotAReadinessResult() =
        runBlocking {
            val repo = repository(failConnection = true)
            repo.check()
            assertEquals(HealthState.CONNECTION_FAILED, repo.state.value.state)
            assertFalse(repo.state.value.reachable)
        }

    @Test
    fun timeoutIsClassifiedWithoutRetry() =
        runBlocking {
            server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE))
            val repo = repository(timeoutMillis = 500)
            repo.check()
            assertEquals(HealthState.TIMED_OUT, repo.state.value.state)
            assertEquals(1, server.requestCount)
        }

    @Test
    fun cancellationAndConcurrentChecksDoNotQueueRequests() =
        runBlocking {
            server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE))
            val repo = repository()
            val running = launch(Dispatchers.Default) { repo.check() }
            assertEquals("/health", server.takeRequest(3, TimeUnit.SECONDS)?.path)
            repo.check()
            assertEquals(1, server.requestCount)
            running.cancelAndJoin()
            assertEquals(HealthState.IDLE, repo.state.value.state)
            enqueueReady()
            repo.check()
            assertEquals(HealthState.AVAILABLE, repo.state.value.state)
            assertEquals(4, server.requestCount)
        }

    @Test
    fun rejectsCleartextAndExternalHostsBeforeConnecting() {
        val client = HealthHttpClient.builder(origin).build()
        for (url in listOf("http://health.example.invalid/health", "https://other.example.invalid/health")) {
            assertThrows(IOException::class.java) {
                client.newCall(Request.Builder().url(url).build()).execute().close()
            }
        }
        assertEquals(0, server.requestCount)
    }

    @Test
    fun neverFollowsRedirects() =
        runBlocking {
            for (target in listOf("https://elsewhere.example.invalid/health", "/health/live", "http://health.example.invalid/health")) {
                server.enqueue(MockResponse().setResponseCode(302).addHeader("Location", target))
                val repo = repository()
                repo.check()
                assertEquals(
                    302,
                    repo.state.value.diagnostic
                        ?.status,
                )
            }
            assertEquals(3, server.requestCount)
        }

    @Test
    fun retryAfterBlocksManualRequestsUntilWindowEnds() =
        runBlocking {
            var now = 0L
            val repo = repository(nanoTime = { now })
            server.enqueue(json("{}", 429).addHeader("Retry-After", "2"))
            repo.check()
            repo.check()
            assertEquals(1, server.requestCount)
            now = TimeUnit.SECONDS.toNanos(2)
            enqueueReady()
            repo.check()
            assertEquals(4, server.requestCount)
            assertEquals(HealthState.AVAILABLE, repo.state.value.state)
        }

    @Test
    fun zeroRetryAfterDoesNotTriggerOkHttpFollowUp() =
        runBlocking {
            server.enqueue(json("{}", 503).addHeader("Retry-After", "00"))
            server.enqueue(json("""{"status":"alive"}"""))
            val repo = repository()
            repo.check()
            assertEquals(1, server.requestCount)
            assertEquals(
                503,
                repo.state.value.diagnostic
                    ?.status,
            )
        }

    @Test
    fun diagnosticsExcludeUntrustedIdentifiersAndBodies() =
        runBlocking {
            server.enqueue(json("""{"message":"private-marker"}""", 403).setHeader("X-Request-Id", "private-marker"))
            val repo = repository()
            repo.check()
            assertNull(
                repo.state.value.diagnostic
                    ?.requestId,
            )
            assertFalse(
                repo.state.value
                    .toString()
                    .contains("private-marker"),
            )
        }

    private fun repository(
        failConnection: Boolean = false,
        timeoutMillis: Long = 5_000,
        nanoTime: () -> Long = System::nanoTime,
    ): HealthRepository {
        val client =
            HealthHttpClient
                .builder(origin)
                .callTimeout(timeoutMillis, TimeUnit.MILLISECONDS)
                .addInterceptor { chain ->
                    if (failConnection) throw IOException("synthetic failure")
                    val request = chain.request()
                    chain.proceed(request.newBuilder().url(server.url(request.url.encodedPath)).build())
                }.build()
        return HealthRepository(HealthHttpClient.retrofit(origin, client), nanoTime)
    }

    private fun enqueueReady() {
        server.enqueue(json("""{"status":"alive"}"""))
        server.enqueue(json("""{"status":"alive"}"""))
        server.enqueue(json("""{"status":"ready"}"""))
    }

    private fun json(
        body: String,
        code: Int = 200,
    ): MockResponse =
        MockResponse()
            .setResponseCode(code)
            .setBody(body)
            .addHeader("Content-Type", "application/json")
            .addHeader("X-Request-Id", requestId)
}
