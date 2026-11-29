package com.ibeseech.app.navigation

import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import com.ibeseech.app.R
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

internal sealed interface PreviewRoute

@Serializable
@SerialName("preview-discover")
internal data object DiscoverTab : PreviewRoute

@Serializable
@SerialName("preview-likes")
internal data object LikesTab : PreviewRoute

@Serializable
@SerialName("preview-events")
internal data object EventsTab : PreviewRoute

@Serializable
@SerialName("preview-chats")
internal data object ChatsTab : PreviewRoute

@Serializable
@SerialName("preview-profile")
internal data object ProfileTab : PreviewRoute

@Serializable
@SerialName("preview-tools")
internal data object DevelopmentTools : PreviewRoute

@Serializable
@SerialName("preview-discover-home")
internal data object DiscoverHome

@Serializable
@SerialName("preview-likes-home")
internal data object LikesHome

@Serializable
@SerialName("preview-events-home")
internal data object EventsHome

@Serializable
@SerialName("preview-chats-home")
internal data object ChatsHome

@Serializable
@SerialName("preview-profile-home")
internal data object ProfileHome

internal enum class PreviewTab(
    val route: PreviewRoute,
    @StringRes val title: Int,
    @StringRes val description: Int,
    @DrawableRes val icon: Int,
) {
    DISCOVER(DiscoverTab, R.string.nav_discover, R.string.nav_discover_description, R.drawable.nav_discover),
    LIKES(LikesTab, R.string.nav_likes, R.string.nav_likes_description, R.drawable.nav_likes),
    EVENTS(EventsTab, R.string.nav_events, R.string.nav_events_description, R.drawable.nav_events),
    CHATS(ChatsTab, R.string.nav_chats, R.string.nav_chats_description, R.drawable.nav_chats),
    PROFILE(ProfileTab, R.string.nav_profile, R.string.nav_profile_description, R.drawable.nav_profile),
    ;

    companion object {
        val default = DISCOVER
    }
}
