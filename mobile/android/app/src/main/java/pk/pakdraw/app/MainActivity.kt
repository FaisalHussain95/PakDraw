package pk.pakdraw.app

import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {

  /**
   * PD-025 (review M3; AC1, AC2, AC5): the app has one activity, so every screen (agent scanner
   * and identity screens, admin create-event, admin home, supervisor tools, pairing) is covered.
   * Set before `super.onCreate`, so before React Native attaches any view and before the first
   * frame. RN `Modal` windows copy `FLAG_SECURE` from this window (ReactModalHostView).
   * - `FLAG_SECURE`: no screenshot, no screen recording, blank recents thumbnail on every API.
   * - API 33+: `setRecentsScreenshotEnabled(false)` as well.
   * Debug builds too: no ADR exempts them (the debug bench shows card data, PD-032 AC7).
   * No screen may clear it in V1 (ADR-0004 §13: no Live screen, no FLAG_SECURE exception).
   * Checked by MainActivitySecureTest (JVM, source) and SecureWindowInstrumentedTest (device).
   */
  override fun onCreate(savedInstanceState: Bundle?) {
    applySecureWindow()
    super.onCreate(savedInstanceState)
  }

  private fun applySecureWindow() {
    window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      setRecentsScreenshotEnabled(false)
    }
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "PakDraw"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)
}
