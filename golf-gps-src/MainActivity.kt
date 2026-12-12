package com.lostak.golfgps

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** The whole app is assets/index.html in a WebView with GPS turned on. */
class MainActivity : Activity() {
    private lateinit var web: WebView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), 1)
        web = WebView(this)
        web.setBackgroundColor(BG)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.setGeolocationEnabled(true)
        web.settings.allowFileAccess = true
        web.webViewClient = WebViewClient()
        web.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(origin: String?, callback: GeolocationPermissions.Callback?) {
                callback?.invoke(origin, true, false)
            }
        }
        // Android 15 draws apps edge to edge: keep content clear of the status bar,
        // camera cutout and navigation bar by padding the container by those insets.
        val root = FrameLayout(this)
        root.setBackgroundColor(BG)
        root.addView(web, FrameLayout.LayoutParams(-1, -1))
        root.setOnApplyWindowInsetsListener { v, insets -> padForSystemBars(v, insets); insets }
        setContentView(root)
        web.loadUrl("file:///android_asset/index.html")
        checkForUpdate()
    }

    private fun padForSystemBars(v: View, insets: WindowInsets) {
        if (Build.VERSION.SDK_INT >= 30) {
            val b = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            v.setPadding(b.left, b.top, b.right, b.bottom)
        } else {
            @Suppress("DEPRECATION")
            v.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
        }
    }

    /** Looks for a newer build on the release page and offers it with one tap. */
    private fun checkForUpdate() {
        Thread {
            try {
                val c = URL(VERSION_URL).openConnection() as HttpURLConnection
                c.connectTimeout = 8000; c.readTimeout = 8000; c.instanceFollowRedirects = true
                val j = JSONObject(c.inputStream.bufferedReader().readText())
                val latest = j.getInt("versionCode")
                val info = packageManager.getPackageInfo(packageName, 0)
                val mine = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
                if (latest > mine) runOnUiThread {
                    AlertDialog.Builder(this)
                        .setTitle("Update available")
                        .setMessage("Golf GPS ${j.optString("versionName")} is ready.")
                        .setPositiveButton("Update") { _, _ ->
                            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(j.optString("url", APK_URL))))
                        }
                        .setNegativeButton("Later", null).show()
                }
            } catch (_: Exception) { /* offline on the course: try next launch */ }
        }.start()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        web.reload()
    }

    @Deprecated("Back goes back in the page if it can")
    override fun onBackPressed() { if (web.canGoBack()) web.goBack() else super.onBackPressed() }

    companion object {
        val BG = Color.rgb(0x0B, 0x1A, 0x10)
        const val APK_URL = "https://github.com/lostak/powder-report/releases/download/golf-gps/GolfGPS.apk"
        const val VERSION_URL = "https://github.com/lostak/powder-report/releases/download/golf-gps/version.json"
    }
}
