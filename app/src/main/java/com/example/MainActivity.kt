package com.example

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature

/**
 * The Android application intentionally hosts the production Economia web app.
 * Keeping the canonical HTTPS origin preserves Firebase web configuration and
 * the origin-bound browser APIs used by the PWA (including WebAuthn where supported).
 */
class MainActivity : ComponentActivity() {
    private var webView: WebView? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        setContent {
            val canGoBack = remember { mutableStateOf(false) }
            BackHandler(enabled = canGoBack.value) {
                webView?.goBack()
                canGoBack.value = webView?.canGoBack() == true
            }

            Surface(
                modifier = Modifier.fillMaxSize(),
                color = MaterialTheme.colorScheme.background
            ) {
                AndroidView(
                    modifier = Modifier.fillMaxSize(),
                    factory = { context ->
                        WebView(context).apply {
                            webView = this
                            settings.javaScriptEnabled = true
                            settings.domStorageEnabled = true
                            settings.databaseEnabled = true
                            settings.javaScriptCanOpenWindowsAutomatically = true
                            settings.setSupportMultipleWindows(true)
                            settings.allowFileAccess = false
                            settings.allowContentAccess = true
                            settings.mediaPlaybackRequiresUserGesture = true

                            // WebAuthn is opt-in in Android WebView. Keep the app functional
                            // on providers/WebView versions that do not expose this feature.
                            if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)) {
                                WebSettingsCompat.setWebAuthenticationSupport(
                                    settings,
                                    WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP
                                )
                                Log.i(TAG, "WebAuthn support enabled for the app")
                            } else {
                                Log.w(TAG, "This Android System WebView does not support WebAuthn")
                            }

                            CookieManager.getInstance().setAcceptCookie(true)
                            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)

                            webChromeClient = WebChromeClient()
                            webViewClient = object : WebViewClient() {
                                override fun shouldOverrideUrlLoading(
                                    view: WebView,
                                    request: WebResourceRequest
                                ): Boolean = handleNavigation(view, request.url)

                                @Deprecated("Deprecated in Java")
                                override fun shouldOverrideUrlLoading(
                                    view: WebView,
                                    url: String
                                ): Boolean = handleNavigation(view, Uri.parse(url))

                                override fun onPageFinished(view: WebView, url: String) {
                                    super.onPageFinished(view, url)
                                    canGoBack.value = view.canGoBack()
                                }
                            }

                            if (savedInstanceState != null) {
                                restoreState(savedInstanceState)
                            } else {
                                loadUrl(APP_URL)
                            }
                        }
                    },
                    update = { view -> webView = view }
                )
            }
        }
    }

    private fun handleNavigation(view: WebView, uri: Uri): Boolean {
        val scheme = uri.scheme.orEmpty()
        val host = uri.host.orEmpty()
        if (scheme == "https" && (host == APP_HOST || host.endsWith("github.io"))) {
            return false
        }
        if (scheme == "http" || scheme == "https" || scheme == "mailto" || scheme == "tel") {
            return try {
                startActivity(Intent(Intent.ACTION_VIEW, uri))
                true
            } catch (_: Exception) {
                false
            }
        }
        return true
    }

    override fun onSaveInstanceState(outState: Bundle) {
        webView?.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    override fun onPause() {
        webView?.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView?.onResume()
    }

    override fun onDestroy() {
        webView?.apply {
            stopLoading()
            webChromeClient = null
            webViewClient = WebViewClient()
            destroy()
        }
        webView = null
        super.onDestroy()
    }

    companion object {
        private const val TAG = "EconomiaWebView"
        private const val APP_URL = "https://julianf1993.github.io/Economia/"
        private const val APP_HOST = "julianf1993.github.io"
    }
}
