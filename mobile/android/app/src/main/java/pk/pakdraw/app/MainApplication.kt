package pk.pakdraw.app

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import pk.pakdraw.auth.PakAuthPackage
import pk.pakdraw.scanner.PakScannerPackage
import pk.pakdraw.store.PakStorePackage

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // In-app TurboModule (not autolinked): see docs/adr/0001-*.md.
          add(PakScannerPackage())
          // Encrypted event store (ADR-0005), package pk.pakdraw.store.
          add(PakStorePackage())
          // PIN verifiers and authorization windows (ADR-0001 A4 §11.4), package pk.pakdraw.auth.
          add(PakAuthPackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
  }
}
