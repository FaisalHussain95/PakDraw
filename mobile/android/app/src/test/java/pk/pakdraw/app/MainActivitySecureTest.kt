package pk.pakdraw.app

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * PD-025 AC1, AC2, AC5 (source check; the device check is SecureWindowInstrumentedTest):
 * MainActivity sets FLAG_SECURE before super.onCreate, disables the recents screenshot on
 * API 33+, and no app source ever clears the flag.
 */
class MainActivitySecureTest {

  private val main = File(System.getProperty("pakdraw.repoRoot")!!, "mobile/android/app/src/main")

  @Test
  fun flagSecureIsSetBeforeTheFirstFrame() {
    val src = File(main, "java/pk/pakdraw/app/MainActivity.kt").readText()
    val onCreate = src.substringAfter("override fun onCreate(").substringBefore("\n  }")
    val apply = onCreate.indexOf("applySecureWindow()")
    val sup = onCreate.indexOf("super.onCreate(")
    assertTrue("applySecureWindow() runs first", apply in 0 until sup)
    val body = src.substringAfter("private fun applySecureWindow()").substringBefore("\n  }")
    assertTrue(
        body.contains(
            "window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)",
        ),
    )
    assertTrue(body.contains("Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU"))
    assertTrue(body.contains("setRecentsScreenshotEnabled(false)"))
  }

  @Test
  fun noSourceClearsTheFlagOrReEnablesRecents() {
    val banned =
        Regex("""clearFlags\s*\(|setRecentsScreenshotEnabled\s*\(\s*true|addFlags\s*\(\s*0|setFlags\s*\(\s*0\s*,\s*WindowManager\.LayoutParams\.FLAG_SECURE""")
    val offenders =
        main.walkTopDown()
            .filter { it.isFile && it.extension in setOf("kt", "java") }
            .filter { banned.containsMatchIn(it.readText()) }
            .map { it.name }
            .toList()
    assertEquals(emptyList<String>(), offenders)
  }

  @Test
  fun everyActivityIsMainActivity() {
    // FLAG_SECURE is set per window: a second activity would need its own. Today there is one.
    val manifests = main.parentFile.walkTopDown().filter { it.name == "AndroidManifest.xml" && !it.path.contains("/androidTest") }
    val activities = manifests.flatMap { Regex("""<activity\s[^>]*android:name="([^"]+)"""").findAll(it.readText()).map { m -> m.groupValues[1] } }.toSet()
    assertEquals(setOf(".MainActivity"), activities)
  }
}
