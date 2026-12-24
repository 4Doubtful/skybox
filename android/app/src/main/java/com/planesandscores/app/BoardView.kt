package com.planesandscores.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.util.Log
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.net.URLDecoder

/**
 * The bundled board in a WebView. Pages come from WebViewAssetLoader's HTTPS origin; the same
 * origin answers /host.js and the relay API natively. Requests to any other host are refused
 * except the two data services the shared contract lets the page call directly.
 */
@SuppressLint("SetJavaScriptEnabled")
class BoardView(context: Context, private val settingsJson: () -> JSONObject?) {

    val webView: WebView = WebView(context)
    private val relay = Relay { url -> RelayClient.getText(url) }
    private val assetLoader = WebViewAssetLoader.Builder()
        .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
        .build()

    init {
        val s = webView.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = false
        s.allowFileAccess = false
        s.allowContentAccess = false
        s.javaScriptCanOpenWindowsAutomatically = false
        s.setSupportMultipleWindows(false)
        s.mediaPlaybackRequiresUserGesture = true
        s.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        s.builtInZoomControls = false
        s.displayZoomControls = false
        s.safeBrowsingEnabled = true
        s.setSupportZoom(false)
        s.useWideViewPort = true // follow the page's own phone-width setting; without this the board is drawn far too large
        s.loadWithOverviewMode = false

        webView.setBackgroundColor(Color.parseColor("#F5EEE0"))
        // The board is for looking at, not touching.
        webView.isClickable = false
        webView.isFocusable = false
        webView.isLongClickable = false
        webView.setOnTouchListener { _, _ -> true }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                return intercept(request)
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return true
                if (uri.toString() == "about:blank") return false
                val ok = uri.scheme == "https" && uri.host == BoardHost.ASSETS_HOST
                return !ok
            }

            override fun onReceivedSslError(view: WebView?, handler: SslErrorHandler?, error: android.net.http.SslError?) {
                handler?.cancel()
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(message: ConsoleMessage?): Boolean {
                if (message != null) Log.d(TAG, "${message.message()} (${message.sourceId()}:${message.lineNumber()})")
                return true
            }
        }
    }

    fun load(url: String) {
        webView.loadUrl(url)
    }

    /** Tells a running board that settings changed, if the page supports window.boardSettings. */
    fun pushSettings() {
        val json = settingsJson()?.toString() ?: "null"
        webView.evaluateJavascript("window.boardSettings && window.boardSettings($json);", null)
    }

    /** Pausing makes the page hidden, which also stops its data requests. */
    fun stop() {
        webView.onPause()
    }

    fun resume() {
        webView.onResume()
    }

    fun destroy() {
        webView.stopLoading()
        webView.loadUrl("about:blank")
        webView.clearHistory()
        webView.clearCache(false)
        (webView.parent as? ViewGroup)?.removeView(webView)
        webView.destroy()
    }

    private fun intercept(request: WebResourceRequest?): WebResourceResponse? {
        val uri = request?.url ?: return null
        val host = uri.host?.lowercase() ?: return blocked()
        val scheme = uri.scheme?.lowercase()

        if (host == BoardHost.ASSETS_HOST) {
            if (scheme != "https") return blocked()
            val path = uri.path ?: return notFound()
            if (path == BoardHost.HOST_SCRIPT) return textResponse("application/javascript", BoardHost.hostJs(settingsJson()))
            if (path.startsWith("/relay/")) {
                // Note: POST bodies are not visible here, so geocoding runs natively in the settings screen.
                val reply = relay.handle(request.method ?: "GET", path.removePrefix("/relay"), parseQuery(uri.encodedQuery))
                return jsonResponse(reply.status, reply.body)
            }
            if (path == "/assets/config.js") return textResponse("application/javascript", "")
            return assetLoader.shouldInterceptRequest(uri) ?: notFound()
        }

        // The page may call these two hosts directly, as the shared contract allows, over HTTPS only.
        if (scheme == "https" && host in RelayRules.ALLOWED_PAGE_HOSTS) return null
        return blocked()
    }

    private fun parseQuery(encoded: String?): Map<String, String> {
        if (encoded.isNullOrEmpty()) return emptyMap()
        val out = HashMap<String, String>()
        for (pair in encoded.split("&")) {
            if (pair.isEmpty()) continue
            val cut = pair.indexOf('=')
            val key = if (cut < 0) pair else pair.substring(0, cut)
            val value = if (cut < 0) "" else pair.substring(cut + 1)
            try {
                out[URLDecoder.decode(key, "UTF-8")] = URLDecoder.decode(value, "UTF-8")
            } catch (e: Exception) {
                // Skip a malformed pair.
            }
        }
        return out
    }

    private fun jsonResponse(status: Int, obj: JSONObject): WebResourceResponse {
        val bytes = obj.toString().toByteArray(Charsets.UTF_8)
        val headers = mapOf(
            "Cache-Control" to "no-store",
            "Access-Control-Allow-Origin" to "*",
            "X-Content-Type-Options" to "nosniff",
        )
        return WebResourceResponse("application/json", "utf-8", status, reason(status), headers, ByteArrayInputStream(bytes))
    }

    private fun textResponse(mime: String, body: String): WebResourceResponse {
        val bytes = body.toByteArray(Charsets.UTF_8)
        return WebResourceResponse(mime, "utf-8", 200, "OK", mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(bytes))
    }

    private fun notFound(): WebResourceResponse = statusResponse(404, "Not Found")

    private fun blocked(): WebResourceResponse = statusResponse(403, "Forbidden")

    private fun statusResponse(status: Int, reason: String): WebResourceResponse =
        WebResourceResponse("text/plain", "utf-8", status, reason, emptyMap(), ByteArrayInputStream(ByteArray(0)))

    private fun reason(status: Int): String = when {
        status in 200..299 -> "OK"
        status in 400..499 -> "Bad Request"
        else -> "Server Error"
    }

    private companion object {
        const val TAG = "BoardView"
    }
}
