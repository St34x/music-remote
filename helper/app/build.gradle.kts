plugins {
    alias(libs.plugins.android.application)
}

android {
    namespace = "io.github.st34x.musicremote.helper"
    compileSdk = 36

    defaultConfig {
        applicationId = "io.github.st34x.musicremote.helper"
        minSdk = 33
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0-spike"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }
}

dependencies {
    implementation(libs.nanohttpd)
    testImplementation(libs.junit)
}
