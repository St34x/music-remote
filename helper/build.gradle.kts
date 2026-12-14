// AGP 9.4.1 has built-in Kotlin (Kotlin Gradle plugin 2.2.10), so no separate Kotlin plugin is applied.
plugins {
    alias(libs.plugins.android.application) apply false
}
