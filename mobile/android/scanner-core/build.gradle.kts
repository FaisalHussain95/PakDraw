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
    // `-Ppakdraw.testVectorsDir=<dir>` points the shared-vector tests at another checkout
    // (e.g. the branch that owns packages/domain/test-vectors) before the merge.
    val vectorsDir =
        (findProperty("pakdraw.testVectorsDir") as String?)?.let { file(it).canonicalPath }
            ?: rootDir.resolve("../../../packages/domain/test-vectors").canonicalPath
    systemProperty("pakdraw.testVectorsDir", vectorsDir)
    // Opt-in until feat/sprint1-android merges (ADR-0001 A1 §8.5): with
    // `-Ppakdraw.requireSharedVectors=true` a missing shared vector file fails the build instead of
    // skipping. At merge time this becomes unconditional (see Vectors.shared).
    systemProperty(
        "pakdraw.requireSharedVectors",
        (findProperty("pakdraw.requireSharedVectors") as String?) ?: "false",
    )
    inputs.files(fileTree(vectorsDir)).withPropertyName("sharedTestVectors")
    // Synthetic OCR/MRZ fixtures from the PD-010 generator (fictitious only).
    systemProperty(
        "pakdraw.fixturesDir",
        rootDir.resolve("../../../fixtures/synthetic").canonicalPath,
    )
}
