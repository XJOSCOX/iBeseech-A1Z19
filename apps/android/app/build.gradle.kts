import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.Locale

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

fun previewAuthMethodVisible(method: String): String {
    val property = "ibeseech.preview.auth.$method"
    val environment = "IBESEECH_PREVIEW_AUTH_${method.uppercase(Locale.ROOT)}"
    val visibility =
        providers
            .gradleProperty(property)
            .orElse(providers.environmentVariable(environment))
            .getOrElse("disabled")
    require(visibility == "disabled" || visibility == "hidden") {
        "$property and $environment accept only 'disabled' or 'hidden'."
    }
    return (visibility == "disabled").toString()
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
        create("development") {
            dimension = "environment"
            applicationIdSuffix = ".dev"
            buildConfigField("String", "APP_ENVIRONMENT", "\"development\"")
            buildConfigField("String", "API_BASE_URL", "\"https://api-dev.ibeseech.com\"")
            buildConfigField("boolean", "PREVIEW_AUTH_FACEBOOK_VISIBLE", previewAuthMethodVisible("facebook"))
            buildConfigField("boolean", "PREVIEW_AUTH_GOOGLE_VISIBLE", previewAuthMethodVisible("google"))
            buildConfigField("boolean", "PREVIEW_AUTH_PHONE_VISIBLE", previewAuthMethodVisible("phone"))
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
    onVariants(selector().withFlavor("environment" to "development")) { variant ->
        val policyDirectory = layout.projectDirectory.dir("../../../docs/legal")
        val policies =
            tasks.register<GenerateDevelopmentPolicies>("generateDevelopmentPolicyAssets") {
                sources.from(listOf("Terms-of-Service.md", "Privacy-Policy.md", "Cookie-Policy.md").map(policyDirectory::file))
            }
        variant.sources.assets?.addGeneratedSourceDirectory(policies, GenerateDevelopmentPolicies::outputDirectory)
    }
    beforeVariants { variant ->
        variant.enable = variant.buildType == "debug" &&
            ("environment" to "development") in variant.productFlavors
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
    implementation(libs.square.retrofit)
    implementation(libs.square.okhttp)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    add("developmentImplementation", libs.androidx.lifecycle.viewmodel.compose)
    add("developmentImplementation", libs.androidx.navigation.compose)
    testImplementation(libs.junit)
    testImplementation(libs.square.mockwebserver)
    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    androidTestImplementation(libs.androidx.espresso.core)
    androidTestImplementation(libs.androidx.junit)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
    debugImplementation(libs.androidx.compose.ui.tooling)
}

@CacheableTask
abstract class GenerateDevelopmentPolicies : DefaultTask() {
    @get:InputFiles
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val sources: ConfigurableFileCollection

    @get:OutputDirectory
    abstract val outputDirectory: DirectoryProperty

    @TaskAction
    fun generate() {
        val documents =
            linkedMapOf(
                "terms-of-service" to "Terms-of-Service.md",
                "privacy-policy" to "Privacy-Policy.md",
                "cookie-policy" to "Cookie-Policy.md",
            )
        val files = sources.files.associateBy { it.name }
        val assets = outputDirectory.dir("policies").get().asFile
        check(assets.mkdirs() || assets.isDirectory)
        val manifest =
            documents.map { (id, name) ->
                val input = checkNotNull(files[name]) { "Required policy missing: $name" }
                check(input.isFile && input.length() in 1..262_144) { "Invalid policy: $name" }
                val bytes = input.readBytes()
                val markdown =
                    Charsets.UTF_8
                        .newDecoder()
                        .decode(ByteBuffer.wrap(bytes))
                        .toString()
                val lines =
                    markdown
                        .lineSequence()
                        .filter { it.isNotBlank() }
                        .take(3)
                        .toList()
                val title = lines.firstOrNull()?.takeIf { it.startsWith("# ") }?.removePrefix("# ")
                val metadata = lines.getOrNull(1)?.split(" | ")
                val version = metadata?.firstOrNull()?.removePrefix("**Version ")
                check(
                    lines.size == 3 && !title.isNullOrBlank() && '\t' !in title &&
                        version != null && version.matches(Regex("[0-9]+(?:\\.[0-9]+)+")) &&
                        metadata != null && metadata.size == 3 && metadata[1] == "English" &&
                        metadata[2].startsWith("Draft ") && metadata[2].endsWith("**"),
                ) { "Invalid policy draft metadata: $name" }
                val hash = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
                assets.resolve("$id-en.md").writeBytes(bytes)
                listOf(id, "en", version, "draft", hash, title).joinToString("\t")
            }
        assets.resolve("index.tsv").writeText(manifest.joinToString("\n", postfix = "\n"))
    }
}
