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
