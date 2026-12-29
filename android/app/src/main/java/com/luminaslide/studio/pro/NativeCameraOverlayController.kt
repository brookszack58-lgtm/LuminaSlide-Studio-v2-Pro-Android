package com.luminaslide.studio.pro

import android.graphics.Color
import android.graphics.Outline
import android.graphics.drawable.GradientDrawable
import android.util.Size
import android.view.Gravity
import android.view.TextureView
import android.view.View
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.CameraSelector
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.content.ContextCompat
import kotlin.math.roundToInt

class NativeCameraOverlayController(
    private val activity: AppCompatActivity,
    private val webView: View,
) {
    val overlayContainer: FrameLayout = FrameLayout(activity)
    private val textureView: TextureView = TextureView(activity)
    private val borderView: View = View(activity)
    private val renderer: GlBeautyCameraRenderer = GlBeautyCameraRenderer(textureView)

    private var cameraProvider: ProcessCameraProvider? = null
    private var cornerRadiusPx: Float = 0f
    private var isStarted: Boolean = false
    private var lastBorderVisible: Boolean = true

    init {
        overlayContainer.visibility = View.GONE
        overlayContainer.isClickable = false
        overlayContainer.isFocusable = false
        overlayContainer.clipToOutline = true
        overlayContainer.outlineProvider = object : ViewOutlineProvider() {
            override fun getOutline(view: View, outline: Outline) {
                outline.setRoundRect(0, 0, view.width, view.height, cornerRadiusPx)
            }
        }

        val texLp = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT,
            Gravity.CENTER
        )
        overlayContainer.addView(textureView, texLp)

        val borderLp = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        )
        overlayContainer.addView(borderView, borderLp)
        applyBorderStyle(showBorder = true)
    }

    private fun applyBorderStyle(showBorder: Boolean) {
        lastBorderVisible = showBorder
        val density = activity.resources.displayMetrics.density
        val strokePx = if (showBorder) (2.2f * density).roundToInt().coerceAtLeast(2) else 0
        borderView.background = if (showBorder) {
            GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = cornerRadiusPx
                setColor(Color.TRANSPARENT)
                setStroke(strokePx, Color.argb(218, 212, 168, 83))
            }
        } else {
            null
        }
    }

    fun startCamera(fluid: Boolean, onResult: (active: Boolean, error: String?) -> Unit) {
        activity.runOnUiThread {
            if (isStarted && cameraProvider != null) {
                onResult(true, null)
                return@runOnUiThread
            }
            renderer.startThread()
            val providerFuture = ProcessCameraProvider.getInstance(activity)
            providerFuture.addListener({
                try {
                    val provider = providerFuture.get()
                    cameraProvider = provider

                    val targetSize = if (fluid) Size(640, 480) else Size(1280, 720)
                    val selector = ResolutionSelector.Builder()
                        .setResolutionStrategy(
                            ResolutionStrategy(
                                targetSize,
                                ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER
                            )
                        )
                        .build()

                    val preview = Preview.Builder()
                        .setResolutionSelector(selector)
                        .build()
                    preview.setSurfaceProvider(renderer)

                    val cameraSelector = when {
                        provider.hasCamera(CameraSelector.DEFAULT_FRONT_CAMERA) ->
                            CameraSelector.DEFAULT_FRONT_CAMERA
                        provider.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA) ->
                            CameraSelector.DEFAULT_BACK_CAMERA
                        else -> {
                            onResult(false, "No se encontró ninguna cámara en este dispositivo.")
                            return@addListener
                        }
                    }

                    provider.unbindAll()
                    provider.bindToLifecycle(activity, cameraSelector, preview)
                    isStarted = true
                    onResult(true, null)
                } catch (t: Throwable) {
                    isStarted = false
                    onResult(false, t.localizedMessage ?: "Error al iniciar CameraX GPU.")
                }
            }, ContextCompat.getMainExecutor(activity))
        }
    }

    fun stopCamera() {
        activity.runOnUiThread {
            try {
                cameraProvider?.unbindAll()
            } catch (_: Throwable) {
            }
            isStarted = false
            overlayContainer.visibility = View.GONE
        }
    }

    fun updateBeauty(params: BeautyParams) {
        renderer.updateBeauty(params)
    }

    fun setRect(
        cssX: Float,
        cssY: Float,
        cssW: Float,
        cssH: Float,
        cssRadius: Float,
        visible: Boolean,
        drawBorder: Boolean,
    ) {
        activity.runOnUiThread {
            if (!visible || cssW <= 2f || cssH <= 2f) {
                overlayContainer.visibility = View.GONE
                return@runOnUiThread
            }
            val density = activity.resources.displayMetrics.density
            val webLoc = IntArray(2)
            webView.getLocationInWindow(webLoc)
            val parentLoc = IntArray(2)
            (overlayContainer.parent as? View)?.getLocationInWindow(parentLoc)

            val offsetX = (webLoc[0] - parentLoc[0]).toFloat()
            val offsetY = (webLoc[1] - parentLoc[1]).toFloat()

            val pxW = (cssW * density).roundToInt().coerceAtLeast(1)
            val pxH = (cssH * density).roundToInt().coerceAtLeast(1)
            val pxX = (offsetX + cssX * density).roundToInt()
            val pxY = (offsetY + cssY * density).roundToInt()

            val maxRad = (minOf(pxW, pxH) / 2f)
            cornerRadiusPx = (cssRadius * density).coerceIn(0f, maxRad)

            val lp = (overlayContainer.layoutParams as? FrameLayout.LayoutParams)
                ?: FrameLayout.LayoutParams(pxW, pxH)
            lp.width = pxW
            lp.height = pxH
            lp.leftMargin = pxX
            lp.topMargin = pxY
            lp.gravity = Gravity.TOP or Gravity.START
            overlayContainer.layoutParams = lp
            overlayContainer.invalidateOutline()
            applyBorderStyle(drawBorder || (lastBorderVisible && drawBorder))
            overlayContainer.visibility = View.VISIBLE
        }
    }

    fun release() {
        stopCamera()
        renderer.release()
    }
}
