package com.ibeseech.app.feature.entry

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.theme.LocalIbeseechDarkTheme
import com.ibeseech.app.core.designsystem.tokens.DesignTokens

private enum class MemberTab(
    val page: MemberPage,
    val title: Int,
    val lightActive: Int,
    val lightInactive: Int,
    val darkActive: Int,
    val darkInactive: Int,
) {
    Discover(
        MemberPage.Discover,
        R.string.discovery_discover,
        R.drawable.member_nav_light_discover_active,
        R.drawable.member_nav_light_discover_inactive,
        R.drawable.member_nav_dark_discover_active,
        R.drawable.member_nav_dark_discover_inactive,
    ),
    Events(
        MemberPage.Events,
        R.string.nav_events,
        R.drawable.member_nav_light_events_active,
        R.drawable.member_nav_light_events_inactive,
        R.drawable.member_nav_dark_events_active,
        R.drawable.member_nav_dark_events_inactive,
    ),
    Likes(
        MemberPage.Likes,
        R.string.nav_likes,
        R.drawable.member_nav_light_likes_active,
        R.drawable.member_nav_light_likes_inactive,
        R.drawable.member_nav_dark_likes_active,
        R.drawable.member_nav_dark_likes_inactive,
    ),
    Chat(
        MemberPage.Chat,
        R.string.nav_chats,
        R.drawable.member_nav_light_chats_active,
        R.drawable.member_nav_light_chats_inactive,
        R.drawable.member_nav_dark_chats_active,
        R.drawable.member_nav_dark_chats_inactive,
    ),
    Profile(
        MemberPage.Dashboard,
        R.string.nav_profile,
        R.drawable.member_nav_light_profile_active,
        R.drawable.member_nav_light_profile_inactive,
        R.drawable.member_nav_dark_profile_active,
        R.drawable.member_nav_dark_profile_inactive,
    ),
    ;

    @Composable
    fun icon(active: Boolean): Int =
        if (LocalIbeseechDarkTheme.current) {
            if (active) darkActive else darkInactive
        } else {
            if (active) lightActive else lightInactive
        }
}

@Composable
internal fun MemberNavigationLayout(
    selected: MemberPage,
    onSelect: (MemberPage) -> Unit,
    content: @Composable () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    Column(Modifier.fillMaxSize().background(colors.surface)) {
        Box(Modifier.fillMaxWidth().weight(1f)) { content() }
        Surface(modifier = Modifier.fillMaxWidth(), color = colors.surfaceContainerLow) {
            Column {
                HorizontalDivider(color = colors.outlineVariant)
                Row(
                    Modifier
                        .fillMaxWidth()
                        .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal))
                        .padding(horizontal = DesignTokens.compact, vertical = 2.dp)
                        .selectableGroup()
                        .testTag("member-navigation"),
                ) {
                    MemberTab.entries.forEach { tab ->
                        val active = selected == tab.page || (selected == MemberPage.Search && tab == MemberTab.Discover)
                        Column(
                            Modifier
                                .weight(1f)
                                .heightIn(min = DesignTokens.touchTarget)
                                .testTag("member-tab-${tab.name}")
                                .selectable(selected = active, role = Role.Tab) { if (selected != tab.page) onSelect(tab.page) }
                                .padding(horizontal = 4.dp, vertical = 4.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
                        ) {
                            Box(
                                Modifier
                                    .size(width = 42.dp, height = 28.dp)
                                    .then(if (active) Modifier.background(colors.surfaceContainerHighest, CircleShape) else Modifier),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    painterResource(tab.icon(active)),
                                    contentDescription = null,
                                    modifier = Modifier.size(DesignTokens.iconSize),
                                    tint = Color.Unspecified,
                                )
                            }
                            Text(
                                stringResource(tab.title),
                                color = if (active) colors.primary else colors.onSurfaceVariant,
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                textAlign = TextAlign.Center,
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
    ) {
        Icon(
            painterResource(tab.icon(active = true)),
            contentDescription = null,
            modifier = Modifier.align(Alignment.CenterHorizontally).size(32.dp),
            tint = Color.Unspecified,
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
