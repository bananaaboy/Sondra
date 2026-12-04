// The Android app: Sondra as an app of its own around the website.
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        // quickjs-android, the JavaScript engine Mihon gives extensions, is only on JitPack.
        maven("https://jitpack.io") { content { includeGroup("com.github.zhanghai.quickjs-java") } }
    }
}

rootProject.name = "Sondra"
include(":app")
