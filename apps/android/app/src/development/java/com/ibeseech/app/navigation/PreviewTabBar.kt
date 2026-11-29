package com.ibeseech.app.navigation

import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.PrimaryScrollableTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.ibeseech.app.core.designsystem.components.pageFrame
import com.ibeseech.app.core.designsystem.tokens.DesignTokens

@Composable
internal fun PreviewTabBar(
    selected: PreviewTab,
    select: (PreviewTab) -> Unit,
) {
    BoxWithConstraints {
        if (maxWidth < 380.dp || LocalDensity.current.fontScale > 1.25f) {
            PrimaryScrollableTabRow(selectedTabIndex = selected.ordinal, modifier = Modifier.pageFrame(), edgePadding = 0.dp) {
                PreviewTab.entries.forEach { tab ->
                    Tab(
                        selected = selected == tab,
                        modifier = Modifier.testTag("preview-tab-" + tab.name),
                        onClick = { select(tab) },
                        icon = { TabIcon(tab) },
                        text = { TabLabel(tab) },
                    )
                }
            }
        } else {
            NavigationBar(modifier = Modifier.pageFrame(), windowInsets = WindowInsets(0, 0, 0, 0)) {
                PreviewTab.entries.forEach { tab ->
                    NavigationBarItem(
                        selected = selected == tab,
                        modifier = Modifier.testTag("preview-tab-" + tab.name),
                        onClick = { select(tab) },
                        icon = { TabIcon(tab) },
                        label = { TabLabel(tab) },
                    )
                }
            }
        }
    }
}

@Composable
private fun TabLabel(tab: PreviewTab) {
    Text(stringResource(tab.title), textAlign = TextAlign.Center)
}

@Composable
private fun TabIcon(tab: PreviewTab) {
    Icon(painterResource(tab.icon), contentDescription = null, modifier = Modifier.size(DesignTokens.iconSize))
}
