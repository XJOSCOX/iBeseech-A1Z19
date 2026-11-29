import com.android.build.api.variant.BuildConfigField
import java.net.URI

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "com.ibeseech.app"
    compileSdk {
        version = release(36)
    }

    defaultConfig {
        applicationId = "com.ibeseech.app"
        minSdk = 29
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    flavorDimensions += "environment"
    productFlavors {
        create("local") {
            dimension = "environment"
            applicationIdSuffix = ".local"
            buildConfigField("String", "APP_ENVIRONMENT", "\"local\"")
        }
        create("development") {
            dimension = "environment"
            applicationIdSuffix = ".dev"
            buildConfigField("String", "APP_ENVIRONMENT", "\"development\"")
            buildConfigField("String", "API_BASE_URL", "\"https://api-dev.ibeseech.com\"")
        }
    }

    bundle {
        language {
            enableSplit = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
}

androidComponents {
    beforeVariants(selector().withBuildType("release")) {
        it.enable = false
    }
    onVariants(selector().withFlavor("environment" to "local")) { variant ->
        val endpoint =
            providers.gradleProperty("ibeseech.localApiBaseUrl").orElse("").map(LocalApiOrigin())
        checkNotNull(variant.buildConfigFields).put("API_BASE_URL", endpoint)
    }
}

dependencies {
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.datastore.preferences)
    testImplementation(libs.junit)
    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    androidTestImplementation(libs.androidx.espresso.core)
    androidTestImplementation(libs.androidx.junit)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
    debugImplementation(libs.androidx.compose.ui.tooling)
}

private class LocalApiOrigin : Transformer<BuildConfigField<String>, String> {
    override fun transform(raw: String): BuildConfigField<String> {
        val uri = runCatching { URI(raw) }.getOrNull()
        require(
            uri != null && uri.host != null && uri.port in 1..65535 &&
                uri.rawUserInfo == null && uri.rawQuery == null && uri.rawFragment == null &&
                uri.rawPath in listOf("", "/"),
        ) { "Set ibeseech.localApiBaseUrl to a local origin with an explicit port." }
        val host = uri.host
        val octets = host.split('.').map { it.toIntOrNull() ?: -1 }
        val privateAddress =
            octets.size == 4 &&
                octets.all { it in 0..255 } &&
                octets.joinToString(".") == host &&
                (
                    octets[0] == 10 || (octets[0] == 172 && octets[1] in 16..31) ||
                        (octets[0] == 192 && octets[1] == 168) || host == "127.0.0.1"
                )
        require(
            (uri.scheme == "http" && host == "10.0.2.2") ||
                (uri.scheme == "https" && privateAddress),
        ) { "Local API permits HTTP at 10.0.2.2 or HTTPS at an approved local address." }
        return BuildConfigField("String", "\"${uri.scheme}://$host:${uri.port}\"", "Local debug API origin")
    }
}
