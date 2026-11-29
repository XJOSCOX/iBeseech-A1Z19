package com.ibeseech.app.navigation

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.navigation
import androidx.navigation.compose.rememberNavController
import com.ibeseech.app.DevelopmentShowcase
import com.ibeseech.app.R
import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import com.ibeseech.app.feature.preview.FeaturePlaceholder

@Composable
internal fun PreviewNavigation(
    modifier: Modifier,
    configuration: AppConfiguration,
    resetWelcome: (() -> Unit)? = null,
) {
    val controller = rememberNavController()
    val entry by controller.currentBackStackEntryAsState()
    val destination = entry?.destination
    val selected = destination.previewTab()
    val toolsOpen = destination?.hasRoute<DevelopmentTools>() == true

    Scaffold(
        modifier = modifier.fillMaxSize(),
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        topBar = {
            Column(Modifier.padding(horizontal = DesignTokens.gap)) {
                Text(stringResource(R.string.app_name), style = MaterialTheme.typography.titleMedium)
                if (toolsOpen) {
                    FoundationTextButton(
                        stringResource(R.string.nav_return),
                        { controller.popBackStack() },
                        modifier = Modifier.testTag("preview-return"),
                    )
                } else if (selected != null) {
                    FoundationTextButton(
                        stringResource(R.string.nav_tools),
                        controller::openDevelopmentTools,
                        modifier = Modifier.testTag("preview-open-tools"),
                    )
                }
            }
        },
        bottomBar = {
            if (selected != null) PreviewTabBar(selected, controller::selectPreviewTab)
        },
    ) { padding ->
        NavHost(
            navController = controller,
            startDestination = PreviewTab.default.route,
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            previewTab<DiscoverTab, DiscoverHome>(PreviewTab.DISCOVER, DiscoverHome)
            previewTab<LikesTab, LikesHome>(PreviewTab.LIKES, LikesHome)
            previewTab<EventsTab, EventsHome>(PreviewTab.EVENTS, EventsHome)
            previewTab<ChatsTab, ChatsHome>(PreviewTab.CHATS, ChatsHome)
            previewTab<ProfileTab, ProfileHome>(PreviewTab.PROFILE, ProfileHome)
            composable<DevelopmentTools> { DevelopmentShowcase(Modifier, configuration, resetWelcome) }
        }
    }
}

private inline fun <reified Graph : PreviewRoute, reified Home : Any> NavGraphBuilder.previewTab(
    tab: PreviewTab,
    home: Home,
) {
    navigation<Graph>(startDestination = home) {
        composable<Home> { FeaturePlaceholder(tab.title, tab.description, tab.icon) }
    }
}
