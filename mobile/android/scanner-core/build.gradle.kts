import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    // Keep in sync with kotlinVersion in ../build.gradle.
    kotlin("jvm") version "2.2.0"
}

group = "pk.pakdraw"
version = "0.0.1"

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

dependencies {
    testImplementation(kotlin("test"))
    testImplementation("junit:junit:4.13.2")
}

tasks.test {
    useJUnit()
    // Shared golden vectors (canonical ID, dates...) live with the JS reference
    // implementation so both sides are tested against the same cases (ADR-0001 §3).
    systemProperty(
        "pakdraw.testVectorsDir",
        rootDir.resolve("../../../packages/domain/test-vectors").canonicalPath,
    )
    // Synthetic OCR/MRZ fixtures from the PD-010 generator (fictitious only).
    systemProperty(
        "pakdraw.fixturesDir",
        rootDir.resolve("../../../fixtures/synthetic").canonicalPath,
    )
}
