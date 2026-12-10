package com.ibeseech.app.feature.entry

import androidx.annotation.DrawableRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import com.ibeseech.app.BuildConfig
import com.ibeseech.app.R
import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.core.designsystem.components.FoundationDivider
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.components.pageFrame
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import com.ibeseech.app.feature.entry.legal.PolicyId
import kotlinx.coroutines.delay

@Composable
internal fun EntryPanel(
    modifier: Modifier = Modifier,
    loginLayout: Boolean = false,
    header: @Composable () -> Unit = {},
    footer: (@Composable () -> Unit)? = null,
    scrollState: ScrollState? = null,
    showBackdrop: Boolean = true,
    contentAlignment: Alignment.Vertical = Alignment.Top,
    showLoading: Boolean = false,
    overlay: (@Composable () -> Unit)? = null,
    behindMemberNavigation: Boolean = false,
    content: @Composable ColumnScope.(compact: Boolean) -> Unit,
) {
    MaterialTheme(typography = entryTypography, shapes = entryShapes) {
        val colors = MaterialTheme.colorScheme
        BoxWithConstraints(
            modifier
                .fillMaxSize()
                .background(colors.surface)
                .then(if (showBackdrop) Modifier.entryBackdrop(colors.primary) else Modifier)
                .imePadding()
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top)),
        ) {
            val narrow = maxWidth < 360.dp || LocalDensity.current.fontScale >= 1.3f
            Column(Modifier.pageFrame().fillMaxSize()) {
                header()
                BoxWithConstraints(Modifier.fillMaxWidth().weight(1f)) {
                    val compact = narrow || maxHeight < 500.dp
                    val minGap = if (compact) 12.dp else DesignTokens.gap
                    val top = if (compact) DesignTokens.compact else minGap
                    val spacing =
                        if (loginLayout && !compact) {
                            LoginContentSpacing(minimumGap = minGap, viewportHeight = maxHeight)
                        } else {
                            Arrangement.spacedBy(minGap, contentAlignment)
                        }
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .verticalScroll(scrollState ?: rememberScrollState())
                            .heightIn(min = maxHeight)
                            .padding(top = top, bottom = DesignTokens.inset)
                            .then(
                                if (behindMemberNavigation) {
                                    Modifier
                                        .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom))
                                        .padding(bottom = MemberNavigationStyle.contentClearance)
                                } else {
                                    Modifier
                                },
                            ),
                        verticalArrangement = spacing,
                    ) {
                        content(compact)
                    }
                    overlay?.invoke()
                }
                if (footer != null) {
                    Box(Modifier.fillMaxWidth().padding(bottom = DesignTokens.inset)) {
                        footer()
                    }
                }
            }
            if (showLoading) {
                EntryBusyIndicator(Modifier.align(Alignment.TopCenter).padding(top = DesignTokens.inset))
            }
        }
    }
}

@Composable
internal fun EntryBusyIndicator(modifier: Modifier = Modifier) {
    var visible by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        delay(1_000)
        visible = true
    }
    if (visible) {
        val description = stringResource(R.string.foundation_loading)
        CircularProgressIndicator(modifier.size(24.dp).semantics { contentDescription = description }, strokeWidth = 2.dp)
    }
}

@Composable
internal fun EntryVersionFooter() {
    val configuration = AppConfiguration.current
    Text(
        stringResource(R.string.entry_app_version, configuration.versionName, configuration.versionCode),
        modifier = Modifier.fillMaxWidth(),
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        style = MaterialTheme.typography.labelSmall,
        textAlign = TextAlign.Center,
    )
}

@Composable
internal fun WelcomeScreen(
    documentsAvailable: Boolean,
    saving: Boolean,
    onPolicy: (PolicyId) -> Unit,
    onContinue: () -> Unit,
) {
    var terms by rememberSaveable { mutableStateOf(false) }
    var privacy by rememberSaveable { mutableStateOf(false) }
    EntryPanel(
        Modifier.testTag("entry-welcome"),
        header = { EntryToolbar() },
        footer = { EntryVersionFooter() },
        showLoading = saving,
    ) { compact ->
        EntryLogo(
            compact,
            Modifier.align(Alignment.CenterHorizontally).testTag("entry-welcome-logo"),
        )
        EntryHeading(
            R.string.entry_welcome_title,
            R.string.entry_welcome_description,
            if (compact) MaterialTheme.typography.headlineMedium else MaterialTheme.typography.headlineLarge,
        )
        Text(
            stringResource(R.string.entry_age),
            modifier = Modifier.align(Alignment.CenterHorizontally),
            color = MaterialTheme.colorScheme.primary,
            style = MaterialTheme.typography.labelLarge,
            textAlign = TextAlign.Center,
        )
        PolicyLinks(onPolicy)
        Surface(color = MaterialTheme.colorScheme.surface, shape = MaterialTheme.shapes.medium) {
            Column {
                Agreement(stringResource(R.string.entry_agree_terms), terms, { terms = it }, "entry-agree-terms")
                Agreement(stringResource(R.string.entry_acknowledge_privacy), privacy, { privacy = it }, "entry-acknowledge-privacy")
            }
        }
        if (!documentsAvailable) {
            Text(stringResource(R.string.entry_documents_unavailable), color = MaterialTheme.colorScheme.error)
        }
        PrimaryButton(
            stringResource(R.string.entry_continue),
            onContinue,
            modifier = Modifier.fillMaxWidth().testTag("entry-continue"),
            enabled = terms && privacy && documentsAvailable && !saving,
            shape = entryControlShape,
        )
    }
}

@Composable
internal fun LoginAction(
    label: Int,
    tag: String,
    @DrawableRes icon: Int? = null,
    brandIcon: Boolean = false,
    onClick: (() -> Unit)? = null,
) {
    PrimaryButton(
        stringResource(label),
        onClick = onClick ?: {},
        modifier = Modifier.fillMaxWidth().testTag(tag),
        enabled = onClick != null,
        shape = entryControlShape,
        leadingIcon =
            icon?.let { resource ->
                {
                    Icon(
                        painterResource(resource),
                        contentDescription = null,
                        modifier = Modifier.size(20.dp),
                        tint = if (brandIcon) Color.Unspecified else LocalContentColor.current,
                    )
                }
            },
    )
}

@Composable
internal fun EntryLogo(
    compact: Boolean,
    modifier: Modifier = Modifier,
) {
    val logo =
        if (MaterialTheme.colorScheme.surface.luminance() < 0.5f) {
            R.drawable.welcome_logo_dark
        } else {
            R.drawable.welcome_logo_light
        }
    Image(
        painter = painterResource(logo),
        contentDescription = null,
        modifier = modifier.size(if (compact) 60.dp else 84.dp),
    )
}

@Composable
internal fun EntryHeading(
    title: Int,
    description: Int,
    titleStyle: TextStyle,
    logo: (@Composable () -> Unit)? = null,
) {
    Column(
        Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        logo?.invoke()
        Text(
            stringResource(title),
            modifier = Modifier.semantics { heading() },
            textAlign = TextAlign.Center,
            style = titleStyle,
        )
        Text(
            stringResource(description),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            style = MaterialTheme.typography.bodyMedium.copy(lineBreak = LineBreak.Heading),
        )
    }
}

@Composable
private fun PolicyLinks(onPolicy: (PolicyId) -> Unit) {
    Surface(
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(DesignTokens.borderWidth, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(Modifier.fillMaxWidth()) {
            PolicyId.entries.forEachIndexed { index, id ->
                if (index > 0) FoundationDivider()
                PolicyLinkRow(id) { onPolicy(id) }
            }
        }
    }
}

@Composable
private fun PolicyLinkRow(
    id: PolicyId,
    onOpen: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = DesignTokens.touchTarget)
            .testTag("entry-policy-" + id.identifier)
            .clickable(role = Role.Button, onClick = onOpen)
            .padding(horizontal = DesignTokens.gap, vertical = DesignTokens.compact),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        val color = MaterialTheme.colorScheme.primary
        Text(
            stringResource(id.label),
            modifier = Modifier.weight(1f),
            color = color,
            style = MaterialTheme.typography.labelLarge,
        )
        Icon(
            painterResource(R.drawable.entry_chevron_end),
            contentDescription = null,
            modifier = Modifier.size(18.dp),
            tint = color,
        )
    }
}

@Composable
internal fun Agreement(
    label: String,
    checked: Boolean,
    onChange: (Boolean) -> Unit,
    tag: String,
    enabled: Boolean = true,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = DesignTokens.touchTarget)
            .testTag(tag)
            .toggleable(checked, enabled = enabled, role = Role.Checkbox, onValueChange = onChange)
            .padding(horizontal = DesignTokens.compact),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        Checkbox(checked, onCheckedChange = null, enabled = enabled)
        Text(label, style = MaterialTheme.typography.bodyMedium)
    }
}

@Preview(name = "Light login", widthDp = 390, heightDp = 740)
@Preview(
    name = "Compact dark login",
    widthDp = 320,
    heightDp = 460,
    fontScale = 1.6f,
    uiMode = android.content.res.Configuration.UI_MODE_NIGHT_YES,
)
@Preview(name = "Wide login", widthDp = 768, heightDp = 850)
@Composable
private fun LoginAppearancePreview() {
    IbeseechTheme { LoginPreview(documentsAvailable = true, onPolicy = {}, onOpenPreview = {}, api = null) }
}
