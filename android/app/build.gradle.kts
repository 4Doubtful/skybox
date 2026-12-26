import org.gradle.api.GradleException

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The board lives in ../web. It is copied into the APK's assets at build time, so the
// phone needs no relay server and no hosted copy of the page.
val webSource = rootProject.layout.projectDirectory.dir("../web").asFile
val webAssetsDir = layout.buildDirectory.dir("generated/webAssets").get().asFile

val bundleWebAssets by tasks.registering(Copy::class) {
    description = "Copies web/ into the app's assets so the board ships inside the APK."
    into(webAssetsDir)
    from(webSource) {
        exclude("**/__pycache__/**", "**/*.md", "setup.html", "start.html", "design.html", "manifest.json", "config.js", "icons/**")
    }
    doFirst {
        if (!webSource.isDirectory) {
            throw GradleException("web/ folder not found next to android/.")
        }
    }
}

tasks.matching { (it.name.startsWith("merge") && it.name.endsWith("Assets")) || it.name.contains("lint", ignoreCase = true) }.configureEach {
    dependsOn(bundleWebAssets)
}

android {
    namespace = "com.planesandscores.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.planesandscores.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    sourceSets["main"].assets.srcDir(webAssetsDir)

    testOptions {
        unitTests.isReturnDefaultValues = true
    }

    lint {
        abortOnError = true
        warningsAsErrors = false
        checkReleaseBuilds = false
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.18.0")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20261213")
}
