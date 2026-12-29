package com.luminaslide.studio.pro

import android.content.ContentValues
import android.content.Intent
import android.media.MediaScannerConnection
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
    private val externalStageController: ExternalStageController,
    private val wifiSignalingServer: LocalWifiSignalingServer,
    private val setHandsFreeKeys: (Boolean) -> Unit,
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
    private val rtmpLiveStreamer = RtmpLiveStreamer { eventJson ->
        emitRtmpEvent(eventJson)
    }

    fun release() {
        setHandsFreeKeys(false)
        rtmpLiveStreamer.release()
        externalStageController.release()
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
        val transfer = transfers[transferId] ?: return ""
        val isVideo = cleanMimeType(transfer.mimeType).startsWith("video/")
        return finishFileSaveWithMode(transferId, if (isVideo) "gallery" else "downloads", shareSheet)
    }

    @JavascriptInterface
    fun finishFileSaveWithMode(transferId: String, destination: String, shareSheet: Boolean): String {
        val transfer = transfers.remove(transferId) ?: return ""
        return try {
            transfer.out.flush()
            transfer.out.close()
            commitSavedFile(transfer.file, transfer.fileName, transfer.mimeType, destination, shareSheet)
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

    @JavascriptInterface
    fun trimAndFinishTransferAsync(
        reqId: String,
        transferId: String,
        startMs: Long,
        endMs: Long,
        destination: String,
        shareSheet: Boolean,
    ) {
        val transfer = transfers.remove(transferId)
        if (transfer == null) {
            emitTrimEvent(reqId, false, "No se encontró el archivo temporal de video.", 0L)
            return
        }
        lanExecutor.execute {
            try {
                transfer.out.flush()
                transfer.out.close()

                val trimmedName = withTrimSuffix(transfer.fileName)
                val trimmedFile = File(transfer.file.parentFile, "trim_${System.currentTimeMillis()}_$trimmedName")
                val okTrim = NativeVideoTrimmer.trim(
                    inputFile = transfer.file,
                    outputFile = trimmedFile,
                    startMs = startMs,
                    endMs = endMs,
                    mimeType = transfer.mimeType
                )

                val finalFile = if (okTrim && trimmedFile.exists() && trimmedFile.length() > 0L) {
                    trimmedFile
                } else {
                    transfer.file
                }
                val finalName = if (finalFile == trimmedFile) trimmedName else transfer.fileName

                commitSavedFile(finalFile, finalName, transfer.mimeType, destination, shareSheet)
                val msg = if (finalFile == trimmedFile) {
                    if (destination == "share-only") {
                        "Clip recortado listo para compartir"
                    } else {
                        "Clip recortado guardado en Galería · Movies/LuminaSlide/$finalName"
                    }
                } else {
                    if (destination == "share-only") {
                        "No se pudo recortar sin recodificar; compartiendo video original"
                    } else {
                        "No se pudo recortar sin recodificar; video original guardado"
                    }
                }
                emitTrimEvent(reqId, true, msg, finalFile.length())
            } catch (t: Throwable) {
                try {
                    transfer.out.close()
                } catch (_: Throwable) {
                }
                emitTrimEvent(reqId, false, t.localizedMessage ?: "Error al recortar el video.", 0L)
            }
        }
    }

    @JavascriptInterface
    fun jumpCutAndFinishTransferAsync(
        reqId: String,
        transferId: String,
        segmentsJson: String,
        destination: String,
        shareSheet: Boolean,
    ) {
        val transfer = transfers.remove(transferId)
        if (transfer == null) {
            emitTrimEvent(reqId, false, "No se encontró el archivo temporal de video.", 0L)
            return
        }
        lanExecutor.execute {
            try {
                transfer.out.flush()
                transfer.out.close()

                val arr = org.json.JSONArray(segmentsJson)
                val segments = ArrayList<NativeJumpCutProcessor.SegmentRangeMs>(arr.length())
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val startMs = obj.optLong("startMs", -1L)
                    val endMs = obj.optLong("endMs", -1L)
                    if (startMs >= 0L && endMs > startMs + 150L) {
                        segments.add(NativeJumpCutProcessor.SegmentRangeMs(startMs, endMs))
                    }
                }

                val cutName = withSuffix(transfer.fileName, "_JumpCut")
                val cutFile = File(transfer.file.parentFile, "jc_${System.currentTimeMillis()}_$cutName")
                val okCut = NativeJumpCutProcessor.splice(
                    inputFile = transfer.file,
                    outputFile = cutFile,
                    segmentsMs = segments,
                    mimeType = transfer.mimeType
                )

                val finalFile = if (okCut && cutFile.exists() && cutFile.length() > 0L) {
                    cutFile
                } else {
                    transfer.file
                }
                val finalName = if (finalFile == cutFile) cutName else transfer.fileName

                commitSavedFile(finalFile, finalName, transfer.mimeType, destination, shareSheet)
                val msg = if (finalFile == cutFile) {
                    if (destination == "share-only") {
                        "Video sin silencios listo para compartir (${segments.size} tramos)"
                    } else {
                        "Jump-Cut guardado en Galería · Movies/LuminaSlide/$finalName"
                    }
                } else {
                    if (destination == "share-only") {
                        "No se pudo unir sin recodificar; compartiendo video original"
                    } else {
                        "No se pudo unir sin recodificar; video original guardado"
                    }
                }
                emitTrimEvent(reqId, true, msg, finalFile.length())
            } catch (t: Throwable) {
                try {
                    transfer.out.close()
                } catch (_: Throwable) {
                }
                emitTrimEvent(reqId, false, t.localizedMessage ?: "Error al aplicar Jump-Cut.", 0L)
            }
        }
    }

    private fun withTrimSuffix(fileName: String): String = withSuffix(fileName, "_Recorte")

    private fun withSuffix(fileName: String, suffix: String): String {
        val dot = fileName.lastIndexOf('.')
        return if (dot > 0) {
            "${fileName.substring(0, dot)}$suffix${fileName.substring(dot)}"
        } else {
            "$fileName$suffix"
        }
    }

    private fun cleanMimeType(raw: String, fallback: String = "application/octet-stream"): String {
        return raw.substringBefore(';').trim().ifBlank { fallback }
    }

    private fun commitSavedFile(
        source: File,
        fileName: String,
        rawMimeType: String,
        destination: String,
        shareSheet: Boolean,
    ): String {
        val cleanMime = cleanMimeType(rawMimeType)
        if (destination == "share-only") {
            val title = when {
                cleanMime.startsWith("image/") -> "Compartir imagen"
                cleanMime.startsWith("video/") -> "Compartir video"
                else -> "Compartir archivo"
            }
            activity.runOnUiThread {
                openShareChooser(source, cleanMime, title)
            }
            return source.absolutePath
        }

        val isVideoGallery = destination == "gallery" && cleanMime.startsWith("video/")
        val isImageGallery = destination == "gallery" && cleanMime.startsWith("image/")
        val galleryUri = when {
            isVideoGallery -> saveToGalleryVideo(source, fileName, cleanMime)
            isImageGallery -> saveToGalleryImage(source, fileName, cleanMime)
            else -> null
        }
        val savedUri = galleryUri ?: saveToDownloads(source, fileName, cleanMime)

        val toastMsg = when {
            galleryUri != null && isImageGallery -> "Guardado en Galería · Pictures/LuminaSlide/$fileName"
            galleryUri != null -> "Guardado en Galería · Movies/LuminaSlide/$fileName"
            else -> "Guardado en Descargas/LuminaSlide/$fileName"
        }

        activity.runOnUiThread {
            Toast.makeText(activity, toastMsg, Toast.LENGTH_LONG).show()
            if (shareSheet) {
                openShareChooser(
                    source,
                    cleanMime,
                    when {
                        cleanMime.startsWith("image/") -> "Compartir imagen"
                        cleanMime.startsWith("video/") -> "Compartir video"
                        else -> "Compartir archivo"
                    }
                )
            }
        }
        return savedUri?.toString() ?: source.absolutePath
    }

    private fun openShareChooser(file: File, cleanMime: String, chooserTitle: String) {
        val shareUri = FileProvider.getUriForFile(
            activity,
            "${activity.packageName}.fileprovider",
            file
        )
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = cleanMime
            putExtra(Intent.EXTRA_STREAM, shareUri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        activity.startActivity(Intent.createChooser(intent, chooserTitle))
    }

    private fun saveToGalleryImage(source: File, fileName: String, rawMimeType: String): Uri? {
        val cleanMime = cleanMimeType(rawMimeType, "image/png")
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Images.Media.DISPLAY_NAME, fileName)
                    put(MediaStore.Images.Media.MIME_TYPE, cleanMime)
                    put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/LuminaSlide")
                    put(MediaStore.Images.Media.IS_PENDING, 1)
                }
                val resolver = activity.contentResolver
                val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: return null
                resolver.openOutputStream(uri)?.use { dst ->
                    source.inputStream().use { src -> src.copyTo(dst) }
                }
                values.clear()
                values.put(MediaStore.Images.Media.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
                uri
            } else {
                @Suppress("DEPRECATION")
                val pics = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES)
                val destDir = File(pics, "LuminaSlide").apply { mkdirs() }
                val dest = File(destDir, fileName)
                source.copyTo(dest, overwrite = true)
                MediaScannerConnection.scanFile(activity, arrayOf(dest.absolutePath), arrayOf(cleanMime), null)
                Uri.fromFile(dest)
            }
        } catch (_: Throwable) {
            null
        }
    }

    private fun saveToGalleryVideo(source: File, fileName: String, rawMimeType: String): Uri? {
        val cleanMime = cleanMimeType(rawMimeType, "video/mp4")
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Video.Media.DISPLAY_NAME, fileName)
                    put(MediaStore.Video.Media.MIME_TYPE, cleanMime)
                    put(MediaStore.Video.Media.RELATIVE_PATH, "${Environment.DIRECTORY_MOVIES}/LuminaSlide")
                    put(MediaStore.Video.Media.IS_PENDING, 1)
                }
                val resolver = activity.contentResolver
                val uri = resolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values) ?: return null
                resolver.openOutputStream(uri)?.use { dst ->
                    source.inputStream().use { src -> src.copyTo(dst) }
                }
                values.clear()
                values.put(MediaStore.Video.Media.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
                uri
            } else {
                @Suppress("DEPRECATION")
                val movies = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES)
                val destDir = File(movies, "LuminaSlide").apply { mkdirs() }
                val dest = File(destDir, fileName)
                source.copyTo(dest, overwrite = true)
                MediaScannerConnection.scanFile(activity, arrayOf(dest.absolutePath), arrayOf(cleanMime), null)
                Uri.fromFile(dest)
            }
        } catch (_: Throwable) {
            null
        }
    }

    private fun saveToDownloads(source: File, fileName: String, rawMimeType: String): Uri? {
        val cleanMime = cleanMimeType(rawMimeType)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, fileName)
                put(MediaStore.Downloads.MIME_TYPE, cleanMime)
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

    private fun emitTrimEvent(reqId: String, ok: Boolean, message: String, bytes: Long) {
        val qId = JSONObject.quote(reqId)
        val qMsg = JSONObject.quote(message)
        val js = "window.__luminaTrimCallback && window.__luminaTrimCallback($qId, $ok, $qMsg, $bytes);"
        activity.runOnUiThread {
            webView.evaluateJavascript(js, null)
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

    // ---------- External HDMI Stage, Interactive Audience Hub, Hands-Free & Battery Saver ----------

    @JavascriptInterface
    fun getExternalDisplayStatus(): String {
        return externalStageController.getStatusJson()
    }

    @JavascriptInterface
    fun startExternalDisplay(): String {
        return externalStageController.start()
    }

    @JavascriptInterface
    fun stopExternalDisplay() {
        externalStageController.stop()
    }

    @JavascriptInterface
    fun startAudienceStageHub(): String {
        return wifiSignalingServer.ensureStarted().toJson()
    }

    @JavascriptInterface
    fun stopAudienceStageHub() {
        wifiSignalingServer.clearAudienceHub()
    }

    @JavascriptInterface
    fun updateStageFrame(
        base64Jpeg: String,
        blackout: Boolean,
        slideTitle: String,
        slideNumber: Int,
        totalSlides: Int,
    ) {
        if (externalStageController.isActive()) {
            externalStageController.pushFrame(base64Jpeg, blackout)
        }
        val bytes = if (blackout || base64Jpeg.isBlank()) {
            null
        } else {
            try {
                val stripped = base64Jpeg.substringAfter("base64,", base64Jpeg)
                Base64.decode(stripped, Base64.DEFAULT)
            } catch (_: Throwable) {
                null
            }
        }
        wifiSignalingServer.updateStageFrame(bytes, blackout, slideTitle, slideNumber, totalSlides)
    }

    @JavascriptInterface
    fun setAudienceHandoutHtml(html: String) {
        wifiSignalingServer.setHandoutHtml(html)
    }

    @JavascriptInterface
    fun setAudiencePoll(pollJson: String) {
        wifiSignalingServer.setPoll(pollJson)
    }

    @JavascriptInterface
    fun getAudienceHubSnapshot(): String {
        return wifiSignalingServer.getAudienceSnapshotJson()
    }

    @JavascriptInterface
    fun updateAudienceQuestion(id: String, action: String) {
        wifiSignalingServer.updateQuestion(id, action)
    }

    @JavascriptInterface
    fun setHandsFreeKeysEnabled(enabled: Boolean) {
        setHandsFreeKeys(enabled)
    }

    @JavascriptInterface
    fun setBatterySaverMode(enabled: Boolean) {
        activity.runOnUiThread {
            val lp = activity.window.attributes
            lp.screenBrightness = if (enabled) {
                0.32f
            } else {
                WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
            }
            activity.window.attributes = lp
        }
    }

    // ---------- Direct RTMP / RTMPS Live Streaming ----------

    @JavascriptInterface
    fun startRtmpStream(
        url: String,
        streamKey: String,
        width: Int,
        height: Int,
        fps: Int,
        bitrateKbps: Int,
        audioBitrateKbps: Int,
        platform: String,
    ): String {
        return rtmpLiveStreamer.start(
            url = url,
            key = streamKey,
            width = width,
            height = height,
            fps = fps,
            bitrateKbps = bitrateKbps,
            audioBitrateKbps = audioBitrateKbps,
            platform = platform,
        ).toString()
    }

    @JavascriptInterface
    fun stopRtmpStream() {
        rtmpLiveStreamer.stop()
    }

    @JavascriptInterface
    fun pushRtmpVideoFrame(base64Jpeg: String) {
        rtmpLiveStreamer.pushVideoFrameBase64(base64Jpeg)
    }

    @JavascriptInterface
    fun pushRtmpAudioPcm(base64Pcm16: String) {
        rtmpLiveStreamer.pushAudioPcmBase64(base64Pcm16)
    }

    @JavascriptInterface
    fun getRtmpStreamStatus(): String {
        return rtmpLiveStreamer.getStatusJson()
    }

    private fun emitRtmpEvent(eventObj: JSONObject) {
        val js = "window.__luminaRtmpEvent && window.__luminaRtmpEvent($eventObj);"
        activity.runOnUiThread {
            webView.evaluateJavascript(js, null)
        }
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
