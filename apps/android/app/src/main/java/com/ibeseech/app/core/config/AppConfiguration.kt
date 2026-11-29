package com.ibeseech.app.core.config

import com.ibeseech.app.BuildConfig
import java.net.URI

internal enum class AppEnvironment {
    DEVELOPMENT,
}

internal class AppConfiguration private constructor(
    val environment: AppEnvironment,
    val apiBaseUrl: URI,
    val versionName: String,
    val versionCode: Int,
) {
    companion object {
        val current: AppConfiguration =
            fromBuild(BuildConfig.APP_ENVIRONMENT, BuildConfig.API_BASE_URL, BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE)

        internal fun fromBuild(
            environment: String,
            endpoint: String,
            versionName: String,
            versionCode: Int,
        ): AppConfiguration {
            val activeEnvironment =
                when (environment) {
                    "development" -> AppEnvironment.DEVELOPMENT
                    else -> error("Android build environment is unavailable.")
                }
            val uri = URI(endpoint)
            require(uri.host != null && uri.rawUserInfo == null && uri.rawQuery == null && uri.rawFragment == null)
            require(uri.rawPath in listOf("", "/"))
            require(uri.scheme == "https" && uri.port == -1)
            require(uri.host == URI(BuildConfig.API_BASE_URL).host)
            return AppConfiguration(activeEnvironment, uri, versionName, versionCode)
        }
    }
}
