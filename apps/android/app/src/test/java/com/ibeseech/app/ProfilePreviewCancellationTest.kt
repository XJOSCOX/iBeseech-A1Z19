package com.ibeseech.app

import com.ibeseech.app.feature.entry.downloadProfilePreviewFile
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import okhttp3.Call
import okhttp3.MediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody
import okio.Buffer
import okio.Source
import okio.Timeout
import okio.buffer
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.FilterOutputStream
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.coroutines.CoroutineContext

class ProfilePreviewCancellationTest {
    @get:Rule
    val temporary = TemporaryFolder()

    @Test
    fun canceledBeforeHeadersClosesLateResponseWithoutCreatingAFile() =
        runBlocking<Unit> {
            val directory = temporary.newFolder()
            val entered = CompletableDeferred<Unit>()
            val headers = Gate()
            val body = FixtureBody()
            val call =
                fixtureCall(body) {
                    entered.complete(Unit)
                    headers.awaitOpen()
                }
            val pending =
                launch {
                    call.downloadProfilePreviewFile({ directory }, video = false)
                    error("Canceled preview reached the caller")
                }
            try {
                withTimeout(5_000) { entered.await() }
                withTimeout(5_000) { pending.cancelAndJoin() }
                assertTrue(call.isCanceled())
                assertTrue(directory.listFiles().orEmpty().isEmpty())
                assertEquals(0, body.closed.get())
            } finally {
                headers.open()
            }
            withTimeout(5_000) { body.closedSignal.await() }
            assertEquals(1, body.closed.get())
            assertTrue(directory.listFiles().orEmpty().isEmpty())
        }

    @Test
    fun canceledWhileStreamingLeavesOutputOpenUntilCallbackUnwinds() =
        runBlocking<Unit> {
            val directory = temporary.newFolder()
            val secondRead = Gate()
            val reading = CompletableDeferred<Unit>()
            val body =
                FixtureBody(onSecondRead = {
                    reading.complete(Unit)
                    secondRead.awaitOpen()
                })
            val output = CompletableDeferred<TrackedOutput>()
            val call = fixtureCall(body)
            val pending =
                launch {
                    call.downloadProfilePreviewFile({ directory }, video = false) {
                        TrackedOutput(it).also { stream -> output.complete(stream) }
                    }
                    error("Canceled preview reached the caller")
                }
            val stream =
                try {
                    withTimeout(5_000) { reading.await() }
                    withTimeout(5_000) { output.await() }.also {
                        assertEquals(1, it.writes.get())
                        withTimeout(5_000) { pending.cancelAndJoin() }
                        assertTrue(call.isCanceled())
                        assertEquals(0, it.closes.get())
                        assertTrue(it.file.exists())
                    }
                } finally {
                    secondRead.open()
                }
            withTimeout(5_000) { body.closedSignal.await() }
            assertEquals(1, body.closed.get())
            assertEquals(1, stream.closes.get())
            assertEquals(1, stream.writes.get())
            assertTrue(directory.listFiles().orEmpty().isEmpty())
        }

    @Test
    fun canceledDuringWriteDoesNotCloseOrUnlinkTheOutputUnderTheWriter() =
        runBlocking<Unit> {
            val directory = temporary.newFolder()
            val writing = CompletableDeferred<Unit>()
            val gate = Gate()
            val body = FixtureBody()
            val output = CompletableDeferred<TrackedOutput>()
            val call = fixtureCall(body)
            val pending =
                launch {
                    call.downloadProfilePreviewFile({ directory }, video = false) { file ->
                        TrackedOutput(file) {
                            writing.complete(Unit)
                            gate.awaitOpen()
                        }.also { output.complete(it) }
                    }
                    error("Canceled preview reached the caller")
                }
            val stream =
                try {
                    withTimeout(5_000) { writing.await() }
                    withTimeout(5_000) { output.await() }.also {
                        withTimeout(5_000) { pending.cancelAndJoin() }
                        assertTrue(call.isCanceled())
                        assertEquals(0, it.closes.get())
                        assertTrue(it.file.exists())
                    }
                } finally {
                    gate.open()
                }
            withTimeout(5_000) { body.closedSignal.await() }
            assertEquals(1, body.closed.get())
            assertEquals(1, stream.closes.get())
            assertEquals(1, stream.writes.get())
            assertTrue(directory.listFiles().orEmpty().isEmpty())
        }

    @Test
    fun canceledAfterCallbackCompletesDiscardsTheUndeliveredFile() =
        runBlocking<Unit> {
            val directory = temporary.newFolder()
            val body = FixtureBody()
            val caller = QueuedDispatcher()
            val delivered = AtomicBoolean()
            val pending =
                launch(caller) {
                    fixtureCall(body).downloadProfilePreviewFile({ directory }, video = false)
                    delivered.set(true)
                }
            caller.next().run()
            val resumed = caller.next()
            assertEquals(1, body.closed.get())
            assertEquals(1, directory.listFiles().orEmpty().size)
            pending.cancel()
            resumed.run()
            withTimeout(5_000) { pending.join() }
            assertFalse(delivered.get())
            assertTrue(directory.listFiles().orEmpty().isEmpty())
        }

    @Test
    fun successfulTransferClosesBothStreamsAndHandsTheFileToTheCaller() =
        runBlocking<Unit> {
            val directory = temporary.newFolder()
            val body = FixtureBody()
            lateinit var output: TrackedOutput
            val file =
                fixtureCall(body).downloadProfilePreviewFile({ directory }, video = true) {
                    TrackedOutput(it).also { stream -> output = stream }
                }
            try {
                assertEquals(1, body.closed.get())
                assertEquals(1, output.closes.get())
                assertEquals(file, output.file)
                assertTrue(file.name.endsWith(".mp4"))
                assertArrayEquals(byteArrayOf(1, 2), file.readBytes())
            } finally {
                file.delete()
            }
        }

    private fun fixtureCall(
        body: FixtureBody,
        beforeHeaders: () -> Unit = {},
    ): Call =
        OkHttpClient()
            .newBuilder()
            .addInterceptor { chain ->
                beforeHeaders()
                Response
                    .Builder()
                    .request(chain.request())
                    .protocol(Protocol.HTTP_1_1)
                    .code(200)
                    .message("OK")
                    .body(body)
                    .build()
            }.build()
            .newCall(Request.Builder().url("https://fixture.example.test/").build())

    private class FixtureBody(
        onSecondRead: () -> Unit = {},
    ) : ResponseBody() {
        val closed = AtomicInteger()
        val closedSignal = CompletableDeferred<Unit>()
        private val buffered =
            object : Source {
                var reads = 0

                override fun read(
                    sink: Buffer,
                    byteCount: Long,
                ): Long =
                    when (++reads) {
                        1 -> {
                            1L.also { sink.writeByte(1) }
                        }

                        2 -> {
                            1L.also {
                                onSecondRead()
                                sink.writeByte(2)
                            }
                        }

                        else -> {
                            -1
                        }
                    }

                override fun timeout() = Timeout.NONE

                override fun close() {
                    closed.incrementAndGet()
                    closedSignal.complete(Unit)
                }
            }.buffer()

        override fun contentType(): MediaType? = null

        override fun contentLength(): Long = -1

        override fun source() = buffered
    }

    private class TrackedOutput(
        val file: File,
        private val beforeWrite: () -> Unit = {},
    ) : FilterOutputStream(file.outputStream()) {
        val writes = AtomicInteger()
        val closes = AtomicInteger()

        override fun write(
            bytes: ByteArray,
            offset: Int,
            length: Int,
        ) {
            beforeWrite()
            check(closes.get() == 0 && file.exists())
            out.write(bytes, offset, length)
            writes.incrementAndGet()
        }

        override fun close() {
            closes.incrementAndGet()
            super.close()
        }
    }

    private class Gate {
        private val latch = CountDownLatch(1)

        fun awaitOpen() {
            if (!latch.await(10, TimeUnit.SECONDS)) throw IOException("Fixture gate did not open")
        }

        fun open() = latch.countDown()
    }

    private class QueuedDispatcher : CoroutineDispatcher() {
        private val tasks = LinkedBlockingQueue<Runnable>()

        override fun dispatch(
            context: CoroutineContext,
            block: Runnable,
        ) {
            tasks.add(block)
        }

        fun next(): Runnable = checkNotNull(tasks.poll(5, TimeUnit.SECONDS))
    }
}
