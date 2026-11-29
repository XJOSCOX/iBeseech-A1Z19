package com.ibeseech.app

import com.ibeseech.app.navigation.DevelopmentTools
import com.ibeseech.app.navigation.PreviewTab
import kotlinx.serialization.SerialName
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class PreviewRoutesTest {
    @Test
    fun orderedTabsUseStableTypedRouteIds() {
        assertEquals(
            listOf("preview-discover", "preview-likes", "preview-events", "preview-chats", "preview-profile"),
            PreviewTab.entries.map {
                it.route.javaClass
                    .getAnnotation(SerialName::class.java)
                    ?.value
            },
        )
    }

    @Test
    fun discoverIsDefaultAndToolsAreOutsideTheMemberTabs() {
        assertEquals(PreviewTab.DISCOVER, PreviewTab.default)
        assertFalse(PreviewTab.entries.any { it.route == DevelopmentTools })
    }

    @Test
    fun tabMetadataHasIndependentTitleDescriptionAndIconResources() {
        for (ids in listOf(
            PreviewTab.entries.map { it.title },
            PreviewTab.entries.map { it.description },
            PreviewTab.entries.map { it.icon },
        )) {
            assertEquals(5, ids.toSet().size)
        }
    }
}
