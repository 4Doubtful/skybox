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
        versionCode = 2
        versionName = "1.0.0"
    }

    // The public app is signed by GitHub Actions with a key kept in its secrets.
    val keyFile = System.getenv("SKYBOX_KEYSTORE")
    if (keyFile != null) {
        signingConfigs.create("public") {
            storeFile = file(keyFile)
            storeType = "PKCS12"
            storePassword = System.getenv("SKYBOX_KEY_PASS")
            keyAlias = "skybox"
            keyPassword = System.getenv("SKYBOX_KEY_PASS")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (keyFile != null) signingConfig = signingConfigs.getByName("public")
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
