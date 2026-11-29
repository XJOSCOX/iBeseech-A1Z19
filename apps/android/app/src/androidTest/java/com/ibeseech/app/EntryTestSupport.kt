package com.ibeseech.app

import androidx.compose.ui.test.isDisplayed
import androidx.compose.ui.test.junit4.ComposeTestRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo

internal fun ComposeTestRule.hasEntryNode(tag: String): Boolean = onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()

internal fun ComposeTestRule.clickEntry(tag: String) {
    val node = onNodeWithTag(tag)
    if (!node.isDisplayed()) node.performScrollTo()
    node.performClick()
}

internal fun ComposeTestRule.openDashboard() {
    waitUntil(timeoutMillis = 10_000) { hasEntryNode("entry-welcome") || hasEntryNode("entry-login") }
    if (hasEntryNode("entry-welcome")) {
        clickEntry("entry-agree-terms")
        clickEntry("entry-acknowledge-privacy")
        clickEntry("entry-continue")
    }
    waitUntil(timeoutMillis = 10_000) { hasEntryNode("entry-login") }
    clickEntry("entry-settings")
    clickEntry("entry-open-preview")
}
