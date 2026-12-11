package com.ibeseech.app.feature.entry

import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.ReportDrawn
import androidx.activity.compose.ReportDrawnWhen
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.credentials.CreatePasswordRequest
import androidx.credentials.CredentialManager
import androidx.credentials.exceptions.CreateCredentialException
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.components.FoundationDivider
import com.ibeseech.app.core.designsystem.components.FoundationPasswordField
import com.ibeseech.app.core.designsystem.components.FoundationTextButton
import com.ibeseech.app.core.designsystem.components.FoundationTextField
import com.ibeseech.app.core.designsystem.components.PrimaryButton
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import com.ibeseech.app.feature.entry.legal.LegalViewer
import com.ibeseech.app.feature.entry.legal.PolicyId
import com.ibeseech.app.feature.entry.legal.PolicyLibrary
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Instant
import java.util.UUID
import kotlin.time.Duration.Companion.milliseconds

private data class PasswordRetry(
    val address: String,
    val deadlineMillis: Long,
)

private enum class LoginStep { Methods, Email, Choices, Password, Create, Receipt, Verified }

@Composable
internal fun LoginPreview(
    documentsAvailable: Boolean,
    onPolicy: (PolicyId) -> Unit,
    onOpenPreview: () -> Unit,
    api: EntryAuthApi?,
    sessions: EntrySessions? = null,
    library: PolicyLibrary? = null,
    onboardingSections: OnboardingSectionStore? = null,
    realtime: com.ibeseech.app.feature.entry.realtime.RealtimeConnectionManager? = null,
    onDocumentsRequired: (() -> Unit)? = null,
) {
    var step by remember { mutableStateOf(LoginStep.Methods) }
    var availability by remember { mutableStateOf<Availability?>(null) }
    var availabilityFailure by remember { mutableStateOf<AuthFailure?>(null) }
    var restoring by remember { mutableStateOf(sessions != null) }
    val sessionChecks = remember(sessions) { Channel<Unit>(Channel.CONFLATED) }
    var sessionCheckedAt by remember(sessions) { mutableIntStateOf(0) }
    var verifiedUntil by remember(sessions) { mutableStateOf<Instant?>(null) }
    var authorizationVersion by remember(sessions) { mutableIntStateOf(0) }
    var requiresAuthorizationCheck by remember(sessions) { mutableStateOf(false) }
    var restoreFailure by remember { mutableStateOf<AuthFailure?>(null) }
    var reload by remember { mutableIntStateOf(0) }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirmation by remember { mutableStateOf("") }
    var registration by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<Int?>(null) }
    var passwordRetry by remember { mutableStateOf<PasswordRetry?>(null) }
    var logoutError by remember { mutableStateOf(false) }
    var showHelp by rememberSaveable { mutableStateOf(false) }
    var confirmAll by remember { mutableStateOf(false) }
    var routing by remember { mutableStateOf<AccountRouting?>(null) }
    var sessionId by remember { mutableStateOf<String?>(null) }
    var accountId by remember { mutableStateOf<String?>(null) }
    var openingOnboarding by remember { mutableStateOf(false) }
    var openOnboarding by remember { mutableStateOf(false) }
    var legalAttempt by remember { mutableIntStateOf(0) }
    var loadedPolicies by remember { mutableStateOf<List<RegistrationPolicy>>(emptyList()) }
    var legalError by remember { mutableStateOf<AuthFailure?>(null) }
    var openDocument by remember { mutableStateOf<PolicyId?>(null) }
    var operationId by remember { mutableStateOf<String?>(null) }
    val registrationScroll = rememberScrollState()
    val language = LocalConfiguration.current.locales[0]?.language ?: "en"
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val activity = LocalActivity.current
    val scope = rememberCoroutineScope()
    val expectedSessionId = sessionId
    val dashboardReady = routing == AccountRouting.Dashboard || routing == AccountRouting.Member
    val onSessionRejected: () -> Unit = {
        requiresAuthorizationCheck = true
        authorizationVersion++
        sessionChecks.trySend(Unit)
    }
    if (dashboardReady && sessions != null && expectedSessionId != null && !requiresAuthorizationCheck) {
        ObserveMemberPresence(sessions, expectedSessionId, onSessionRejected)
    }
    var memberPage by remember(sessions, expectedSessionId) { mutableStateOf(MemberPage.Discover) }
    var legacyIdentityFilter by remember(accountId, expectedSessionId) { mutableStateOf(false) }
    val onboarding =
        remember(sessions, expectedSessionId) {
            if (sessions != null && expectedSessionId != null) {
                OnboardingEditor { mutation -> sessions.onboarding(expectedSessionId, mutation) }
            } else {
                null
            }
        }
    val onboardingScope = key(onboarding) { rememberCoroutineScope() }
    val datingPreferences =
        remember(sessions, expectedSessionId) {
            if (sessions != null && expectedSessionId != null) {
                DatingPreferenceEditor { mutation -> sessions.datingPreferences(expectedSessionId, mutation) }
            } else {
                null
            }
        }
    var showDatingPreferences by remember(datingPreferences) { mutableStateOf(false) }
    var showDatingLocation by remember(datingPreferences) { mutableStateOf(false) }
    var preferencesVisited by remember(onboarding) { mutableStateOf(false) }
    val locationContext = LocalContext.current
    val locationDevice = remember(locationContext) { AndroidForegroundLocation(locationContext) }
    var startupSeed by remember(sessions) { mutableStateOf<StartupLocationSeed?>(null) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val location =
        remember(sessions, expectedSessionId, accountId) {
            if (sessions != null && expectedSessionId != null && accountId != null) {
                val seed = startupSeed?.takeIf { it.sessionId == expectedSessionId }
                LocationCoordinator(locationDevice, startupSeed = seed, transport = { command ->
                    if (command == null) {
                        traceStartup("IB location state") { sessions.location(expectedSessionId, null) }
                    } else {
                        sessions.location(expectedSessionId, command)
                    }
                })
            } else {
                null
            }
        }
    LaunchedEffect(location, lifecycle, step, routing) {
        if (location != null) startupSeed = null
        if (location != null && step == LoginStep.Verified && (routing == AccountRouting.Onboarding || dashboardReady)) {
            lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) { location.runForeground() }
        }
    }
    val locationAccessMissing = location?.permission == LocationPermission.None
    val discoverFeed =
        remember(sessions, expectedSessionId, accountId, locationAccessMissing, location?.discoveryOriginKey) {
            DiscoveryFeedState(DiscoveryPortraitPhotos(onSessionRejected))
        }
    val searchFeed = remember(discoverFeed) { DiscoveryFeedState(discoverFeed.portraitPhotos) }
    LaunchedEffect(discoverFeed) { discoverFeed.portraitPhotos.expire() }
    val discoveryScope = key(discoverFeed) { rememberCoroutineScope() }
    val memberScreenState = key(expectedSessionId, accountId) { rememberSaveableStateHolder() }
    var remoteSettingsOpen by remember(location) { mutableStateOf(false) }
    var locationReturn by remember(location) { mutableStateOf(MemberPage.Dashboard) }
    val privacyEditor =
        remember(sessions, expectedSessionId) {
            if (sessions != null && expectedSessionId != null) {
                ProfilePrivacyEditor { change -> sessions.profilePrivacy(expectedSessionId, change) }
            } else {
                null
            }
        }
    var showPrivacy by remember(privacyEditor) { mutableStateOf(false) }
    val profileMedia =
        remember(sessions, expectedSessionId) {
            if (sessions != null && expectedSessionId != null) {
                ProfileMediaEditor(api = { mutation -> sessions.profileMedia(expectedSessionId, mutation) })
            } else {
                null
            }
        }
    var showProfileMedia by remember(profileMedia) { mutableStateOf(false) }
    var showProfileReview by remember(onboarding) { mutableStateOf(false) }
    var reviewLocationRevision by remember(onboarding) { mutableStateOf<Long?>(null) }

    val nextPreferences =
        onboarding?.draft != null && (onboarding.field == null || isOnboardingBiographyField(onboarding.field?.key)) &&
            !preferencesVisited
    val activeSection =
        when {
            !openOnboarding || routing != AccountRouting.Onboarding || onboarding == null -> null
            showProfileReview -> OnboardingSection.Review
            showPrivacy -> OnboardingSection.Privacy
            showProfileMedia -> OnboardingSection.Photos
            showDatingLocation -> OnboardingSection.Location
            showDatingPreferences || nextPreferences -> OnboardingSection.Preferences
            onboarding.draft == null -> null
            onboarding.field == null -> OnboardingSection.Details
            isOnboardingBiographyField(onboarding.field?.key) -> OnboardingSection.Biography
            else -> OnboardingSection.About
        }
    val locationPermissions =
        rememberLocationPermissionActions(
            location.takeIf { step == LoginStep.Verified && (dashboardReady || routing == AccountRouting.Onboarding) },
        )
    LaunchedEffect(onboardingSections, accountId, activeSection, dashboardReady) {
        val owner = accountId ?: return@LaunchedEffect
        if (dashboardReady) {
            onboardingSections?.clear(owner)
        } else if (activeSection != null) {
            onboardingSections?.save(owner, activeSection)
        }
    }

    fun continueOnboarding() {
        val owner = accountId ?: return
        val editor = onboarding ?: return
        if (openingOnboarding) return
        openingOnboarding = true
        scope.launch {
            try {
                val section = onboardingSections?.let { withContext(Dispatchers.IO) { it.read(owner) } }
                if (accountId != owner || routing != AccountRouting.Onboarding || sessionId != expectedSessionId) return@launch
                if (section != null) {
                    editor.startAt(section)
                    preferencesVisited = section != OnboardingSection.About && section != OnboardingSection.Preferences
                    showDatingPreferences = section == OnboardingSection.Preferences
                    showDatingLocation = section == OnboardingSection.Location
                    showProfileMedia = section == OnboardingSection.Photos || section == OnboardingSection.Review
                    showProfileReview = section == OnboardingSection.Review
                    showPrivacy = section == OnboardingSection.Privacy
                }
                openOnboarding = true
            } finally {
                openingOnboarding = false
            }
        }
    }

    fun verified(session: ActiveSession) {
        if (sessionId != session.sessionId || accountId != session.accountId) openOnboarding = false
        sessionId = session.sessionId
        accountId = session.accountId
        routing = session.routing
        verifiedUntil = Instant.parse(session.sessionExpiresAt)
        requiresAuthorizationCheck = false
        step = LoginStep.Verified
    }

    ObserveSessionConnection(enabled = sessions != null) {
        if (!busy && !restoring && (step == LoginStep.Verified || restoreFailure?.canCheckAgain() == true)) {
            sessionChecks.trySend(Unit)
        }
    }
    LaunchedEffect(sessions, expectedSessionId) {
        val id = expectedSessionId ?: return@LaunchedEffect
        sessions?.realtimeRejection?.collect { if (it == id) onSessionRejected() }
    }
    LaunchedEffect(location?.issue) {
        if (location?.issue == LocationIssue.SessionEnded && step == LoginStep.Verified) onSessionRejected()
    }
    LaunchedEffect(lifecycle, verifiedUntil) {
        val deadline = verifiedUntil ?: return@LaunchedEffect
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            // The authorization deadline follows the wall clock independently of
            // the Compose frame scheduler. Recheck it before rejecting a session.
            withContext(Dispatchers.Default) {
                while (Instant.now().isBefore(deadline)) {
                    delay(
                        java.time.Duration
                            .between(Instant.now(), deadline)
                            .toMillis()
                            .coerceAtLeast(1),
                    )
                }
            }
            if (verifiedUntil != deadline) return@repeatOnLifecycle
            onSessionRejected()
        }
    }
    LaunchedEffect(sessions) {
        if (sessions == null) return@LaunchedEffect
        sessionChecks.trySend(Unit)
        for (request in sessionChecks) {
            val checkedVersion = authorizationVersion
            val previousSession = sessionId
            val previousAccount = accountId
            val hasVisibleSession = step == LoginStep.Verified && previousSession != null && restoreFailure == null
            restoring = !hasVisibleSession
            val startupPermission = if (previousSession == null) locationDevice.permission() else LocationPermission.None

            suspend fun restoreContext(): StartupContext? =
                traceStartup("IB session restore") {
                    if (previousSession != null) {
                        sessions.restore()?.let { StartupContext(version = 1, session = it) }
                    } else {
                        sessions.restoreStartup(startupPermission)
                    }
                }
            try {
                val context =
                    try {
                        restoreContext()
                    } catch (failure: AuthException) {
                        if (hasVisibleSession || !failure.reason.recoverableSessionCheck) throw failure
                        delay(2_000.milliseconds)
                        restoreContext()
                    }
                if (sessionId != previousSession || accountId != previousAccount || checkedVersion != authorizationVersion) continue
                restoreFailure = null
                requiresAuthorizationCheck = false
                val session = context?.session
                startupSeed =
                    context?.let { restored ->
                        val observed = restored.observedAt?.let { runCatching { Instant.parse(it) }.getOrNull() }
                        val state =
                            restored.location
                                ?.takeIf { it.outcome == "ok" && it.location != null && observed != null }
                                ?.copy(serverTime = observed)
                        if (state != null || restored.full != null) {
                            StartupLocationSeed(restored.session.sessionId, startupPermission, state, restored.capabilities, restored.full)
                        } else {
                            null
                        }
                    }
                if (session != null) {
                    verified(session)
                    sessionCheckedAt++
                } else {
                    routing = null
                    verifiedUntil = null
                    if (step == LoginStep.Verified) {
                        sessionId = null
                        accountId = null
                        step = LoginStep.Methods
                    }
                }
            } catch (failure: AuthException) {
                if (sessionId != previousSession || accountId != previousAccount || checkedVersion != authorizationVersion) continue
                val hasUsableSession = hasVisibleSession && !requiresAuthorizationCheck && verifiedUntil?.isAfter(Instant.now()) == true
                if (!hasUsableSession || !failure.reason.recoverableSessionCheck) {
                    routing = null
                    requiresAuthorizationCheck = false
                    restoreFailure = failure.reason
                    if (failure.reason == AuthFailure.SessionEnded) {
                        sessionId = null
                        accountId = null
                        verifiedUntil = null
                        step = LoginStep.Methods
                    }
                }
            } finally {
                restoring = false
            }
        }
    }
    val showAuthMethods =
        step == LoginStep.Methods && !restoring && !requiresAuthorizationCheck && restoreFailure?.canCheckAgain() != true
    LaunchedEffect(api, showAuthMethods, reload) {
        if (!showAuthMethods) return@LaunchedEffect
        onDocumentsRequired?.invoke()
        availability = null
        availabilityFailure = null
        try {
            availability =
                withContext(Dispatchers.IO) {
                    traceStartup("IB auth availability") { api?.availability() ?: throw AuthException(AuthFailure.Unavailable) }
                }
        } catch (failure: AuthException) {
            availabilityFailure = failure.reason
        }
    }

    LaunchedEffect(step, legalAttempt, language, library) {
        if (step != LoginStep.Create) {
            registrationScroll.scrollTo(0)
            return@LaunchedEffect
        }
        if (library == null && onDocumentsRequired != null) return@LaunchedEffect
        loadedPolicies = emptyList()
        legalError = null
        openDocument = null
        operationId = null
        try {
            loadedPolicies =
                withContext(Dispatchers.IO) {
                    val requirements = requireNotNull(api).legalRequirements(language)
                    matchRegistrationPolicies(requirements, language, library)
                }
        } catch (failure: AuthException) {
            legalError = failure.reason
        }
    }

    fun showRegistrationPolicy(id: PolicyId) {
        if (busy) return
        focus.clearFocus()
        keyboard?.hide()
        openDocument = id
    }

    fun clearInput() {
        password = ""
        confirmation = ""
        focus.clearFocus()
        keyboard?.hide()
    }

    fun back() {
        if (busy) return
        if (openDocument != null) {
            openDocument = null
            return
        }
        clearInput()
        error = null
        step =
            when (step) {
                LoginStep.Email -> {
                    LoginStep.Methods.also {
                        email = ""
                        reload++
                    }
                }

                LoginStep.Receipt -> {
                    LoginStep.Methods.also {
                        email = ""
                        reload++
                    }
                }

                LoginStep.Choices -> {
                    LoginStep.Email
                }

                LoginStep.Password, LoginStep.Create -> {
                    if (registration) LoginStep.Choices else LoginStep.Email
                }

                else -> {
                    step
                }
            }
    }

    fun submit(operation: suspend () -> Unit) {
        if (busy) return
        error = null
        busy = true
        focus.clearFocus()
        keyboard?.hide()
        scope.launch(Dispatchers.Main.immediate) {
            try {
                operation()
            } catch (failure: AuthException) {
                error = failure.reason.message()
            } finally {
                busy = false
            }
        }
    }

    fun signOut(all: Boolean) {
        submit {
            location?.stop()
            sessionId = null
            accountId = null
            verifiedUntil = null
            requiresAuthorizationCheck = false
            routing = null
            logoutError = false
            passwordRetry = null
            restoreFailure = null
            clearInput()
            email = ""
            step = LoginStep.Methods
            reload++
            logoutError = sessions?.signOut(all) != true
        }
    }

    BackHandler(step != LoginStep.Methods && step != LoginStep.Verified, onBack = ::back)
    val editingProfileMedia =
        step == LoginStep.Verified && profileMedia != null &&
            (
                (routing == AccountRouting.Onboarding && openOnboarding && showProfileMedia) ||
                    (dashboardReady && memberPage == MemberPage.Photos)
            )
    // Returning from the picker rechecks the session while the media screen holds its result.
    if (requiresAuthorizationCheck || (restoring && !editingProfileMedia)) {
        EntryPanel(
            modifier = Modifier.testTag("entry-restoring"),
            contentAlignment = Alignment.CenterVertically,
        ) {
            StartupHeartPulse(Modifier.align(Alignment.CenterHorizontally))
        }
        return
    }
    val interruptedCheck = restoreFailure
    if (interruptedCheck?.canCheckAgain() == true) {
        EntryPanel(Modifier.testTag("entry-session-unavailable")) {
            AuthFormHeading(R.string.auth_session_check, stringResource(interruptedCheck.message()))
            FoundationTextButton(stringResource(R.string.auth_retry), {
                sessionChecks.trySend(Unit)
            })
        }
        return
    }
    if (step == LoginStep.Verified && dashboardReady && location != null && locationAccessMissing) {
        LocationAccessGate(locationPermissions, location.supportsOptionalPrecision && location.hasCheckedServer)
        return
    }
    openDocument?.let { id ->
        LegalViewer(id, library, authorizedPolicy = loadedPolicies.firstOrNull { it.id == id }?.document) {
            openDocument = null
        }
        return
    }
    val recheck: () -> Unit = {
        sessionChecks.trySend(Unit)
        Unit
    }
    if (step == LoginStep.Verified && location != null &&
        (activeSection == OnboardingSection.Photos || activeSection == OnboardingSection.Review) &&
        (!location.usable || location.waitingForDatingLocation || reviewLocationRevision != null)
    ) {
        OnboardingLocationStep(location, locationPermissions, replaceLocationRevision = reviewLocationRevision) {
            reviewLocationRevision = null
            if (activeSection == OnboardingSection.Review) memberPage = MemberPage.Dashboard
        }
        return
    }
    if (step == LoginStep.Verified && onboarding != null && (
            dashboardReady ||
                (
                    routing == AccountRouting.Onboarding && openOnboarding && showProfileReview &&
                        (memberPage == MemberPage.ReviewField || memberPage == MemberPage.Location)
                )
        )
    ) {
        val home = { memberPage = MemberPage.Dashboard }
        if (dashboardReady && location != null && !locationAccessMissing && memberPage != MemberPage.Location) {
            LocationTripPrompt(location)
        }
        if (remoteSettingsOpen && !locationAccessMissing && location != null && sessions != null && expectedSessionId != null) {
            LocationRemoteDialog(sessions, expectedSessionId, location, { remoteSettingsOpen = false })
        }
        val details = { memberPage = MemberPage.Details }
        when (memberPage) {
            MemberPage.Dashboard, MemberPage.Discover, MemberPage.Search, MemberPage.Events, MemberPage.Likes, MemberPage.Chat -> {
                key(discoverFeed) {
                    fun selectPage(page: MemberPage) {
                        if (page == memberPage) return
                        when (page) {
                            MemberPage.Discover -> discoverFeed.expireTraversal()
                            MemberPage.Search -> searchFeed.expireTraversal()
                            else -> Unit
                        }
                        memberPage = page
                    }
                    val discover = { selectPage(MemberPage.Discover) }
                    MemberNavigationLayout(memberPage, onSelect = ::selectPage) {
                        when (memberPage) {
                            MemberPage.Dashboard -> {
                                ReportDrawn()
                                MemberDashboard { memberPage = it }
                            }

                            MemberPage.Events, MemberPage.Likes, MemberPage.Chat -> {
                                MemberPlaceholder(memberPage, discover)
                            }

                            else -> {
                                if (sessions != null && expectedSessionId != null && datingPreferences != null) {
                                    memberScreenState.SaveableStateProvider(memberPage.name) {
                                        val search = memberPage == MemberPage.Search
                                        DiscoveryScreen(
                                            sessions = sessions,
                                            sessionId = expectedSessionId,
                                            sessionCheckRevision = sessionCheckedAt,
                                            onSessionRejected = onSessionRejected,
                                            searchMode = search,
                                            feed = if (search) searchFeed else discoverFeed,
                                            feedScope = discoveryScope,
                                            onboarding = onboarding,
                                            datingPreferences = datingPreferences,
                                            onPreferencesSaved = { searchFeed.expireTraversal(force = true) },
                                            privacyEditor = privacyEditor,
                                            onVerificationSaved = {
                                                val otherFeed = if (search) discoverFeed else searchFeed
                                                otherFeed.expireTraversal(force = true)
                                            },
                                            legacyIdentityFilter = legacyIdentityFilter,
                                            onLegacyIdentityFilterChanged = { checked ->
                                                legacyIdentityFilter = checked
                                                discoverFeed.expireTraversal(force = true)
                                                searchFeed.expireTraversal(force = true)
                                            },
                                            onSearch = { selectPage(MemberPage.Search) },
                                            onBack = discover,
                                            location = location,
                                            realtime = realtime,
                                            behindMemberNavigation = true,
                                            onLocation = {
                                                locationReturn = memberPage
                                                memberPage = MemberPage.Location
                                            },
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            MemberPage.Details -> {
                MemberProfileDetails(onboarding, home, { memberPage = MemberPage.Field }, recheck)
            }

            MemberPage.Field, MemberPage.ReviewField -> {
                val returnTo = if (memberPage == MemberPage.ReviewField) home else details
                OnboardingScreen(
                    onboarding,
                    returnTo,
                    recheck,
                    scope = onboardingScope,
                    onFieldSaved = returnTo,
                )
            }

            MemberPage.Photos -> {
                if (profileMedia != null) ProfileMediaScreen(profileMedia, home, recheck)
            }

            MemberPage.Privacy -> {
                if (privacyEditor != null) {
                    val verificationStatus =
                        if (sessions != null && expectedSessionId != null) {
                            suspend { sessions.discoveryCapabilities(expectedSessionId).genuineVerification }
                        } else {
                            null
                        }
                    ProfilePrivacyScreen(privacyEditor, verificationStatus, home)
                }
            }

            MemberPage.Account -> {
                MemberAccountSettings(home, ::signOut, busy, error, onLocation = {
                    locationReturn = MemberPage.Account
                    memberPage = MemberPage.Location
                })
            }

            MemberPage.Preferences -> {
                if (datingPreferences != null) DatingPreferencesScreen(datingPreferences, onboardingScope, home, recheck, onNext = home)
            }

            MemberPage.Location -> {
                if (location != null && datingPreferences != null) {
                    LocationManagementScreen(
                        location,
                        datingPreferences,
                        onBack = { if (dashboardReady) memberPage = locationReturn else home() },
                        onNext = home.takeUnless { dashboardReady },
                        onRemotePlaces = { remoteSettingsOpen = true }.takeIf { dashboardReady },
                        onRecheck = recheck,
                        permissionActions = locationPermissions,
                    )
                }
            }
        }
        return
    }
    if (step == LoginStep.Verified && routing == AccountRouting.Onboarding && openOnboarding && onboarding != null) {
        if (showProfileReview && sessions != null && expectedSessionId != null) {
            ProfileReviewScreen(
                access = { token -> sessions.profileReview(expectedSessionId, token) },
                onBack = { showProfileReview = false },
                onEditField = { draft, field ->
                    onboarding.openField(field, draft)
                    if (onboarding.field?.key == field) memberPage = MemberPage.ReviewField
                },
                onLocation = { memberPage = MemberPage.Location },
                onRecoverLocation = {
                    reviewLocationRevision = location?.snapshot?.revisions?.current ?: -1L
                },
                location = location,
                onCompleted = {
                    showProfileReview = false
                    showProfileMedia = false
                    openOnboarding = false
                    memberPage = MemberPage.Discover
                    recheck()
                },
                onRecheck = recheck,
            )
        } else if (showPrivacy && privacyEditor != null) {
            ProfilePrivacyScreen(privacyEditor) { showPrivacy = false }
        } else if (showProfileMedia && profileMedia != null) {
            ProfileMediaScreen(
                profileMedia,
                onBack = {
                    showProfileMedia = false
                },
                onRecheck = recheck,
                onReview = { showProfileReview = true },
            )
        } else if (showDatingLocation && location != null) {
            OnboardingLocationStep(location, locationPermissions) {
                showDatingLocation = false
                showProfileMedia = profileMedia != null
            }
        } else if ((showDatingPreferences || nextPreferences) && datingPreferences != null) {
            DatingPreferencesScreen(
                datingPreferences,
                onboardingScope,
                {
                    showDatingPreferences = false
                    if (nextPreferences || onboarding.field?.key == "biography") {
                        preferencesVisited = false
                        onboarding.backToAbout()
                    }
                },
                recheck,
                onNext = {
                    preferencesVisited = true
                    showDatingPreferences = false
                },
                progress = onboarding.draft?.progress,
            )
        } else {
            OnboardingScreen(
                onboarding,
                onExit = { openOnboarding = false },
                onRecheck = recheck,
                scope = onboardingScope,
                onPreferences = { showDatingPreferences = true }.takeIf { datingPreferences != null },
                onPrivacy = { showPrivacy = true }.takeIf { privacyEditor != null },
                onBackToPreferences = { showDatingPreferences = true }.takeIf { datingPreferences != null },
                onLocation = { showDatingLocation = true }.takeIf { location != null },
            )
        }
        return
    }
    when (step) {
        LoginStep.Methods -> {
            ReportDrawnWhen { availability?.email == true }
            EntryPanel(
                Modifier.testTag("entry-login"),
                loginLayout = true,
                header = { EntryToolbar(onOpenPreview = onOpenPreview.takeIf { documentsAvailable }) },
                footer = { EntryVersionFooter() },
            ) { compact ->
                EntryHeading(R.string.entry_login_title, R.string.entry_login_intro, loginHeadingStyle(compact)) {
                    EntryLogo(compact, Modifier.testTag("entry-login-logo"))
                }
                when {
                    availability?.email == true -> {
                        Column(
                            Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface, entryControlShape),
                            verticalArrangement = Arrangement.spacedBy(if (compact) DesignTokens.compact else 12.dp),
                        ) {
                            LoginAction(R.string.entry_login_email, "entry-login-email", R.drawable.entry_email) {
                                restoreFailure = null
                                error = null
                                step = LoginStep.Email
                            }
                        }
                    }

                    availability != null -> {
                        AuthMessage(R.string.auth_no_methods)
                    }

                    availabilityFailure != null -> {
                        AuthMessage(availabilityFailure?.message() ?: R.string.auth_unavailable)
                        FoundationTextButton(stringResource(R.string.auth_retry), { reload++ })
                    }

                    else -> {
                        StartupHeartPulse(Modifier.align(Alignment.CenterHorizontally))
                    }
                }
                if (logoutError) AuthMessage(R.string.auth_signout_uncertain)
                restoreFailure?.let {
                    AuthMessage(it.message())
                }
                error?.let { AuthMessage(it) }
                FoundationDivider()
                EntryPolicyNotice(R.string.entry_login_policy_notice, Modifier.testTag("login-policy-notice"), onPolicy)
                FoundationTextButton(
                    stringResource(R.string.entry_login_help),
                    { showHelp = true },
                    modifier = Modifier.align(Alignment.CenterHorizontally).testTag("entry-login-help"),
                )
            }
        }

        LoginStep.Email -> {
            AuthPage("entry-email-page", ::back, busy, R.string.entry_login_next, validEntryEmail(email), {
                submit {
                    val result = withContext(Dispatchers.IO) { requireNotNull(api).email(email.trim()) }
                    registration = result.registrationAvailable
                    step = if (registration) LoginStep.Choices else LoginStep.Password
                }
            }) {
                AuthFormHeading(R.string.entry_email_page_title, stringResource(R.string.auth_email_intro))
                FoundationTextField(
                    email,
                    { email = it },
                    stringResource(R.string.entry_email),
                    enabled = !busy,
                    shape = entryControlShape,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                    autofill = ContentType.EmailAddress,
                )
                error?.let { AuthMessage(it) }
            }
        }

        LoginStep.Choices -> {
            EntryPanel(
                Modifier.testTag("entry-auth-choices"),
                header = { EntryBackToolbar(::back, "entry-login-back") },
                showBackdrop = false,
            ) {
                AuthFormHeading(R.string.auth_continue, stringResource(R.string.auth_choose))
                LoginAction(R.string.auth_sign_in, "entry-sign-in") { step = LoginStep.Password }
                LoginAction(R.string.auth_create, "entry-create") {
                    loadedPolicies = emptyList()
                    legalError = null
                    step = LoginStep.Create
                }
            }
        }

        LoginStep.Password -> {
            val canSignIn = password.isNotEmpty() && password.toByteArray().size <= 4096 && sessions != null

            fun signIn() {
                if (!canSignIn) return
                submit {
                    val signInEmail = email.trim()
                    val signInPassword = password
                    try {
                        verified(requireNotNull(sessions).signIn(signInEmail, signInPassword))
                        passwordRetry = null
                    } catch (failure: AuthException) {
                        passwordRetry =
                            failure.retryAfterSeconds
                                ?.takeIf { failure.reason == AuthFailure.RateLimited }
                                ?.let { passwordRetryDeadline(SystemClock.elapsedRealtime(), it) }
                                ?.let { PasswordRetry(signInEmail, it) }
                        throw failure
                    } finally {
                        clearInput()
                    }
                    if (activity != null && !activity.isFinishing && !activity.isDestroyed) {
                        try {
                            CredentialManager.create(activity).createCredential(
                                context = activity,
                                request = CreatePasswordRequest(id = signInEmail, password = signInPassword),
                            )
                        } catch (_: CreateCredentialException) {
                            // Declining or missing a password provider does not affect the verified session.
                        }
                    }
                }
            }

            AuthPage(
                "entry-password-page",
                ::back,
                busy,
                R.string.auth_sign_in,
                canSignIn,
                ::signIn,
            ) {
                AuthFormHeading(R.string.auth_password_title, email.trim())
                FoundationPasswordField(
                    password,
                    { password = it },
                    stringResource(R.string.auth_password),
                    enabled = !busy,
                    shape = entryControlShape,
                    onDone = ::signIn,
                )
                val retry = passwordRetry?.takeIf { it.address == email.trim() }
                if (retry != null) PasswordRetryFeedback(retry.deadlineMillis) else error?.let { AuthMessage(it) }
            }
        }

        LoginStep.Create -> {
            val atCapacity = legalError == AuthFailure.Capacity
            val checking = legalError == null && loadedPolicies.none { it.document.language == language }
            val unmet = unmetPasswordRequirements(password, confirmation)
            val passwordAccepted = unmet.none { it != PasswordRequirement.Match }
            val passwordsMatch = confirmation.isNotEmpty() && PasswordRequirement.Match !in unmet
            val canSubmit =
                unmet.isEmpty() && legalError == null && loadedPolicies.isNotEmpty() &&
                    loadedPolicies.all { it.document.language == language }
            AuthPage("entry-create-page", ::back, busy, R.string.auth_create, canSubmit, {
                submit {
                    val id = operationId ?: UUID.randomUUID().toString().also { operationId = it }
                    val submission =
                        RegistrationSubmission(
                            id,
                            email.trim(),
                            password,
                            confirmation,
                            language,
                            loadedPolicies.map { it.evidence },
                        )
                    try {
                        withContext(Dispatchers.IO) { requireNotNull(api).register(submission) }
                        clearInput()
                        step = LoginStep.Receipt
                    } catch (failure: AuthException) {
                        if (failure.reason == AuthFailure.Capacity) {
                            clearInput()
                            loadedPolicies = emptyList()
                            legalError = failure.reason
                            return@submit
                        }
                        if (failure.reason == AuthFailure.Legal) legalAttempt++
                        if (failure.reason == AuthFailure.Conflict) operationId = null
                        throw failure
                    }
                }
            }, scrollState = registrationScroll, showAction = !checking && !atCapacity, actionNotice = {
                EntryPolicyNotice(
                    R.string.entry_registration_policy_notice,
                    Modifier.testTag("registration-policy-notice"),
                    ::showRegistrationPolicy,
                )
            }) {
                if (atCapacity) {
                    AuthFormHeading(R.string.auth_create, stringResource(R.string.auth_registration_capacity))
                    LoginAction(R.string.auth_sign_in, "entry-capacity-sign-in") {
                        error = null
                        step = LoginStep.Password
                    }
                    return@AuthPage
                }
                if (checking) {
                    EntryBusyIndicator()
                    return@AuthPage
                }
                Text(
                    stringResource(R.string.auth_create_title),
                    modifier = Modifier.semantics { heading() },
                    style = MaterialTheme.typography.headlineMedium,
                )
                error?.let { AuthMessage(it) }
                Column(verticalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
                    FoundationPasswordField(
                        password,
                        {
                            password = it
                            operationId = null
                        },
                        stringResource(R.string.auth_password),
                        enabled = !busy,
                        shape = entryControlShape,
                        autofill = ContentType.NewPassword,
                        successDescription = if (passwordAccepted) stringResource(R.string.auth_password_requirements_met) else null,
                    )
                    RegistrationPasswordGuidance(unmet)
                }
                Column(verticalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
                    FoundationPasswordField(
                        confirmation,
                        {
                            confirmation = it
                            operationId = null
                        },
                        stringResource(R.string.auth_confirm_password),
                        enabled = !busy,
                        error = if (confirmation.isNotEmpty() && !passwordsMatch) stringResource(R.string.auth_password_mismatch) else null,
                        shape = entryControlShape,
                        autofill = ContentType.NewPassword,
                    )
                    if (passwordsMatch) {
                        Text(
                            stringResource(R.string.auth_password_match),
                            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.primary,
                        )
                    }
                }
                val policyFailure = legalError
                if (policyFailure != null) {
                    Column(verticalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
                        Text(
                            stringResource(policyFailure.message()),
                            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.error,
                        )
                        if (policyFailure in retryablePolicyFailures) {
                            FoundationTextButton(stringResource(R.string.auth_retry), { legalAttempt++ }, enabled = !busy)
                        }
                    }
                }
            }
        }

        LoginStep.Receipt -> {
            EntryPanel(
                Modifier.testTag("entry-registration-receipt"),
                header = { EntryBackToolbar(::back, "entry-login-back") },
                showBackdrop = false,
            ) {
                AuthMessage(R.string.auth_registration_received)
                LoginAction(R.string.auth_sign_in, "entry-receipt-sign-in") {
                    registration = false
                    operationId = null
                    step = LoginStep.Email
                }
            }
        }

        LoginStep.Verified -> {
            val needsOnboarding = routing == AccountRouting.Onboarding
            EntryPanel(
                Modifier.testTag("entry-verified-session"),
                header = {
                    if (needsOnboarding) {
                        Box(
                            Modifier.fillMaxWidth().heightIn(min = DesignTokens.pageToolbarHeight),
                            contentAlignment = Alignment.CenterEnd,
                        ) {
                            FoundationTextButton(
                                stringResource(R.string.auth_sign_out),
                                { signOut(false) },
                                modifier = Modifier.testTag("entry-onboarding-sign-out"),
                                enabled = !busy,
                            )
                        }
                    }
                },
                showBackdrop = !needsOnboarding,
                contentAlignment = if (needsOnboarding) Alignment.CenterVertically else Alignment.Top,
            ) { compact ->
                if (needsOnboarding) {
                    Text(
                        stringResource(R.string.auth_route_onboarding),
                        modifier = Modifier.fillMaxWidth().semantics { heading() },
                        style = loginHeadingStyle(compact),
                        textAlign = TextAlign.Center,
                    )
                    if (onboarding != null) {
                        val arrowInteraction = remember { MutableInteractionSource() }
                        val pressed by arrowInteraction.collectIsPressedAsState()
                        val arrowScale by animateFloatAsState(
                            targetValue = if (pressed) 0.94f else 1f,
                            animationSpec = tween(durationMillis = DesignTokens.MOTION_MILLIS / 2),
                            label = "onboarding arrow press",
                        )
                        Button(
                            onClick = ::continueOnboarding,
                            modifier =
                                Modifier
                                    .align(Alignment.CenterHorizontally)
                                    .padding(top = 40.dp)
                                    .size(64.dp)
                                    .graphicsLayer {
                                        scaleX = arrowScale
                                        scaleY = arrowScale
                                    }.testTag("entry-continue-onboarding"),
                            enabled = !busy && !openingOnboarding,
                            interactionSource = arrowInteraction,
                            shape = CircleShape,
                            contentPadding = PaddingValues(0.dp),
                        ) {
                            Icon(
                                painterResource(R.drawable.entry_chevron_end),
                                contentDescription = stringResource(R.string.onboarding_continue),
                                modifier = Modifier.size(DesignTokens.iconSize),
                            )
                        }
                    }
                } else {
                    val message =
                        when (routing) {
                            AccountRouting.Legal -> R.string.auth_route_legal
                            AccountRouting.Ineligible -> R.string.auth_route_ineligible
                            AccountRouting.Onboarding -> R.string.auth_route_onboarding
                            AccountRouting.Dashboard, AccountRouting.Member, null -> R.string.auth_member_limited
                        }
                    AuthFormHeading(R.string.auth_verified, stringResource(message))
                    FoundationTextButton(stringResource(R.string.auth_sign_out), { signOut(false) }, enabled = !busy)
                    FoundationTextButton(stringResource(R.string.auth_sign_out_all), { confirmAll = true }, enabled = !busy)
                }
                error?.let { AuthMessage(it) }
            }
        }
    }
    if (showHelp || confirmAll) {
        AlertDialog(
            onDismissRequest = {
                showHelp = false
                confirmAll = false
            },
            title = { Text(stringResource(if (confirmAll) R.string.auth_sign_out_all else R.string.entry_login_help)) },
            text = { Text(stringResource(if (confirmAll) R.string.auth_sign_out_confirm else R.string.entry_login_help_message)) },
            confirmButton = {
                val label = if (confirmAll) R.string.auth_sign_out else R.string.foundation_close
                FoundationTextButton(stringResource(label), {
                    if (confirmAll) signOut(true)
                    showHelp = false
                    confirmAll = false
                })
            },
            dismissButton = {
                if (confirmAll) FoundationTextButton(stringResource(R.string.foundation_close), { confirmAll = false })
            },
        )
    }
}

@Composable
private fun AuthFormHeading(
    title: Int,
    detail: String,
) {
    Column(verticalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
        Text(
            stringResource(title),
            modifier = Modifier.semantics { heading() },
            style = MaterialTheme.typography.headlineMedium,
        )
        Text(
            detail,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            style = MaterialTheme.typography.bodyMedium,
        )
    }
}

@Composable
private fun AuthPage(
    tag: String,
    back: () -> Unit,
    busy: Boolean,
    action: Int,
    enabled: Boolean,
    submit: () -> Unit,
    scrollState: ScrollState? = null,
    showAction: Boolean = true,
    actionNotice: (@Composable () -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    EntryPanel(
        Modifier.testTag(tag),
        header = { EntryBackToolbar(back, "entry-login-back") },
        scrollState = scrollState,
        showBackdrop = false,
        showLoading = busy,
        footer =
            if (showAction) {
                {
                    Column(verticalArrangement = Arrangement.spacedBy(DesignTokens.compact)) {
                        actionNotice?.invoke()
                        PrimaryButton(
                            stringResource(action),
                            submit,
                            Modifier.fillMaxWidth().testTag("entry-login-next"),
                            enabled = enabled && !busy,
                            shape = entryControlShape,
                        )
                    }
                }
            } else {
                null
            },
    ) { content() }
}

private val retryablePolicyFailures =
    setOf(AuthFailure.Network, AuthFailure.Timeout, AuthFailure.RateLimited, AuthFailure.Unavailable)

@Composable
private fun AuthMessage(label: Int) {
    Text(stringResource(label), Modifier.semantics { liveRegion = LiveRegionMode.Polite })
}

private fun AuthFailure.message(): Int =
    when (this) {
        AuthFailure.Timeout -> R.string.auth_timeout
        AuthFailure.Network -> R.string.auth_network
        AuthFailure.DiscoveryMediaUnavailable -> R.string.discovery_photo_unavailable
        AuthFailure.Invalid -> R.string.auth_invalid
        AuthFailure.Denied -> R.string.auth_denied
        AuthFailure.InvalidCredentials -> R.string.auth_invalid_credentials
        AuthFailure.SessionEnded -> R.string.error_session_expired
        AuthFailure.RateLimited -> R.string.auth_rate_limited
        AuthFailure.Closed -> R.string.auth_registration_closed
        AuthFailure.Capacity -> R.string.auth_registration_capacity
        AuthFailure.Legal -> R.string.auth_legal_required
        AuthFailure.Conflict -> R.string.auth_registration_conflict
        else -> R.string.auth_unavailable
    }

private fun AuthFailure.canCheckAgain(): Boolean = this != AuthFailure.SessionEnded
