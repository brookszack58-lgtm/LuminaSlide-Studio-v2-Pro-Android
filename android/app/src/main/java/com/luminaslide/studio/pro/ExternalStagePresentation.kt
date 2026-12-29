package com.luminaslide.studio.pro

import android.app.Activity
import android.app.Presentation
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.hardware.display.DisplayManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.view.Display
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * Clean fullscreen external display presentation (HDMI / USB-C / Miracast / Chromecast Mirror)
 * displaying only the slide frame with zero UI chrome.
 */
class ExternalStagePresentation(
    context: Context,
    display: Display,
) : Presentation(context, display) {

    private var imageView: ImageView? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = FrameLayout(context).apply {
            setBackgroundColor(Color.BLACK)
        }
        val iv = ImageView(context).apply {
            scaleType = ImageView.ScaleType.FIT_CENTER
            setBackgroundColor(Color.BLACK)
        }
        root.addView(
            iv,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        imageView = iv
        setContentView(root)
    }

    fun updateFrame(bitmap: Bitmap?, blackout: Boolean) {
        val iv = imageView ?: return
        if (blackout || bitmap == null) {
            iv.setImageDrawable(null)
        } else {
            iv.setImageBitmap(bitmap)
        }
    }
}

class ExternalStageController(private val activity: Activity) {
    private val displayManager =
        activity.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
    private val mainHandler = Handler(Looper.getMainLooper())
    private val decodeExecutor = Executors.newSingleThreadExecutor()

    private var presentation: ExternalStagePresentation? = null
    @Volatile private var activeDisplayId: Int = Display.INVALID_DISPLAY
    @Volatile private var active = false

    private val displayListener = object : DisplayManager.DisplayListener {
        override fun onDisplayAdded(displayId: Int) = Unit
        override fun onDisplayChanged(displayId: Int) = Unit
        override fun onDisplayRemoved(displayId: Int) {
            if (displayId == activeDisplayId) {
                mainHandler.post { stop() }
            }
        }
    }

    init {
        displayManager.registerDisplayListener(displayListener, mainHandler)
    }

    private fun getPresentationDisplays(): Array<Display> {
        return try {
            displayManager.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION) ?: emptyArray()
        } catch (_: Throwable) {
            emptyArray()
        }
    }

    fun getStatusJson(): String {
        val displays = getPresentationDisplays()
        val first = displays.firstOrNull()
        return JSONObject().apply {
            put("available", displays.isNotEmpty())
            put("active", active && presentation != null)
            put("displayCount", displays.size)
            put("displayName", first?.name ?: "")
        }.toString()
    }

    fun start(): String {
        val displays = getPresentationDisplays()
        if (displays.isEmpty()) {
            return JSONObject().apply {
                put("ok", false)
                put("error", "No se detectó pantalla HDMI o inalámbrica conectada. También puedes usar el enlace Proyector Wi-Fi (/stage).")
            }.toString()
        }
        val target = displays[0]
        var started = false
        var errMsg = ""
        val latch = java.util.concurrent.CountDownLatch(1)
        mainHandler.post {
            try {
                stopInternal()
                val pres = ExternalStagePresentation(activity, target)
                pres.show()
                presentation = pres
                activeDisplayId = target.displayId
                active = true
                started = true
            } catch (t: Throwable) {
                errMsg = t.localizedMessage ?: "No se pudo abrir la salida externa."
                active = false
            } finally {
                latch.countDown()
            }
        }
        try {
            latch.await(3, java.util.concurrent.TimeUnit.SECONDS)
        } catch (_: InterruptedException) {
            // ignore
        }
        return JSONObject().apply {
            put("ok", started)
            put("displayName", target.name ?: "")
            if (errMsg.isNotEmpty()) put("error", errMsg)
        }.toString()
    }

    fun stop() {
        mainHandler.post { stopInternal() }
    }

    private fun stopInternal() {
        active = false
        activeDisplayId = Display.INVALID_DISPLAY
        try {
            presentation?.dismiss()
        } catch (_: Throwable) {
            // ignore
        }
        presentation = null
    }

    fun pushFrame(base64Jpeg: String, blackout: Boolean) {
        if (!active || presentation == null) return
        if (blackout || base64Jpeg.isBlank()) {
            mainHandler.post {
                presentation?.updateFrame(null, true)
            }
            return
        }
        decodeExecutor.execute {
            try {
                val stripped = base64Jpeg.substringAfter("base64,", base64Jpeg)
                val bytes = Base64.decode(stripped, Base64.DEFAULT)
                val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return@execute
                mainHandler.post {
                    presentation?.updateFrame(bmp, false)
                }
            } catch (_: Throwable) {
                // skip malformed frame
            }
        }
    }

    fun isActive(): Boolean = active && presentation != null

    fun release() {
        try {
            displayManager.unregisterDisplayListener(displayListener)
        } catch (_: Throwable) {
            // ignore
        }
        stopInternal()
        decodeExecutor.shutdownNow()
    }
}
