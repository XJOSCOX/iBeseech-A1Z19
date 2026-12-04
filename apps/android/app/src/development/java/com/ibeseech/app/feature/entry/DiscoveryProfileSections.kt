package com.ibeseech.app.feature.entry

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.theme.LocalFeedbackColors
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive

@Composable
internal fun DiscoveryInlineProfile(
    person: DiscoveryProfile,
    order: List<String>,
    kilometres: Boolean,
    imperialHeight: Boolean,
) {
    val fields = order.ifEmpty { listOf("location", "lookingFor", "aboutMe", "interests", "lifestyle") }.distinct()
    val location = "location" in fields
    val height = "lifestyle" in fields
    val highlightsAfter = if ("lookingFor" in fields) "lookingFor" else "location".takeIf { location }
    if ("aboutMe" in fields) DiscoveryProfileSection(person, "aboutMe")
    if (!location && height) DiscoveryEssentials(person, kilometres, imperialHeight, showLocation = false, showHeight = true)
    if (highlightsAfter == null) DiscoveryCommonGround(person)
    fields.forEach { field ->
        when (field) {
            "location" -> {
                DiscoveryEssentials(person, kilometres, imperialHeight, showLocation = true, showHeight = height)
            }

            "lifestyle" -> {
                DiscoveryAttributes(person, showHeight = false, imperialHeight = imperialHeight)
            }

            "lookingFor", "interests" -> {
                DiscoveryProfileSection(person, field)
            }
        }
        if (field == highlightsAfter) DiscoveryCommonGround(person)
    }
}

@Composable
internal fun DiscoveryProfileSection(
    person: DiscoveryProfile,
    field: String,
    imperialHeight: Boolean = false,
) {
    when (field) {
        "lookingFor" -> {
            person.lookingFor?.takeIf(String::isNotBlank)?.let {
                DiscoveryProfilePanel(R.string.discovery_looking) { DiscoveryProfileChips(it.split(',')) }
            }
        }

        "aboutMe" -> {
            person.aboutMe?.takeIf(String::isNotBlank)?.let {
                DiscoveryProfilePanel(R.string.discovery_about) {
                    Text(it, style = MaterialTheme.typography.bodyLarge)
                }
            }
        }

        "interests" -> {
            person.interests?.takeIf(String::isNotBlank)?.let {
                DiscoveryProfilePanel(R.string.onboarding_interests) { DiscoveryProfileChips(it.split(',')) }
            }
        }

        "lifestyle" -> {
            DiscoveryAttributes(person, showHeight = true, imperialHeight = imperialHeight)
        }
    }
}

private val lifestyleFields = listOf("smoking", "drinking", "cannabis", "fitness", "diet", "pets")

private data class DiscoveryChip(
    val value: String,
    val icon: Int? = null,
    val label: String? = null,
)

private fun DiscoveryProfile.visibleAttribute(key: String): String? =
    (lifestyle[key] as? JsonPrimitive)?.contentOrNull?.takeIf(String::isNotBlank)

@Composable
private fun DiscoveryAttributes(
    person: DiscoveryProfile,
    showHeight: Boolean,
    imperialHeight: Boolean,
) {
    val lifestyle = lifestyleFields.mapNotNull { field -> person.visibleAttribute(field)?.let { discoveryAttributeChip(field, it) } }
    if (lifestyle.isNotEmpty()) {
        DiscoveryProfilePanel(R.string.discovery_section_lifestyle) { DiscoveryChipGrid(lifestyle) }
    }
    val basics =
        person.lifestyle.keys
            .filter { it !in lifestyleFields && it != "languages" && (showHeight || it != "height") }
            .mapNotNull { field -> person.visibleAttribute(field)?.let { discoveryAttributeChip(field, it, imperialHeight) } }
    if (basics.isNotEmpty()) {
        DiscoveryProfilePanel(R.string.discovery_section_basics) {
            DiscoveryChipGrid(basics)
        }
    }
    person.visibleAttribute("languages")?.let { languages ->
        val label = stringResource(R.string.onboarding_languages)
        DiscoveryProfilePanel(R.string.onboarding_languages) {
            DiscoveryChipGrid(
                discoveryChoices(languages.split(',')).map {
                    DiscoveryChip(onboardingChoiceLabel(it), R.drawable.discovery_attribute_language, label)
                },
            )
        }
    }
}

@Composable
private fun DiscoveryEssentials(
    person: DiscoveryProfile,
    kilometres: Boolean,
    imperialHeight: Boolean,
    showLocation: Boolean,
    showHeight: Boolean,
) {
    val hasLocation = showLocation && (!person.location.isNullOrBlank() || person.distanceWithinMiles != null)
    val height = if (showHeight) person.visibleAttribute("height")?.let { discoveryAttributeChip("height", it, imperialHeight) } else null
    if (hasLocation || height != null) {
        DiscoveryProfilePanel(R.string.discovery_section_essentials) {
            if (hasLocation) DiscoveryLocationValues(person, kilometres)
            if (height != null) DiscoveryChipGrid(listOf(height))
        }
    }
}

@Composable
private fun discoveryAttributeChip(
    key: String,
    raw: String,
    imperialHeight: Boolean = false,
): DiscoveryChip {
    val label = onboardingFieldLabels[key]?.let { stringResource(it) } ?: key
    val text =
        when {
            key == "height" && imperialHeight -> discoveryImperialHeight(raw)
            key in onboardingChoiceFieldKeys -> discoveryChoices(raw.split(',')).map { onboardingChoiceLabel(it) }.joinToString(", ")
            else -> raw
        }
    return DiscoveryChip(text, discoveryProfileIcon(key), label)
}

internal fun discoveryImperialHeight(value: String): String {
    val centimetres = heightCentimeters(value) ?: return value
    val (feet, inches) = heightInFeetAndInches(centimetres)
    return "$feet'$inches\""
}

private val usCityAndState = Regex("(.+) \\(US-([A-Z]{2})\\)")

internal fun discoveryCityLabel(value: String): String {
    val cityAndState = usCityAndState.matchEntire(value) ?: return value
    val (city, state) = cityAndState.destructured
    return "$city, $state"
}

internal val DiscoveryProfile.activityLabel: Int?
    get() =
        when (activityStatus) {
            "online" -> R.string.discovery_profile_online
            "recently_active" -> R.string.discovery_profile_recently_active
            else -> null
        }

@Composable
internal fun DiscoveryActivityBadge(
    label: Int,
    onPortrait: Boolean,
) {
    Surface(
        shape = CircleShape,
        color = if (onPortrait) DiscoveryStyle.portraitControl else MaterialTheme.colorScheme.surfaceContainer,
        contentColor = if (onPortrait) DiscoveryStyle.activeOnPortrait else LocalFeedbackColors.current.success,
    ) {
        Row(
            Modifier.padding(horizontal = DesignTokens.compact, vertical = DiscoveryStyle.badgeVerticalInset),
            horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact / 2),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (label == R.string.discovery_profile_online) {
                Box(Modifier.size(DiscoveryStyle.activityDotSize).background(LocalContentColor.current, CircleShape))
            }
            Text(stringResource(label), style = MaterialTheme.typography.labelMedium)
        }
    }
}

private fun discoveryProfileIcon(field: String): Int? =
    when (field) {
        "height" -> R.drawable.discovery_attribute_height
        "smoking" -> R.drawable.discovery_attribute_smoking
        "drinking" -> R.drawable.discovery_attribute_drink
        "cannabis" -> R.drawable.discovery_attribute_cannabis
        "educationLevel", "school" -> R.drawable.discovery_attribute_education
        "occupation", "occupationCategory" -> R.drawable.discovery_attribute_work
        "languages" -> R.drawable.discovery_attribute_language
        "fitness" -> R.drawable.discovery_attribute_fitness
        "pets" -> R.drawable.discovery_attribute_pets
        "diet" -> R.drawable.discovery_attribute_diet
        "zodiac" -> R.drawable.discovery_attribute_zodiac
        "religion" -> R.drawable.discovery_attribute_faith
        "children", "familyPlans" -> R.drawable.discovery_attribute_family
        "relationshipStructure", "loveLanguage" -> R.drawable.member_nav_likes_inactive
        "communicationStyle" -> R.drawable.member_nav_chats_inactive
        "personalityType" -> R.drawable.member_nav_profile_inactive
        else -> null
    }

@Composable
internal fun DiscoveryLocationValues(
    person: DiscoveryProfile,
    kilometres: Boolean,
) {
    val city = person.location?.takeIf(String::isNotBlank)
    val distance = person.distanceWithinMiles
    if (city == null && distance == null) return

    Row(
        horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
        verticalAlignment = Alignment.Top,
    ) {
        Icon(
            painterResource(if (city != null) R.drawable.discovery_attribute_location else R.drawable.discovery_attribute_distance),
            contentDescription = null,
            modifier = Modifier.size(DesignTokens.iconSize),
        )
        Column {
            city?.let { Text(discoveryCityLabel(it), style = MaterialTheme.typography.bodyLarge) }
            distance?.let {
                Text(
                    discoveryDistanceLabel(it, kilometres),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

private fun discoveryChoices(values: List<String>): List<String> = values.map(String::trim).filter(String::isNotEmpty).distinct()

@Composable
internal fun DiscoveryProfilePanel(
    title: Int? = null,
    highlighted: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val fill = DiscoveryStyle.profilePanelColor(colors, highlighted)
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = DiscoveryStyle.profilePanelShape,
        color = fill,
        contentColor = colors.onSurface,
        border = BorderStroke(DesignTokens.borderWidth, DiscoveryStyle.profilePanelBorderColor(fill, colors.outlineVariant)),
    ) {
        Column(
            Modifier.padding(DesignTokens.gap),
            verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
        ) {
            if (title != null) {
                val headingShadow = DiscoveryStyle.profileHeadingShadow(LocalContentColor.current, LocalDensity.current)
                Text(
                    stringResource(title),
                    modifier = Modifier.semantics { heading() },
                    style = MaterialTheme.typography.titleMedium.copy(shadow = headingShadow),
                )
            }
            content()
        }
    }
}

@Composable
private fun DiscoveryProfileChips(
    values: List<String>,
    highlighted: Boolean = false,
) {
    DiscoveryChipGrid(discoveryChoices(values).map { DiscoveryChip(onboardingChoiceLabel(it)) }, highlighted)
}

@Composable
private fun DiscoveryChipGrid(
    chips: List<DiscoveryChip>,
    highlighted: Boolean = false,
) {
    if (chips.isEmpty()) return
    val colors = MaterialTheme.colorScheme
    val panelFill = DiscoveryStyle.profilePanelColor(colors, highlighted)
    val chipFill = DiscoveryStyle.profilePanelBorderColor(panelFill, colors.outlineVariant)
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
        verticalArrangement = Arrangement.spacedBy(DesignTokens.compact),
    ) {
        chips.forEach { chip ->
            Surface(
                shape = DesignTokens.shapes.medium,
                color = chipFill,
                contentColor = colors.onSurface,
            ) {
                Row(
                    Modifier.padding(horizontal = DesignTokens.compact, vertical = DiscoveryStyle.profileChipVerticalInset),
                    horizontalArrangement = Arrangement.spacedBy(DesignTokens.compact),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    chip.icon?.let { icon ->
                        Icon(painterResource(icon), chip.label, Modifier.size(DiscoveryStyle.profileDetailIconSize))
                    }
                    val text = if (chip.icon == null && chip.label != null) "${chip.label}: ${chip.value}" else chip.value
                    Text(text, style = MaterialTheme.typography.labelLarge)
                }
            }
        }
    }
}

@Composable
internal fun DiscoveryCommonGround(person: DiscoveryProfile) {
    val shared =
        person.commonGround.values
            .flatMap { value ->
                runCatching { value.jsonArray.map { it.jsonPrimitive.content } }.getOrDefault(emptyList())
            }.distinct()
    if (shared.isNotEmpty()) {
        DiscoveryProfilePanel(R.string.discovery_common_ground, highlighted = true) {
            DiscoveryProfileChips(shared, highlighted = true)
        }
    }
}
