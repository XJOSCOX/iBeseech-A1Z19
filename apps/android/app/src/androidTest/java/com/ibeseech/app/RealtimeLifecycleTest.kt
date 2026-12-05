package com.ibeseech.app

import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.ibeseech.app.feature.entry.realtime.RealtimeConnectionManager
import com.ibeseech.app.feature.entry.realtime.RealtimeCredential
import com.ibeseech.app.feature.entry.realtime.RealtimeFeature
import com.ibeseech.app.feature.entry.realtime.RealtimeFeatureWork
import com.ibeseech.app.feature.entry.realtime.RealtimeScope
import com.ibeseech.app.feature.entry.realtime.RealtimeSocket
import com.ibeseech.app.feature.entry.realtime.RealtimeTransport
import com.ibeseech.app.feature.entry.realtime.SocketInput
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

@RunWith(AndroidJUnit4::class)
class RealtimeLifecycleTest {
    @Test
    fun processOwnershipSurvivesActivityRecreationAndDisconnectsInBackground() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val foreground = MutableStateFlow(false)
        val opens = AtomicInteger()
        val cancels = AtomicInteger()
        lateinit var manager: RealtimeConnectionManager
        lateinit var process: Lifecycle
        val observer =
            object : DefaultLifecycleObserver {
                override fun onStart(owner: LifecycleOwner) {
                    foreground.value = true
                }

                override fun onStop(owner: LifecycleOwner) {
                    foreground.value = false
                }
            }
        instrumentation.runOnMainSync {
            process = ProcessLifecycleOwner.get().lifecycle
            process.addObserver(observer)
            manager =
                RealtimeConnectionManager(
                    CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate),
                    MutableStateFlow(RealtimeCredential("fixture", "fixture", Instant.now().plusSeconds(30))),
                    foreground,
                    MutableStateFlow("validated"),
                    RealtimeTransport {
                        opens.incrementAndGet()
                        object : RealtimeSocket {
                            override val input = Channel<SocketInput>(1)
                            private val closed = AtomicBoolean()

                            override fun send(text: String) = false

                            override fun cancel() {
                                if (closed.compareAndSet(false, true)) cancels.incrementAndGet()
                                input.cancel()
                            }
                        }
                    },
                    { false },
                    mapOf(
                        RealtimeScope.Account to
                            object : RealtimeFeature {
                                override suspend fun reconcile(work: RealtimeFeatureWork) = true
                            },
                    ),
                )
        }
        try {
            ActivityScenario.launch(MainActivity::class.java).use { activity ->
                await { opens.get() == 1 }
                activity.recreate()
                instrumentation.waitForIdleSync()
                assertEquals(1, opens.get())
                assertEquals(0, cancels.get())
                activity.moveToState(Lifecycle.State.CREATED)
                await { cancels.get() == 1 }
                activity.moveToState(Lifecycle.State.RESUMED)
                await { opens.get() == 2 }
            }
            await { cancels.get() == 2 }
        } finally {
            instrumentation.runOnMainSync {
                manager.cancel()
                process.removeObserver(observer)
            }
        }
    }

    private fun await(condition: () -> Boolean) {
        val deadline = System.nanoTime() + 5_000_000_000L
        while (!condition() && System.nanoTime() < deadline) Thread.sleep(15)
        assertTrue(condition())
    }
}
