package com.ibeseech.app.core.localization

import android.content.res.Configuration
import android.os.LocaleList
import android.view.View
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.unit.LayoutDirection

@Composable
internal fun FoundationLocale(
    language: AppLanguage,
    content: @Composable () -> Unit,
) {
    val context = LocalContext.current
    val configuration = LocalConfiguration.current
    val resources =
        remember(context, configuration, language) {
            val locales = configuration.locales
            val locale = language.resolve(List(locales.size()) { index -> locales[index] })
            val override =
                Configuration(configuration).apply {
                    setLocales(LocaleList(locale))
                    setLayoutDirection(locale)
                }
            context.createConfigurationContext(override).resources
        }
    CompositionLocalProvider(
        LocalResources provides resources,
        LocalConfiguration provides resources.configuration,
        LocalLayoutDirection provides
            if (resources.configuration.layoutDirection == View.LAYOUT_DIRECTION_RTL) LayoutDirection.Rtl else LayoutDirection.Ltr,
        content = content,
    )
}
