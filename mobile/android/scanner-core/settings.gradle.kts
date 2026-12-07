// Standalone pure Kotlin/JVM build: no Android SDK, no React Native.
// Included by ../settings.gradle (composite build) and runnable alone:
//   ../gradlew -p . test
pluginManagement {
    repositories {
        gradlePluginPortal()
        mavenCentral()
    }
}

dependencyResolutionManagement {
    repositories {
        mavenCentral()
    }
}

rootProject.name = "scanner-core"
