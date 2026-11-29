package com.ibeseech.app.navigation

import androidx.navigation.NavController
import androidx.navigation.NavDestination
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavDestination.Companion.hierarchy
import androidx.navigation.NavGraph.Companion.findStartDestination

internal fun NavDestination?.previewTab(): PreviewTab? =
    PreviewTab.entries.firstOrNull { tab ->
        this?.hierarchy?.any { destination -> destination.hasRoute(tab.route::class) } == true
    }

internal fun NavController.selectPreviewTab(tab: PreviewTab) {
    val selected = currentDestination.previewTab() ?: return
    if (selected == tab || graph.none { it.hasRoute(tab.route::class) }) return
    navigate(tab.route) {
        popUpTo(graph.findStartDestination().id) { saveState = true }
        launchSingleTop = true
        restoreState = true
    }
}

internal fun NavController.openDevelopmentTools() {
    if (currentDestination.previewTab() == null || graph.none { it.hasRoute<DevelopmentTools>() }) return
    navigate(DevelopmentTools) { launchSingleTop = true }
}
