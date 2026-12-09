package pk.pakdraw.app

import android.view.WindowManager
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * PD-025 AC4/AC5 on a device: the root activity's window carries FLAG_SECURE. The app has one
 * activity, and every screen (agent, admin create-event, admin home, supervisor tools,
 * pairing) and every RN Modal is drawn in or copies this window, so one assertion covers them.
 * [PILOT]: the screenshot and screen-recording check on a field build stays manual.
 */
@RunWith(AndroidJUnit4::class)
class SecureWindowInstrumentedTest {

  @Test
  fun rootActivityWindowIsSecure() {
    ActivityScenario.launch(MainActivity::class.java).use { scenario ->
      scenario.onActivity { activity ->
        val flags = activity.window.attributes.flags
        assertTrue("FLAG_SECURE on MainActivity", flags and WindowManager.LayoutParams.FLAG_SECURE != 0)
      }
    }
  }
}
