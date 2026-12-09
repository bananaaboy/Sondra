import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.serialization")
}

// One version for website, Windows app and Android app: the website's package.json.
val sondraVersion = (JsonSlurper().parse(rootProject.file("../package.json")) as Map<*, *>)["version"] as String
val versionParts = sondraVersion.split(".").map { it.toInt() }

// The key the app is signed with. Without one (a first run, a fork) the debug
// key signs it: the app installs and runs, but the next build cannot update it.
val keystore: String? = System.getenv("SONDRA_ANDROID_KEYSTORE")

// One APK per processor only on request (-PsplitApks): Gradle refuses to
// build an app bundle in the same run as several APKs. The workflow builds the
// bundle first and the APKs in a run of their own.
val splitApks = providers.gradleProperty("splitApks").isPresent

android {
    namespace = "ch.lizge.sondra"
    compileSdk = 36

    defaultConfig {
        applicationId = "ch.lizge.sondra"
        minSdk = 24
        targetSdk = 36
        versionName = sondraVersion
        versionCode = versionParts[0] * 10000 + versionParts[1] * 100 + versionParts[2]
    }

    // yt-dlp comes with its own Python and FFmpeg, built per processor:
    // phones (arm64, older arm) and the x86_64 emulator the workflow starts.
    // With -PsplitApks: one APK per processor next to the universal one that
    // carries all three (the workflow reports each size); the AAB splits by
    // itself. All share one versionCode, so any of them updates any other.
    // Without it, one APK with all three. The 32-bit x86 libraries the
    // dependencies bring are left out: no phone runs them.
    splits {
        abi {
            isEnable = splitApks
            reset()
            include("arm64-v8a", "armeabi-v7a", "x86_64")
            isUniversalApk = true
        }
    }

    // Python and FFmpeg run as programs from the app's library folder, so
    // they must lie there unpacked (youtubedl-android).
    packaging {
        jniLibs {
            useLegacyPackaging = true
            excludes += "**/x86/**"
        }
    }

    signingConfigs {
        create("release") {
            if (keystore != null) {
                storeFile = file(keystore)
                storePassword = System.getenv("SONDRA_ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("SONDRA_ANDROID_KEY_ALIAS") ?: "sondra"
                keyPassword = System.getenv("SONDRA_ANDROID_KEY_PASSWORD") ?: System.getenv("SONDRA_ANDROID_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName(if (keystore != null) "release" else "debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    // AppInfo (vendored from Mihon) reports the app's version to extensions.
    buildFeatures {
        buildConfig = true
    }

    lint {
        abortOnError = false
        checkReleaseBuilds = false
    }
}

dependencies {
    implementation("androidx.activity:activity:1.13.0")
    implementation("androidx.core:core-splashscreen:1.2.0")
    implementation("androidx.webkit:webkit:1.18.0")
    // The Google sign-in for Drive opens in a Custom Tab: Google refuses it in a WebView.
    implementation("androidx.browser:browser:1.10.0")
    // Downloading as in the Windows app: yt-dlp on the device (YtDlp.java).
    implementation("io.github.junkfood02.youtubedl-android:library:0.18.1")
    implementation("io.github.junkfood02.youtubedl-android:ffmpeg:0.18.1")

    // Quellen (ch.lizge.sondra.quellen): what an extension written for Mihon
    // links against at run time. The versions are Mihon's own; an extension
    // compiled against them calls into these classes by name, so a different
    // major version can break it (scripts/android-abi.mjs checks the samples).
    // okhttp is 5.4.0, not Mihon's 5.5.1: 5.5 needs compileSdk 37 and AGP 9; same 5.x API.
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json-okio:1.13.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-protobuf:1.13.0")
    implementation("com.squareup.okhttp3:okhttp:5.4.0")
    implementation("com.squareup.okhttp3:okhttp-brotli:5.4.0")
    implementation("com.squareup.okhttp3:okhttp-zstd:5.4.0")
    implementation("com.squareup.okhttp3:okhttp-dnsoverhttps:5.4.0")
    implementation("com.squareup.okhttp3:logging-interceptor:5.4.0")
    implementation("org.jsoup:jsoup:1.24.1")
    implementation("io.reactivex:rxjava:1.3.8")
    implementation("uy.kohesive.injekt:injekt-core:1.16.1")
    implementation("com.github.zhanghai.quickjs-java:quickjs-android:547f5b1597")
    implementation("androidx.preference:preference-ktx:1.2.1")
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}
