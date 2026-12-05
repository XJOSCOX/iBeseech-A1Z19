package com.ibeseech.app

import com.ibeseech.app.feature.entry.HttpEntryAuthApi
import com.ibeseech.app.feature.entry.realtime.OkHttpRealtimeTransport
import com.ibeseech.app.feature.entry.realtime.RealtimeConnectionManager
import com.ibeseech.app.feature.entry.realtime.RealtimeCredential
import com.ibeseech.app.feature.entry.realtime.RealtimeFeature
import com.ibeseech.app.feature.entry.realtime.RealtimeFeatureWork
import com.ibeseech.app.feature.entry.realtime.RealtimeMessage
import com.ibeseech.app.feature.entry.realtime.RealtimeScope
import com.ibeseech.app.feature.entry.realtime.RealtimeSocket
import com.ibeseech.app.feature.entry.realtime.RealtimeTransport
import com.ibeseech.app.feature.entry.realtime.RealtimeWire
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import java.time.Instant
import java.util.concurrent.atomic.AtomicInteger

class RealtimeBackendFixtureTest {
    @Test
    fun acceptedBuild18NegotiatesAndDeliversDurableReceiptAfterAnAuthoritativeRead() =
        runBlocking {
            val fixture = System.getenv("IBESEECH_RT3_FIXTURE_URL")
            assumeTrue(fixture != null)
            val origin = checkNotNull(fixture).toHttpUrl()
            require(origin.host == "127.0.0.1")
            val secret = checkNotNull(System.getenv("IBESEECH_RT3_FIXTURE_ACCESS"))
            val expected = checkNotNull(System.getenv("IBESEECH_RT3_FIXTURE_SESSION"))
            val output = File(checkNotNull(System.getenv("IBESEECH_RT3_FIXTURE_PROOF")))
            val client =
                OkHttpClient
                    .Builder()
                    .followRedirects(false)
                    .retryOnConnectionFailure(false)
                    .build()
            val transport = OkHttpRealtimeTransport.loopbackFixture(origin, client)
            val rest = HttpEntryAuthApi(origin, client)
            val frames = AtomicInteger()
            val synchronized = CompletableDeferred<Long>()
            val delivered = CompletableDeferred<Long>()
            val attempts = AtomicInteger()
            val started = System.nanoTime()
            val foreground = MutableStateFlow(true)
            val manager =
                RealtimeConnectionManager(
                    this,
                    MutableStateFlow(RealtimeCredential(expected, secret, Instant.now().plusSeconds(100))),
                    foreground,
                    MutableStateFlow("loopback"),
                    RealtimeTransport { credential ->
                        attempts.incrementAndGet()
                        val socket = transport.open(credential)
                        object : RealtimeSocket by socket {
                            override fun send(text: String): Boolean {
                                frames.incrementAndGet()
                                if (text.contains("sync.complete")) synchronized.complete(System.nanoTime() - started)
                                return socket.send(text)
                            }
                        }
                    },
                    { false },
                    mapOf(
                        RealtimeScope.Account to
                            object : RealtimeFeature {
                                override suspend fun reconcile(work: RealtimeFeatureWork) = rest.restore(secret).sessionId == work.sessionId

                                override suspend fun durable(
                                    work: RealtimeFeatureWork,
                                    event: RealtimeMessage.Durable,
                                ): Boolean {
                                    if (work.sessionId != expected) return false
                                    return work.commitIfCurrent { delivered.complete(event.revision) }
                                }
                            },
                    ),
                )
            try {
                val connected = withTimeout(12_000) { synchronized.await() }
                output.writeText("ready")
                val ordinal = withTimeout(45_000) { delivered.await() }
                assertEquals(1L, ordinal)
                withTimeout(4_000) { while (frames.get() < 3) delay(10) }
                val controls = frames.get()
                output.writeText("idle")
                delay(33_000)
                assertEquals(controls, frames.get())
                assertEquals(1, attempts.get())

                val sample =
                    """{"v":1,"kind":"event","type":"account.changed","at":"2026-12-05T13:00:00Z",
                      "id":"00000000-0000-4000-8000-000000000121","stream":"00000000-0000-4000-8000-000000000122",
                      "epoch":"00000000-0000-4000-8000-000000000123","revision":"1","payload":{}}"""
                repeat(1_000) { RealtimeWire.parse(sample) }
                val memory = Runtime.getRuntime()
                val heapBefore = memory.totalMemory() - memory.freeMemory()
                val parseStarted = System.nanoTime()
                repeat(10_000) { assertTrue(RealtimeWire.parse(sample) is RealtimeMessage.Durable) }
                val parseElapsed = System.nanoTime() - parseStarted
                val heapDelta = memory.totalMemory() - memory.freeMemory() - heapBefore
                output.writeText(
                    buildJsonObject {
                        put("readyMs", connected / 1e6)
                        put("idleSeconds", 33)
                        put("idleApplicationFrames", 0)
                        put("connections", attempts.get())
                        put("durableRevision", ordinal)
                        put("parseSamples", 10_000)
                        put("parseMeanMicros", parseElapsed / 1e7)
                        put("parseHeapDeltaBytes", heapDelta)
                    }.toString(),
                )
            } finally {
                foreground.value = false
                manager.cancel()
            }
        }
}
