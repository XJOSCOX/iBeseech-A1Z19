package com.ibeseech.app.feature.entry

import android.content.Context
import androidx.activity.compose.ReportDrawn
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.toRoute
import com.ibeseech.app.R
import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.core.designsystem.tokens.DesignTokens
import com.ibeseech.app.feature.entry.legal.LegalViewer
import com.ibeseech.app.feature.entry.legal.PolicyId
import com.ibeseech.app.feature.entry.legal.PolicyLibrary
import com.ibeseech.app.navigation.PreviewNavigation
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import java.io.IOException

internal object EntryAuthTestDependencies {
    @Volatile
    var transport: EntryAuthApi? = null
}

@Serializable private data object Welcome

@Serializable private data object Login

@Serializable private data class ReadPolicy(
    val id: PolicyId,
)

@Serializable private data object DashboardPreview

@Composable
internal fun EntryNavigation(
    modifier: Modifier,
    configuration: AppConfiguration,
) {
    val context = LocalContext.current.applicationContext
    val preference = remember(context) { WelcomePreference(context) }
    val completed by preference.completed.collectAsStateWithLifecycle(initialValue = null)
    val saved = completed
    if (saved == null) {
        Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) { EntryBusyIndicator() }
        return
    }
    val fixture = EntryAuthTestDependencies.transport
    val runtime =
        remember(context, configuration, fixture) {
            if (fixture == null) EntryApplicationRuntime.get(context, configuration) else null
        }
    val api = fixture ?: checkNotNull(runtime).api
    val sessions = runtime?.sessions
    val onboardingSections =
        remember(context, configuration.environment) {
            OnboardingSectionStore(
                context.getSharedPreferences("onboarding.sections.v1." + configuration.environment.name, Context.MODE_PRIVATE),
            )
        }
    EntryGraph(modifier, configuration, preference, saved, api, sessions, onboardingSections, runtime?.realtime)
}

@Composable
private fun EntryGraph(
    modifier: Modifier,
    configuration: AppConfiguration,
    preference: WelcomePreference,
    completed: Boolean,
    api: EntryAuthApi,
    sessions: EntrySessions?,
    onboardingSections: OnboardingSectionStore,
    realtime: com.ibeseech.app.feature.entry.realtime.RealtimeConnectionManager?,
) {
    val controller = rememberNavController()
    val current by controller.currentBackStackEntryAsState()
    val destination = current?.destination
    val initial = remember { if (completed) Login else Welcome }
    val context = LocalContext.current.applicationContext
    var documentsRequested by remember { mutableStateOf(false) }
    val needsDocuments =
        !completed || documentsRequested ||
            destination?.hasRoute<ReadPolicy>() == true || destination?.hasRoute<DashboardPreview>() == true
    val library by produceState<PolicyLibrary?>(null, context, needsDocuments) {
        if (needsDocuments && value == null) {
            value =
                withContext(Dispatchers.IO) {
                    traceStartup("IB bundled legal assets") {
                        PolicyLibrary.load { path ->
                            context.assets.open(path).use { it.readBytes() }
                        }
                    }
                }
        }
    }
    val documentsAvailable = library?.requiredAvailable == true
    val scope = rememberCoroutineScope()
    var saving by remember { mutableStateOf(false) }
    var saveFailed by remember { mutableStateOf(false) }

    fun storeCompletion(value: Boolean) {
        if (saving || (value && !documentsAvailable)) return
        saving = true
        scope.launch {
            try {
                preference.setCompleted(value)
                saveFailed = false
            } catch (_: IOException) {
                saveFailed = true
            } finally {
                saving = false
            }
        }
    }

    LaunchedEffect(completed, destination) {
        withContext(Dispatchers.Main.immediate) {
            val activeDestination = controller.currentDestination
            if (completed && activeDestination?.hasRoute<Welcome>() == true) {
                controller.replaceEntry(Login)
            } else if (
                !completed &&
                (activeDestination?.hasRoute<Login>() == true || activeDestination?.hasRoute<DashboardPreview>() == true)
            ) {
                controller.replaceEntry(Welcome)
            }
        }
    }

    val openPolicy: (PolicyId) -> Unit = { id ->
        if (controller.currentDestination?.hasRoute<ReadPolicy>() != true) controller.navigate(ReadPolicy(id))
    }
    val errorInsets = if (saveFailed) WindowInsets.safeDrawing.only(WindowInsetsSides.Top) else WindowInsets(0, 0, 0, 0)
    Column(modifier.fillMaxSize().windowInsetsPadding(errorInsets)) {
        if (saveFailed) {
            Text(
                stringResource(R.string.preference_save_error),
                Modifier.padding(DesignTokens.gap),
                color = MaterialTheme.colorScheme.error,
            )
        }
        NavHost(navController = controller, startDestination = initial, modifier = Modifier.weight(1f)) {
            composable<Welcome> {
                if (!completed) {
                    if (library == null) {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { EntryBusyIndicator() }
                    } else {
                        if (documentsAvailable) ReportDrawn()
                        WelcomeScreen(documentsAvailable, saving, openPolicy) { storeCompletion(true) }
                    }
                }
            }
            composable<Login> {
                if (completed) {
                    LoginPreview(documentsAvailable, openPolicy, {
                        if (controller.currentDestination?.hasRoute<Login>() == true) {
                            controller.navigate(DashboardPreview) { launchSingleTop = true }
                        }
                    }, api, sessions, library, onboardingSections, realtime, onDocumentsRequired = { documentsRequested = true })
                }
            }
            composable<ReadPolicy> { entry ->
                if (library == null) {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { EntryBusyIndicator() }
                } else {
                    LegalViewer(entry.toRoute<ReadPolicy>().id, library) { controller.popBackStack() }
                }
            }
            composable<DashboardPreview> {
                if (completed && documentsAvailable) {
                    PreviewNavigation(Modifier, configuration, resetWelcome = { storeCompletion(false) })
                }
            }
        }
    }
}

private fun NavController.replaceEntry(route: Any) {
    navigate(route) {
        popUpTo(graph.id) { inclusive = true }
        launchSingleTop = true
    }
}
