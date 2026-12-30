package com.luminaslide.studio.pro

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.hardware.display.DisplayManager
import android.net.Uri
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.MimeTypeMap
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import java.io.InputStream
import java.util.Locale

class MainActivity : AppCompatActivity() {

    private lateinit var rootContainer: FrameLayout
    private lateinit var webView: WebView
    private lateinit var cameraController: NativeCameraOverlayController
    private lateinit var externalStageController: ExternalStageController
    private var displayManager: DisplayManager? = null
    private val displayListener = object : DisplayManager.DisplayListener {
        override fun onDisplayAdded(displayId: Int) = Unit
        override fun onDisplayRemoved(displayId: Int) = Unit
        override fun onDisplayChanged(displayId: Int) {
            cameraController.updateTargetRotation()
        }
    }
    private val wifiSignalingServer = LocalWifiSignalingServer()
    private var nativeBridge: LuminaNativeBridge? = null
    @Volatile private var handsFreeKeysEnabled = false

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var pendingNativeCameraCallback: ((Boolean) -> Unit)? = null
    private var lastBackPressedMs = 0L

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback ?: return@registerForActivityResult
        filePathCallback = null
        if (result.resultCode != RESULT_OK || result.data == null) {
            callback.onReceiveValue(null)
            return@registerForActivityResult
        }
        val data = result.data!!
        val uris = mutableListOf<Uri>()
        val clip = data.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { uris.add(it) }
            }
        } else {
            data.data?.let { uris.add(it) }
        }
        callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
    }

    private val runtimePermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val webReq = pendingWebPermissionRequest
        pendingWebPermissionRequest = null
        if (webReq != null) {
            val wanted = webReq.resources.filter { res ->
                when (res) {
                    PermissionRequest.RESOURCE_VIDEO_CAPTURE ->
                        results[Manifest.permission.CAMERA] == true ||
                            hasPermission(Manifest.permission.CAMERA)
                    PermissionRequest.RESOURCE_AUDIO_CAPTURE ->
                        results[Manifest.permission.RECORD_AUDIO] == true ||
                            hasPermission(Manifest.permission.RECORD_AUDIO)
                    else -> false
                }
            }.toTypedArray()
            if (wanted.isNotEmpty()) {
                webReq.grant(wanted)
            } else {
                webReq.deny()
            }
        }

        val nativeCb = pendingNativeCameraCallback
        pendingNativeCameraCallback = null
        if (nativeCb != null) {
            val granted = results[Manifest.permission.CAMERA] == true ||
                hasPermission(Manifest.permission.CAMERA)
            nativeCb(granted)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.statusBarColor = Color.parseColor("#090B0E")
        window.navigationBarColor = Color.parseColor("#090B0E")

        rootContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#090B0E"))
        }

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#090B0E"))
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            overScrollMode = View.OVER_SCROLL_NEVER
        }

        cameraController = NativeCameraOverlayController(this, webView)
        externalStageController = ExternalStageController(this)

        rootContainer.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        rootContainer.addView(
            cameraController.overlayContainer,
            FrameLayout.LayoutParams(1, 1)
        )
        setContentView(rootContainer)

        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        configureWebView()
        setupBackNavigation()

        displayManager = getSystemService(DisplayManager::class.java)
        displayManager?.registerDisplayListener(displayListener, null)

        webView.loadUrl("https://$ASSET_HOST/index.html")
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.allowFileAccess = false
        settings.allowContentAccess = true
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.setSupportZoom(false)
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        settings.textZoom = 100
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW

        val bridge = LuminaNativeBridge(
            activity = this,
            webView = webView,
            cameraController = cameraController,
            externalStageController = externalStageController,
            wifiSignalingServer = wifiSignalingServer,
            setHandsFreeKeys = { enabled ->
                handsFreeKeysEnabled = enabled
            },
            ensureCameraPermission = { cb ->
                if (hasPermission(Manifest.permission.CAMERA)) {
                    cb(true)
                } else {
                    pendingNativeCameraCallback = cb
                    runtimePermissionLauncher.launch(
                        arrayOf(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO)
                    )
                }
            }
        )
        nativeBridge = bridge
        webView.addJavascriptInterface(bridge, "LuminaNativeBridge")

        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain(ASSET_HOST)
            .addPathHandler("/", WebViewAssetLoader.PathHandler { path ->
                openBundledAsset(path)
            })
            .build()

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                val url = request.url
                if (url.host == ASSET_HOST) {
                    return assetLoader.shouldInterceptRequest(url)
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val url = request.url
                if (url.host == ASSET_HOST) return false
                val scheme = url.scheme?.lowercase(Locale.ROOT) ?: return false
                if (scheme == "http" || scheme == "https") {
                    startActivity(Intent(Intent.ACTION_VIEW, url))
                    return true
                }
                return false
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                val needed = mutableListOf<String>()
                for (res in request.resources) {
                    if (res == PermissionRequest.RESOURCE_VIDEO_CAPTURE &&
                        !hasPermission(Manifest.permission.CAMERA)
                    ) {
                        needed.add(Manifest.permission.CAMERA)
                    }
                    if (res == PermissionRequest.RESOURCE_AUDIO_CAPTURE &&
                        !hasPermission(Manifest.permission.RECORD_AUDIO)
                    ) {
                        needed.add(Manifest.permission.RECORD_AUDIO)
                    }
                }
                if (needed.isEmpty()) {
                    request.grant(request.resources)
                } else {
                    pendingWebPermissionRequest = request
                    runtimePermissionLauncher.launch(needed.toTypedArray())
                }
            }

            override fun onShowFileChooser(
                webView: WebView,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback

                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    putExtra(
                        Intent.EXTRA_ALLOW_MULTIPLE,
                        fileChooserParams.mode == FileChooserParams.MODE_OPEN_MULTIPLE
                    )
                    val accepts = fileChooserParams.acceptTypes
                        ?.map { it.trim() }
                        ?.filter { it.isNotEmpty() }
                        .orEmpty()
                    if (accepts.size == 1 && accepts[0].contains("/")) {
                        type = accepts[0]
                    } else {
                        type = "*/*"
                        val mimeTypes = accepts.mapNotNull { entry ->
                            when {
                                entry.contains("/") -> entry
                                entry.startsWith(".") ->
                                    MimeTypeMap.getSingleton()
                                        .getMimeTypeFromExtension(entry.removePrefix(".").lowercase(Locale.ROOT))
                                else -> null
                            }
                        }.distinct()
                        if (mimeTypes.isNotEmpty()) {
                            putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes.toTypedArray())
                        }
                    }
                }
                return try {
                    fileChooserLauncher.launch(Intent.createChooser(intent, "Seleccionar archivo"))
                    true
                } catch (_: Throwable) {
                    this@MainActivity.filePathCallback = null
                    false
                }
            }
        }
    }

    private fun openBundledAsset(rawPath: String): WebResourceResponse? {
        val cleanPath = rawPath.trimStart('/').ifBlank { "index.html" }
        if (cleanPath.contains("..")) return null
        val assetPath = "www/$cleanPath"
        return try {
            val stream: InputStream = assets.open(assetPath)
            val response = WebResourceResponse(resolveMimeType(cleanPath), "UTF-8", stream)
            if (isImmutableAsset(cleanPath)) {
                response.responseHeaders = mapOf(
                    "Cache-Control" to "public, max-age=31536000, immutable"
                )
            }
            response
        } catch (_: Throwable) {
            if (!cleanPath.contains('.')) {
                try {
                    WebResourceResponse("text/html", "UTF-8", assets.open("www/index.html"))
                } catch (_: Throwable) {
                    null
                }
            } else {
                null
            }
        }
    }

    private fun isImmutableAsset(cleanPath: String): Boolean {
        val lower = cleanPath.lowercase(Locale.ROOT)
        return lower.startsWith("assets/") ||
            lower.endsWith(".woff2") ||
            lower.endsWith(".woff") ||
            lower.endsWith(".wasm") ||
            lower.endsWith(".tflite") ||
            lower.endsWith(".task") ||
            lower.endsWith(".gz")
    }

    private fun resolveMimeType(path: String): String {
        val lower = path.lowercase(Locale.ROOT)
        return when {
            lower.endsWith(".html") -> "text/html"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript"
            lower.endsWith(".css") -> "text/css"
            lower.endsWith(".wasm") -> "application/wasm"
            lower.endsWith(".json") -> "application/json"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".webp") -> "image/webp"
            lower.endsWith(".woff2") -> "font/woff2"
            lower.endsWith(".woff") -> "font/woff"
            lower.endsWith(".gz") -> "application/octet-stream"
            lower.endsWith(".task") || lower.endsWith(".tflite") -> "application/octet-stream"
            else -> "application/octet-stream"
        }
    }

    private fun hasPermission(permission: String): Boolean {
        return ContextCompat.checkSelfPermission(this, permission) ==
            PackageManager.PERMISSION_GRANTED
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                    return
                }
                webView.evaluateJavascript(
                    "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));",
                    null
                )
                val now = System.currentTimeMillis()
                if (now - lastBackPressedMs < 1800L) {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                } else {
                    lastBackPressedMs = now
                    Toast.makeText(
                        this@MainActivity,
                        "Pulsa atrás otra vez para salir",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        })
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (handsFreeKeysEnabled) {
            val action = when (event.keyCode) {
                KeyEvent.KEYCODE_VOLUME_DOWN,
                KeyEvent.KEYCODE_PAGE_DOWN,
                KeyEvent.KEYCODE_MEDIA_NEXT,
                KeyEvent.KEYCODE_DPAD_RIGHT -> "next"
                KeyEvent.KEYCODE_VOLUME_UP,
                KeyEvent.KEYCODE_PAGE_UP,
                KeyEvent.KEYCODE_MEDIA_PREVIOUS,
                KeyEvent.KEYCODE_DPAD_LEFT -> "prev"
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
                KeyEvent.KEYCODE_HEADSETHOOK -> "toggle-pause"
                else -> null
            }
            if (action != null) {
                if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                    webView.evaluateJavascript(
                        "window.__luminaRemoteKey && window.__luminaRemoteKey('$action');",
                        null
                    )
                }
                return true
            }
        }
        return super.dispatchKeyEvent(event)
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        webView.resumeTimers()
    }

    override fun onPause() {
        super.onPause()
        handsFreeKeysEnabled = false
        val lp = window.attributes
        if (lp.screenBrightness != WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE) {
            lp.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
            window.attributes = lp
        }
        cameraController.stopCamera()
        webView.onPause()
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (level >= TRIM_MEMORY_RUNNING_LOW) {
            runOnUiThread {
                try {
                    webView.clearCache(false)
                } catch (_: Throwable) {
                }
            }
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        cameraController.updateTargetRotation()
    }

    override fun onDestroy() {
        displayManager?.unregisterDisplayListener(displayListener)
        displayManager = null
        nativeBridge?.release()
        nativeBridge = null
        cameraController.release()
        webView.destroy()
        super.onDestroy()
    }

    companion object {
        private const val ASSET_HOST = "appassets.androidplatform.net"
    }
}
