package com.ibeseech.app

import android.Manifest
import android.graphics.Bitmap
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import androidx.activity.compose.LocalActivityResultRegistryOwner
import androidx.activity.result.ActivityResultRegistry
import androidx.activity.result.ActivityResultRegistryOwner
import androidx.activity.result.contract.ActivityResultContract
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.ComposeTimeoutException
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performFirstLinkClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.text.LinkAnnotation
import androidx.core.app.ActivityOptionsCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.test.espresso.Espresso.pressBack
import androidx.test.platform.app.InstrumentationRegistry
import com.ibeseech.app.core.designsystem.theme.IbeseechTheme
import com.ibeseech.app.core.localization.AppLanguage
import com.ibeseech.app.core.localization.FoundationLocale
import com.ibeseech.app.core.preferences.FoundationPreferences
import com.ibeseech.app.core.preferences.HeightDisplayUnit
import com.ibeseech.app.feature.entry.AccountRouting
import com.ibeseech.app.feature.entry.ActiveSession
import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.Availability
import com.ibeseech.app.feature.entry.CurrentLocation
import com.ibeseech.app.feature.entry.DatingCity
import com.ibeseech.app.feature.entry.DatingLocation
import com.ibeseech.app.feature.entry.DatingMode
import com.ibeseech.app.feature.entry.DatingPreferenceEditor
import com.ibeseech.app.feature.entry.DatingPreferenceMutation
import com.ibeseech.app.feature.entry.DatingPreferencePolicy
import com.ibeseech.app.feature.entry.DatingPreferences
import com.ibeseech.app.feature.entry.DiscoveryCapabilities
import com.ibeseech.app.feature.entry.DiscoveryDistance
import com.ibeseech.app.feature.entry.DiscoveryFilter
import com.ibeseech.app.feature.entry.DiscoveryLocationLimits
import com.ibeseech.app.feature.entry.DiscoveryMedia
import com.ibeseech.app.feature.entry.DiscoveryPage
import com.ibeseech.app.feature.entry.DiscoveryPaging
import com.ibeseech.app.feature.entry.DiscoveryPhotoDownload
import com.ibeseech.app.feature.entry.DiscoveryPolicy
import com.ibeseech.app.feature.entry.DiscoveryPreferenceDraft
import com.ibeseech.app.feature.entry.DiscoveryProfile
import com.ibeseech.app.feature.entry.DiscoveryProfileOrder
import com.ibeseech.app.feature.entry.DiscoveryQuery
import com.ibeseech.app.feature.entry.DiscoverySettings
import com.ibeseech.app.feature.entry.EntryAuthApi
import com.ibeseech.app.feature.entry.EntrySessions
import com.ibeseech.app.feature.entry.FullStartup
import com.ibeseech.app.feature.entry.KeystoreSessionStorage
import com.ibeseech.app.feature.entry.LegalRequirement
import com.ibeseech.app.feature.entry.LegalRequirements
import com.ibeseech.app.feature.entry.LocationCommand
import com.ibeseech.app.feature.entry.LocationKind
import com.ibeseech.app.feature.entry.LocationPermission
import com.ibeseech.app.feature.entry.LocationPolicy
import com.ibeseech.app.feature.entry.LocationQuality
import com.ibeseech.app.feature.entry.LocationRadius
import com.ibeseech.app.feature.entry.LocationResult
import com.ibeseech.app.feature.entry.LocationRevisions
import com.ibeseech.app.feature.entry.LocationSnapshot
import com.ibeseech.app.feature.entry.LoginPreview
import com.ibeseech.app.feature.entry.MediaMutation
import com.ibeseech.app.feature.entry.OnboardingDraft
import com.ibeseech.app.feature.entry.OnboardingEditor
import com.ibeseech.app.feature.entry.OnboardingField
import com.ibeseech.app.feature.entry.OnboardingMutation
import com.ibeseech.app.feature.entry.OnboardingProgress
import com.ibeseech.app.feature.entry.OnboardingSection
import com.ibeseech.app.feature.entry.OnboardingSectionStore
import com.ibeseech.app.feature.entry.PresenceSettings
import com.ibeseech.app.feature.entry.PrivacyChange
import com.ibeseech.app.feature.entry.ProfileAsset
import com.ibeseech.app.feature.entry.ProfileMediaPolicy
import com.ibeseech.app.feature.entry.ProfileMediaSnapshot
import com.ibeseech.app.feature.entry.ProfilePrivacy
import com.ibeseech.app.feature.entry.ProfileReview
import com.ibeseech.app.feature.entry.RegistrationSubmission
import com.ibeseech.app.feature.entry.SessionCredentials
import com.ibeseech.app.feature.entry.SessionStorage
import com.ibeseech.app.feature.entry.StartupContext
import com.ibeseech.app.feature.entry.StartupIntent
import com.ibeseech.app.feature.entry.StartupPortraitGrant
import com.ibeseech.app.feature.entry.StartupProgress
import com.ibeseech.app.feature.entry.hasDatingLocationPermission
import com.ibeseech.app.feature.entry.legal.PolicyId
import com.ibeseech.app.feature.entry.legal.PolicyLibrary
import com.ibeseech.app.feature.entry.profileMediaCache
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.File
import java.time.Instant
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

class EntryAuthUiTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun restoredOnboardingKeepsGalleryPhotoThroughSessionRecheck() = exerciseDiscoveryAndProfile(dark = true)

    @Test
    fun discoverySearchAndProfileInLightTheme() = exerciseDiscoveryAndProfile(dark = false)

    private fun exerciseDiscoveryAndProfile(dark: Boolean) {
        val expires = Instant.now().plusSeconds(1200).toString()
        val lifecycleOwner =
            object : LifecycleOwner {
                override val lifecycle = LifecycleRegistry.createUnsafe(this)
            }
        val allowRecheck = CountDownLatch(1)
        val restoreCalls = AtomicInteger()
        val portraitPhotoReads = AtomicInteger()
        val discoveryCapabilityReads = AtomicInteger()
        val discoveryFeedReads = AtomicInteger()
        val discoveryFilters = AtomicReference<Map<String, JsonElement>>(emptyMap())
        val durablePreference = !dark
        val savedIdentityOnly = AtomicBoolean(false)
        val discoveryTier = AtomicReference("free")
        val candidateActivity = AtomicReference("online")
        val initialDiscoveryFailures = if (dark) 1 else 2
        val discoveryFailuresRemaining = AtomicInteger(initialDiscoveryFailures)
        val portraitFailuresRemaining = AtomicInteger(initialDiscoveryFailures)
        val presenceStarts = AtomicInteger()
        val presenceStops = AtomicInteger()
        val discoveryVideoRequests = AtomicInteger()
        val pauseForegroundCheck = AtomicBoolean(false)
        val foregroundFailure = AtomicReference<AuthFailure?>(null)
        val allowForegroundCheck = CountDownLatch(1)
        val photosReady = AtomicBoolean(false)
        val complete = AtomicBoolean(false)
        val token = "a".repeat(64)
        val ownerId = UUID.randomUUID().toString()
        var pickerRequest: Int? = null
        val picker =
            object : ActivityResultRegistry() {
                override fun <I, O> onLaunch(
                    requestCode: Int,
                    contract: ActivityResultContract<I, O>,
                    input: I,
                    options: ActivityOptionsCompat?,
                ) {
                    pickerRequest = requestCode
                }
            }
        val pickerOwner =
            object : ActivityResultRegistryOwner {
                override val activityResultRegistry = picker
            }
        var credentials = SessionCredentials("synthetic-access", "synthetic-refresh", UUID.randomUUID().toString(), expires, expires)
        val stored = AtomicReference<SessionCredentials?>(credentials)
        val storage =
            object : SessionStorage {
                override fun read() = stored.get()

                override fun replace(credentials: SessionCredentials) {
                    stored.set(credentials)
                }

                override fun clear() {
                    stored.set(null)
                }
            }
        val city =
            DatingCity(
                "4718711",
                "Pflugerville",
                source = "device",
                observedAt = Instant.now().toString(),
                expiresAt = expires,
                precision = "approximate",
            )
        val preferencesPolicy = DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, emptyList(), emptyList(), emptyList())
        val mediaPolicy =
            ProfileMediaPolicy(
                2,
                10,
                1,
                15_000_000,
                25_000_000,
                500_000,
                1920,
                1080,
                5000,
                10000,
                listOf("image/jpeg"),
                listOf("video/mp4"),
            )
        val api =
            object : EntryAuthApi by SyntheticEntryAuth {
                private val candidates =
                    listOf(
                        DiscoveryProfile(
                            id = "synthetic-discover-sam",
                            firstName = "Sam",
                            age = 29,
                            media =
                                listOf(
                                    DiscoveryMedia("photo-a", "photo"),
                                    DiscoveryMedia("photo-b", "photo"),
                                    DiscoveryMedia("video-a", "video"),
                                ),
                            location = "Pflugerville (US-TX)",
                            distanceWithinMiles = 5,
                            aboutMe = "Synthetic profile details",
                            lookingFor = "long_term,short_term",
                            interests = "music",
                            lifestyle =
                                JsonObject(
                                    mapOf(
                                        "height" to JsonPrimitive("175 cm"),
                                        "smoking" to JsonPrimitive("never_smoke"),
                                        "languages" to JsonPrimitive("lang_en,lang_es"),
                                        "educationLevel" to JsonPrimitive("bachelor"),
                                    ),
                                ),
                            commonGround = JsonObject(mapOf("interests" to JsonArray(listOf(JsonPrimitive("music"))))),
                            activityStatus = "online",
                        ),
                        DiscoveryProfile(
                            id = "synthetic-discover-riley",
                            firstName = "Riley",
                            age = 31,
                            media = listOf(DiscoveryMedia("photo-c", "photo")),
                            photoVerified = true,
                        ),
                        DiscoveryProfile(
                            id = "synthetic-discover-avery",
                            firstName = "Avery",
                            age = 32,
                            media = listOf(DiscoveryMedia("photo-d", "photo")),
                            photoVerified = true,
                            identityVerified = true,
                        ),
                        DiscoveryProfile(
                            id = "synthetic-discover-jordan",
                            firstName = "Jordan",
                            age = 30,
                            media = listOf(DiscoveryMedia("photo-e", "photo")),
                        ),
                    )

                override suspend fun updatePresence(
                    access: String,
                    foreground: Boolean,
                ): PresenceSettings {
                    if (foreground) presenceStarts.incrementAndGet() else presenceStops.incrementAndGet()
                    return PresenceSettings(60)
                }

                override suspend fun discoveryCapabilities(access: String): DiscoveryCapabilities {
                    discoveryCapabilityReads.incrementAndGet()
                    val allTiers = listOf("free", "gold", "platinum")
                    val paidTiers = listOf("gold", "platinum")
                    return DiscoveryCapabilities(
                        revision = 1,
                        policy =
                            DiscoveryPolicy(
                                "enabled",
                                listOf(
                                    DiscoveryFilter("age", true, allTiers, "range", emptyList(), 1),
                                    DiscoveryFilter("distance", true, allTiers, "range", emptyList(), 1),
                                    DiscoveryFilter("datingCategory", true, allTiers, "selection", listOf("man", "woman"), 1),
                                    DiscoveryFilter("languages", true, allTiers, "selection", listOf("lang_en", "lang_es"), 10),
                                    DiscoveryFilter("identityVerified", true, allTiers, "selection", emptyList(), 1),
                                    DiscoveryFilter("children", true, allTiers, "selection", listOf("have_children", "no_children"), 1),
                                    DiscoveryFilter("relationshipIntentions", true, allTiers, "selection", listOf("long_term"), 10),
                                    DiscoveryFilter("religion", true, allTiers, "selection", listOf("christian"), 1),
                                    DiscoveryFilter("minimumPhotos", true, allTiers, "range", emptyList(), 1),
                                    DiscoveryFilter("hasBiography", true, allTiers, "selection", emptyList(), 1),
                                    DiscoveryFilter("height", true, paidTiers, "range", emptyList(), 1),
                                    DiscoveryFilter("recentlyActive", true, paidTiers, "selection", emptyList(), 1),
                                    DiscoveryFilter("education", true, paidTiers, "selection", listOf("bachelor"), 1),
                                    DiscoveryFilter("interests", true, paidTiers, "selection", listOf("music"), 20),
                                ),
                                DiscoveryPaging(10, 20),
                                DiscoveryProfileOrder(
                                    listOf(
                                        "nameAge",
                                        "media",
                                        "verification",
                                        "location",
                                        "lookingFor",
                                        "aboutMe",
                                        "interests",
                                        "lifestyle",
                                    ),
                                ),
                                DiscoveryLocationLimits(emptyMap()),
                                emptyMap(),
                                DiscoveryDistance(listOf(5, 10, 25)),
                            ),
                        tier = discoveryTier.get(),
                        selectedLocations = emptyList(),
                        locationReady = true,
                        verificationLevel = if (durablePreference) 1 else null,
                        resultsIdentityOnly = if (durablePreference) savedIdentityOnly.get() else null,
                        discoveryPreferencesWritable = durablePreference,
                    )
                }

                override suspend fun discoveryQuery(
                    access: String,
                    query: DiscoveryQuery,
                ): DiscoveryPage {
                    if (query.detailId == null) {
                        if (discoveryFailuresRemaining.getAndUpdate { (it - 1).coerceAtLeast(0) } > 0) {
                            throw AuthException(AuthFailure.Unavailable)
                        }
                        val serverFilters =
                            if (durablePreference && savedIdentityOnly.get()) {
                                check("identityVerified" !in query.filters)
                                query.filters + ("identityVerified" to JsonPrimitive(true))
                            } else {
                                query.filters
                            }
                        discoveryFilters.set(serverFilters)
                        discoveryFeedReads.incrementAndGet()
                    }
                    val visibleCandidates =
                        candidates
                            .filter { query.detailId == null || query.detailId == it.id }
                            .map { candidate ->
                                candidate.copy(activityStatus = candidate.activityStatus?.let { candidateActivity.get() })
                            }
                    return DiscoveryPage(1, visibleCandidates, null)
                }

                override suspend fun discoveryPhoto(
                    access: String,
                    memberId: String,
                    mediaId: String,
                    selectedSlot: Int?,
                ): DiscoveryPhotoDownload {
                    check(candidates.single { it.id == memberId }.media.any { it.id == mediaId })
                    if (mediaId == "photo-a" && portraitFailuresRemaining.getAndUpdate { (it - 1).coerceAtLeast(0) } > 0) {
                        throw AuthException(AuthFailure.Timeout)
                    }
                    portraitPhotoReads.incrementAndGet()
                    val bitmap = Bitmap.createBitmap(48, 72, Bitmap.Config.ARGB_8888)
                    try {
                        bitmap.eraseColor(0xFF758C82.toInt())
                        return ByteArrayOutputStream().use { output ->
                            check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, output))
                            DiscoveryPhotoDownload(output.toByteArray(), 60)
                        }
                    } finally {
                        bitmap.recycle()
                    }
                }

                override suspend fun discoveryMediaGrant(
                    access: String,
                    memberId: String,
                    mediaId: String,
                    selectedSlot: Int?,
                ): Nothing {
                    check(memberId == "synthetic-discover-sam" && mediaId == "video-a")
                    discoveryVideoRequests.incrementAndGet()
                    throw AuthException(AuthFailure.Unavailable)
                }

                private val fields =
                    listOf(
                        OnboardingField("firstName", 80, true),
                        OnboardingField("datingPreference", 32, true, listOf("men", "women", "both")),
                        OnboardingField("relationshipIntentions", 100, true, listOf("long_term", "short_term"), multiple = true),
                        OnboardingField("height", 30, false),
                        OnboardingField("biography", 1500, false),
                        OnboardingField("prompt1", 350, false),
                        OnboardingField("prompt2", 350, false),
                    )
                private var revision = 1
                private var draftAnswers =
                    mapOf<String, String?>(
                        "firstName" to "Synthetic",
                        "datingPreference" to "women",
                        "relationshipIntentions" to "long_term",
                        "prompt1" to "Saved prompt",
                        "height" to null,
                    )

                override suspend fun restore(access: String): ActiveSession {
                    if (restoreCalls.incrementAndGet() == 3) check(allowRecheck.await(20, TimeUnit.SECONDS))
                    if (pauseForegroundCheck.compareAndSet(true, false)) check(allowForegroundCheck.await(20, TimeUnit.SECONDS))
                    foregroundFailure.getAndSet(null)?.let { throw AuthException(it) }
                    return ActiveSession(
                        "active",
                        ownerId,
                        credentials.sessionId,
                        expires,
                        if (complete.get()) AccountRouting.Dashboard else AccountRouting.Onboarding,
                    )
                }

                override suspend fun onboarding(access: String) =
                    OnboardingDraft(
                        1,
                        revision,
                        fields,
                        draftAnswers,
                        OnboardingProgress(draftAnswers.size, fields.size, fields.firstOrNull { it.key !in draftAnswers }?.key, false),
                    )

                override suspend fun saveOnboarding(
                    access: String,
                    mutation: OnboardingMutation,
                ): OnboardingDraft {
                    when (mutation.field) {
                        "firstName" -> {
                            check(complete.get())
                        }

                        "datingPreference" -> {
                            check(complete.get())
                            check(mutation.value in setOf("men", "both"))
                        }

                        "relationshipIntentions" -> {
                            assertEquals("long_term,short_term", mutation.value)
                        }

                        "biography" -> {
                            check(!complete.get())
                        }

                        else -> {
                            error("Unexpected profile edit")
                        }
                    }
                    draftAnswers = draftAnswers + (mutation.field to mutation.value)
                    revision++
                    return onboarding(access)
                }

                private var preferenceRevision = 0
                private var savedPreferences =
                    JsonObject(
                        mapOf(
                            "ageRange" to JsonArray(listOf(JsonPrimitive(24), JsonPrimitive(42))),
                            "radius" to JsonPrimitive(25),
                        ),
                    )

                override suspend fun datingPreferences(
                    access: String,
                    mutation: DatingPreferenceMutation?,
                ): DatingPreferences {
                    if (mutation != null && mutation.field in setOf("ageRange", "radius")) {
                        assertEquals(preferenceRevision, mutation.revision)
                        savedPreferences = JsonObject(savedPreferences + (mutation.field to mutation.value))
                        preferenceRevision++
                    }
                    return DatingPreferences(
                        preferenceRevision,
                        preferencesPolicy,
                        emptyMap(),
                        savedPreferences,
                        false,
                        city,
                        true,
                        false,
                        realLocation = true,
                        deviceCity = city,
                    )
                }

                override suspend fun location(
                    access: String,
                    command: LocationCommand?,
                ) = LocationResult(
                    "ok",
                    LocationSnapshot(
                        LocationPolicy(15, false, true, true),
                        CurrentLocation(LocationQuality.Fresh, city.label, 1, expires, "approximate"),
                        homeDeferred = true,
                        dating = DatingLocation(DatingMode.Ask, LocationKind.Current, city.label),
                        radius = LocationRadius(25, "mi", preferencesPolicy),
                        remoteSlots = 0,
                        revisions = LocationRevisions(1, 0, 0),
                    ),
                )

                override suspend fun profileMedia(
                    access: String,
                    mutation: MediaMutation?,
                ): ProfileMediaSnapshot =
                    ProfileMediaSnapshot(
                        if (photosReady.get()) {
                            List(2) { position ->
                                ProfileAsset("fixture-photo-$position", "photo", "review", position, "image/jpeg", 1000)
                            }
                        } else {
                            emptyList()
                        },
                        mediaPolicy,
                        if (photosReady.get()) 2 else 0,
                        photosReady.get(),
                        false,
                    )

                override suspend fun profileReview(
                    access: String,
                    reviewToken: String?,
                ): ProfileReview {
                    if (reviewToken != null) {
                        assertEquals(token, reviewToken)
                        complete.set(true)
                    }
                    return ProfileReview(
                        onboarding(access),
                        emptyList(),
                        2,
                        2,
                        city.label,
                        null,
                        true,
                        true,
                        complete.get(),
                        token,
                    )
                }

                private var sharedPrivacyFields = emptySet<String>()
                private var privacyRevision = 0

                override suspend fun profilePrivacy(
                    access: String,
                    change: PrivacyChange?,
                ): ProfilePrivacy {
                    if (change != null) {
                        assertEquals(privacyRevision, change.revision)
                        sharedPrivacyFields = change.shown
                        change.resultsIdentityOnly?.let(savedIdentityOnly::set)
                        privacyRevision++
                    }
                    return ProfilePrivacy(
                        1,
                        privacyRevision,
                        "standard",
                        false,
                        false,
                        sharedPrivacyFields,
                        listOf("relationshipIntentions", "online", "recentlyActive"),
                        draftAnswers.filterKeys { it in sharedPrivacyFields },
                        false,
                        resultsIdentityOnly = if (durablePreference) savedIdentityOnly.get() else null,
                    )
                }

                override suspend fun signOut(
                    access: String,
                    all: Boolean,
                ) = Unit

                override suspend fun signIn(
                    address: String,
                    password: String,
                ): SessionCredentials {
                    check(complete.get())
                    credentials = credentials.copy(sessionId = UUID.randomUUID().toString())
                    return credentials
                }
            }
        val sessions = EntrySessions(api, storage)
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val preferences = context.getSharedPreferences("test-onboarding-$ownerId", 0)
        val sections = OnboardingSectionStore(preferences)
        val launchNumber = mutableIntStateOf(0)
        instrumentation.uiAutomation.grantRuntimePermission(context.packageName, Manifest.permission.ACCESS_COARSE_LOCATION)
        compose.runOnUiThread { lifecycleOwner.lifecycle.currentState = Lifecycle.State.RESUMED }
        compose.setContent {
            CompositionLocalProvider(LocalLifecycleOwner provides lifecycleOwner, LocalActivityResultRegistryOwner provides pickerOwner) {
                FoundationLocale(AppLanguage.ENGLISH) {
                    IbeseechTheme(dark = dark) {
                        key(launchNumber.intValue) {
                            LoginPreview(true, {}, {}, api, sessions, onboardingSections = OnboardingSectionStore(preferences))
                        }
                    }
                }
            }
        }
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-continue-onboarding") }
        compose.onNodeWithTag("entry-continue-onboarding").performClick()
        compose.waitUntil(10_000) { compose.hasEntryNode("onboarding-next") }
        compose.onNodeWithTag("onboarding-next").performClick()
        compose.onNodeWithTag("onboarding-next").performClick()
        compose.onNodeWithTag("onboarding-skip").performClick()
        compose.waitUntil(10_000) { compose.hasEntryNode("onboarding-continue-location") }
        compose.onNodeWithText("Your profile details are complete").assertExists()
        compose.onNodeWithText("Ready to share your location and add profile photos?").assertExists()
        compose.onNodeWithText("Let others see how beautiful you are.").assertDoesNotExist()
        compose.onNodeWithText("Profile privacy").performScrollTo().performClick()
        compose.onNodeWithText("Profile preview").performScrollTo().performClick()
        compose.onNodeWithText("Looking for").assertDoesNotExist()
        compose.onNodeWithText("Done").performClick()
        compose.onNodeWithText("Your profile details are complete").assertExists()
        compose.onNodeWithTag("onboarding-continue-location").performClick()
        compose.waitUntil(10_000) { compose.hasEntryNode("profile-media-back") }
        compose.onNodeWithTag("location-management").assertDoesNotExist()
        compose.onNodeWithText("Dating location").assertDoesNotExist()
        compose.onNodeWithText("Progress", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Let others see how beautiful you are.").assertExists()
        compose.onNodeWithText("Select").assertExists()
        compose.waitUntil(10_000) { sections.read(ownerId) == OnboardingSection.Photos }
        compose.runOnIdle { launchNumber.intValue++ }
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-continue-onboarding") }
        compose.onNodeWithTag("profile-media-back").assertDoesNotExist()
        compose.onNodeWithTag("entry-continue-onboarding").performClick()
        compose.waitUntil(10_000) { compose.hasEntryNode("profile-media-back") }
        val image = File.createTempFile("gallery-test-", ".jpg", profileMediaCache(context))
        val secondImage = File.createTempFile("gallery-test-", ".jpg", profileMediaCache(context))
        try {
            val bitmap = Bitmap.createBitmap(120, 120, Bitmap.Config.ARGB_8888)
            try {
                check(image.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 85, it) })
            } finally {
                bitmap.recycle()
            }
            image.copyTo(secondImage, overwrite = true)
            val picked = FileProvider.getUriForFile(context, context.packageName + ".profile-media", image)
            val pickedSecond = FileProvider.getUriForFile(context, context.packageName + ".profile-media", secondImage)
            compose.onNodeWithText("Select").performScrollTo().performClick()
            compose.onNodeWithText("Choose photos or videos").performClick()
            try {
                compose.runOnIdle {
                    lifecycleOwner.lifecycle.currentState = Lifecycle.State.STARTED
                    picker.dispatchResult(checkNotNull(pickerRequest), listOf<Uri>(picked))
                    lifecycleOwner.lifecycle.currentState = Lifecycle.State.RESUMED
                }
                compose.waitUntil(10_000) { restoreCalls.get() >= 3 }
                compose.waitForIdle()
            } finally {
                allowRecheck.countDown()
            }
            compose.waitUntil(10_000) { compose.hasEntryNode("profile-media-back") }
            compose.waitUntil(10_000) { compose.onAllNodesWithText("Upload").fetchSemanticsNodes().size == 1 }
            compose.waitUntil(10_000) {
                compose
                    .onNodeWithTag("profile-media-slide-position")
                    .fetchSemanticsNode()
                    .config
                    .getOrNull(SemanticsProperties.StateDescription) == "Item 1 of 1"
            }
            compose.onNodeWithText("Add at least 2 photos to continue.").assertExists()
            compose.onNodeWithText("Upload").assertIsNotEnabled()
            compose.onNodeWithContentDescription("Profile photo").performScrollTo().performClick()
            compose.onNodeWithTag("profile-media-actions").assertExists()
            compose.onNodeWithText("Replace").assertExists()
            compose.onNodeWithText("Crop photo").performClick()
            compose.waitUntil(10_000) { compose.hasEntryNode("profile-photo-crop-frame") }
            compose.onNode(isDialog()).assertDoesNotExist()
            compose.onNodeWithText("Cancel").performClick()
            compose.onNodeWithTag("profile-photo-crop-frame").assertDoesNotExist()
            compose.onNodeWithTag("profile-media-back").assertExists()
            compose.onNodeWithContentDescription("Profile photo").performScrollTo().performClick()
            compose.onNodeWithText("Crop photo").performClick()
            compose.waitUntil(10_000) { compose.hasEntryNode("profile-photo-crop-frame") }
            compose.onNodeWithText("Accept").performClick()
            compose.waitUntil(10_000) { !compose.hasEntryNode("profile-photo-crop-frame") }
            compose.onNodeWithContentDescription("Profile photo").performScrollTo().performClick()
            compose.onNodeWithText("Remove").performClick()
            compose.onNodeWithText("Select").performScrollTo().performClick()
            compose.onNodeWithText("Choose photos or videos").performClick()
            compose.runOnIdle { picker.dispatchResult(checkNotNull(pickerRequest), listOf<Uri>(picked, pickedSecond)) }
            compose.waitUntil(10_000) {
                compose
                    .onNodeWithTag("profile-media-slide-position")
                    .fetchSemanticsNode()
                    .config
                    .getOrNull(SemanticsProperties.StateDescription) == "Item 1 of 2"
            }
            compose.onNodeWithText("Add at least 2 photos to continue.").assertDoesNotExist()
            compose
                .onNodeWithTag("profile-media-slide-position")
                .assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Item 1 of 2"))
            val carousel = compose.onNodeWithTag("profile-media-carousel").performScrollTo()
            carousel.performTouchInput { swipeLeft() }
            carousel.performTouchInput { swipeLeft() }
            compose.onNodeWithText("Select").assertExists()
        } finally {
            image.delete()
            secondImage.delete()
        }
        compose.onNodeWithTag("profile-media-back").performClick()
        compose.onNodeWithText("Your profile details are complete").assertExists()

        fun tap(
            tag: String,
            scroll: Boolean = false,
        ) {
            compose.waitUntil(10_000) { compose.hasEntryNode(tag) }
            val node = compose.onNodeWithTag(tag)
            if (scroll) node.performScrollTo()
            node.performClick()
        }

        photosReady.set(true)
        tap("onboarding-continue-location")
        tap("profile-media-review", scroll = true)
        compose.waitUntil(10_000) { sections.read(ownerId) == OnboardingSection.Review }
        compose.runOnIdle { launchNumber.intValue++ }
        tap("entry-continue-onboarding")
        compose.waitUntil(10_000) { compose.hasEntryNode("member-edit-dating-location") }
        tap("member-edit-dating-location", scroll = true)
        compose.onNodeWithTag("location-current-state").assertExists()
        tap("dating-preferences-next")
        compose.waitUntil(10_000) { compose.hasEntryNode("member-complete-profile") }
        compose.onNodeWithText("Pflugerville").assertExists()
        tap("member-review-photos", scroll = true)
        compose.waitUntil(10_000) { compose.hasEntryNode("profile-media-back") }
        tap("profile-media-review", scroll = true)
        compose.onNodeWithText("Edit profile").assertDoesNotExist()
        tap("member-review-field-height", scroll = true)
        compose.onNodeWithText("Height").assertExists()
        compose.onNodeWithText("Feet and inches").performScrollTo().performClick()
        tap("onboarding-back")
        tap("member-review-field-relationshipIntentions", scroll = true)
        compose.onNodeWithText("Select all that apply").assertExists()
        compose.onNodeWithText("Long-term relationship").assertIsSelected()
        compose.onNodeWithText("Short-term relationship").performScrollTo().performClick()
        compose.onNodeWithText("Long-term relationship").assertIsSelected()
        compose.onNodeWithText("Short-term relationship").assertIsSelected()
        tap("onboarding-next")
        compose.waitUntil(10_000) { compose.hasEntryNode("member-complete-profile") }
        compose.onNodeWithText("Long-term relationship, Short-term relationship").assertExists()
        compose.onNodeWithTag("member-navigation").assertDoesNotExist()
        tap("member-complete-profile")
        compose.waitUntil(10_000) { compose.hasEntryNode("discovery-cards") }
        compose.onNodeWithTag("member-tab-Discover").assertIsSelected()
        if (!dark) {
            compose.waitUntil(10_000) { compose.hasEntryNode("discovery-search-again") }
            compose.onNodeWithText("We couldn’t load profiles just now.").assertIsDisplayed()
            compose.onNodeWithText("Search again").performClick()
        }
        if (!dark) {
            val reloadPortrait = hasTestTag("discovery-reload-photo") and hasAnyAncestor(hasTestTag("discovery-portrait"))
            compose.waitUntil(10_000) { compose.onAllNodes(reloadPortrait).fetchSemanticsNodes().isNotEmpty() }
            compose.onNodeWithText("We couldn’t load this photo.").assertExists()
            compose.onNodeWithText("Sam, 29").assertExists()
            compose.onNode(reloadPortrait).performClick()
        }
        compose.waitUntil(10_000) { compose.hasEntryNode("discovery-portrait-photo") }
        compose.onNodeWithText("Sam, 29").assertExists()
        assertEquals(0, portraitFailuresRemaining.get())
        compose.onNodeWithText("We couldn’t load this photo.").assertDoesNotExist()
        val portrait = compose.onNodeWithTag("discovery-portrait")
        val swipeProfile = compose.onNodeWithTag("discovery-swipe-profile")
        val discover = compose.onNodeWithTag("discovery-cards")
        val reactionLabels = listOf("Not like", "Like", "Super Like")
        for (label in reactionLabels) compose.onNodeWithContentDescription(label).assertDoesNotExist()
        assertEquals(reactionLabels, swipeProfile.fetchSemanticsNode().config[SemanticsActions.CustomActions].map { it.label })
        assertEquals(0, discoveryFailuresRemaining.get())
        assertEquals(1, discoveryFeedReads.get())
        compose.onNodeWithText("We couldn’t load profiles just now.").assertDoesNotExist()
        compose.onNodeWithTag("discovery-search-again").assertDoesNotExist()
        compose.onNodeWithText("Photo unverified").assertExists()
        compose.onNodeWithTag("discovery-photo-unverified-icon").assertExists()
        val onlineBadge = compose.onNode(hasText("Online") and hasAnyAncestor(hasTestTag("discovery-portrait")))
        val portraitName = compose.onNodeWithText("Sam, 29")
        assertTrue(onlineBadge.fetchSemanticsNode().boundsInRoot.bottom <= portraitName.fetchSemanticsNode().boundsInRoot.top)
        compose.waitUntil(10_000) { presenceStarts.get() > 0 }
        compose.onNodeWithText("Current location").assertDoesNotExist()
        val profileCity = compose.onNodeWithText("Pflugerville")
        val distance = compose.onNodeWithText("Within 5 miles")
        compose.onNodeWithText("Pflugerville, TX").assertDoesNotExist()
        assertTrue(profileCity.fetchSemanticsNode().boundsInRoot.bottom <= distance.fetchSemanticsNode().boundsInRoot.top)
        compose.onNodeWithText("Synthetic profile details").performScrollTo().assertExists()
        compose.onNodeWithText("Looking for").performScrollTo().assertExists()
        compose.onNodeWithText("Long-term relationship").assertExists()
        compose.onNodeWithText("Short-term relationship").assertExists()
        compose.onNodeWithText("Essentials").performScrollTo().assertExists()
        compose.onNodeWithText("Interests and hobbies").performScrollTo().assertExists()
        compose.onNodeWithText("5'9\"").performScrollTo().assertExists()
        val displayPreferences = FoundationPreferences(context)
        runBlocking { displayPreferences.setHeightUnit(HeightDisplayUnit.Centimetres) }
        compose.onNodeWithText("175 cm").performScrollTo().assertExists()
        runBlocking { displayPreferences.setHeightUnit(HeightDisplayUnit.FeetAndInches) }
        compose.onNodeWithContentDescription("Height").assertExists()
        compose.onNodeWithContentDescription("Smoking habits").assertExists()
        compose.onNodeWithText("Height").assertDoesNotExist()
        compose.onNodeWithText("Lifestyle").performScrollTo().assertExists()
        compose.onNodeWithText("Personal details").performScrollTo().assertExists()
        compose.onNodeWithText("Languages spoken").performScrollTo().assertExists()
        compose.onNodeWithText("English").assertExists()
        compose.onNodeWithText("Spanish").assertExists()
        val commonGroundHeading = "Things you have in common"
        compose.onNodeWithText(commonGroundHeading).performScrollTo().assertExists()
        val orderedHeadings =
            listOf("About me", "Essentials", "Looking for", commonGroundHeading, "Interests and hobbies", "Lifestyle", "Personal details")
                .map { label ->
                    val heading = compose.onNodeWithText(label).fetchSemanticsNode()
                    val coordinates = heading.layoutInfo.coordinates
                    coordinates.localToRoot(Offset.Zero).y
                }
        assertTrue(orderedHeadings.zipWithNext().all { (before, after) -> before < after })
        compose.onNodeWithText("View profile").assertDoesNotExist()
        assertEquals(0, discoveryVideoRequests.get())
        compose.onNodeWithText("Profile video").performScrollTo().performClick()
        compose.waitUntil(10_000) { discoveryVideoRequests.get() == 1 }
        val coverPhoto = compose.onNodeWithTag("discovery-portrait-photo")
        coverPhoto.performScrollTo().performTouchInput { click(center) }
        compose.onNodeWithTag("discovery-photo-viewer").assertExists()
        compose.onNodeWithText("Back").assertDoesNotExist()
        compose.onAllNodesWithTag("discovery-expanded-photo")[0].assertExists()
        val photoViewer = compose.onNodeWithTag("discovery-photo-viewer")
        photoViewer.assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Item 1 of 2"))
        photoViewer.performTouchInput { swipeLeft() }
        photoViewer.assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Item 2 of 2"))
        compose.waitUntil(10_000) { compose.onAllNodesWithTag("discovery-expanded-photo").fetchSemanticsNodes().size == 2 }
        photoViewer.performTouchInput { click(center) }
        compose.onNodeWithTag("discovery-photo-viewer").assertDoesNotExist()
        compose.onNodeWithText("Sam, 29").assertExists()
        val checksBeforeBackground = restoreCalls.get()
        val startsBeforeBackground = presenceStarts.get()
        val stopsBeforeBackground = presenceStops.get()
        pauseForegroundCheck.set(true)
        try {
            compose.runOnUiThread { lifecycleOwner.lifecycle.currentState = Lifecycle.State.CREATED }
            compose.waitUntil(10_000) { presenceStops.get() > stopsBeforeBackground }
            assertEquals(startsBeforeBackground, presenceStarts.get())
            compose.runOnUiThread { lifecycleOwner.lifecycle.currentState = Lifecycle.State.RESUMED }
            compose.waitUntil(10_000) { restoreCalls.get() > checksBeforeBackground }
            compose.onNodeWithTag("entry-restoring").assertDoesNotExist()
            compose.onNodeWithTag("discovery-cards").assertExists()
            compose.onNodeWithText("Sam, 29").assertExists()
            assertEquals(1, discoveryFeedReads.get())
        } finally {
            allowForegroundCheck.countDown()
        }
        compose.waitUntil(10_000) { compose.hasEntryNode("discovery-cards") && presenceStarts.get() > startsBeforeBackground }
        coverPhoto.assertExists()
        compose.onNodeWithText("Sam, 29").assertExists()
        if (!durablePreference) assertEquals(initialDiscoveryFailures + 1, discoveryCapabilityReads.get())
        assertEquals(1, discoveryFeedReads.get())
        assertEquals(3, portraitPhotoReads.get())
        tap("member-tab-Events")
        tap("member-tab-Discover")
        coverPhoto.assertExists()
        if (!durablePreference) assertEquals(initialDiscoveryFailures + 1, discoveryCapabilityReads.get())
        assertEquals(1, discoveryFeedReads.get())
        assertEquals(3, portraitPhotoReads.get())

        fun dragPortrait(
            label: String,
            direction: Offset,
            complete: Boolean,
        ) {
            val feedback = compose.onNodeWithContentDescription(label)
            val cover = compose.onNodeWithTag("discovery-portrait-photo")
            val vertical = direction.y != 0f
            compose.waitUntil(10_000) { compose.hasEntryNode("discovery-portrait-photo") }
            portrait.performScrollTo()
            val portraitBounds = portrait.fetchSemanticsNode().boundsInRoot
            val discoverBounds = discover.fetchSemanticsNode().boundsInRoot
            val center = portraitBounds.center - discoverBounds.topLeft
            val axis = Offset(portraitBounds.width * direction.x, portraitBounds.height * direction.y)
            discover.performTouchInput {
                val start = center - axis * 0.38f
                down(start)
                moveTo(start + axis * 0.25f)
            }
            feedback.assertExists()
            compose.onNodeWithTag("discovery-next-preview").assertExists()
            val initialBounds = feedback.fetchSemanticsNode().boundsInRoot
            val crossAxisTravel = if (vertical) Offset.Zero else Offset(0f, portraitBounds.height * 0.05f)
            discover.performTouchInput { moveTo(center + axis * 0.17f + crossAxisTravel) }
            val centeredIcon = feedback.fetchSemanticsNode().boundsInRoot
            val iconTravel = centeredIcon.center - initialBounds.center
            assertTrue(if (vertical) iconTravel.y > 0f else iconTravel.x * direction.x > 0f)
            if (!vertical) assertEquals(initialBounds.center.y, centeredIcon.center.y, 1f)
            assertEquals(portraitBounds.center.x, centeredIcon.center.x, 1f)
            assertEquals(portraitBounds.center.y, centeredIcon.center.y, 1f)
            val middleCover = cover.fetchSemanticsNode().boundsInRoot
            if (complete) discover.performTouchInput { moveTo(center + axis * 0.38f - crossAxisTravel) }
            val farCover = cover.fetchSemanticsNode().boundsInRoot
            val stoppedIcon = feedback.fetchSemanticsNode().boundsInRoot
            val coverTravel =
                when {
                    vertical -> farCover.top - middleCover.top
                    direction.x > 0f -> farCover.left - middleCover.left
                    else -> middleCover.right - farCover.right
                }
            val extent = if (vertical) portraitBounds.height else portraitBounds.width
            if (complete) assertTrue(coverTravel > extent * 0.1f)
            assertEquals(portraitBounds.center.x, stoppedIcon.center.x, 1f)
            assertEquals(portraitBounds.center.y, stoppedIcon.center.y, 1f)
            compose.onNodeWithTag("discovery-photo-viewer").assertDoesNotExist()
            if (complete) discover.performTouchInput { moveTo(center + axis * 0.27f - crossAxisTravel) }
            if (complete && direction.x > 0f) {
                compose.mainClock.autoAdvance = false
                try {
                    discover.performTouchInput { up() }
                    compose.mainClock.advanceTimeBy(96L)
                    compose.onNodeWithTag("discovery-next-preview").assertExists()
                    val exitingCover = cover.fetchSemanticsNode().boundsInRoot
                    assertTrue(exitingCover.isEmpty || exitingCover.left > farCover.left)
                    compose.mainClock.advanceTimeBy(192L)
                    compose.onNodeWithText("Avery, 32").assertExists()
                    val hearts = compose.onNodeWithTag("discovery-like-burst")
                    hearts.assertExists()
                    compose.mainClock.advanceTimeBy(950L)
                    hearts.assertExists()
                    compose.mainClock.advanceTimeBy(500L)
                    hearts.assertDoesNotExist()
                    tap("discovery-open-settings")
                    compose.mainClock.advanceTimeBy(96L)
                    val settings = compose.onNodeWithTag("discovery-settings")
                    val entering = settings.fetchSemanticsNode().boundsInRoot
                    compose.mainClock.advanceTimeBy(272L)
                    val opened = settings.fetchSemanticsNode().boundsInRoot
                    assertTrue(entering.left > opened.left)
                    val drawer = compose.onNodeWithTag("discovery-settings-drawer").fetchSemanticsNode().boundsInRoot
                    assertEquals(drawer.width * 0.9f, opened.width, 2f)
                    assertEquals(drawer.right, opened.right, 1f)
                    tap("discovery-settings-back")
                    compose.mainClock.advanceTimeBy(96L)
                    val exiting = settings.fetchSemanticsNode().boundsInRoot
                    assertTrue(exiting.left > opened.left)
                    compose.mainClock.advanceTimeBy(272L)
                    settings.assertDoesNotExist()
                    compose.onNodeWithText("Avery, 32").assertExists()
                    hearts.assertDoesNotExist()
                } finally {
                    compose.mainClock.autoAdvance = true
                }
            } else {
                discover.performTouchInput { up() }
            }
        }
        portrait.performScrollTo().performTouchInput {
            down(center)
            moveTo(center - Offset(width * 0.05f, 0f))
            up()
        }
        compose.onNodeWithText("Sam, 29").assertExists()

        val discoverBounds = discover.fetchSemanticsNode().boundsInRoot
        val lifestyle = compose.onNodeWithText("Lifestyle").performScrollTo()
        val lifestyleBounds = lifestyle.fetchSemanticsNode().boundsInRoot
        val scrollNode = compose.onNode(SemanticsMatcher.keyIsDefined(SemanticsProperties.VerticalScrollAxisRange))
        val scrollRange = scrollNode.fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange]
        val beforeScroll = compose.runOnIdle { scrollRange.value() }
        val scrollStart = lifestyleBounds.center - discoverBounds.topLeft
        discover.performTouchInput {
            swipe(scrollStart, scrollStart + Offset(0f, height * 0.12f))
        }
        compose.onNodeWithContentDescription("Super Like").assertDoesNotExist()
        assertTrue(compose.runOnIdle { scrollRange.value() } < beforeScroll)

        val commonGround = compose.onNodeWithText(commonGroundHeading).performScrollTo()
        val heading = commonGround.fetchSemanticsNode().boundsInRoot
        val profileBounds = swipeProfile.fetchSemanticsNode().boundsInRoot
        val start = Offset(profileBounds.center.x + profileBounds.width * 0.32f, heading.center.y) - discoverBounds.topLeft
        discover.performTouchInput {
            down(start)
            moveTo(start - Offset(profileBounds.width * 0.1f, 0f))
        }
        val movedHeading = commonGround.fetchSemanticsNode().boundsInRoot
        assertTrue(movedHeading.right < heading.right)
        discover.performTouchInput { moveTo(start - Offset(profileBounds.width * 0.55f, 0f)) }
        val swipeFeedback = compose.onNodeWithContentDescription("Not like").fetchSemanticsNode().boundsInRoot
        assertEquals(profileBounds.center.x, swipeFeedback.center.x, 1f)
        assertEquals(profileBounds.center.y, swipeFeedback.center.y, 1f)
        discover.performTouchInput { up() }
        compose.waitUntil(10_000) { !compose.hasEntryNode("discovery-next-preview") }
        compose.onNodeWithText("Sam, 29").assertExists()
        val settledHeading = commonGround.fetchSemanticsNode().boundsInRoot
        assertEquals(heading.center.x, settledHeading.center.x, 1f)
        discover.performTouchInput {
            down(start)
            moveTo(start - Offset(profileBounds.width * 0.65f, 0f))
            up()
        }
        compose.waitUntil(10_000) { compose.onAllNodesWithText("Riley, 31").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("Riley, 31").assertExists()
        compose.onNodeWithText("Recently active").assertDoesNotExist()
        compose.onNodeWithText("Essentials").assertDoesNotExist()
        compose.onNodeWithText("Lifestyle").assertDoesNotExist()
        compose.onNodeWithText("Languages spoken").assertDoesNotExist()
        compose.onNodeWithText(commonGroundHeading).assertDoesNotExist()
        compose.onNodeWithText("Photo Verified").assertExists()
        compose.onNodeWithTag("discovery-photo-verified-icon").assertExists()
        compose.onNodeWithContentDescription("Photo and identity verified").assertDoesNotExist()
        compose.onNodeWithText("iBeseech").assertExists()
        tap("discovery-open-settings")
        compose.onNodeWithTag("discovery-settings").assertExists()
        compose.onNode(isDialog()).assertExists()
        tap("discovery-settings-dismiss")
        compose.onNodeWithTag("discovery-settings").assertDoesNotExist()
        compose.onNodeWithText("Riley, 31").assertExists()
        tap("discovery-open-search")
        compose.waitUntil(10_000) {
            compose.hasEntryNode("discovery-search") && discoveryFeedReads.get() >= 2
        }
        compose.onNodeWithTag("member-tab-Discover").assertIsSelected()
        val searchRequests = discoveryFeedReads.get()
        foregroundFailure.set(AuthFailure.Network)
        repeat(2) {
            val previousChecks = restoreCalls.get()
            compose.runOnUiThread {
                lifecycleOwner.lifecycle.currentState = Lifecycle.State.CREATED
                lifecycleOwner.lifecycle.currentState = Lifecycle.State.RESUMED
            }
            compose.waitUntil(10_000) { restoreCalls.get() > previousChecks }
            compose.onNodeWithTag("entry-restoring").assertDoesNotExist()
            compose.onNodeWithTag("discovery-search").assertExists()
            compose.onNodeWithText("Sam, 29").assertExists()
            assertEquals(searchRequests, discoveryFeedReads.get())
        }
        candidateActivity.set("recently_active")
        compose.onNodeWithText("Sam, 29").performScrollTo().performClick()
        compose.waitUntil(10_000) { compose.onAllNodesWithText("Recently active").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("Online").assertDoesNotExist()
        val detailBadge = compose.onNodeWithText("Recently active").fetchSemanticsNode().boundsInRoot
        val detailName = compose.onNodeWithText("Sam, 29").fetchSemanticsNode().boundsInRoot
        assertTrue(detailBadge.bottom <= detailName.top)
        candidateActivity.set("online")
        tap("discovery-detail-photo", scroll = true)
        compose.onNodeWithTag("discovery-photo-viewer").assertExists()
        pressBack()
        compose.onNodeWithTag("discovery-photo-viewer").assertDoesNotExist()
        compose.onNodeWithTag("discovery-back").assertExists()
        tap("discovery-back")
        tap("discovery-back")
        compose.waitUntil(10_000) { compose.hasEntryNode("discovery-cards") }
        for (tab in listOf("Events", "Likes", "Chat")) {
            tap("member-tab-$tab")
            compose.onNodeWithTag("member-tab-$tab").assertIsSelected()
            compose.onNodeWithTag("member-placeholder-$tab").assertExists()
            compose.onNodeWithText("Coming soon").assertExists()
            tap("member-tab-Discover")
            compose.onNodeWithText("Riley, 31").assertExists()
        }
        tap("member-tab-Profile")
        compose.waitUntil(10_000) { compose.hasEntryNode("member-dashboard") }
        tap("member-tab-Discover")
        compose.onNodeWithText("Riley, 31").assertExists()
        if (!durablePreference) assertEquals(initialDiscoveryFailures + 2, discoveryCapabilityReads.get())
        assertEquals(2, discoveryFeedReads.get())
        dragPortrait("Like", Offset(1f, 0f), complete = false)
        compose.waitUntil(10_000) { !compose.hasEntryNode("discovery-next-preview") }
        compose.onNodeWithText("Riley, 31").assertExists()
        compose.onNodeWithTag("discovery-like-burst").assertDoesNotExist()
        dragPortrait("Like", Offset(1f, 0f), complete = true)
        compose.waitUntil(10_000) { compose.onAllNodesWithText("Avery, 32").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("Avery, 32").assertExists()
        compose.onNodeWithContentDescription("Photo and identity verified").assertExists()
        compose.onNodeWithText("Photo Verified").assertDoesNotExist()
        dragPortrait("Super Like", Offset(0f, 1f), complete = false)
        compose.waitUntil(10_000) { !compose.hasEntryNode("discovery-next-preview") }
        compose.onNodeWithText("Avery, 32").assertExists()
        dragPortrait("Super Like", Offset(0f, 1f), complete = true)
        compose.waitUntil(10_000) {
            compose.onAllNodesWithText("Jordan, 30").fetchSemanticsNodes().isNotEmpty() && discoveryFeedReads.get() == 2
        }
        portrait.performScrollTo()
        val lastPortrait = portrait.fetchSemanticsNode().boundsInRoot
        val lastCenter = lastPortrait.center - discoverBounds.topLeft
        compose.mainClock.autoAdvance = false
        try {
            discover.performTouchInput {
                swipe(lastCenter - Offset(lastPortrait.width * 0.34f, 0f), lastCenter + Offset(lastPortrait.width * 0.31f, 0f))
            }
            compose.mainClock.advanceTimeBy(320L)
            compose.onNodeWithTag("discovery-like-burst").assertExists()
            tap("discovery-open-settings")
            compose.mainClock.advanceTimeBy(272L)
            compose.onNodeWithTag("discovery-settings").assertExists()
            compose.onNodeWithTag("discovery-like-burst").assertDoesNotExist()
            compose.mainClock.autoAdvance = true
            pressBack()
            compose.waitUntil(10_000) { !compose.hasEntryNode("discovery-settings") }
            compose.onNodeWithText("Jordan, 30").assertExists()
            compose.onNodeWithTag("discovery-like-burst").assertDoesNotExist()
        } finally {
            compose.mainClock.autoAdvance = true
        }
        tap("discovery-open-settings")
        compose.onNodeWithTag("discovery-settings-quick").assertIsSelected()
        compose.onNodeWithTag("discovery-settings-filter-children").assertDoesNotExist()
        compose.onNodeWithTag("discovery-settings-filter-interests").assertDoesNotExist()
        tap("discovery-settings-filter-datingCategory")
        compose.onNodeWithTag("discovery-filter-sheet").assertExists()
        compose.onNode(hasText("Women") and SemanticsMatcher.expectValue(SemanticsProperties.Selected, true)).assertExists()
        compose.onNodeWithText("Non-binary").assertIsNotEnabled()
        compose.onNodeWithText("Men").performClick()
        tap("discovery-filter-done")
        compose.onNodeWithText("24–42").performScrollTo().assertExists()
        val ageThumbs =
            hasAnyAncestor(hasTestTag("discovery-age-slider")) and SemanticsMatcher.keyIsDefined(SemanticsActions.SetProgress)
        compose.onAllNodes(ageThumbs)[0].performSemanticsAction(SemanticsActions.SetProgress) { set ->
            assertTrue(set(27f))
        }
        val anyAge = compose.onNodeWithTag("discovery-age-any")
        anyAge
            .performScrollTo()
            .assertIsOff()
            .performClick()
            .assertIsOn()
        compose.onNodeWithText("27–42").assertDoesNotExist()
        anyAge.performClick().assertIsOff()
        compose.onNodeWithText("27–42").assertExists()
        compose.onNodeWithText("Within 25 miles").performScrollTo().assertExists()
        compose
            .onNodeWithTag("discovery-distance-slider")
            .performScrollTo()
            .performSemanticsAction(SemanticsActions.SetProgress) { increment ->
                assertTrue(increment(1f))
            }
        compose.onNodeWithTag("discovery-filter-sheet").assertDoesNotExist()
        compose.onNodeWithTag("discovery-settings-verification-icon").performScrollTo().assertIsDisplayed()
        tap("discovery-settings-filter-identityVerified", scroll = true)
        compose.onNodeWithTag("discovery-settings-filter-identityVerified").assertIsOn()
        tap("discovery-settings-filter-languages", scroll = true)
        compose.onNodeWithText("English").performScrollTo().performClick()
        tap("discovery-filter-done")
        compose.onNodeWithText("Ethnicity").performScrollTo().assertExists()
        tap("discovery-settings-deeper")
        compose.onNodeWithTag("discovery-settings-deeper").assertIsSelected()
        compose.onNodeWithTag("discovery-settings-filter-age").assertDoesNotExist()
        compose.onNodeWithTag("discovery-settings-filter-minimumPhotos").assertDoesNotExist()
        compose.onNodeWithTag("discovery-settings-filter-hasBiography").assertDoesNotExist()
        compose.onNodeWithTag("discovery-settings-filter-height").assertDoesNotExist()
        compose.onNodeWithText("Height").assertExists()
        compose.onNodeWithTag("discovery-settings-upgrade-height").assertExists()
        compose.onNodeWithText("Recently active").performScrollTo().assertIsDisplayed()
        compose.onNodeWithTag("discovery-settings-filter-recentlyActive").assertDoesNotExist()
        tap("discovery-settings-upgrade-recentlyActive", scroll = true)
        compose.onNodeWithText("Coming soon").assertExists()
        compose.onNodeWithText("Close").performClick()
        compose.onNodeWithText("Coming soon").assertDoesNotExist()
        compose.onNodeWithTag("discovery-settings-filter-height").assertDoesNotExist()
        compose.onNodeWithText("Weight").assertExists()
        compose.onNodeWithText("Unavailable").assertExists()
        compose.onNodeWithTag("discovery-settings-filter-education").assertDoesNotExist()
        compose.onNodeWithTag("discovery-settings-filter-religion").assertExists()
        compose.onNodeWithTag("discovery-settings-filter-relationshipIntentions").assertExists()
        compose
            .onNode(hasScrollAction() and hasAnyAncestor(hasTestTag("discovery-settings")))
            .performScrollToNode(hasTestTag("discovery-settings-filter-children"))
        tap("discovery-settings-filter-children")
        compose.onNodeWithText("I have children").performScrollTo().performClick()
        tap("discovery-filter-done")
        tap("discovery-settings-apply")
        compose.waitUntil(10_000) { discoveryFeedReads.get() == 3 }
        assertEquals(
            mapOf(
                "age" to JsonArray(listOf(JsonPrimitive(27), JsonPrimitive(42))),
                "identityVerified" to JsonPrimitive(true),
                "languages" to JsonArray(listOf(JsonPrimitive("lang_en"))),
                "children" to JsonPrimitive("have_children"),
            ),
            discoveryFilters.get(),
        )
        tap("discovery-open-settings")
        compose.onNodeWithText("27–42").performScrollTo().assertExists()
        compose.onNodeWithText("Within 10 miles").performScrollTo().assertExists()
        tap("discovery-settings-back")
        tap("member-tab-Profile")
        compose.onNodeWithText("Edit profile").performScrollTo().performClick()
        compose.waitUntil(10_000) { compose.hasEntryNode("member-profile-details-back") }
        compose.onNodeWithTag("member-profile-field-firstName").performScrollTo().performClick()
        compose.onNode(hasSetTextAction()).performTextReplacement("Updated fixture")
        val checksWhileEditing = restoreCalls.get()
        compose.runOnUiThread {
            repeat(3) {
                lifecycleOwner.lifecycle.currentState = Lifecycle.State.STARTED
                lifecycleOwner.lifecycle.currentState = Lifecycle.State.RESUMED
            }
        }
        compose.waitUntil(10_000) { restoreCalls.get() > checksWhileEditing }
        compose.onNodeWithTag("entry-restoring").assertDoesNotExist()
        compose.onNodeWithText("Updated fixture").assertExists()
        tap("onboarding-next")
        compose.waitUntil(10_000) { compose.hasEntryNode("member-profile-details-back") }
        compose.onNodeWithText("Updated fixture").assertExists()
        compose.onNodeWithTag("member-profile-field-datingPreference").performScrollTo().performClick()
        compose.onNodeWithText("Men").assertIsSelected()
        compose.onNodeWithText("Both").performClick()
        compose.waitUntil(10_000) { compose.hasEntryNode("member-profile-details-back") }
        compose.onNodeWithText("Both").assertExists()
        compose.onNodeWithTag("member-profile-details-back").performClick()

        compose.onNodeWithText("Profile privacy").performScrollTo().performClick()
        val onlineToggle = compose.onNodeWithText("Online")
        val recentlyActiveToggle = compose.onNodeWithText("Recently active")
        onlineToggle.performScrollTo().assertIsOff().performClick()
        onlineToggle.assertIsOn()
        recentlyActiveToggle.performScrollTo().assertIsOff().performClick()
        recentlyActiveToggle.assertIsOn()
        onlineToggle.performScrollTo().assertIsOn().performClick()
        onlineToggle.assertIsOff()
        recentlyActiveToggle.assertIsOn()
        val intentionsToggle = compose.onNodeWithText("Relationship intentions")
        intentionsToggle.performScrollTo().assertIsNotSelected().performClick()
        intentionsToggle.assertIsSelected()
        compose.onNodeWithText("Profile preview").performScrollTo().performClick()
        compose.onNodeWithText("Looking for").performScrollTo().assertExists()
        compose.onNodeWithText("Long-term relationship, Short-term relationship").assertExists()
        compose.onNodeWithText("Done").performClick()
        compose.waitUntil(10_000) { compose.hasEntryNode("member-dashboard") }
        compose.onNodeWithText("Account settings").performScrollTo().performClick()
        compose.onNodeWithText("Sign out").performScrollTo().performClick()
        discoveryTier.set("gold")
        tap("entry-login-email")
        compose.onNode(hasSetTextAction() and hasText("Email address")).performTextReplacement("fixture@example.test")
        tap("entry-login-next")
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-password-page") }
        compose.onNode(hasSetTextAction() and hasText("Password")).performTextReplacement("Fixture1!")
        tap("entry-login-next")
        compose.waitUntil(10_000) { compose.hasEntryNode("discovery-cards") }
        compose.onNodeWithTag("member-tab-Discover").assertIsSelected()
        compose.onNodeWithTag("entry-continue-onboarding").assertDoesNotExist()
        tap("discovery-open-settings")
        if (durablePreference) {
            compose.onNodeWithTag("discovery-settings-filter-identityVerified").performScrollTo().assertIsOn()
            assertTrue(savedIdentityOnly.get())
        }
        tap("discovery-settings-deeper")
        compose.onNodeWithTag("discovery-settings-upgrade-height").assertDoesNotExist()
        compose.onNodeWithTag("discovery-settings-upgrade-recentlyActive").assertDoesNotExist()
        tap("discovery-settings-filter-height", scroll = true)
        compose.onNodeWithTag("discovery-filter-sheet").assertExists()
        tap("discovery-filter-done")
        tap("discovery-settings-filter-recentlyActive", scroll = true)
        compose.onNodeWithText("Yes").performScrollTo().performClick()
        tap("discovery-filter-done")
        tap("discovery-settings-apply")
        compose.waitUntil(10_000) { discoveryFilters.get()["recentlyActive"] == JsonPrimitive(true) }
    }

    @Test
    fun recentlyActiveFilterIsDiscoverableWithoutGrantingFreeAccess() {
        val paid = listOf("gold", "platinum")
        val filters =
            listOf(
                DiscoveryFilter("height", true, paid, "range", emptyList(), 1),
                DiscoveryFilter("recentlyActive", true, paid, "selection", emptyList(), 1),
                DiscoveryFilter("children", true, listOf("free", "gold", "platinum"), "selection", listOf("have_children"), 1),
            )
        val tier = mutableStateOf("free")
        val draft = mutableStateMapOf<String, JsonElement>()
        val preferences =
            DiscoveryPreferenceDraft(
                OnboardingEditor { error("Unexpected load") },
                DatingPreferenceEditor { error("Unexpected load") },
            )
        compose.setContent {
            IbeseechTheme {
                DiscoverySettings(
                    filters = filters.filter { tier.value in it.allowedTiers },
                    enabledFilters = filters,
                    draft = draft,
                    distanceBands = emptyList(),
                    kilometres = false,
                    profilePreferences = preferences,
                    saving = false,
                    saveFailed = false,
                    onRetry = {},
                    onBack = {},
                    onApply = {},
                    onClear = {},
                )
            }
        }
        compose.onNodeWithTag("discovery-settings-deeper").performClick()
        compose.onNodeWithTag("discovery-settings-filter-recentlyActive").assertDoesNotExist()
        compose.onNodeWithTag("discovery-settings-upgrade-recentlyActive").performScrollTo().performClick()
        compose.onNodeWithText("Coming soon").assertExists()
        compose.onNodeWithText("Close").performClick()
        compose.onNodeWithTag("discovery-settings-filter-children").performScrollTo().assertIsDisplayed()
        compose.runOnIdle {
            assertTrue(draft.isEmpty())
            tier.value = "gold"
        }
        compose.onNodeWithTag("discovery-settings-upgrade-recentlyActive").assertDoesNotExist()
        compose.onNodeWithTag("discovery-settings-filter-recentlyActive").performScrollTo().performClick()
        compose.onNodeWithText("Yes").performScrollTo().performClick()
        compose.runOnIdle { assertEquals(JsonPrimitive(true), draft["recentlyActive"]) }
        compose.onNodeWithTag("discovery-filter-done").performClick()
        compose.runOnIdle {
            draft.clear()
            tier.value = "platinum"
        }
        compose.onNodeWithTag("discovery-settings-upgrade-recentlyActive").assertDoesNotExist()
        compose.onNodeWithTag("discovery-settings-filter-recentlyActive").performScrollTo().performClick()
        compose.onNodeWithText("Yes").performScrollTo().performClick()
        compose.runOnIdle { assertEquals(JsonPrimitive(true), draft["recentlyActive"]) }
    }

    @Test
    fun aRevokedSessionClosesTheWorkspaceOnWarmResume() = exerciseForegroundAuthorization()

    @Test
    fun aValidatedNetworkHandoffChecksTheSessionWithoutReplacingTheTab() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("memberNetworkSwitch") == "true")
        assumeTrue(Build.FINGERPRINT.contains("sdk_gphone"))
        exerciseForegroundAuthorization(switchNetwork = true)
    }

    @Test
    fun aVisibleSessionClosesAtItsLocalDeadline() = exerciseForegroundAuthorization(expiresWhileVisible = true)

    private fun exerciseForegroundAuthorization(
        switchNetwork: Boolean = false,
        expiresWhileVisible: Boolean = false,
    ) {
        val instrument = InstrumentationRegistry.getInstrumentation()
        val context = instrument.targetContext
        InstrumentationRegistry.getInstrumentation().uiAutomation.grantRuntimePermission(
            context.packageName,
            Manifest.permission.ACCESS_COARSE_LOCATION,
        )
        val owner =
            object : LifecycleOwner {
                override val lifecycle = LifecycleRegistry.createUnsafe(this)
            }
        val expires = Instant.now().plusSeconds(if (expiresWhileVisible) 10 else 1_200).toString()
        val account = UUID.randomUUID().toString()
        val credentials = SessionCredentials("fixture-access", "fixture-refresh", UUID.randomUUID().toString(), expires, expires)
        val stored = AtomicReference<SessionCredentials?>(credentials)
        val revoked = AtomicBoolean(false)
        val checks = AtomicInteger()
        val storage =
            object : SessionStorage {
                override fun read() = stored.get()

                override fun replace(credentials: SessionCredentials) = stored.set(credentials)

                override fun clear() = stored.set(null)
            }
        val publicReads = AtomicInteger()
        val documentRequests = AtomicInteger()
        val api =
            object : EntryAuthApi by SyntheticEntryAuth {
                override suspend fun availability(): Availability {
                    publicReads.incrementAndGet()
                    return SyntheticEntryAuth.availability()
                }

                override suspend fun restore(access: String): ActiveSession {
                    checks.incrementAndGet()
                    if (revoked.get()) throw AuthException(AuthFailure.Denied)
                    return ActiveSession("active", account, credentials.sessionId, expires, AccountRouting.Dashboard)
                }

                override suspend fun location(
                    access: String,
                    command: LocationCommand?,
                ) = LocationResult("ok")

                override suspend fun updatePresence(
                    access: String,
                    foreground: Boolean,
                ) = PresenceSettings(60)
            }
        val sessions = EntrySessions(api, storage)
        compose.runOnUiThread { owner.lifecycle.currentState = Lifecycle.State.RESUMED }
        compose.setContent {
            CompositionLocalProvider(LocalLifecycleOwner provides owner) {
                IbeseechTheme {
                    LoginPreview(
                        documentsAvailable = true,
                        onPolicy = {},
                        onOpenPreview = {},
                        api = api,
                        sessions = sessions,
                        onDocumentsRequired = { documentRequests.incrementAndGet() },
                    )
                }
            }
        }
        compose.waitUntil(10_000) { compose.hasEntryNode("member-navigation") }
        compose.onNodeWithTag("discovery-location-access-required").assertDoesNotExist()
        compose.onNodeWithTag("member-tab-Events").performClick()
        compose.onNodeWithTag("member-placeholder-Events").assertExists()
        assertEquals(0, publicReads.get())
        assertEquals(0, documentRequests.get())
        if (switchNetwork) {
            val network = context.getSystemService(ConnectivityManager::class.java)
            val initial = checkNotNull(network.activeNetwork)
            val initialCapabilities = checkNotNull(network.getNetworkCapabilities(initial))
            assertTrue(initialCapabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI))
            assertTrue(initialCapabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED))

            fun wifi(state: String) {
                ParcelFileDescriptor
                    .AutoCloseInputStream(
                        instrument.uiAutomation.executeShellCommand("svc wifi " + state),
                    ).use { it.readBytes() }
            }

            fun validated(transport: Int): Boolean =
                network.getNetworkCapabilities(network.activeNetwork)?.let {
                    it.hasTransport(transport) && it.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
                } == true

            try {
                val previous = checks.get()
                wifi("disable")
                compose.waitUntil(15_000) { validated(NetworkCapabilities.TRANSPORT_CELLULAR) && checks.get() > previous }
                compose.onNodeWithTag("member-placeholder-Events").assertExists()

                val afterHandoff = checks.get()
                wifi("enable")
                compose.waitUntil(30_000) { validated(NetworkCapabilities.TRANSPORT_WIFI) && checks.get() > afterHandoff }
                compose.onNodeWithTag("entry-restoring").assertDoesNotExist()
                compose.onNodeWithTag("member-placeholder-Events").assertExists()
            } finally {
                wifi("enable")
            }
        }
        if (!expiresWhileVisible) {
            compose.runOnUiThread {
                owner.lifecycle.currentState = Lifecycle.State.CREATED
                revoked.set(true)
                owner.lifecycle.currentState = Lifecycle.State.RESUMED
            }
        }
        compose.waitUntil(15_000) { compose.hasEntryNode("entry-login") }
        compose.onNodeWithTag("member-navigation").assertDoesNotExist()
        assertTrue(stored.get() == null)
        compose.waitUntil(5_000) { publicReads.get() == 1 && documentRequests.get() == 1 }
    }

    @Test
    fun bootstrapSeedsDiscoverAndPrioritizesTheFirstCompletePhoto() = exerciseStartup(fullMetadata = false)

    @Test
    fun durableBootstrapSeedsFirstPortraitWithoutASecondGrantOrPage() = exerciseStartup(fullMetadata = true)

    private fun exerciseStartup(fullMetadata: Boolean) {
        val instrument = InstrumentationRegistry.getInstrumentation()
        val context = instrument.targetContext
        instrument.uiAutomation.grantRuntimePermission(context.packageName, Manifest.permission.ACCESS_COARSE_LOCATION)
        val lifecycleOwner =
            object : LifecycleOwner {
                override val lifecycle = LifecycleRegistry.createUnsafe(this)
            }
        val account = UUID.randomUUID().toString()
        val expires = Instant.now().plusSeconds(1_200).toString()
        val credentials = SessionCredentials("fixture-access", "fixture-refresh", UUID.randomUUID().toString(), expires, expires)
        val stored = AtomicReference<SessionCredentials?>(credentials)
        val startup = AtomicInteger()
        val restores = AtomicInteger()
        val locationReads = AtomicInteger()
        val capabilityReads = AtomicInteger()
        val pageQueries = AtomicInteger()
        val portraitStarted = CompletableDeferred<Unit>()
        val allowPortrait = CompletableDeferred<Unit>()
        val previewStarts = AtomicInteger()
        val previewCancelled = AtomicBoolean()
        val profileSession = ActiveSession("active", account, credentials.sessionId, expires, AccountRouting.Member)
        val locationState =
            LocationSnapshot(
                LocationPolicy(15, false, true, true),
                CurrentLocation(LocationQuality.Fresh, "Fixture area", 0, expires, "approximate"),
                dating = DatingLocation(DatingMode.Ask, LocationKind.Current, "Fixture area"),
                radius =
                    LocationRadius(
                        25,
                        "mi",
                        DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, emptyList(), emptyList(), emptyList()),
                    ),
                remoteSlots = 0,
                revisions = LocationRevisions(1, 1, 1),
            )
        val location = LocationResult("ok", location = locationState, observationProtocol = 3)
        val capabilities =
            DiscoveryCapabilities(
                revision = 1,
                policy =
                    DiscoveryPolicy(
                        "enabled",
                        emptyList(),
                        DiscoveryPaging(10, 20),
                        DiscoveryProfileOrder(emptyList()),
                        DiscoveryLocationLimits(emptyMap()),
                        emptyMap(),
                        DiscoveryDistance(listOf(5, 25)),
                    ),
                tier = "free",
                selectedLocations = emptyList(),
                locationReady = true,
            )
        val storage =
            object : SessionStorage {
                private var progress: StartupProgress? = null
                override val supportsStartupProgress = fullMetadata

                override fun <T> updateStartup(
                    expected: SessionCredentials,
                    transition: (StartupProgress?) -> Pair<StartupProgress?, T>,
                ): T {
                    assertEquals(stored.get(), expected)
                    val (replacement, result) = transition(progress)
                    progress = replacement
                    return result
                }

                override fun read() = stored.get()

                override fun replace(credentials: SessionCredentials) = stored.set(credentials)

                override fun clear() = stored.set(null)
            }
        val portrait = Bitmap.createBitmap(48, 64, Bitmap.Config.ARGB_8888)
        val bytes =
            ByteArrayOutputStream().use { out ->
                portrait.compress(Bitmap.CompressFormat.PNG, 100, out)
                portrait.recycle()
                out.toByteArray()
            }
        val api =
            object : EntryAuthApi by SyntheticEntryAuth {
                override suspend fun fullStartup(
                    access: String,
                    intent: StartupIntent,
                    recovering: Boolean,
                ): FullStartup {
                    assertTrue(fullMetadata)
                    assertFalse(recovering)
                    assertEquals(1, intent.ordinal)
                    startup.incrementAndGet()
                    return FullStartup(
                        2,
                        StartupContext(1, profileSession, location, capabilities, Instant.now().toString()),
                        "page",
                        ordinal = intent.ordinal,
                        page =
                            DiscoveryPage(
                                1,
                                listOf(DiscoveryProfile("First", "First", 35, listOf(DiscoveryMedia("photo-First", "photo")))),
                                null,
                            ),
                        filters = JsonObject(emptyMap()),
                        traversalExpiresInMs = 300_000,
                        grant = StartupPortraitGrant("photo-First", "/auth/discovery/content/fixture", 60),
                        requestedAt = android.os.SystemClock.elapsedRealtime(),
                    )
                }

                override suspend fun redeemStartupPortrait(
                    access: String,
                    grant: StartupPortraitGrant,
                ): DiscoveryPhotoDownload {
                    assertEquals("photo-First", grant.mediaId)
                    portraitStarted.complete(Unit)
                    allowPortrait.await()
                    return DiscoveryPhotoDownload(bytes, 60)
                }

                override suspend fun startupContext(
                    access: String,
                    permission: LocationPermission,
                ): StartupContext {
                    assertEquals(credentials.accessToken, access)
                    assertTrue(permission != LocationPermission.None)
                    startup.incrementAndGet()
                    return StartupContext(1, profileSession, location, capabilities, Instant.now().toString())
                }

                override suspend fun restore(access: String): ActiveSession {
                    restores.incrementAndGet()
                    return profileSession
                }

                override suspend fun location(
                    access: String,
                    command: LocationCommand?,
                ): LocationResult {
                    locationReads.incrementAndGet()
                    assertNull(command)
                    return location
                }

                override suspend fun discoveryCapabilities(access: String): DiscoveryCapabilities {
                    capabilityReads.incrementAndGet()
                    return capabilities
                }

                override suspend fun discoveryQuery(
                    access: String,
                    query: DiscoveryQuery,
                ): DiscoveryPage {
                    assertEquals(10, query.pageSize)
                    pageQueries.incrementAndGet()
                    return DiscoveryPage(
                        1,
                        listOf("First", "Second", "Third").map {
                            DiscoveryProfile(it, it, 35, listOf(DiscoveryMedia("photo-$it", "photo")))
                        },
                        null,
                    )
                }

                override suspend fun discoveryPhoto(
                    access: String,
                    memberId: String,
                    mediaId: String,
                    selectedSlot: Int?,
                ): DiscoveryPhotoDownload {
                    if (memberId == "First") {
                        assertFalse(fullMetadata)
                        portraitStarted.complete(Unit)
                        allowPortrait.await()
                        return DiscoveryPhotoDownload(bytes, 60)
                    }
                    assertEquals("Second", memberId)
                    previewStarts.incrementAndGet()
                    try {
                        awaitCancellation()
                    } finally {
                        previewCancelled.set(true)
                    }
                }

                override suspend fun updatePresence(
                    access: String,
                    foreground: Boolean,
                ) = PresenceSettings(60)
            }
        val sessions = EntrySessions(api, storage)
        compose.runOnUiThread { lifecycleOwner.lifecycle.currentState = Lifecycle.State.RESUMED }
        compose.setContent {
            CompositionLocalProvider(LocalLifecycleOwner provides lifecycleOwner) {
                IbeseechTheme {
                    LoginPreview(
                        documentsAvailable = true,
                        onPolicy = {},
                        onOpenPreview = {},
                        api = api,
                        sessions = sessions,
                    )
                }
            }
        }
        try {
            compose.waitUntil(10_000) { portraitStarted.isCompleted }
            compose.onNodeWithTag("member-navigation").assertIsDisplayed()
            compose.onNodeWithContentDescription(context.getString(R.string.foundation_loading)).assertIsDisplayed()
            compose.onNodeWithText("First, 35").assertDoesNotExist()
            assertEquals(0, previewStarts.get())
            allowPortrait.complete(Unit)
            compose.waitUntil(10_000) { compose.hasEntryNode("discovery-portrait-photo") }
            compose.onNodeWithText("First, 35").assertIsDisplayed()
            if (!fullMetadata) compose.waitUntil(10_000) { previewStarts.get() == 1 }
            assertEquals(1, startup.get())
            assertEquals(0, restores.get())
            assertEquals(0, locationReads.get())
            assertEquals(0, capabilityReads.get())
            assertEquals(if (fullMetadata) 0 else 1, pageQueries.get())
            compose.runOnUiThread { lifecycleOwner.lifecycle.currentState = Lifecycle.State.STARTED }
            if (!fullMetadata) compose.waitUntil(10_000) { previewCancelled.get() }
            assertEquals(if (fullMetadata) 0 else 1, previewStarts.get())
        } finally {
            allowPortrait.complete(Unit)
        }
    }

    @Test
    fun aNewProcessRestoresTheSavedSessionWithItsExistingLocationGrant() {
        val phase = InstrumentationRegistry.getArguments().getString("memberColdPass")
        assumeTrue(phase == "seed" || phase == "restore")
        val instrument = InstrumentationRegistry.getInstrumentation()
        val context = instrument.targetContext
        val storage = KeystoreSessionStorage(context, "member-lifecycle-fixture")
        if (phase == "seed") {
            val expires = Instant.now().plusSeconds(1_200).toString()
            val credentials = SessionCredentials("fixture-access", "fixture-refresh", UUID.randomUUID().toString(), expires, expires)
            storage.replace(credentials)
            instrument.uiAutomation.grantRuntimePermission(context.packageName, Manifest.permission.ACCESS_COARSE_LOCATION)
            return
        }
        try {
            val stored = checkNotNull(storage.read())
            val account = UUID.randomUUID().toString()
            val locationReadStarted = AtomicBoolean(false)
            val allowLocationRead = CompletableDeferred<Unit>()
            val discoveryReads = AtomicInteger()
            val profileQueries = AtomicInteger()
            val locationRefreshes = AtomicInteger()
            val api =
                object : EntryAuthApi by SyntheticEntryAuth {
                    override suspend fun restore(access: String): ActiveSession {
                        assertEquals(stored.accessToken, access)
                        return ActiveSession("active", account, stored.sessionId, stored.sessionExpiresAt, AccountRouting.Dashboard)
                    }

                    override suspend fun location(
                        access: String,
                        command: LocationCommand?,
                    ): LocationResult {
                        if (command?.action == "challenge") {
                            locationRefreshes.incrementAndGet()
                            return LocationResult("rate_limited", retryAfterSeconds = 10)
                        }
                        locationReadStarted.set(true)
                        allowLocationRead.await()
                        return LocationResult("ok")
                    }

                    override suspend fun discoveryCapabilities(access: String): DiscoveryCapabilities {
                        discoveryReads.incrementAndGet()
                        return DiscoveryCapabilities(
                            revision = 1,
                            policy =
                                DiscoveryPolicy(
                                    "enabled",
                                    emptyList(),
                                    DiscoveryPaging(10, 20),
                                    DiscoveryProfileOrder(emptyList()),
                                    DiscoveryLocationLimits(emptyMap()),
                                    emptyMap(),
                                    DiscoveryDistance(listOf(5, 25)),
                                ),
                            tier = "free",
                            selectedLocations = emptyList(),
                            locationReady = false,
                        )
                    }

                    override suspend fun discoveryQuery(
                        access: String,
                        query: DiscoveryQuery,
                    ): DiscoveryPage {
                        profileQueries.incrementAndGet()
                        throw AuthException(AuthFailure.Conflict)
                    }

                    override suspend fun updatePresence(
                        access: String,
                        foreground: Boolean,
                    ) = PresenceSettings(60)
                }
            launch(api, sessions = EntrySessions(api, storage))
            compose.waitUntil(10_000) { compose.hasEntryNode("member-navigation") }
            compose.onNodeWithTag("member-tab-Discover").assertIsSelected()
            compose.onNodeWithTag("discovery-location-access-required").assertDoesNotExist()
            compose.waitUntil(10_000) { locationReadStarted.get() }
            compose.onNodeWithTag("discovery-initial-loading").assertIsDisplayed()
            compose.onNodeWithText("Unavailable").assertDoesNotExist()
            compose.onNodeWithText("Refresh").assertDoesNotExist()
            assertEquals(0, discoveryReads.get())
            allowLocationRead.complete(Unit)
            compose.waitUntil(10_000) { discoveryReads.get() > 0 }
            compose.waitUntil(10_000) { compose.hasEntryNode("discovery-refresh-location") }
            compose.onNodeWithTag("discovery-initial-loading").assertDoesNotExist()
            compose.onNodeWithText("Refresh location").assertExists()
            compose.onNodeWithText("Conflict").assertDoesNotExist()
            compose.onNodeWithText("No profiles match right now.").assertDoesNotExist()
            assertEquals(0, profileQueries.get())
            compose.onNodeWithTag("discovery-refresh-location").performClick()
            compose.waitUntil(10_000) { locationRefreshes.get() == 1 }
            compose.onNodeWithTag("member-tab-Discover").assertIsSelected()
            assertEquals(0, profileQueries.get())
        } finally {
            storage.clear()
        }
    }

    @Test
    fun temporaryRestoreFailuresKeepTheSessionUntilTheServerResponds() {
        val attempts = AtomicInteger()
        val expires = Instant.now().plusSeconds(1200).toString()
        val credentials = SessionCredentials("synthetic-access", "synthetic-refresh", UUID.randomUUID().toString(), expires, expires)
        val storage =
            object : SessionStorage {
                override fun read() = credentials

                override fun replace(credentials: SessionCredentials) = error("Unexpected rotation")

                override fun clear() = error("Unexpected sign-out")
            }
        val api =
            object : EntryAuthApi by SyntheticEntryAuth {
                override suspend fun restore(access: String): ActiveSession {
                    if (attempts.incrementAndGet() <= 2) throw AuthException(AuthFailure.Unavailable)
                    return ActiveSession("active", UUID.randomUUID().toString(), credentials.sessionId, expires, AccountRouting.Ineligible)
                }
            }
        launch(api, sessions = EntrySessions(api, storage))
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-session-unavailable") }
        compose.onNodeWithTag("entry-verified-session").assertDoesNotExist()
        compose.onNodeWithTag("entry-login-email").assertDoesNotExist()
        compose.onNodeWithText("Try again").performClick()
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-verified-session") }
        compose.onNodeWithText("Member access is currently unavailable for this account.").assertExists()
    }

    @Test
    fun restoredIncompleteAccountWaitsAtTheHandoffUntilTheArrowIsTapped() {
        val expires = Instant.now().plusSeconds(1200).toString()
        val credentials = SessionCredentials("synthetic-access", "synthetic-refresh", UUID.randomUUID().toString(), expires, expires)
        val storage =
            object : SessionStorage {
                override fun read() = credentials

                override fun replace(credentials: SessionCredentials) = error("Unexpected rotation")

                override fun clear() = error("Unexpected sign-out")
            }
        val api =
            object : EntryAuthApi by SyntheticEntryAuth {
                override suspend fun restore(access: String): ActiveSession =
                    ActiveSession("active", UUID.randomUUID().toString(), credentials.sessionId, expires, AccountRouting.Onboarding)
            }

        launch(api, sessions = EntrySessions(api, storage))
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-continue-onboarding") }
        compose.onNodeWithTag("entry-login-email").assertDoesNotExist()
        compose.onNodeWithTag("onboarding").assertDoesNotExist()
        compose.onNodeWithTag("entry-continue-onboarding").assertIsEnabled().performClick()
        compose.onNodeWithTag("onboarding").assertExists()
    }

    @Test
    fun handoffResumesTheStartOfEachQuestionSectionForTheVerifiedAccount() {
        val expires = Instant.now().plusSeconds(1200).toString()
        val credentials = SessionCredentials("synthetic-access", "synthetic-refresh", UUID.randomUUID().toString(), expires, expires)
        val storage =
            object : SessionStorage {
                override fun read() = credentials

                override fun replace(credentials: SessionCredentials) = error("Unexpected rotation")

                override fun clear() = error("Unexpected sign-out")
            }
        val owner = UUID.randomUUID().toString()
        val differentOwner = UUID.randomUUID().toString()
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val preferences = context.getSharedPreferences("test-onboarding-$owner", 0)
        val sections = OnboardingSectionStore(preferences)
        val activeOwner = AtomicReference(owner)
        val launchNumber = mutableIntStateOf(0)
        val policy = DatingPreferencePolicy(1, 5, 200, 5, 25, 1.609344, emptyList(), emptyList(), emptyList())
        val api =
            object : EntryAuthApi by SyntheticEntryAuth {
                override suspend fun restore(access: String): ActiveSession =
                    ActiveSession("active", activeOwner.get(), credentials.sessionId, expires, AccountRouting.Onboarding)

                override suspend fun onboarding(access: String) =
                    OnboardingDraft(
                        1,
                        2,
                        listOf(OnboardingField("firstName", 80, true), OnboardingField("biography", 1500, false)),
                        mapOf("firstName" to "Fixture name"),
                        OnboardingProgress(1, 2, "biography", false),
                    )

                override suspend fun datingPreferences(
                    access: String,
                    mutation: DatingPreferenceMutation?,
                ) = DatingPreferences(0, policy, emptyMap(), JsonObject(emptyMap()), false, null, false, false, realLocation = true)

                override suspend fun profilePrivacy(
                    access: String,
                    change: PrivacyChange?,
                ) = ProfilePrivacy(1, 0, "standard", false, false, emptySet(), emptyList(), emptyMap(), false)
            }
        val sessions = EntrySessions(api, storage)
        runBlocking { sections.save(owner, OnboardingSection.About) }
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme(dark = true) {
                    key(launchNumber.intValue) {
                        LoginPreview(true, {}, {}, api, sessions, onboardingSections = OnboardingSectionStore(preferences))
                    }
                }
            }
        }

        fun continueFromHandoff(
            section: OnboardingSection,
            tag: String,
            field: String? = null,
        ) {
            compose.waitUntil(10_000) { compose.hasEntryNode("entry-continue-onboarding") }
            compose.onNodeWithTag(tag).assertDoesNotExist()
            compose.onNodeWithTag("entry-continue-onboarding").assertIsEnabled().performClick()
            try {
                compose.waitUntil(10_000) { compose.hasEntryNode(tag) }
            } catch (failure: ComposeTimeoutException) {
                throw AssertionError("Expected $section ($tag) after verified handoff", failure)
            }
            if (field != null) assertTrue(compose.onAllNodesWithText(field).fetchSemanticsNodes().isNotEmpty())
        }
        continueFromHandoff(OnboardingSection.About, "onboarding-about", "My name is")
        compose.onNodeWithText("Fixture name").assertExists()
        val checkpoints =
            listOf(
                Triple(OnboardingSection.Preferences, "dating-preferences-back", null),
                Triple(OnboardingSection.Biography, "onboarding-biography", "Biography"),
                Triple(OnboardingSection.Details, "onboarding-continue-location", null),
                Triple(OnboardingSection.Privacy, "profile-privacy-back", null),
                Triple(OnboardingSection.Location, "onboarding-location-access-required", null),
            )
        assertFalse(hasDatingLocationPermission(context))
        for ((section, tag, field) in checkpoints) {
            compose.waitForIdle()
            runBlocking { sections.save(owner, section) }
            compose.runOnIdle { launchNumber.intValue++ }
            continueFromHandoff(section, tag, field)
        }
        compose.runOnIdle {
            activeOwner.set(differentOwner)
            launchNumber.intValue++
        }
        continueFromHandoff(OnboardingSection.Preferences, "dating-preferences-back")
        compose.runOnIdle { assertEquals(OnboardingSection.Location, sections.read(owner)) }
    }

    @Test
    fun failedAvailabilityHidesEveryMethodAndRetryExposesOnlyImplementedEmail() {
        val attempts = AtomicInteger()
        launch(
            object : EntryAuthApi by SyntheticEntryAuth {
                override suspend fun availability(): Availability =
                    if (attempts.incrementAndGet() == 1) {
                        throw AuthException(AuthFailure.Timeout)
                    } else {
                        Availability(true, true, true, true, false)
                    }
            },
        )
        val retry = compose.onNodeWithText("Try again")
        compose.waitUntil(10_000) { compose.onAllNodes(hasText("Try again")).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("entry-login-email").assertDoesNotExist()
        compose.onNodeWithTag("login-policy-notice").assertExists()
        retry.performScrollTo().performClick()
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-login-email") }
        for (method in listOf("facebook", "google", "phone")) {
            compose.onNodeWithTag("entry-login-$method").assertDoesNotExist()
        }
    }

    @Test
    fun fullRegistrationShowsCapacityMessageWithoutPasswordFieldsAndKeepsSignIn() {
        launch(
            object : EntryAuthApi by SyntheticEntryAuth {
                override suspend fun email(address: String) = SyntheticEntryAuth.email(address).copy(registrationAvailable = true)

                override suspend fun legalRequirements(language: String): LegalRequirements = throw AuthException(AuthFailure.Capacity)
            },
        )
        openCreateAccount()
        val message = "We cannot accept new registrations right now."
        compose.waitUntil(10_000) { compose.onAllNodes(hasText(message)).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText(message).assertExists()
        compose.onNode(hasSetTextAction() and hasText("Password")).assertDoesNotExist()
        compose.onNode(hasSetTextAction() and hasText("Confirm password")).assertDoesNotExist()
        compose.onNodeWithTag("entry-login-next").assertDoesNotExist()
        compose.onNodeWithTag("entry-capacity-sign-in").performScrollTo().performClick()
        compose.onNodeWithTag("entry-password-page").assertExists()
    }

    @Test
    fun syntheticOpenRegistrationShowsPasswordRequirementsAndFailsClosedWithoutApprovedLegalReferences() {
        launch(
            object : EntryAuthApi by SyntheticEntryAuth {
                override suspend fun email(address: String) = SyntheticEntryAuth.email(address).copy(registrationAvailable = true)

                override suspend fun legalRequirements(language: String) = LegalRequirements(language, emptyList())
            },
        )
        openCreateAccount()
        compose.onNodeWithTag("entry-create-page").assertExists()
        compose.onNodeWithTag("entry-login-next").assertIsNotEnabled()
        compose.onAllNodes(hasSetTextAction() and hasText("Password"))[0].performScrollTo().performTextReplacement("Example1!")
        compose.onNodeWithContentDescription("Password meets requirements").assertExists()
        compose.onAllNodes(hasContentDescription("Show password"))[0].performScrollTo().performClick()
        val confirmation = compose.onNode(hasSetTextAction() and hasText("Confirm password"))
        confirmation.performScrollTo().performTextReplacement("Different1!")
        compose.onNodeWithText("Passwords do not match.").assertExists()
        compose.onNodeWithText("Passwords match").assertDoesNotExist()
        confirmation.performTextReplacement("Example1!")
        compose.onNodeWithText("Passwords match").assertExists()
        compose.onNodeWithTag("entry-login-next").assertIsNotEnabled()
        compose.onNodeWithText("Registration needs the current approved policies.", substring = true).assertExists()
        compose.onNodeWithText("Try again").assertDoesNotExist()
        for ((index, id) in PolicyId.entries.withIndex()) {
            openPolicy(id)
            compose.onNodeWithTag("legal-document-" + id.identifier).assertExists()
            if (index == 0) pressBack() else compose.onNodeWithTag("entry-back").performClick()
            compose.onNodeWithTag("entry-create-page").assertExists()
            compose.onNodeWithText("Passwords do not match.").assertDoesNotExist()
            compose.onNodeWithTag("entry-login-next").assertIsNotEnabled()
        }
        compose.onNodeWithTag("entry-verified-session").assertDoesNotExist()
    }

    @Test
    fun signupNoticeKeepsFormAndSubmitsVerifiedLegalEvidenceOnlyOnCreateAccount() {
        val library = policyLibrary()
        val submitted = AtomicReference<RegistrationSubmission?>(null)
        val policies =
            PolicyId.entries.map { id ->
                val document = checkNotNull(library.find(id, "en"))
                LegalRequirement(
                    id.identifier,
                    UUID.randomUUID().toString(),
                    document.version,
                    document.language,
                    document.sha256,
                    if (id == PolicyId.TERMS) "ACCEPTANCE" else "ACKNOWLEDGMENT",
                    required = true,
                )
            }

        launch(
            object : EntryAuthApi by SyntheticEntryAuth {
                override suspend fun email(address: String) = SyntheticEntryAuth.email(address).copy(registrationAvailable = true)

                override suspend fun legalRequirements(language: String) = LegalRequirements(language, policies)

                override suspend fun register(submission: RegistrationSubmission) {
                    submitted.set(submission)
                }
            },
            library,
        )
        openCreateAccount()
        compose.onAllNodes(hasSetTextAction() and hasText("Password"))[0].performScrollTo().performTextReplacement("Example1!")
        compose.onNode(hasSetTextAction() and hasText("Confirm password")).performScrollTo().performTextReplacement("Example1!")
        for ((index, id) in PolicyId.entries.withIndex()) {
            openPolicy(id)
            compose.onNodeWithTag("legal-document-" + id.identifier).assertExists()
            if (index == 1) pressBack() else compose.onNodeWithTag("entry-back").performClick()
            compose.onNodeWithTag("entry-create-page").assertExists()
            compose.onNodeWithTag("entry-login-next").assertIsEnabled()
            assertNull(submitted.get())
        }
        compose.onNodeWithTag("entry-login-next").assertIsEnabled().performSemanticsAction(SemanticsActions.OnClick)
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-registration-receipt") }
        assertEquals(
            policies.map { Triple(it.referenceId, it.digest, it.kind) },
            checkNotNull(submitted.get()).evidence.map { Triple(it.referenceId, it.digest, it.kind) },
        )
        compose.onNodeWithTag("entry-verified-session").assertDoesNotExist()
    }

    @Test
    fun registrationRetriesTemporaryPolicyLoadingFailures() {
        val attempts = AtomicInteger()
        launch(
            object : EntryAuthApi by SyntheticEntryAuth {
                override suspend fun email(address: String) = SyntheticEntryAuth.email(address).copy(registrationAvailable = true)

                override suspend fun legalRequirements(language: String): LegalRequirements {
                    if (attempts.incrementAndGet() == 1) throw AuthException(AuthFailure.Network)
                    return LegalRequirements(language, emptyList())
                }
            },
        )
        openCreateAccount()
        compose.waitUntil(10_000) { compose.onAllNodes(hasText("Try again")).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("entry-login-next").assertIsNotEnabled()
        compose.onNodeWithText("Try again").performScrollTo().performClick()
        compose.waitUntil(10_000) { attempts.get() == 2 }
        compose.onNodeWithTag("entry-login-next").assertIsNotEnabled()
    }

    @Test
    fun passwordRetryFeedbackTracksNavigationAndExpiryWithoutResendingCredentials() {
        val attempts = AtomicInteger()
        val retry = AtomicReference<Long?>(90L)
        val api =
            object : EntryAuthApi by SyntheticEntryAuth {
                override suspend fun signIn(
                    address: String,
                    password: String,
                ): SessionCredentials {
                    attempts.incrementAndGet()
                    throw AuthException(AuthFailure.RateLimited, retryAfterSeconds = retry.get())
                }
            }
        val storage =
            object : SessionStorage {
                override fun read(): SessionCredentials? = null

                override fun replace(credentials: SessionCredentials) = error("Unexpected sign-in")

                override fun clear() = Unit
            }
        launch(api, sessions = EntrySessions(api, storage))
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-login-email") }
        compose.onNodeWithTag("entry-login-email").performScrollTo().performClick()
        compose.onNode(hasSetTextAction() and hasText("Email address")).performTextReplacement("fixture@example.test")
        val next = compose.onNodeWithTag("entry-login-next")
        next.assertIsEnabled().performSemanticsAction(SemanticsActions.OnClick)

        fun sendPassword() {
            compose.waitUntil(10_000) { compose.hasEntryNode("entry-password-page") }
            compose.onNode(hasSetTextAction() and hasText("Password")).performTextReplacement("synthetic-password")
            next.assertIsEnabled().performSemanticsAction(SemanticsActions.OnClick)
        }
        sendPassword()
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-password-retry") }
        compose.onNodeWithText("Try again in about 2 minutes.", substring = true).assertExists()
        compose.onNodeWithTag("entry-login-back").performClick()
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-email-page") }
        next.assertIsEnabled().performSemanticsAction(SemanticsActions.OnClick)
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-password-retry") }
        assertEquals(1, attempts.get())
        retry.set(null)
        sendPassword()
        compose.waitUntil(10_000) {
            compose.onAllNodesWithText("Too many attempts. Please wait and try again.").fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithTag("entry-password-retry").assertDoesNotExist()
        retry.set(2L)
        sendPassword()
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-password-retry") }
        compose.waitUntil(10_000) {
            compose.onAllNodesWithText("You can try signing in again.").fetchSemanticsNodes().isNotEmpty()
        }
        assertEquals(3, attempts.get())
        next.assertIsNotEnabled()
    }

    private fun openCreateAccount() {
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-login-email") }
        compose.onNodeWithTag("entry-login-email").performScrollTo().performClick()
        compose.onNode(hasSetTextAction() and hasText("Email address")).performTextReplacement("fixture@example.test")
        compose.onNodeWithTag("entry-login-next").assertIsEnabled().performSemanticsAction(SemanticsActions.OnClick)
        compose.waitUntil(10_000) { compose.hasEntryNode("entry-create") }
        compose.onNodeWithTag("entry-create").performScrollTo().performClick()
    }

    private fun openPolicy(id: PolicyId) {
        compose
            .onNodeWithTag("registration-policy-notice")
            .performFirstLinkClick { (it.item as? LinkAnnotation.Clickable)?.tag == id.identifier }
    }

    private fun policyLibrary(): PolicyLibrary {
        val assets = InstrumentationRegistry.getInstrumentation().targetContext.assets
        return PolicyLibrary.load { path -> assets.open(path).use { it.readBytes() } }
    }

    private fun launch(
        api: EntryAuthApi,
        library: PolicyLibrary = policyLibrary(),
        sessions: EntrySessions? = null,
    ) {
        compose.setContent {
            FoundationLocale(AppLanguage.ENGLISH) {
                IbeseechTheme(dark = true) {
                    LoginPreview(
                        documentsAvailable = true,
                        onPolicy = {},
                        onOpenPreview = {},
                        api = api,
                        sessions = sessions,
                        library = library,
                    )
                }
            }
        }
    }
}
