package com.ibeseech.app.feature.entry

import androidx.activity.compose.BackHandler
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.tappableElement
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsBottomHeight
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.text.style.TextAlign
import com.ibeseech.app.LocalMemberSystemNavigation
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.tokens.DesignTokens

private enum class MemberTab(
    val page: MemberPage,
    val title: Int,
    val activeIcon: Int,
    val inactiveIcon: Int,
) {
    Discover(
        MemberPage.Discover,
        R.string.discovery_discover,
        R.drawable.member_nav_discover_active,
        R.drawable.member_nav_discover_inactive,
    ),
    Events(
        MemberPage.Events,
        R.string.nav_events,
        R.drawable.member_nav_events_active,
        R.drawable.member_nav_events_inactive,
    ),
    Likes(
        MemberPage.Likes,
        R.string.nav_likes,
        R.drawable.member_nav_likes_active,
        R.drawable.member_nav_likes_inactive,
    ),
    Chat(
        MemberPage.Chat,
        R.string.nav_chats,
        R.drawable.member_nav_chats_active,
        R.drawable.member_nav_chats_inactive,
    ),
    Profile(
        MemberPage.Dashboard,
        R.string.nav_profile,
        R.drawable.member_nav_profile_active,
        R.drawable.member_nav_profile_inactive,
    ),
    ;

    fun icon(active: Boolean): Int = if (active) activeIcon else inactiveIcon
}

@Composable
internal fun MemberNavigationLayout(
    selected: MemberPage,
    onSelect: (MemberPage) -> Unit,
    content: @Composable () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val setMemberEdgeToEdge = LocalMemberSystemNavigation.current
    DisposableEffect(setMemberEdgeToEdge) {
        setMemberEdgeToEdge(true)
        onDispose { setMemberEdgeToEdge(false) }
    }
    val systemNavigationScrim =
        remember(colors.surface) {
            Brush.verticalGradient(
                listOf(
                    colors.surface.copy(alpha = MemberNavigationStyle.SYSTEM_NAV_ALPHA_TOP),
                    colors.surface.copy(alpha = MemberNavigationStyle.SYSTEM_NAV_ALPHA_BOTTOM),
                ),
            )
        }
    Box(Modifier.fillMaxSize().background(colors.surface).semantics { testTagsAsResourceId = true }) {
        content()
        Box(
            Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .windowInsetsBottomHeight(WindowInsets.tappableElement)
                .background(systemNavigationScrim),
        )
        Box(
            modifier =
                Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal))
                    .padding(horizontal = MemberNavigationStyle.sideGap, vertical = MemberNavigationStyle.verticalGap),
            contentAlignment = Alignment.Center,
        ) {
            Surface(
                modifier = Modifier.widthIn(max = MemberNavigationStyle.maxWidth).fillMaxWidth(),
                shape = MemberNavigationStyle.barShape,
                color = colors.surfaceContainer.copy(alpha = MemberNavigationStyle.BAR_ALPHA),
                border = BorderStroke(MemberNavigationStyle.borderWidth, colors.outlineVariant),
                shadowElevation = MemberNavigationStyle.elevation,
            ) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(MemberNavigationStyle.barInset)
                        .selectableGroup()
                        .testTag("member-navigation"),
                ) {
                    MemberTab.entries.forEach { tab ->
                        val active = selected == tab.page || (selected == MemberPage.Search && tab == MemberTab.Discover)
                        val name = stringResource(tab.title)
                        val interactions = remember { MutableInteractionSource() }
                        val pressed by interactions.collectIsPressedAsState()
                        Column(
                            Modifier
                                .weight(1f)
                                .heightIn(min = DesignTokens.touchTarget)
                                .testTag("member-tab-${tab.name}")
                                .semantics { contentDescription = name }
                                .background(
                                    if (active) {
                                        colors.primary.copy(alpha = MemberNavigationStyle.ACTIVE_BACKGROUND_ALPHA)
                                    } else {
                                        Color.Transparent
                                    },
                                    MemberNavigationStyle.itemShape,
                                ).selectable(
                                    selected = active,
                                    interactionSource = interactions,
                                    indication = null,
                                    role = Role.Tab,
                                    onClick = {
                                        if (selected != tab.page) {
                                            if (tab == MemberTab.Profile) markStartupTrace("IB Profile selected")
                                            onSelect(tab.page)
                                        }
                                    },
                                ),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(MemberNavigationStyle.indicatorGap, Alignment.CenterVertically),
                        ) {
                            val iconScale by animateFloatAsState(
                                targetValue =
                                    when {
                                        pressed -> MemberNavigationStyle.PRESSED_ICON_SCALE
                                        active -> MemberNavigationStyle.ACTIVE_ICON_SCALE
                                        else -> 1f
                                    },
                                animationSpec = if (pressed) MemberNavigationStyle.pressMotion else MemberNavigationStyle.releaseMotion,
                                label = "Member tab icon scale",
                            )
                            Crossfade(
                                targetState = active,
                                modifier =
                                    Modifier
                                        .size(MemberNavigationStyle.iconSize)
                                        .testTag("member-tab-icon-${tab.name}")
                                        .graphicsLayer {
                                            scaleX = iconScale
                                            scaleY = iconScale
                                            translationY = (1f - iconScale) * MemberNavigationStyle.iconTravel.toPx()
                                        },
                                animationSpec = MemberNavigationStyle.artworkMotion,
                                label = "Member tab icon artwork",
                            ) { selectedIcon ->
                                Icon(
                                    painterResource(tab.icon(selectedIcon)),
                                    contentDescription = null,
                                    modifier = Modifier.fillMaxSize(),
                                    tint = if (selectedIcon) colors.primary else colors.onSurfaceVariant,
                                )
                            }
                            Box(
                                Modifier
                                    .width(MemberNavigationStyle.indicatorWidth)
                                    .height(MemberNavigationStyle.indicatorHeight)
                                    .background(if (active) colors.primary else Color.Transparent, CircleShape),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun MemberPlaceholder(
    page: MemberPage,
    onBack: () -> Unit,
) {
    val tab = MemberTab.entries.first { it.page == page }
    BackHandler(onBack = onBack)
    EntryPanel(
        modifier = Modifier.testTag("member-placeholder-${tab.name}"),
        contentAlignment = Alignment.CenterVertically,
        showBackdrop = false,
        behindMemberNavigation = true,
    ) {
        Icon(
            painterResource(tab.icon(active = true)),
            contentDescription = null,
            modifier = Modifier.align(Alignment.CenterHorizontally).size(MemberNavigationStyle.placeholderIconSize),
            tint = MaterialTheme.colorScheme.primary,
        )
        Text(
            stringResource(tab.title),
            modifier = Modifier.fillMaxWidth(),
            textAlign = TextAlign.Center,
            style = MaterialTheme.typography.headlineMedium,
        )
        Text(
            stringResource(R.string.nav_coming_soon),
            modifier = Modifier.fillMaxWidth(),
            textAlign = TextAlign.Center,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}
