package com.ibeseech.benchmark

import android.graphics.Point
import androidx.benchmark.macro.BaselineProfileMode
import androidx.benchmark.macro.CompilationMode
import androidx.benchmark.macro.ExperimentalMacrobenchmarkApi
import androidx.benchmark.macro.FrameTimingMetric
import androidx.benchmark.macro.MacrobenchmarkScope
import androidx.benchmark.macro.StartupMode
import androidx.benchmark.macro.StartupTimingMetric
import androidx.benchmark.macro.junit4.MacrobenchmarkRule
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Until
import org.junit.Rule
import org.junit.Test

@OptIn(ExperimentalMacrobenchmarkApi::class)
class StartupBenchmark {
    @get:Rule
    val benchmark = MacrobenchmarkRule()

    private val arguments = InstrumentationRegistry.getArguments()
    private val iterations = arguments.getString("ibeseech.iterations")?.toInt() ?: 5
    private val compilation =
        when (arguments.getString("ibeseech.compilation")) {
            null, "installed" -> CompilationMode.Ignore()
            "none" -> CompilationMode.None()
            "baseline" -> CompilationMode.Partial(baselineProfileMode = BaselineProfileMode.Require, warmupIterations = 0)
            else -> error("Unsupported compilation mode")
        }

    @Test
    fun cold() = measureStartup(StartupMode.COLD)

    @Test
    fun warm() = measureStartup(StartupMode.WARM)

    @Test
    fun hot() = measureStartup(StartupMode.HOT)

    @Test
    fun profileTab() {
        lateinit var profileCenter: Point
        benchmark.measureRepeated(
            packageName = TARGET,
            metrics = listOf(FrameTimingMetric()),
            compilationMode = compilation,
            iterations = iterations,
            setupBlock = {
                startActivityAndWait()
                prepareMemberNavigation()
                val events = Until.hasObject(By.res("member-placeholder-Events").pkg(TARGET))
                tapTab("Events")
                check(device.wait(events, 5_000)) { "Events placeholder did not appear" }
                val profile = Until.findObject(By.res("member-tab-Profile").pkg(TARGET))
                profileCenter = checkNotNull(device.wait(profile, 5_000)).visibleCenter
            },
        ) {
            check(device.click(profileCenter.x, profileCenter.y)) { "Profile input was not delivered" }
            val dashboard = Until.hasObject(By.res("member-dashboard").pkg(TARGET))
            check(device.wait(dashboard, 5_000)) { "Profile dashboard did not appear" }
        }
    }

    @Test
    fun discoverScroll() =
        benchmark.measureRepeated(
            packageName = TARGET,
            metrics = listOf(FrameTimingMetric()),
            compilationMode = compilation,
            iterations = iterations,
            setupBlock = {
                startActivityAndWait()
                prepareMemberNavigation()
                if (!device.hasObject(By.res("discovery-open-search"))) tapTab("Discover")
                val portrait = Until.findObject(By.res("discovery-swipe-profile").pkg(TARGET))
                checkNotNull(device.wait(portrait, 10_000)) { "An eligible Discover card is required" }
            },
        ) {
            val card = checkNotNull(device.findObject(By.res("discovery-swipe-profile").pkg(TARGET)))
            val bounds = card.visibleBounds
            val startY = bounds.top + bounds.height() * 3 / 4
            val endY = bounds.top + bounds.height() / 4
            check(device.swipe(bounds.centerX(), startY, bounds.centerX(), endY, 20))
            device.waitForIdle()
        }

    private fun measureStartup(mode: StartupMode) =
        benchmark.measureRepeated(
            packageName = TARGET,
            metrics = listOf(StartupTimingMetric()),
            startupMode = mode,
            compilationMode = compilation,
            iterations = iterations,
            setupBlock = { pressHome() },
        ) {
            startActivityAndWait()
            if (arguments.getString("ibeseech.requireMember") == "true") awaitMemberNavigation()
        }

    private fun MacrobenchmarkScope.tapTab(label: String) {
        val tab = Until.findObject(By.res("member-tab-$label").pkg(TARGET))
        checkNotNull(device.wait(tab, 5_000)) { "Requested app tab unavailable" }.click()
    }

    private fun MacrobenchmarkScope.prepareMemberNavigation() {
        val profile = By.res("member-tab-Profile").pkg(TARGET)
        val tripPrompt = By.text("Are you traveling?").pkg(TARGET)
        repeat(3) {
            if (device.wait(Until.hasObject(profile), 5_000)) return
            if (device.hasObject(tripPrompt)) {
                device.findObject(By.text("Done").pkg(TARGET))?.click()
            }
        }
        error("Authorized member tabs did not become visible")
    }

    private fun MacrobenchmarkScope.awaitMemberNavigation() {
        check(device.wait(Until.hasObject(By.res("member-tab-Profile")), 15_000)) { "Authorized member tabs did not become visible" }
    }

    private companion object {
        const val TARGET = "com.ibeseech.app.dev"
    }
}
