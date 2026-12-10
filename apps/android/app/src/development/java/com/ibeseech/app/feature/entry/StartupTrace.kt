package com.ibeseech.app.feature.entry

import android.os.Trace
import java.util.concurrent.atomic.AtomicInteger

private val startupTraceCookie = AtomicInteger()

internal suspend fun <T> traceStartup(
    section: String,
    work: suspend () -> T,
): T {
    if (!Trace.isEnabled()) return work()
    val cookie = startupTraceCookie.incrementAndGet()
    Trace.beginAsyncSection(section, cookie)
    try {
        return work()
    } finally {
        Trace.endAsyncSection(section, cookie)
    }
}

internal class StartupHttpTrace(
    private val operation: String,
) {
    private val cookie = startupTraceCookie.incrementAndGet()
    private var phase: String? = null

    fun stage(name: String) {
        end()
        phase = "IB HTTP $operation $name"
        Trace.beginAsyncSection(checkNotNull(phase), cookie)
    }

    fun end() {
        phase?.let { Trace.endAsyncSection(it, cookie) }
        phase = null
    }
}

internal fun markStartupTrace(section: String) {
    if (!Trace.isEnabled()) return
    Trace.beginSection(section)
    Trace.endSection()
}
