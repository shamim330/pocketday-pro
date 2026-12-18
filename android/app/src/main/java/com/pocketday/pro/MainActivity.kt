package com.pocketday.pro

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {
  override fun getMainComponentName(): String = "PocketDayPro"

  override fun createReactActivityDelegate(): ReactActivityDelegate = DefaultReactActivityDelegate(this, mainComponentName)

  override fun onCreate(savedInstanceState: Bundle?) {
    // Protection is on before the first frame is drawn, then follows the user's choice.
    if (getSharedPreferences("ui", Context.MODE_PRIVATE).getBoolean("secure", true)) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false)
    remember(intent)
    super.onCreate(null)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    remember(intent)
  }

  private fun remember(i: Intent?) {
    i?.getStringExtra(EXTRA_ROUTE)?.let { route = it; i.removeExtra(EXTRA_ROUTE) }
  }

  companion object {
    const val EXTRA_ROUTE = "com.pocketday.pro.ROUTE"
    @Volatile var route: String = ""

    fun open(c: Context, route: String): Intent =
      Intent(c, MainActivity::class.java).setAction("open.$route").putExtra(EXTRA_ROUTE, route).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
  }
}
