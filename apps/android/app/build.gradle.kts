import com.android.build.api.artifact.SingleArtifact
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.security.MessageDigest
import javax.xml.parsers.DocumentBuilderFactory

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

val repositoryRoot = layout.projectDirectory.dir("../../..").asFile
val developmentRevision =
    if (repositoryRoot.resolve(".git").exists()) {
        val revision =
            providers.exec {
                workingDir(repositoryRoot)
                commandLine("git", "rev-parse", "--short=12", "HEAD")
                isIgnoreExitValue = true
            }
        revision.standardOutput.asText
            .get()
            .trim()
            .takeIf { it.matches(Regex("[0-9a-f]{12,40}")) }
    } else {
        null
    }
val developmentVersionSuffix =
    if (developmentRevision == null) {
        "-dev-unknown"
    } else {
        val status =
            providers.exec {
                workingDir(repositoryRoot)
                environment("GIT_OPTIONAL_LOCKS", "0")
                commandLine("git", "status", "--porcelain", "--untracked-files=normal", "--", "apps/android", "docs/legal")
            }
        val modifiedSources =
            status.standardOutput.asText
                .get()
                .isNotBlank()
        val stateSuffix = if (modifiedSources) "-modified" else ""
        "-dev-$developmentRevision$stateSuffix"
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
        versionName = "1"

        testInstrumentationRunner = "com.ibeseech.app.SyntheticAuthRunner"
    }

    flavorDimensions += "environment"
    productFlavors {
        create("development") {
            dimension = "environment"
            applicationIdSuffix = ".dev"
            versionNameSuffix = developmentVersionSuffix
            buildConfigField("String", "APP_ENVIRONMENT", "\"development\"")
            buildConfigField("String", "API_BASE_URL", "\"https://api-dev.ibeseech.com\"")
        }
    }

    buildTypes.getByName("debug") {
        isPseudoLocalesEnabled = true
    }

    buildTypes.create("benchmark") {
        initWith(buildTypes.getByName("release"))
        isDebuggable = false
        isMinifyEnabled = true
        isShrinkResources = true
        signingConfig = signingConfigs.getByName("debug")
        proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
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

val verifyAndroidResourceEncoding =
    tasks.register<VerifyAndroidResourceEncoding>("verifyAndroidResourceEncoding") {
        resourceFiles.from(fileTree("src") { include("*/res/values*/**/*.xml") })
    }

tasks
    .matching {
        it.name == "check" || (it.name.startsWith("merge") && it.name.endsWith("Resources"))
    }.configureEach {
        dependsOn(verifyAndroidResourceEncoding)
    }

androidComponents {
    onVariants { variant ->
        val title = variant.name.replaceFirstChar(Char::uppercaseChar)
        val permissions =
            tasks.register<VerifyAndroidPermissions>("verify" + title + "Permissions") {
                manifest.set(variant.artifacts.get(SingleArtifact.MERGED_MANIFEST))
                fineLocation.set(("environment" to "development") in variant.productFlavors)
                receiverPermission.set(variant.applicationId.map { "$it.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION" })
            }
        tasks.matching { it.name in setOf("check", "assemble$title", "bundle$title") }.configureEach {
            dependsOn(permissions)
        }
    }
    onVariants(selector().withFlavor("environment" to "development")) { variant ->
        val policyDirectory = layout.projectDirectory.dir("../../../docs/legal")
        val policies =
            tasks.register<GenerateDevelopmentPolicies>("generate" + variant.name.replaceFirstChar(Char::uppercaseChar) + "PolicyAssets") {
                sources.from(listOf("Terms-of-Service.md", "Privacy-Policy.md", "Cookie-Policy.md").map(policyDirectory::file))
                approvedDigests.set(
                    providers.gradleProperty("ibeseechDevelopmentPolicyDigests").orElse(""),
                )
            }
        variant.sources.assets?.addGeneratedSourceDirectory(policies, GenerateDevelopmentPolicies::outputDirectory)
    }
    beforeVariants { variant ->
        variant.enable = variant.buildType in setOf("debug", "benchmark") &&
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
    add("developmentImplementation", libs.androidx.lifecycle.process)
    add("developmentImplementation", libs.androidx.lifecycle.viewmodel.compose)
    add("developmentImplementation", libs.androidx.navigation.compose)
    add("developmentImplementation", libs.androidx.credentials)
    add("developmentImplementation", libs.androidx.credentials.play.services.auth)
    testImplementation(libs.junit)
    testImplementation(libs.square.mockwebserver)
    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    androidTestImplementation(libs.androidx.espresso.core)
    androidTestImplementation(libs.androidx.junit)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
    debugImplementation(libs.androidx.compose.ui.tooling)
}

abstract class VerifyAndroidResourceEncoding : DefaultTask() {
    @get:InputFiles
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val resourceFiles: ConfigurableFileCollection

    @TaskAction
    fun verify() {
        val mojibake =
            Regex(
                "[\\u0080-\\u009f\\ufffd]|[\\u00c2\\u00c3][\\u0080-\\u00bf\\u0152\\u0153\\u0160\\u0161\\u0178\\u017d\\u017e\\u0192\\u02c6\\u02dc\\u2013\\u2014\\u2018-\\u201a\\u201c-\\u201e\\u2020-\\u2022\\u2026\\u2030\\u2039\\u203a\\u20ac\\u2122]|\\u00e2[\\u20ac\\u0080]",
            )
        val findings =
            resourceFiles.files.sorted().flatMap { file ->
                try {
                    val source =
                        Charsets.UTF_8
                            .newDecoder()
                            .decode(ByteBuffer.wrap(file.readBytes()))
                            .toString()
                    source
                        .lineSequence()
                        .mapIndexedNotNull { index, line ->
                            if (mojibake.containsMatchIn(line)) "$file:${index + 1} contains a replacement or mojibake sequence" else null
                        }.toList()
                } catch (_: CharacterCodingException) {
                    listOf("$file is not valid UTF-8")
                }
            }
        check(findings.isEmpty()) { findings.joinToString("\n") }
    }
}

@CacheableTask
abstract class GenerateDevelopmentPolicies : DefaultTask() {
    @get:InputFiles
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val sources: ConfigurableFileCollection

    @get:Input
    abstract val approvedDigests: Property<String>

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
        // D188 approves these exact English bytes for Development account creation.
        val ownerApprovedDigests =
            mapOf(
                "terms-of-service" to "b496321c5e28640c3e46d8a3b90289c0a7fae395b5996ce1d4032db2020df547",
                "privacy-policy" to "fc32bb2a4f162a51e9b317982268f6e69724df20b254bebc9c0e660ab36517d7",
                "cookie-policy" to "ce76ae6911041c5a0e3e5b03ce4c504717e44e233ce7d60d9e69f6ae0f4ad194",
            )
        val approval = approvedDigests.get().takeIf(String::isNotEmpty)?.split(',')
        check(
            approval == null || approval == documents.keys.map(ownerApprovedDigests::getValue),
        ) { "Development approval requires the D188 digests in Terms, Privacy and Cookie order." }
        val assets = outputDirectory.dir("policies").get().asFile
        check(assets.mkdirs() || assets.isDirectory)
        val manifest =
            documents.entries.mapIndexed { index, (id, name) ->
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
                check(approval == null || approval[index] == hash) { "Development policy approval mismatch: $name" }
                val status = if (hash == ownerApprovedDigests.getValue(id)) "approved" else "draft"
                assets.resolve("$id-en.md").writeBytes(bytes)
                listOf(id, "en", version, status, hash, title).joinToString("\t")
            }
        assets.resolve("index.tsv").writeText(manifest.joinToString("\n", postfix = "\n"))
    }
}

abstract class VerifyAndroidPermissions : DefaultTask() {
    @get:InputFile
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val manifest: RegularFileProperty

    @get:Input
    abstract val fineLocation: org.gradle.api.provider.Property<Boolean>

    @get:Input
    abstract val receiverPermission: Property<String>

    @TaskAction
    fun verify() {
        val android = "http://schemas.android.com/apk/res/android"
        val document =
            DocumentBuilderFactory
                .newInstance()
                .apply { isNamespaceAware = true }
                .newDocumentBuilder()
                .parse(manifest.get().asFile)
        val nodes = document.documentElement.childNodes
        val tags = (0 until nodes.length).mapNotNull { nodes.item(it) as? org.w3c.dom.Element }
        val actual =
            tags
                .filter { it.tagName == "uses-permission" || it.tagName.startsWith("uses-permission-sdk-") }
                .map { it.getAttributeNS(android, "name") }
                .toSet()
        val approved =
            setOf(
                "android.permission.INTERNET",
                "android.permission.ACCESS_NETWORK_STATE",
                "android.permission.ACCESS_COARSE_LOCATION",
                receiverPermission.get(),
            ) + if (fineLocation.get()) setOf("android.permission.ACCESS_FINE_LOCATION") else emptySet()
        check(actual == approved) {
            "Permission inventory changed. Review docs/ANDROID_PERMISSION_INVENTORY.md. Merged permissions: $actual"
        }
        val definition =
            tags.singleOrNull {
                it.tagName == "permission" && it.getAttributeNS(android, "name") == receiverPermission.get()
            }
        check(definition?.getAttributeNS(android, "protectionLevel") == "signature") {
            "The app-private dynamic receiver permission must remain signature protected."
        }
    }
}
