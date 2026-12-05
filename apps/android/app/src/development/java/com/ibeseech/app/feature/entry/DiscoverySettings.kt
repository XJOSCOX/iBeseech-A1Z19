package com.ibeseech.app.feature.entry

import android.view.WindowManager.LayoutParams.FLAG_DIM_BEHIND
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.RangeSlider
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.AbsoluteAlignment
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationDialog
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.theme.LocalFeedbackColors
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull
import kotlin.math.roundToInt

private val quickFilterIds = listOf("datingCategory", "age", "distance", "interests", "identityVerified", "languages")
private val featuredDeeperFilterIds = listOf("height", "weight", "recentlyActive")
internal val discoveryFeedExcludedFilterIds = setOf("minimumPhotos", "hasBiography")
private val discoveryAgeRange = 18f..120f

@Composable
internal fun EntrySideDrawer(
    open: Boolean,
    onDismiss: () -> Unit,
    tag: String,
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
            label = "Side drawer scrim",
        )
        Box(Modifier.fillMaxSize().testTag("$tag-drawer")) {
            Box(Modifier.matchParentSize().background(MaterialTheme.colorScheme.scrim.copy(alpha = scrimAlpha)))
            Box(
                Modifier
                    .align(AbsoluteAlignment.CenterLeft)
                    .fillMaxWidth(1f - DiscoveryStyle.SETTINGS_DRAWER_WIDTH_FRACTION)
                    .fillMaxHeight()
                    .testTag("$tag-dismiss")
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
    enabledFilters: List<DiscoveryFilter>,
    draft: MutableMap<String, JsonElement>,
    distanceBands: List<Int>,
    kilometres: Boolean,
    profilePreferences: DiscoveryPreferenceDraft,
    saving: Boolean,
    saveFailed: Boolean,
    onRetry: () -> Unit,
    onBack: () -> Unit,
    onApply: () -> Unit,
    onClear: () -> Unit,
    verification: GenuineVerification? = null,
    verificationEditable: Boolean = true,
) {
    var deeper by rememberSaveable { mutableStateOf(false) }
    var editing by rememberSaveable { mutableStateOf<String?>(null) }
    val scroll = key(deeper) { rememberScrollState() }
    val filtersById = filters.associateBy { it.filterId }
    val enabledFiltersById = enabledFilters.associateBy { it.filterId }
    val sectionIds =
        if (deeper) {
            val additionalIds =
                filters.map { it.filterId }.filterNot {
                    it in quickFilterIds || it in featuredDeeperFilterIds || it in discoveryFeedExcludedFilterIds
                }
            featuredDeeperFilterIds.filter { it != "recentlyActive" || it in enabledFiltersById } + additionalIds
        } else {
            quickFilterIds.filter { it in discoveryProfilePreferenceIds || it in filtersById }
        }
    EntryPanel(
        modifier = Modifier.testTag("discovery-settings"),
        header = {
            EntryBackToolbar(onBack, "discovery-settings-back")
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
            {
                Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                    PrimaryButton(
                        stringResource(R.string.discovery_apply),
                        onApply,
                        Modifier.fillMaxWidth().testTag("discovery-settings-apply"),
                        enabled = !saving && !profilePreferences.busy,
                    )
                    if (filters.isNotEmpty()) {
                        FoundationTextButton(stringResource(R.string.discovery_clear_filters), onClear, enabled = !saving)
                    }
                }
            },
        scrollState = scroll,
        showBackdrop = false,
        showLoading = saving || profilePreferences.busy,
    ) {
        if (saveFailed || profilePreferences.failure != null) {
            Text(stringResource(R.string.auth_unavailable), color = MaterialTheme.colorScheme.error)
            if (!saveFailed) FoundationTextButton(stringResource(R.string.auth_retry), onRetry, enabled = !profilePreferences.busy)
        }
        if (!deeper && verification != null) DiscoveryVerificationStatus(verification)
        for (id in sectionIds) {
            key(id) {
                if (id !in discoveryProfilePreferenceIds && id !in filtersById) {
                    val requiredTiers = enabledFiltersById[id]?.allowedTiers.orEmpty().mapNotNull(::discoveryPaidTierName)
                    val status =
                        if (requiredTiers.isEmpty()) {
                            stringResource(R.string.discovery_filter_unavailable)
                        } else {
                            stringResource(R.string.discovery_filter_available_with_tiers, requiredTiers.joinToString(" / "))
                        }
                    DiscoveryUnavailableFilter(
                        discoveryFilterLabel(id),
                        status,
                        upgradeTag = "discovery-settings-upgrade-$id".takeIf { requiredTiers.isNotEmpty() },
                    )
                } else {
                    val current = if (id in discoveryProfilePreferenceIds) profilePreferences.value(id) else draft[id]
                    val rowTag = "discovery-settings-filter-$id"
                    Surface(
                        Modifier.fillMaxWidth(),
                        shape = MaterialTheme.shapes.medium,
                        color = MaterialTheme.colorScheme.surfaceContainerLow,
                    ) {
                        if (id == "age" || id == "distance") {
                            val update: (JsonElement?) -> Unit = { value ->
                                profilePreferences.edit(id, value)
                            }
                            Column(
                                Modifier
                                    .fillMaxWidth()
                                    .testTag(rowTag)
                                    .padding(horizontal = DesignTokens.gap, vertical = DesignTokens.compact),
                            ) {
                                val policy = profilePreferences.policy
                                if (policy == null) {
                                    Text(discoveryFilterLabel(id), style = MaterialTheme.typography.titleSmall)
                                } else if (id == "age") {
                                    DiscoveryAgeRange(current, profilePreferences.canClearAge, !saving, update)
                                } else {
                                    val radii = (policy.minMiles..policy.maxMiles step policy.stepMiles).toList()
                                    DiscoveryDistanceRange(current, radii, profilePreferences.kilometres, !saving, update)
                                }
                            }
                            return@Surface
                        }
                        val selectedSummary = discoveryFilterSummary(id, current)
                        val interaction =
                            if (id == "identityVerified") {
                                Modifier
                            } else {
                                Modifier
                                    .testTag(rowTag)
                                    .semantics { stateDescription = selectedSummary }
                                    .clickable(
                                        enabled = !saving && (id != "datingCategory" || profilePreferences.categories.isNotEmpty()),
                                        role = Role.Button,
                                    ) { editing = id }
                            }
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .then(interaction)
                                .heightIn(min = DesignTokens.touchTarget)
                                .padding(horizontal = DesignTokens.gap, vertical = DesignTokens.compact),
                            horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            if (id == "identityVerified") {
                                Icon(
                                    painterResource(R.drawable.discovery_verification_scalloped),
                                    contentDescription = null,
                                    modifier =
                                        Modifier
                                            .size(DiscoveryStyle.verificationBadgeSize)
                                            .testTag("discovery-settings-verification-icon"),
                                    tint = LocalFeedbackColors.current.info,
                                )
                            }
                            val label = discoveryFilterLabel(id)
                            Column(Modifier.weight(1f)) {
                                Text(label, style = MaterialTheme.typography.titleSmall)
                                Text(
                                    if (id == IDENTITY_VERIFICATION_FILTER && verification == GenuineVerification.Unverified &&
                                        current == JsonPrimitive(true)
                                    ) {
                                        stringResource(R.string.verification_clear_results)
                                    } else {
                                        selectedSummary
                                    },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            if (id == "identityVerified") {
                                val checked = current == JsonPrimitive(true)
                                Switch(
                                    checked = checked,
                                    enabled = !saving && verificationEditable && verification.canEditIdentityOnly(checked),
                                    onCheckedChange = { checked ->
                                        if (checked) draft[id] = JsonPrimitive(true) else draft.remove(id)
                                    },
                                    modifier = Modifier.testTag(rowTag).semantics { contentDescription = label },
                                )
                            } else {
                                Icon(
                                    painterResource(R.drawable.entry_chevron_end),
                                    null,
                                    Modifier.size(DesignTokens.iconSize),
                                )
                            }
                        }
                    }
                }
            }
        }
        if (!deeper) {
            DiscoveryUnavailableFilter(stringResource(R.string.discovery_filter_ethnicity))
        }
    }
    editing?.let { id ->
        if (id == "datingCategory") {
            DiscoveryFilterSheet(discoveryFilterLabel(id), onDismiss = { editing = null }) {
                DiscoveryCategoryFilter(profilePreferences.categories, profilePreferences.value(id)) { value ->
                    profilePreferences.edit(id, value)
                }
            }
        } else {
            filtersById[id]?.let { spec ->
                DiscoveryFilterSheet(discoveryFilterLabel(id), onDismiss = { editing = null }) {
                    DiscoveryFilterEditor(spec, draft[id], distanceBands, kilometres, showLabel = false) { value ->
                        if (value == null) draft.remove(id) else draft[id] = value
                    }
                }
            }
        }
    }
}

@Composable
private fun DiscoveryUnavailableFilter(
    label: String,
    status: String = stringResource(R.string.discovery_filter_unavailable),
    upgradeTag: String? = null,
) {
    var upgradeOpen by rememberSaveable { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth().padding(horizontal = DesignTokens.gap, vertical = DesignTokens.compact)) {
        Text(label, style = MaterialTheme.typography.titleSmall)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
            Text(
                status,
                Modifier.align(Alignment.CenterVertically),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            if (upgradeTag != null) {
                FoundationTextButton(
                    stringResource(R.string.discovery_filter_upgrade),
                    onClick = { upgradeOpen = true },
                    modifier = Modifier.align(Alignment.CenterVertically).testTag(upgradeTag),
                )
            }
        }
    }
    if (upgradeTag != null && upgradeOpen) {
        FoundationDialog(
            title = stringResource(R.string.discovery_filter_upgrade),
            detail = stringResource(R.string.nav_coming_soon),
            onDismiss = { upgradeOpen = false },
        )
    }
}

private fun discoveryPaidTierName(tier: String): String? =
    when (tier) {
        "gold" -> "Gold"
        "platinum" -> "Platinum"
        else -> null
    }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DiscoveryFilterSheet(
    title: String,
    onDismiss: () -> Unit,
    content: @Composable () -> Unit,
) {
    val maxHeight = LocalConfiguration.current.screenHeightDp.dp * DiscoveryStyle.SETTINGS_PICKER_HEIGHT_FRACTION
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        sheetMaxWidth = DesignTokens.readableWidth,
        containerColor = MaterialTheme.colorScheme.surface,
        contentColor = MaterialTheme.colorScheme.onSurface,
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .heightIn(max = maxOf(maxHeight, DiscoveryStyle.settingsPickerMinimumHeight))
                .testTag("discovery-filter-sheet")
                .padding(horizontal = DesignTokens.inset),
            verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
        ) {
            Text(title, style = MaterialTheme.typography.titleLarge)
            Column(
                Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                content = { content() },
            )
            FoundationTextButton(
                stringResource(R.string.discovery_done),
                {
                    scope.launch {
                        sheetState.hide()
                        onDismiss()
                    }
                },
                Modifier.align(Alignment.End).testTag("discovery-filter-done"),
            )
        }
    }
}

@Composable
internal fun discoveryFilterLabel(id: String): String {
    val label =
        when (id) {
            "datingCategory" -> R.string.discovery_filter_interest_in
            "age" -> R.string.onboarding_age_range
            "distance" -> R.string.onboarding_distance
            "weight" -> R.string.discovery_filter_weight
            "interests" -> R.string.discovery_filter_common_interests
            "identityVerified" -> R.string.discovery_filter_verification
            "recentlyActive" -> R.string.discovery_profile_recently_active
            "hasBiography" -> R.string.onboarding_biography
            "minimumPhotos" -> R.string.discovery_filter_photo_count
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
): String =
    when {
        id == "datingCategory" -> discoveryCategoryLabel((value as? JsonPrimitive)?.content)
        id == "identityVerified" && value != null -> stringResource(R.string.discovery_filter_identity_verified_only)
        id == "height" && value is JsonArray -> value.mapNotNull { (it as? JsonPrimitive)?.content }.joinToString("–")
        value is JsonArray -> value.mapNotNull { (it as? JsonPrimitive)?.content }.map { onboardingChoiceLabel(it) }.joinToString()
        value == JsonPrimitive(true) -> stringResource(R.string.discovery_filter_on)
        value is JsonPrimitive -> onboardingChoiceLabel(value.content)
        else -> stringResource(R.string.discovery_filter_any)
    }

@Composable
private fun discoveryCategoryLabel(value: String?): String =
    stringResource(
        when (value) {
            "men" -> R.string.onboarding_men
            "women" -> R.string.onboarding_women
            else -> R.string.discovery_filter_all
        },
    )

@Composable
private fun DiscoveryCategoryFilter(
    categories: List<String>,
    current: JsonElement?,
    onChange: (JsonElement?) -> Unit,
) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
        categories.filterNot { it == "both" }.forEach { option ->
            val value = JsonPrimitive(option)
            FilterChip(
                selected = current == value,
                onClick = { onChange(value) },
                label = { Text(discoveryCategoryLabel(option)) },
            )
        }
        FilterChip(
            selected = false,
            onClick = {},
            enabled = false,
            label = { Text(stringResource(R.string.discovery_filter_nonbinary)) },
        )
        if ("both" in categories) {
            FilterChip(
                selected = current == JsonPrimitive("both"),
                onClick = { onChange(JsonPrimitive("both")) },
                label = { Text(discoveryCategoryLabel("both")) },
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DiscoveryAgeRange(
    current: JsonElement?,
    canClear: Boolean,
    enabled: Boolean,
    onChange: (JsonElement?) -> Unit,
) {
    val values = (current as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.intOrNull }.orEmpty()
    val lower = values.getOrNull(0)?.toFloat() ?: discoveryAgeRange.start
    val upper = values.getOrNull(1)?.toFloat() ?: discoveryAgeRange.endInclusive
    var previousRange by remember { mutableStateOf<ClosedFloatingPointRange<Float>?>(null) }
    var range by remember(current) { mutableStateOf(if (current == null) previousRange ?: lower..upper else lower..upper) }
    val any = canClear && current == null
    val sliderEnabled = enabled && !any
    val colors = preferenceSliderColors()
    val saveRange = {
        onChange(JsonArray(listOf(JsonPrimitive(range.start.roundToInt()), JsonPrimitive(range.endInclusive.roundToInt()))))
    }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(discoveryFilterLabel("age"), style = MaterialTheme.typography.titleSmall)
            if (!any) {
                Text(
                    "${range.start.roundToInt()}–${range.endInclusive.roundToInt()}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        if (canClear) {
            Row(
                Modifier
                    .heightIn(min = DesignTokens.touchTarget)
                    .testTag("discovery-age-any")
                    .padding(start = DesignTokens.compact)
                    .toggleable(
                        value = any,
                        enabled = enabled,
                        role = Role.Switch,
                        onValueChange = { checked ->
                            if (checked) {
                                previousRange = range
                                onChange(null)
                            } else {
                                saveRange()
                            }
                        },
                    ),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(stringResource(R.string.discovery_filter_any), style = MaterialTheme.typography.bodySmall)
                Switch(
                    checked = any,
                    onCheckedChange = null,
                    enabled = enabled,
                    modifier = Modifier.scale(DiscoveryStyle.SETTINGS_ANY_SWITCH_SCALE),
                )
            }
        }
    }
    RangeSlider(
        modifier = Modifier.testTag("discovery-age-slider"),
        value = range,
        onValueChange = { range = it },
        onValueChangeFinished = saveRange,
        valueRange = discoveryAgeRange.start..maxOf(discoveryAgeRange.endInclusive, upper),
        enabled = sliderEnabled,
        colors = colors,
        startThumb = { DiscoverySliderThumb(sliderEnabled) },
        endThumb = { DiscoverySliderThumb(sliderEnabled) },
        track = {
            SliderDefaults.Track(
                rangeSliderState = it,
                modifier = Modifier.height(DiscoveryStyle.settingsTrackHeight),
                enabled = sliderEnabled,
                colors = colors,
                drawTick = { _, _ -> },
                drawStopIndicator = null,
                thumbTrackGapSize = 0.dp,
            )
        },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DiscoveryDistanceRange(
    current: JsonElement?,
    distanceBands: List<Int>,
    kilometres: Boolean,
    enabled: Boolean,
    onChange: (JsonElement?) -> Unit,
) {
    if (distanceBands.isEmpty()) return
    val savedMiles = (current as? JsonPrimitive)?.intOrNull
    val lastIndex = distanceBands.lastIndex
    val savedIndex = savedMiles?.let(distanceBands::indexOf)?.takeIf { it >= 0 } ?: lastIndex
    var index by remember(current, distanceBands) { mutableStateOf(savedIndex.toFloat()) }
    val miles = distanceBands[index.roundToInt()]
    val label =
        if (savedMiles == null && index == savedIndex.toFloat()) {
            stringResource(R.string.discovery_filter_any)
        } else {
            discoveryDistanceLabel(miles, kilometres)
        }
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(discoveryFilterLabel("distance"), Modifier.weight(1f), style = MaterialTheme.typography.titleSmall)
        Text(
            label,
            Modifier.weight(1f),
            textAlign = TextAlign.End,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
    if (lastIndex > 0) {
        val colors = preferenceSliderColors()
        Slider(
            value = index,
            onValueChange = { index = it },
            onValueChangeFinished = { onChange(JsonPrimitive(distanceBands[index.roundToInt()])) },
            valueRange = 0f..lastIndex.toFloat(),
            steps = lastIndex - 1,
            enabled = enabled,
            colors = colors,
            thumb = { DiscoverySliderThumb(enabled) },
            track = {
                SliderDefaults.Track(
                    sliderState = it,
                    modifier = Modifier.height(DiscoveryStyle.settingsTrackHeight),
                    enabled = enabled,
                    colors = colors,
                    drawTick = { _, _ -> },
                    drawStopIndicator = null,
                    thumbTrackGapSize = 0.dp,
                )
            },
            modifier = Modifier.testTag("discovery-distance-slider"),
        )
    } else {
        FilterChip(
            selected = savedMiles != null,
            onClick = { onChange(JsonPrimitive(miles)) },
            label = { Text(discoveryDistanceLabel(miles, kilometres)) },
            enabled = enabled,
        )
    }
}

@Composable
private fun DiscoverySliderThumb(enabled: Boolean) {
    val colors = MaterialTheme.colorScheme
    val accent = if (enabled) colors.primary else colors.outline
    Box(
        Modifier
            .size(DiscoveryStyle.settingsThumbSize)
            .shadow(if (enabled) DesignTokens.cardElevation else 0.dp, CircleShape)
            .background(colors.surface, CircleShape)
            .border(DesignTokens.borderWidth, accent, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size(DiscoveryStyle.settingsThumbCoreSize).background(accent, CircleShape))
    }
}
