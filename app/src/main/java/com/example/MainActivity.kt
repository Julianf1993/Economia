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
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential.Companion.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
import kotlinx.coroutines.launch
import org.json.JSONObject
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.core.view.WindowCompat
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.webkit.WebSettingsCompat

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
        WindowCompat.setDecorFitsSystemWindows(window, true)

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
                            settings.userAgentString = "${settings.userAgentString} EconomiaAndroidWebView/1"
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

                            // Puente de autenticación de un solo propósito, limitado al origen HTTPS
                            // exacto de Economia y únicamente al documento principal.
                            if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                                WebViewCompat.addWebMessageListener(
                                    this,
                                    NATIVE_AUTH_BRIDGE,
                                    setOf(APP_ORIGIN)
                                ) { _, message, sourceOrigin, isMainFrame, replyProxy ->
                                    if (!isMainFrame || sourceOrigin.toString() != APP_ORIGIN ||
                                        !isTrustedAppDocument(webView?.url)
                                    ) return@addWebMessageListener
                                    val request = try { JSONObject(message.data ?: "") } catch (_: Exception) { null }
                                    if (request?.optString("type") != "googleSignIn") return@addWebMessageListener
                                    val requestId = request.optString("requestId").take(80)
                                    if (requestId.isBlank()) return@addWebMessageListener
                                    lifecycleScope.launch {
                                        try {
                                            val clientId = getString(com.example.R.string.default_web_client_id)
                                            val option = GetSignInWithGoogleOption.Builder(serverClientId = clientId).build()
                                            val credentialRequest = GetCredentialRequest.Builder()
                                                .addCredentialOption(option)
                                                .build()
                                            val credential = CredentialManager.create(this@MainActivity)
                                                .getCredential(this@MainActivity, credentialRequest).credential
                                            if (credential !is CustomCredential || credential.type != TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                                                throw IllegalStateException("Tipo de credencial inesperado")
                                            }
                                            val idToken = GoogleIdTokenCredential.createFrom(credential.data).idToken
                                            // La URL principal puede haber cambiado mientras se mostraba
                                            // el selector de cuentas. Nunca devolver el token a otro documento.
                                            if (!isTrustedAppDocument(webView?.url)) return@launch
                                            replyProxy.postMessage(JSONObject().put("type", "googleSignInResult")
                                                .put("requestId", requestId).put("idToken", idToken).toString())
                                        } catch (e: Exception) {
                                            Log.w(TAG, "Google Credential Manager no completó", e)
                                            replyProxy.postMessage(JSONObject().put("type", "googleSignInResult")
                                                .put("requestId", requestId).put("error", "No se pudo completar Google Sign-In").toString())
                                        }
                                    }
                                }
                            } else {
                                Log.w(TAG, "WebMessageListener no disponible; Google nativo no se habilita")
                            }

                            webChromeClient = object : WebChromeClient() {
                                override fun onCreateWindow(
                                    view: WebView,
                                    isDialog: Boolean,
                                    isUserGesture: Boolean,
                                    resultMsg: android.os.Message
                                ): Boolean {
                                    // Handle target=_blank/window.open explicitly. The temporary
                                    // child view only forwards HTTP(S) destinations to the system
                                    // browser; it never receives the app's native auth bridge.
                                    val popup = WebView(view.context)
                                    popup.settings.javaScriptEnabled = false
                                    popup.settings.domStorageEnabled = false
                                    popup.webViewClient = object : WebViewClient() {
                                        override fun shouldOverrideUrlLoading(
                                            popupView: WebView,
                                            request: WebResourceRequest
                                        ): Boolean {
                                            val uri = request.url
                                            if (uri.scheme == "https" || uri.scheme == "http" ||
                                                uri.scheme == "mailto" || uri.scheme == "tel"
                                            ) {
                                                try {
                                                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                                                } catch (e: Exception) {
                                                    Log.w(TAG, "No se pudo abrir la ventana externa", e)
                                                }
                                            }
                                            popupView.stopLoading()
                                            popupView.destroy()
                                            return true
                                        }
                                    }
                                    val transport = resultMsg.obj as? WebView.WebViewTransport ?: run {
                                        popup.destroy()
                                        return false
                                    }
                                    transport.webView = popup
                                    resultMsg.sendToTarget()
                                    return true
                                }

                                override fun onCloseWindow(window: WebView) {
                                    window.stopLoading()
                                    window.destroy()
                                }
                            }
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
                                    // Identificar el WebView desde el DOM para activar únicamente
                                    // los ajustes visuales/teclado de Android, sin afectar a la PWA.
                                    view.evaluateJavascript(
                                        "document.documentElement.classList.add('android-webview-runtime');" +
                                            "if(document.body){document.body.classList.add('android-webview-runtime','is-android-app');}",
                                        null
                                    )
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

    private fun isTrustedAppDocument(rawUrl: String?): Boolean {
        val uri = try { Uri.parse(rawUrl ?: return false) } catch (_: Exception) { return false }
        val path = uri.path.orEmpty()
        return uri.scheme == "https" &&
            uri.host == APP_HOST &&
            (uri.port == -1 || uri.port == 443) &&
            uri.userInfo == null &&
            (path == APP_PATH || path.startsWith("$APP_PATH/"))
    }

    private fun handleNavigation(view: WebView, uri: Uri): Boolean {
        val scheme = uri.scheme.orEmpty()
        val host = uri.host.orEmpty()
        if (isTrustedAppDocument(uri.toString())) {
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
        private const val APP_PATH = "/Economia"
        private const val APP_HOST = "julianf1993.github.io"
        private const val APP_ORIGIN = "https://julianf1993.github.io"
        private const val NATIVE_AUTH_BRIDGE = "economiaNativeAuth"
    }
}
