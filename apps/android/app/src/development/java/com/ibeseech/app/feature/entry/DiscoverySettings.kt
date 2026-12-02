package com.ibeseech.app.feature.entry

import android.view.WindowManager.LayoutParams.FLAG_DIM_BEHIND
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.RangeSlider
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.AbsoluteAlignment
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull
import kotlin.math.roundToInt

private val quickFilterIds = listOf("datingCategory", "age", "distance", "interests", "identityVerified", "languages")
private val discoveryAgeRange = 18f..120f

@Composable
internal fun DiscoverySettingsDrawer(
    open: Boolean,
    onDismiss: () -> Unit,
    content: @Composable () -> Unit,
) {
    val transition = remember { MutableTransitionState(false) }
    transition.targetState = open
    if (!transition.currentState && !transition.targetState) return

    Dialog(
        onDismissRequest = onDismiss,
        properties =
            DialogProperties(
                usePlatformDefaultWidth = false,
                decorFitsSystemWindows = false,
                dismissOnClickOutside = false,
            ),
    ) {
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        SideEffect { window?.clearFlags(FLAG_DIM_BEHIND) }
        val scrimAlpha by animateFloatAsState(
            targetValue = if (open) DiscoveryStyle.SETTINGS_SCRIM_ALPHA else 0f,
            animationSpec = tween(DiscoveryStyle.SETTINGS_DRAWER_MILLIS),
            label = "Discover settings scrim",
        )
        Box(Modifier.fillMaxSize().testTag("discovery-settings-drawer")) {
            Box(Modifier.matchParentSize().background(MaterialTheme.colorScheme.scrim.copy(alpha = scrimAlpha)))
            Box(
                Modifier
                    .align(AbsoluteAlignment.CenterLeft)
                    .fillMaxWidth(1f - DiscoveryStyle.SETTINGS_DRAWER_WIDTH_FRACTION)
                    .fillMaxHeight()
                    .testTag("discovery-settings-dismiss")
                    .clickable(
                        interactionSource = null,
                        indication = null,
                        onClickLabel = stringResource(R.string.discovery_cancel),
                        onClick = onDismiss,
                    ),
            )
            AnimatedVisibility(
                visibleState = transition,
                modifier =
                    Modifier
                        .align(AbsoluteAlignment.CenterRight)
                        .fillMaxWidth(DiscoveryStyle.SETTINGS_DRAWER_WIDTH_FRACTION)
                        .fillMaxHeight(),
                enter = slideInHorizontally(tween(DiscoveryStyle.SETTINGS_DRAWER_MILLIS)) { it },
                exit = slideOutHorizontally(tween(DiscoveryStyle.SETTINGS_DRAWER_MILLIS)) { it },
            ) {
                Surface(
                    Modifier.fillMaxSize(),
                    color = MaterialTheme.colorScheme.surface,
                    contentColor = MaterialTheme.colorScheme.onSurface,
                ) {
                    Box(
                        Modifier.windowInsetsPadding(
                            WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal),
                        ),
                    ) {
                        content()
                    }
                }
            }
        }
    }
}

@Composable
internal fun DiscoverySettings(
    filters: List<DiscoveryFilter>,
    draft: MutableMap<String, JsonElement>,
    distanceBands: List<Int>,
    kilometres: Boolean,
    onBack: () -> Unit,
    onSearch: () -> Unit,
    onApply: () -> Unit,
    onClear: () -> Unit,
) {
    var deeper by rememberSaveable { mutableStateOf(false) }
    var expanded by rememberSaveable { mutableStateOf<String?>(null) }
    val scroll = key(deeper) { rememberScrollState() }
    val sectionFilters =
        if (deeper) {
            filters.filterNot { it.filterId in quickFilterIds }
        } else {
            val byId = filters.associateBy { it.filterId }
            quickFilterIds.mapNotNull(byId::get)
        }
    EntryPanel(
        modifier = Modifier.testTag("discovery-settings"),
        header = {
            EntryBackToolbar(onBack, "discovery-settings-back")
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    stringResource(R.string.discovery_settings_title),
                    Modifier.weight(1f),
                    style = MaterialTheme.typography.headlineMedium,
                )
                FoundationTextButton(stringResource(R.string.discovery_search), onSearch, Modifier.testTag("discovery-open-search"))
            }
            PrimaryTabRow(selectedTabIndex = if (deeper) 1 else 0) {
                Tab(
                    selected = !deeper,
                    onClick = { deeper = false },
                    text = { Text(stringResource(R.string.discovery_quick_view)) },
                    modifier = Modifier.testTag("discovery-settings-quick"),
                )
                Tab(
                    selected = deeper,
                    onClick = { deeper = true },
                    text = { Text(stringResource(R.string.discovery_deeper)) },
                    modifier = Modifier.testTag("discovery-settings-deeper"),
                )
            }
        },
        footer =
            if (filters.isNotEmpty()) {
                {
                    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                        PrimaryButton(
                            stringResource(R.string.discovery_apply),
                            onApply,
                            Modifier.fillMaxWidth().testTag("discovery-settings-apply"),
                        )
                        FoundationTextButton(stringResource(R.string.discovery_clear_filters), onClear)
                    }
                }
            } else {
                null
            },
        scrollState = scroll,
        showBackdrop = false,
    ) {
        sectionFilters.forEach { spec ->
            val id = spec.filterId
            val isExpanded = expanded == id
            val current = draft[id]
            val selectedSummary = discoveryFilterSummary(id, current, kilometres)
            Surface(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.surfaceContainerLow) {
                Column {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .testTag("discovery-settings-filter-$id")
                            .semantics { stateDescription = selectedSummary }
                            .clickable(role = Role.Button) { expanded = if (isExpanded) null else id }
                            .heightIn(min = DesignTokens.touchTarget)
                            .padding(horizontal = DesignTokens.gap, vertical = DesignTokens.compact),
                        horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(discoveryFilterLabel(id), style = MaterialTheme.typography.titleSmall)
                            Text(
                                selectedSummary,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Icon(
                            painterResource(R.drawable.entry_chevron_down),
                            null,
                            Modifier.size(DesignTokens.iconSize).rotate(if (isExpanded) 180f else 0f),
                        )
                    }
                    if (isExpanded) {
                        Column(
                            Modifier.padding(start = DesignTokens.gap, end = DesignTokens.gap, bottom = DesignTokens.gap),
                            verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                        ) {
                            val update: (JsonElement?) -> Unit = { value ->
                                if (value == null) draft.remove(id) else draft[id] = value
                            }
                            when (id) {
                                "datingCategory" -> {
                                    DiscoveryCategoryFilter(spec, current, update)
                                }

                                "age" -> {
                                    DiscoveryAgeRange(current, update)
                                }

                                "identityVerified" -> {
                                    DiscoveryVerificationFilter(current, update)
                                }

                                else -> {
                                    DiscoveryFilterEditor(
                                        spec,
                                        current,
                                        distanceBands,
                                        kilometres,
                                        showLabel = false,
                                        onChange = update,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
        if (!deeper) {
            Column(
                Modifier.fillMaxWidth().padding(horizontal = DesignTokens.gap, vertical = DesignTokens.compact),
            ) {
                Text(stringResource(R.string.discovery_filter_ethnicity), style = MaterialTheme.typography.titleSmall)
                Text(stringResource(R.string.discovery_filter_unavailable), color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
internal fun discoveryFilterLabel(id: String): String {
    val label =
        when (id) {
            "datingCategory" -> R.string.discovery_filter_show_me
            "age" -> R.string.onboarding_age_range
            "distance" -> R.string.onboarding_distance
            "interests" -> R.string.discovery_filter_common_interests
            "identityVerified" -> R.string.discovery_filter_verification
            "recentlyActive" -> R.string.discovery_profile_recently_active
            "hasBiography" -> R.string.onboarding_biography
            "education" -> R.string.onboarding_education
            "occupation" -> R.string.discovery_profile_occupation_category
            else -> onboardingFieldLabels[id]
        }
    return label?.let { stringResource(it) } ?: id.replaceFirstChar(Char::uppercaseChar)
}

@Composable
private fun discoveryFilterSummary(
    id: String,
    value: JsonElement?,
    kilometres: Boolean,
): String =
    when {
        id == "datingCategory" -> discoveryCategoryLabel((value as? JsonPrimitive)?.content)
        id == "identityVerified" && value != null -> stringResource(R.string.discovery_filter_identity_verified_only)
        id == "distance" && value is JsonPrimitive -> value.intOrNull?.let { discoveryDistanceLabel(it, kilometres) }.orEmpty()
        (id == "age" || id == "height") && value is JsonArray -> value.mapNotNull { (it as? JsonPrimitive)?.content }.joinToString("–")
        value is JsonArray -> value.mapNotNull { (it as? JsonPrimitive)?.content }.map { onboardingChoiceLabel(it) }.joinToString()
        value == JsonPrimitive(true) -> stringResource(R.string.discovery_filter_on)
        value is JsonPrimitive -> onboardingChoiceLabel(value.content)
        else -> stringResource(R.string.discovery_filter_any)
    }

@Composable
private fun discoveryCategoryLabel(value: String?): String =
    stringResource(
        when (value) {
            "man" -> R.string.onboarding_men
            "woman" -> R.string.onboarding_women
            else -> R.string.onboarding_both
        },
    )

@Composable
private fun DiscoveryCategoryFilter(
    spec: DiscoveryFilter,
    current: JsonElement?,
    onChange: (JsonElement?) -> Unit,
) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
        (spec.allowedValues + null).forEach { option ->
            val value = option?.let(::JsonPrimitive)
            FilterChip(
                selected = current == value,
                onClick = { onChange(value) },
                label = { Text(discoveryCategoryLabel(option)) },
            )
        }
    }
}

@Composable
private fun DiscoveryAgeRange(
    current: JsonElement?,
    onChange: (JsonElement?) -> Unit,
) {
    val values = (current as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.intOrNull }.orEmpty()
    val lower = values.getOrNull(0)?.toFloat() ?: discoveryAgeRange.start
    val upper = values.getOrNull(1)?.toFloat() ?: discoveryAgeRange.endInclusive
    var range by remember(current) { mutableStateOf(lower..upper) }
    Text("${range.start.roundToInt()}–${range.endInclusive.roundToInt()}", style = MaterialTheme.typography.titleMedium)
    RangeSlider(
        value = range,
        onValueChange = { range = it },
        onValueChangeFinished = {
            onChange(JsonArray(listOf(JsonPrimitive(range.start.roundToInt()), JsonPrimitive(range.endInclusive.roundToInt()))))
        },
        valueRange = discoveryAgeRange,
    )
    FoundationTextButton(stringResource(R.string.discovery_filter_any), { onChange(null) }, enabled = current != null)
}

@Composable
private fun DiscoveryVerificationFilter(
    current: JsonElement?,
    onChange: (JsonElement?) -> Unit,
) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
        FilterChip(
            selected = current == null,
            onClick = { onChange(null) },
            label = { Text(stringResource(R.string.discovery_filter_any)) },
        )
        FilterChip(
            selected = current == JsonPrimitive(true),
            onClick = { onChange(JsonPrimitive(true)) },
            label = { Text(stringResource(R.string.discovery_filter_identity_verified_only)) },
        )
    }
}
