// Top-level build file where you can add configuration options common to all sub-projects/modules.
plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.compose) apply false
}

val ktlint =
    configurations.create("ktlint") {
        isCanBeConsumed = false
        attributes.attribute(Bundling.BUNDLING_ATTRIBUTE, objects.named<Bundling>(Bundling.SHADOWED))
    }

dependencies {
    add(ktlint.name, libs.ktlint.cli)
}

tasks.register<JavaExec>("ktlintCheck") {
    group = "verification"
    description = "Checks the Android Kotlin sources and build scripts."
    classpath = ktlint
    mainClass = "com.pinterest.ktlint.Main"
    workingDir = rootDir
    args("**/*.kt", "**/*.kts", "!**/build/**", "!**/.gradle/**", "!**/.idea/**")
}
