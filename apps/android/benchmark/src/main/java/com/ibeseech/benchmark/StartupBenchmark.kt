package com.ibeseech.benchmark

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

    @Test
    fun cold() = measureStartup(StartupMode.COLD)

    @Test
    fun warm() = measureStartup(StartupMode.WARM)

    @Test
    fun hot() = measureStartup(StartupMode.HOT)

    @Test
    fun profileTab() =
        benchmark.measureRepeated(
            packageName = TARGET,
            metrics = listOf(FrameTimingMetric()),
            compilationMode = CompilationMode.Ignore(),
            iterations = iterations,
            setupBlock = {
                startActivityAndWait()
                prepareMemberNavigation()
                val search = By.desc("Search").pkg(TARGET)
                if (!device.hasObject(search)) tapTab("Discover")
                check(device.wait(Until.hasObject(search), 5_000)) { "Discover toolbar did not appear" }
            },
        ) {
            tapTab("Profile")
            val dashboard = Until.hasObject(By.text("Your profile is complete.").pkg(TARGET))
            check(device.wait(dashboard, 5_000)) { "Profile dashboard did not appear" }
        }

    private fun measureStartup(mode: StartupMode) =
        benchmark.measureRepeated(
            packageName = TARGET,
            metrics = listOf(StartupTimingMetric()),
            startupMode = mode,
            compilationMode = CompilationMode.Ignore(),
            iterations = iterations,
            setupBlock = { pressHome() },
        ) {
            startActivityAndWait()
            if (arguments.getString("ibeseech.requireMember") == "true") awaitMemberNavigation()
        }

    private fun MacrobenchmarkScope.tapTab(label: String) {
        val tab = Until.findObject(By.descStartsWith(label).pkg(TARGET))
        checkNotNull(device.wait(tab, 5_000)) { "Requested app tab unavailable" }.click()
    }

    private fun MacrobenchmarkScope.prepareMemberNavigation() {
        val profile = By.desc("Profile").pkg(TARGET)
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
        check(device.wait(Until.hasObject(By.desc("Profile")), 15_000)) { "Authorized member tabs did not become visible" }
    }

    private companion object {
        const val TARGET = "com.ibeseech.app.dev"
    }
}
