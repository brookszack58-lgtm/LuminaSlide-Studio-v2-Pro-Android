package com.luminaslide.studio.pro

import android.graphics.Color
import android.graphics.Outline
import android.graphics.drawable.GradientDrawable
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CaptureRequest
import android.os.Build
import android.util.Size
import android.view.Gravity
import android.view.Surface
import android.view.TextureView
import android.view.View
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.camera2.interop.Camera2CameraControl
import androidx.camera.camera2.interop.Camera2CameraInfo
import androidx.camera.camera2.interop.Camera2Interop
import androidx.camera.camera2.interop.CaptureRequestOptions
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.FocusMeteringAction
import androidx.camera.core.Preview
import androidx.camera.core.SurfaceOrientedMeteringPointFactory
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.content.ContextCompat
import org.json.JSONObject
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
    private var boundCamera: Camera? = null
    private var boundPreview: Preview? = null
    private var cornerRadiusPx: Float = 0f
    private var isStarted: Boolean = false
    private var lastBorderVisible: Boolean = true
    private var useFrontCamera: Boolean = true
    private var lastFluid: Boolean = false
    private var lastParams: BeautyParams = BeautyParams()

    @Volatile private var exposureSupported: Boolean = false
    @Volatile private var exposureMinEv: Float = -2f
    @Volatile private var exposureMaxEv: Float = 2f
    @Volatile private var exposureStepEv: Float = 0.25f
    @Volatile private var currentExposureEv: Float = 0f

    @Volatile private var zoomSupported: Boolean = false
    @Volatile private var zoomMin: Float = 1f
    @Volatile private var zoomMax: Float = 1f
    @Volatile private var currentZoomRatio: Float = 1f

    @Volatile private var manualFocusSupported: Boolean = false
    @Volatile private var minFocusDistance: Float = 0f
    @Volatile private var manualFocusActive: Boolean = false
    @Volatile private var currentFocusDistance01: Float = 0.5f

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

    private fun effectiveParams(params: BeautyParams): BeautyParams {
        return if (useFrontCamera) params else params.copy(mirror = false)
    }

    @Suppress("DEPRECATION")
    private fun getCurrentDisplayRotation(): Int {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            activity.display?.rotation ?: Surface.ROTATION_0
        } else {
            activity.windowManager.defaultDisplay?.rotation ?: Surface.ROTATION_0
        }
    }

    fun updateTargetRotation() {
        activity.runOnUiThread {
            try {
                boundPreview?.targetRotation = getCurrentDisplayRotation()
            } catch (_: Throwable) {
            }
        }
    }

    private fun refreshCameraCapabilities(camera: Camera) {
        try {
            val expState = camera.cameraInfo.exposureState
            val range = expState.exposureCompensationRange
            val step = expState.exposureCompensationStep.toFloat()
            exposureSupported = expState.isExposureCompensationSupported && step > 0f
            exposureStepEv = if (step > 0f) step else 0.25f
            exposureMinEv = range.lower * exposureStepEv
            exposureMaxEv = range.upper * exposureStepEv
            currentExposureEv = expState.exposureCompensationIndex * exposureStepEv
        } catch (_: Throwable) {
            exposureSupported = false
        }

        try {
            val zs = camera.cameraInfo.zoomState.value
            zoomMin = zs?.minZoomRatio ?: 1f
            zoomMax = zs?.maxZoomRatio ?: 1f
            currentZoomRatio = zs?.zoomRatio ?: 1f
            zoomSupported = zoomMax > zoomMin + 0.05f
        } catch (_: Throwable) {
            zoomSupported = false
        }

        try {
            val minDist = Camera2CameraInfo.from(camera.cameraInfo)
                .getCameraCharacteristic(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE)
            minFocusDistance = (minDist ?: 0f).coerceAtLeast(0f)
            manualFocusSupported = minFocusDistance > 0f
            manualFocusActive = false
            currentFocusDistance01 = 0.5f
        } catch (_: Throwable) {
            minFocusDistance = 0f
            manualFocusSupported = false
            manualFocusActive = false
        }
    }

    fun startCamera(fluid: Boolean, onResult: (active: Boolean, error: String?) -> Unit) {
        activity.runOnUiThread {
            lastFluid = fluid
            if (isStarted && cameraProvider != null && boundCamera != null) {
                onResult(true, null)
                return@runOnUiThread
            }
            bindCameraInternal(fluid = fluid, front = useFrontCamera, onResult = onResult)
        }
    }

    fun switchLens(front: Boolean, onResult: (active: Boolean, error: String?) -> Unit) {
        activity.runOnUiThread {
            useFrontCamera = front
            renderer.updateBeauty(effectiveParams(lastParams))
            bindCameraInternal(fluid = lastFluid, front = front, onResult = onResult)
        }
    }

    private fun bindCameraInternal(
        fluid: Boolean,
        front: Boolean,
        onResult: (active: Boolean, error: String?) -> Unit,
    ) {
        renderer.startThread()
        val providerFuture = ProcessCameraProvider.getInstance(activity)
        providerFuture.addListener({
            try {
                val provider = providerFuture.get()
                cameraProvider = provider

                val targetSize = if (fluid) Size(960, 540) else Size(1280, 720)
                val selector = ResolutionSelector.Builder()
                    .setResolutionStrategy(
                        ResolutionStrategy(
                            targetSize,
                            ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER
                        )
                    )
                    .build()

                val previewBuilder = Preview.Builder()
                    .setResolutionSelector(selector)
                    .setTargetRotation(getCurrentDisplayRotation())

                try {
                    val ext = Camera2Interop.Extender(previewBuilder)
                    ext.setCaptureRequestOption(
                        CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE,
                        CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE_ON
                    )
                    ext.setCaptureRequestOption(
                        CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE,
                        android.util.Range(24, 30)
                    )
                } catch (_: Throwable) {
                    // ignore if stabilization or FPS range is unsupported on this lens
                }

                val preview = previewBuilder.build()
                preview.setSurfaceProvider(renderer)

                val preferred = if (front) {
                    CameraSelector.DEFAULT_FRONT_CAMERA
                } else {
                    CameraSelector.DEFAULT_BACK_CAMERA
                }
                val fallback = if (front) {
                    CameraSelector.DEFAULT_BACK_CAMERA
                } else {
                    CameraSelector.DEFAULT_FRONT_CAMERA
                }
                val cameraSelector = when {
                    provider.hasCamera(preferred) -> {
                        useFrontCamera = front
                        preferred
                    }
                    provider.hasCamera(fallback) -> {
                        useFrontCamera = !front
                        fallback
                    }
                    else -> {
                        onResult(false, "No se encontró ninguna cámara en este dispositivo.")
                        return@addListener
                    }
                }

                provider.unbindAll()
                val camera = provider.bindToLifecycle(activity, cameraSelector, preview)
                boundCamera = camera
                boundPreview = preview
                renderer.setCameraMetadata(
                    sensorRotationDeg = camera.cameraInfo.sensorRotationDegrees,
                    frontFacing = useFrontCamera
                )
                refreshCameraCapabilities(camera)
                renderer.updateBeauty(effectiveParams(lastParams))
                isStarted = true
                onResult(true, null)
            } catch (t: Throwable) {
                isStarted = false
                boundCamera = null
                boundPreview = null
                onResult(false, t.localizedMessage ?: "Error al iniciar CameraX GPU.")
            }
        }, ContextCompat.getMainExecutor(activity))
    }

    fun getHardwareCapabilitiesJson(): String {
        val obj = JSONObject().apply {
            put("lens", if (useFrontCamera) "front" else "back")
            put("exposureSupported", exposureSupported)
            put("exposureMinEv", exposureMinEv.toDouble())
            put("exposureMaxEv", exposureMaxEv.toDouble())
            put("exposureStepEv", exposureStepEv.toDouble())
            put("exposureEv", currentExposureEv.toDouble())
            put("zoomSupported", zoomSupported)
            put("zoomMin", zoomMin.toDouble())
            put("zoomMax", zoomMax.toDouble())
            put("zoomRatio", currentZoomRatio.toDouble())
            put("manualFocusSupported", manualFocusSupported)
            put("focusMode", if (manualFocusActive) "manual" else "continuous")
            put("focusDistance01", currentFocusDistance01.toDouble())
        }
        return obj.toString()
    }

    fun setExposureEv(ev: Float): Boolean {
        val camera = boundCamera ?: return false
        if (!exposureSupported) return false
        val expState = camera.cameraInfo.exposureState
        val step = expState.exposureCompensationStep.toFloat()
        if (step <= 0f) return false
        val range = expState.exposureCompensationRange
        val idx = (ev / step).roundToInt().coerceIn(range.lower, range.upper)
        currentExposureEv = idx * step
        activity.runOnUiThread {
            try {
                camera.cameraControl.setExposureCompensationIndex(idx)
            } catch (_: Throwable) {
            }
        }
        return true
    }

    fun setZoomRatio(ratio: Float): Boolean {
        val camera = boundCamera ?: return false
        if (!zoomSupported) return false
        val clamped = ratio.coerceIn(zoomMin, zoomMax)
        currentZoomRatio = clamped
        activity.runOnUiThread {
            try {
                camera.cameraControl.setZoomRatio(clamped)
            } catch (_: Throwable) {
            }
        }
        return true
    }

    fun setFocus(manual: Boolean, distance01: Float): Boolean {
        val camera = boundCamera ?: return false
        val clampedDist = distance01.coerceIn(0f, 1f)
        manualFocusActive = manual
        currentFocusDistance01 = clampedDist
        activity.runOnUiThread {
            try {
                val c2Control = Camera2CameraControl.from(camera.cameraControl)
                if (!manual) {
                    c2Control.clearCaptureRequestOptions()
                    camera.cameraControl.cancelFocusAndMetering()
                } else if (minFocusDistance > 0f) {
                    val opts = CaptureRequestOptions.Builder()
                        .setCaptureRequestOption(
                            CaptureRequest.CONTROL_AF_MODE,
                            CaptureRequest.CONTROL_AF_MODE_OFF
                        )
                        .setCaptureRequestOption(
                            CaptureRequest.LENS_FOCUS_DISTANCE,
                            clampedDist * minFocusDistance
                        )
                        .build()
                    c2Control.setCaptureRequestOptions(opts)
                } else {
                    val pt = SurfaceOrientedMeteringPointFactory(1f, 1f).createPoint(0.5f, 0.5f)
                    val action = FocusMeteringAction.Builder(
                        pt,
                        FocusMeteringAction.FLAG_AF or FocusMeteringAction.FLAG_AE
                    ).disableAutoCancel().build()
                    camera.cameraControl.startFocusAndMetering(action)
                }
            } catch (_: Throwable) {
            }
        }
        return true
    }

    fun stopCamera() {
        activity.runOnUiThread {
            try {
                cameraProvider?.unbindAll()
            } catch (_: Throwable) {
            }
            boundCamera = null
            boundPreview = null
            isStarted = false
            overlayContainer.visibility = View.GONE
        }
    }

    fun updateBeauty(params: BeautyParams) {
        lastParams = params
        renderer.updateBeauty(effectiveParams(params))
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
