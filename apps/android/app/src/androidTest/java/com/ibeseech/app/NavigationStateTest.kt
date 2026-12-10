package com.ibeseech.app

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.isDisplayed
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.Density
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.navigation
import androidx.navigation.compose.rememberNavController
import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.designsystem.tokens.DarkColors
import com.ibeseech.app.core.designsystem.tokens.LightColors
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.feature.entry.MemberNavigationLayout
import com.ibeseech.app.feature.entry.MemberPage
import com.ibeseech.app.navigation.DiscoverHome
import com.ibeseech.app.navigation.DiscoverTab
import com.ibeseech.app.navigation.EventsHome
import com.ibeseech.app.navigation.EventsTab
import com.ibeseech.app.navigation.LikesHome
import com.ibeseech.app.navigation.LikesTab
import com.ibeseech.app.navigation.PreviewNavigation
import com.ibeseech.app.navigation.PreviewTab
import com.ibeseech.app.navigation.selectPreviewTab
import kotlinx.serialization.Serializable
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class NavigationStateTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun memberNavUsesThemeIconColorsAndRespondsToTouch() {
        val dark = mutableStateOf(false)
        val selected = mutableStateOf(MemberPage.Discover)
        compose.setContent {
            val current = LocalDensity.current
            CompositionLocalProvider(LocalDensity provides Density(current.density, fontScale = 1.6f)) {
                IbeseechTheme(dark = dark.value) {
                    MemberNavigationLayout(selected.value, onSelect = { selected.value = it }) {}
                }
            }
        }

        val tabs =
            listOf(
                "Discover" to MemberPage.Discover,
                "Events" to MemberPage.Events,
                "Likes" to MemberPage.Likes,
                "Chat" to MemberPage.Chat,
                "Profile" to MemberPage.Dashboard,
            )

        fun iconArea(
            tab: String,
            color: Int,
        ): Int {
            val pixels = compose.onNodeWithTag("member-tab-icon-$tab", useUnmergedTree = true).captureToImage().toPixelMap()
            return (0 until pixels.height).sumOf { y ->
                (0 until pixels.width).count { x -> pixels[x, y].toArgb() == color }
            }
        }

        listOf(false to LightColors, true to DarkColors).forEach { (darkTheme, colors) ->
            compose.runOnIdle { dark.value = darkTheme }
            val bar = compose.onNodeWithTag("member-navigation").captureToImage().toPixelMap()
            assertEquals("Navigation background (dark=$darkTheme)", colors.surfaceContainer.toArgb(), bar[bar.width / 2, 0].toArgb())
            tabs.forEachIndexed { index, (tab, page) ->
                compose
                    .onNodeWithTag("member-tab-$tab")
                    .assertContentDescriptionEquals(tab)
                    .performClick()
                    .assertIsSelected()
                compose.runOnIdle { assertEquals(page, selected.value) }
                compose.onNodeWithText(tab).assertDoesNotExist()
                assertTrue("Missing active color for $tab (dark=$darkTheme)", iconArea(tab, colors.primary.toArgb()) > 0)
                val inactiveTab = tabs[(index + 1) % tabs.size].first
                assertTrue(
                    "Missing inactive color for $inactiveTab (dark=$darkTheme)",
                    iconArea(inactiveTab, colors.onSurfaceVariant.toArgb()) > 0,
                )
            }
        }

        compose.runOnIdle {
            dark.value = false
            selected.value = MemberPage.Discover
        }
        val discover = compose.onNodeWithTag("member-tab-Discover")
        val activeColor = LightColors.primary.toArgb()

        val restingArea = iconArea("Discover", activeColor)
        discover.performTouchInput { down(center) }
        val pressedArea =
            try {
                iconArea("Discover", activeColor)
            } finally {
                discover.performTouchInput { up() }
            }
        assertTrue("The icon should compress while held", pressedArea in 1 until restingArea)
        assertTrue("The icon should return to its active size on release", iconArea("Discover", activeColor) > pressedArea)
    }

    @Test
    fun savedStateRestoresSelectedTab() {
        val restoration = StateRestorationTester(compose)
        restoration.setContent { IbeseechTheme(dark = false) { PreviewNavigation(Modifier, AppConfiguration.current) } }
        select(PreviewTab.EVENTS)
        restoration.emulateSavedInstanceStateRestore()
        compose.onNodeWithTag("preview-tab-EVENTS").assertIsSelected()
    }

    @Test
    fun tabSelectionSurvivesThemeAndLocaleChangesAtLargeFontScale() {
        val dark = mutableStateOf(false)
        val language = mutableStateOf(AppLanguage.ENGLISH)
        compose.setContent {
            val current = LocalDensity.current
            CompositionLocalProvider(LocalDensity provides Density(current.density, fontScale = 1.6f)) {
                FoundationLocale(
                    language.value,
                ) { IbeseechTheme(dark = dark.value) { PreviewNavigation(Modifier, AppConfiguration.current) } }
            }
        }
        select(PreviewTab.CHATS)
        compose.runOnIdle {
            dark.value = true
            language.value = AppLanguage.HAITIAN_CREOLE
        }
        compose.onNodeWithTag("preview-tab-CHATS").assertIsSelected()
        compose.onNodeWithText("Apèsi kote ou pral jwenn konvèsasyon yo.").assertExists()
    }

    @Test
    fun isolatedNestedStacksRestoreIndependentlyAndIgnoreUnavailableTab() {
        lateinit var controller: NavHostController
        compose.setContent {
            IbeseechTheme {
                controller = rememberNavController()
                NavHost(controller, startDestination = DiscoverTab) {
                    navigation<DiscoverTab>(startDestination = DiscoverHome) {
                        composable<DiscoverHome> {}
                    }
                    navigation<LikesTab>(startDestination = LikesHome) {
                        composable<LikesHome> {}
                        composable<LikesFixtureDetail> {}
                    }
                    navigation<EventsTab>(startDestination = EventsHome) {
                        composable<EventsHome> {}
                        composable<EventsFixtureDetail> {}
                    }
                }
            }
        }
        compose.runOnIdle {
            controller.selectPreviewTab(PreviewTab.LIKES)
            controller.navigate(LikesFixtureDetail)
            controller.selectPreviewTab(PreviewTab.EVENTS)
            controller.navigate(EventsFixtureDetail)
            controller.selectPreviewTab(PreviewTab.LIKES)
            assertTrue(controller.currentDestination?.hasRoute<LikesFixtureDetail>() == true)
            controller.selectPreviewTab(PreviewTab.EVENTS)
            assertTrue(controller.currentDestination?.hasRoute<EventsFixtureDetail>() == true)
            controller.selectPreviewTab(PreviewTab.PROFILE)
            assertTrue(controller.currentDestination?.hasRoute<EventsFixtureDetail>() == true)
            assertTrue(controller.popBackStack())
            assertTrue(controller.currentDestination?.hasRoute<EventsHome>() == true)
        }
    }

    private fun select(tab: PreviewTab) {
        val node = compose.onNodeWithTag("preview-tab-" + tab.name)
        if (!node.isDisplayed()) node.performScrollTo()
        node.performClick()
    }

    @Serializable private data object LikesFixtureDetail

    @Serializable private data object EventsFixtureDetail
}
