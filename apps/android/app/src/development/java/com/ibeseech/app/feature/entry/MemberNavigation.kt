package com.ibeseech.app.feature.entry

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.tokens.DesignTokens

private enum class MemberTab(
    val page: MemberPage,
    val title: Int,
    val icon: Int,
) {
    Discover(MemberPage.Discover, R.string.discovery_discover, R.drawable.nav_discover),
    Events(MemberPage.Events, R.string.nav_events, R.drawable.nav_events),
    Likes(MemberPage.Likes, R.string.nav_likes, R.drawable.nav_likes),
    Chat(MemberPage.Chat, R.string.nav_chats, R.drawable.nav_chats),
    Profile(MemberPage.Dashboard, R.string.nav_profile, R.drawable.nav_profile),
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
        Box(
            Modifier
                .fillMaxWidth()
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal))
                .padding(horizontal = DesignTokens.compact, vertical = DesignTokens.compact),
        ) {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = DesignTokens.shapes.large,
                color = colors.surfaceContainerLow,
                border = BorderStroke(DesignTokens.borderWidth, colors.outlineVariant),
            ) {
                Row(Modifier.selectableGroup().testTag("member-navigation").padding(4.dp)) {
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
                                    .size(width = 42.dp, height = 30.dp)
                                    .then(if (active) Modifier.background(colors.primaryContainer, CircleShape) else Modifier),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    painterResource(tab.icon),
                                    contentDescription = null,
                                    modifier = Modifier.size(20.dp),
                                    tint = if (active) colors.onPrimaryContainer else colors.onSurfaceVariant,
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
            painterResource(tab.icon),
            contentDescription = null,
            modifier = Modifier.align(Alignment.CenterHorizontally).size(32.dp),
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
