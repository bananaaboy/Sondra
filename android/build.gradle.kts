plugins {
    id("com.android.application") version "8.13.2" apply false
    // Quellen: extensions written for Mihon are Kotlin and expect its libraries (same versions as Mihon).
    id("org.jetbrains.kotlin.android") version "2.5.0" apply false
    id("org.jetbrains.kotlin.plugin.serialization") version "2.5.0" apply false
}
