package com.luminaslide.studio.pro

import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

class LuminaNativeBridge(
    private val activity: AppCompatActivity,
    private val webView: WebView,
    private val cameraController: NativeCameraOverlayController,
    private val wifiSignalingServer: LocalWifiSignalingServer,
    private val ensureCameraPermission: ((Boolean) -> Unit) -> Unit,
) {
    private data class PendingTransfer(
        val file: File,
        val fileName: String,
        val mimeType: String,
        val out: FileOutputStream,
    )

    private val transfers = ConcurrentHashMap<String, PendingTransfer>()
    private val lanExecutor = Executors.newCachedThreadPool()

    fun release() {
        wifiSignalingServer.stop()
        lanExecutor.shutdownNow()
    }

    @JavascriptInterface
    fun isAndroidApp(): Boolean = true

    @JavascriptInterface
    fun isNativeCameraSupported(): Boolean = true

    @JavascriptInterface
    fun getEngineInfo(): String = "CameraX 1.3.4 + Camera2 Pro + OpenGL ES 2.0"

    @JavascriptInterface
    fun startNativeCamera(fluid: Boolean) {
        activity.runOnUiThread {
            ensureCameraPermission { granted ->
                if (!granted) {
                    emitCameraEvent(false, "Permiso de cámara denegado en Android.")
                    return@ensureCameraPermission
                }
                cameraController.startCamera(fluid) { active, error ->
                    emitCameraEvent(active, error)
                }
            }
        }
    }

    @JavascriptInterface
    fun stopNativeCamera() {
        cameraController.stopCamera()
    }

    @JavascriptInterface
    fun updateBeautyConfig(configJson: String) {
        cameraController.updateBeauty(BeautyParams.fromJson(configJson))
    }

    @JavascriptInterface
    fun getNativeCameraCapabilities(): String {
        return cameraController.getHardwareCapabilitiesJson()
    }

    @JavascriptInterface
    fun setNativeCameraExposure(ev: Float): Boolean {
        return cameraController.setExposureEv(ev)
    }

    @JavascriptInterface
    fun setNativeCameraFocus(manual: Boolean, distance01: Float): Boolean {
        return cameraController.setFocus(manual, distance01)
    }

    @JavascriptInterface
    fun setNativeCameraZoom(ratio: Float): Boolean {
        return cameraController.setZoomRatio(ratio)
    }

    @JavascriptInterface
    fun switchNativeCameraLens(front: Boolean) {
        activity.runOnUiThread {
            ensureCameraPermission { granted ->
                if (!granted) {
                    emitCameraEvent(false, "Permiso de cámara denegado en Android.")
                    return@ensureCameraPermission
                }
                cameraController.switchLens(front) { active, error ->
                    emitCameraEvent(active, error)
                }
            }
        }
    }

    @JavascriptInterface
    fun setCameraOverlayRect(
        x: Float,
        y: Float,
        w: Float,
        h: Float,
        radius: Float,
        visible: Boolean,
        drawBorder: Boolean,
    ) {
        cameraController.setRect(x, y, w, h, radius, visible, drawBorder)
    }

    @JavascriptInterface
    fun setKeepScreenOn(enabled: Boolean) {
        activity.runOnUiThread {
            if (enabled) {
                activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } else {
                activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }
    }

    @JavascriptInterface
    fun beginFileSave(fileName: String, mimeType: String): String {
        return try {
            val safeName = fileName.replace(Regex("[\\\\/:*?\"<>|]"), "_").ifBlank { "LuminaSlide_export" }
            val dir = File(activity.cacheDir, "exports").apply { mkdirs() }
            val tempFile = File(dir, "${System.currentTimeMillis()}_$safeName")
            val id = UUID.randomUUID().toString()
            transfers[id] = PendingTransfer(
                file = tempFile,
                fileName = safeName,
                mimeType = mimeType.ifBlank { "application/octet-stream" },
                out = FileOutputStream(tempFile)
            )
            id
        } catch (_: Throwable) {
            ""
        }
    }

    @JavascriptInterface
    fun appendFileChunk(transferId: String, base64Chunk: String): Boolean {
        val transfer = transfers[transferId] ?: return false
        return try {
            val bytes = Base64.decode(base64Chunk, Base64.DEFAULT)
            transfer.out.write(bytes)
            true
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun finishFileSave(transferId: String, shareSheet: Boolean): String {
        val transfer = transfers.remove(transferId) ?: return ""
        return try {
            transfer.out.flush()
            transfer.out.close()

            val savedUri = saveToDownloads(transfer.file, transfer.fileName, transfer.mimeType)
            activity.runOnUiThread {
                Toast.makeText(
                    activity,
                    "Guardado en Descargas/LuminaSlide/${transfer.fileName}",
                    Toast.LENGTH_LONG
                ).show()
                if (shareSheet) {
                    val shareUri = FileProvider.getUriForFile(
                        activity,
                        "${activity.packageName}.fileprovider",
                        transfer.file
                    )
                    val intent = Intent(Intent.ACTION_SEND).apply {
                        type = transfer.mimeType
                        putExtra(Intent.EXTRA_STREAM, shareUri)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    activity.startActivity(Intent.createChooser(intent, "Compartir archivo"))
                }
            }
            savedUri?.toString() ?: transfer.file.absolutePath
        } catch (t: Throwable) {
            try {
                transfer.out.close()
            } catch (_: Throwable) {
            }
            activity.runOnUiThread {
                Toast.makeText(
                    activity,
                    "Error al guardar: ${t.localizedMessage ?: "desconocido"}",
                    Toast.LENGTH_LONG
                ).show()
            }
            ""
        }
    }

    private fun saveToDownloads(source: File, fileName: String, mimeType: String): Uri? {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, fileName)
                put(MediaStore.Downloads.MIME_TYPE, mimeType)
                put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/LuminaSlide")
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val resolver = activity.contentResolver
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return null
            resolver.openOutputStream(uri)?.use { dst ->
                source.inputStream().use { src -> src.copyTo(dst) }
            }
            values.clear()
            values.put(MediaStore.Downloads.IS_PENDING, 0)
            resolver.update(uri, values, null, null)
            return uri
        } else {
            @Suppress("DEPRECATION")
            val downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            val destDir = File(downloads, "LuminaSlide").apply { mkdirs() }
            val dest = File(destDir, fileName)
            source.copyTo(dest, overwrite = true)
            return Uri.fromFile(dest)
        }
    }

    @JavascriptInterface
    fun startWifiSignalingHost(): String {
        return wifiSignalingServer.start().toJson()
    }

    @JavascriptInterface
    fun stopWifiSignalingHost() {
        wifiSignalingServer.stop()
    }

    @JavascriptInterface
    fun setWifiSignalingOffer(sdp: String) {
        wifiSignalingServer.setOffer(sdp)
    }

    @JavascriptInterface
    fun pollWifiSignalingAnswer(): String {
        return wifiSignalingServer.pollAnswer()
    }

    @JavascriptInterface
    fun lanSignalRequestAsync(
        reqId: String,
        method: String,
        ip: String,
        port: Int,
        path: String,
        body: String,
    ) {
        lanExecutor.execute {
            var ok = false
            var status = 0
            var respBody = ""
            try {
                val (code, text) = LocalLanHttpClient.request(
                    method = method,
                    ip = ip,
                    port = port,
                    path = path,
                    body = body.ifEmpty { null }
                )
                status = code
                respBody = text
                ok = code in 200..299
            } catch (t: Throwable) {
                respBody = t.localizedMessage ?: "Error de red local Wi-Fi"
            }
            val qId = JSONObject.quote(reqId)
            val qBody = JSONObject.quote(respBody)
            val js = "window.__luminaLanHttpCallback && window.__luminaLanHttpCallback($qId, $ok, $status, $qBody);"
            activity.runOnUiThread {
                webView.evaluateJavascript(js, null)
            }
        }
    }

    @JavascriptInterface
    fun generateQrSvg(text: String): String {
        return NativeQrHelper.generateQrSvg(text)
    }

    @JavascriptInterface
    fun decodeQrFromJpegBase64(b64: String): String {
        return NativeQrHelper.decodeQrFromJpegBase64(b64)
    }

    private fun emitCameraEvent(active: Boolean, error: String?) {
        val obj = JSONObject().apply {
            put("active", active)
            if (!error.isNullOrBlank()) put("error", error)
        }
        val js = "window.__luminaNativeCameraEvent && window.__luminaNativeCameraEvent($obj);"
        activity.runOnUiThread {
            webView.evaluateJavascript(js, null)
        }
    }
}
