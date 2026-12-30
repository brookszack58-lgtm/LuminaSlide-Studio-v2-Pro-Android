package com.luminaslide.studio.pro

import android.graphics.SurfaceTexture
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLExt
import android.opengl.EGLSurface
import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.opengl.Matrix
import android.os.Handler
import android.os.HandlerThread
import android.view.Surface
import android.view.TextureView
import androidx.camera.core.Preview
import androidx.camera.core.SurfaceRequest
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

class GlBeautyCameraRenderer(
    private val textureView: TextureView,
    private val onSurfaceReady: (() -> Unit)? = null,
) : TextureView.SurfaceTextureListener, Preview.SurfaceProvider {

    private var glThread: HandlerThread? = null
    private var glHandler: Handler? = null

    private var eglDisplay: EGLDisplay = EGL14.EGL_NO_DISPLAY
    private var eglContext: EGLContext = EGL14.EGL_NO_CONTEXT
    private var eglSurface: EGLSurface = EGL14.EGL_NO_SURFACE
    @Volatile private var eglIsCurrent = false
    private val drawScheduled = AtomicBoolean(false)

    private var program = 0
    private var oesTextureId = 0
    private var cameraSurfaceTexture: SurfaceTexture? = null
    private var cameraSurface: Surface? = null
    private val glExecutor = Executors.newSingleThreadExecutor()

    private var viewW = 1
    private var viewH = 1
    private var cameraW = 1280
    private var cameraH = 720
    private var frameAvailable = false

    @Volatile private var sensorRotationDegrees: Int = 270
    @Volatile private var isFrontFacing: Boolean = true
    @Volatile private var rotationDegrees: Int = 0
    @Volatile private var hasCameraTransform: Boolean = true
    @Volatile private var hasTransformationInfo: Boolean = false

    private val texMatrix = FloatArray(16)
    private val invCamTransform = FloatArray(16)
    private val desiredTransform = FloatArray(16)
    private val additionalTransform = FloatArray(16)
    private val finalTexMatrix = FloatArray(16)
    private val paramsRef = AtomicReference(BeautyParams())
    private val locs = HashMap<String, Int>()

    private val quadBuffer: FloatBuffer = ByteBuffer
        .allocateDirect(4 * 4 * 4)
        .order(ByteOrder.nativeOrder())
        .asFloatBuffer()
        .apply {
            // x, y, u, v (triangle strip)
            put(
                floatArrayOf(
                    -1f, -1f, 0f, 0f,
                     1f, -1f, 1f, 0f,
                    -1f,  1f, 0f, 1f,
                     1f,  1f, 1f, 1f,
                )
            )
            position(0)
        }

    init {
        textureView.surfaceTextureListener = this
    }

    fun updateBeauty(params: BeautyParams) {
        paramsRef.set(params)
        glHandler?.post { drawFrame(force = true) }
    }

    fun setCameraMetadata(sensorRotationDeg: Int, frontFacing: Boolean) {
        sensorRotationDegrees = ((sensorRotationDeg % 360) + 360) % 360
        isFrontFacing = frontFacing
        glHandler?.post { drawFrame(force = true) }
    }

    fun startThread() {
        if (glThread != null) return
        val thread = HandlerThread("CameraXBeautyGL").apply { start() }
        glThread = thread
        glHandler = Handler(thread.looper)
    }

    fun release() {
        val handler = glHandler
        if (handler != null) {
            handler.post { tearDownGl() }
        }
        glThread?.quitSafely()
        glThread = null
        glHandler = null
        glExecutor.shutdown()
    }

    override fun onSurfaceTextureAvailable(surface: SurfaceTexture, width: Int, height: Int) {
        viewW = width.coerceAtLeast(1)
        viewH = height.coerceAtLeast(1)
        startThread()
        glHandler?.post {
            initEgl(surface)
            initShaders()
            initOesTexture()
            onSurfaceReady?.invoke()
        }
    }

    override fun onSurfaceTextureSizeChanged(surface: SurfaceTexture, width: Int, height: Int) {
        viewW = width.coerceAtLeast(1)
        viewH = height.coerceAtLeast(1)
        glHandler?.post {
            if (eglDisplay != EGL14.EGL_NO_DISPLAY) {
                GLES20.glViewport(0, 0, viewW, viewH)
                drawFrame(force = true)
            }
        }
    }

    override fun onSurfaceTextureDestroyed(surface: SurfaceTexture): Boolean {
        glHandler?.post { tearDownGl() }
        return true
    }

    override fun onSurfaceTextureUpdated(surface: SurfaceTexture) = Unit

    override fun onSurfaceRequested(request: SurfaceRequest) {
        val res = request.resolution
        cameraW = res.width.coerceAtLeast(1)
        cameraH = res.height.coerceAtLeast(1)
        startThread()
        request.setTransformationInfoListener(glExecutor) { info ->
            rotationDegrees = ((info.rotationDegrees % 360) + 360) % 360
            hasCameraTransform = info.hasCameraTransform()
            hasTransformationInfo = true
            glHandler?.post { drawFrame(force = true) }
        }
        val handler = glHandler ?: run {
            request.willNotProvideSurface()
            return
        }
        handler.post {
            if (oesTextureId == 0) {
                val st = textureView.surfaceTexture
                if (st != null) {
                    if (eglDisplay == EGL14.EGL_NO_DISPLAY) {
                        initEgl(st)
                        initShaders()
                    }
                    initOesTexture()
                }
            }
            val camSt = cameraSurfaceTexture
            if (camSt == null) {
                request.willNotProvideSurface()
                return@post
            }
            camSt.setDefaultBufferSize(cameraW, cameraH)
            cameraSurface?.release()
            val surface = Surface(camSt)
            cameraSurface = surface
            request.provideSurface(surface, glExecutor) {
                glHandler?.post {
                    if (cameraSurface === surface) {
                        cameraSurface = null
                    }
                    surface.release()
                }
            }
        }
    }

    private fun initEgl(outputTexture: SurfaceTexture) {
        tearDownEglSurfaceOnly()
        if (eglDisplay == EGL14.EGL_NO_DISPLAY) {
            eglDisplay = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
            val version = IntArray(2)
            EGL14.eglInitialize(eglDisplay, version, 0, version, 1)
        }

        val configAttribs = intArrayOf(
            EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
            EGL14.EGL_RED_SIZE, 8,
            EGL14.EGL_GREEN_SIZE, 8,
            EGL14.EGL_BLUE_SIZE, 8,
            EGL14.EGL_ALPHA_SIZE, 8,
            EGL14.EGL_DEPTH_SIZE, 0,
            EGL14.EGL_STENCIL_SIZE, 0,
            EGL14.EGL_NONE,
        )
        val configs = arrayOfNulls<EGLConfig>(1)
        val numConfigs = IntArray(1)
        EGL14.eglChooseConfig(eglDisplay, configAttribs, 0, configs, 0, 1, numConfigs, 0)
        val config = configs[0] ?: return

        if (eglContext == EGL14.EGL_NO_CONTEXT) {
            val ctxAttribs = intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE)
            eglContext = EGL14.eglCreateContext(eglDisplay, config, EGL14.EGL_NO_CONTEXT, ctxAttribs, 0)
        }

        val surfaceAttribs = intArrayOf(EGL14.EGL_NONE)
        eglSurface = EGL14.eglCreateWindowSurface(eglDisplay, config, outputTexture, surfaceAttribs, 0)
        EGL14.eglMakeCurrent(eglDisplay, eglSurface, eglSurface, eglContext)
        eglIsCurrent = true
        GLES20.glDisable(GLES20.GL_DEPTH_TEST)
        GLES20.glDisable(GLES20.GL_CULL_FACE)
        GLES20.glDisable(GLES20.GL_DITHER)
        GLES20.glDisable(GLES20.GL_BLEND)
        GLES20.glViewport(0, 0, viewW, viewH)
    }

    private fun initShaders() {
        val vs = compileShader(GLES20.GL_VERTEX_SHADER, VERT_SHADER)
        val fs = compileShader(GLES20.GL_FRAGMENT_SHADER, FRAG_SHADER)
        if (vs == 0 || fs == 0) return

        val prog = GLES20.glCreateProgram()
        GLES20.glAttachShader(prog, vs)
        GLES20.glAttachShader(prog, fs)
        GLES20.glLinkProgram(prog)
        val status = IntArray(1)
        GLES20.glGetProgramiv(prog, GLES20.GL_LINK_STATUS, status, 0)
        GLES20.glDeleteShader(vs)
        GLES20.glDeleteShader(fs)
        if (status[0] == 0) {
            GLES20.glDeleteProgram(prog)
            return
        }
        program = prog
        GLES20.glUseProgram(program)

        val names = listOf(
            "aPos", "aUv", "uTexMatrix", "uCropScale",
            "uVideo", "uTexel", "uQuality", "uCompareSplit",
            "uSmoothness", "uBlemish", "uUnderEye", "uStudioGlow",
            "uMatte", "uEyeBrighten", "uTextureKeep",
            "uRosyBlush", "uLowLightDenoise",
            "uBrightness", "uWarmth", "uDefinition",
            "uColorFilter", "uFilterIntensity",
        )
        locs.clear()
        for (name in names) {
            val loc = if (name.startsWith("a")) {
                GLES20.glGetAttribLocation(program, name)
            } else {
                GLES20.glGetUniformLocation(program, name)
            }
            locs[name] = loc
        }
        GLES20.glUniform1i(locs["uVideo"] ?: -1, 0)
    }

    private fun initOesTexture() {
        if (oesTextureId != 0) return
        val ids = IntArray(1)
        GLES20.glGenTextures(1, ids, 0)
        oesTextureId = ids[0]
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, oesTextureId)
        GLES20.glTexParameteri(
            GLES11Ext.GL_TEXTURE_EXTERNAL_OES,
            GLES20.GL_TEXTURE_MIN_FILTER,
            GLES20.GL_LINEAR
        )
        GLES20.glTexParameteri(
            GLES11Ext.GL_TEXTURE_EXTERNAL_OES,
            GLES20.GL_TEXTURE_MAG_FILTER,
            GLES20.GL_LINEAR
        )
        GLES20.glTexParameteri(
            GLES11Ext.GL_TEXTURE_EXTERNAL_OES,
            GLES20.GL_TEXTURE_WRAP_S,
            GLES20.GL_CLAMP_TO_EDGE
        )
        GLES20.glTexParameteri(
            GLES11Ext.GL_TEXTURE_EXTERNAL_OES,
            GLES20.GL_TEXTURE_WRAP_T,
            GLES20.GL_CLAMP_TO_EDGE
        )

        val st = SurfaceTexture(oesTextureId)
        st.setDefaultBufferSize(cameraW, cameraH)
        st.setOnFrameAvailableListener({
            if (drawScheduled.compareAndSet(false, true)) {
                glHandler?.post {
                    drawScheduled.set(false)
                    frameAvailable = true
                    drawFrame(force = false)
                }
            }
        }, glHandler)
        cameraSurfaceTexture = st
    }

    private fun preRotateAroundCenter(m: FloatArray, degrees: Float) {
        Matrix.translateM(m, 0, 0.5f, 0.5f, 0f)
        Matrix.rotateM(m, 0, degrees, 0f, 0f, 1f)
        Matrix.translateM(m, 0, -0.5f, -0.5f, 0f)
    }

    private fun preVerticalFlipAroundCenter(m: FloatArray) {
        Matrix.translateM(m, 0, 0f, 0.5f, 0f)
        Matrix.scaleM(m, 0, 1f, -1f, 1f)
        Matrix.translateM(m, 0, 0f, -0.5f, 0f)
    }

    private fun preHorizontalFlipAroundCenter(m: FloatArray) {
        Matrix.translateM(m, 0, 1f, 0f, 0f)
        Matrix.scaleM(m, 0, -1f, 1f, 1f)
    }

    private fun drawFrame(force: Boolean) {
        if (eglDisplay == EGL14.EGL_NO_DISPLAY || eglSurface == EGL14.EGL_NO_SURFACE || program == 0) {
            return
        }
        val camSt = cameraSurfaceTexture ?: return
        if (!force && !frameAvailable) return

        try {
            if (!eglIsCurrent) {
                EGL14.eglMakeCurrent(eglDisplay, eglSurface, eglSurface, eglContext)
                eglIsCurrent = true
            }
            if (frameAvailable) {
                camSt.updateTexImage()
                camSt.getTransformMatrix(texMatrix)
                frameAvailable = false
            }
        } catch (_: Throwable) {
            eglIsCurrent = false
            return
        }

        val p = paramsRef.get()
        val targetRot = if (hasTransformationInfo) rotationDegrees else sensorRotationDegrees

        // Compute CameraX SurfaceOutputImpl-compatible upright UV transform matrix
        Matrix.setIdentityM(invCamTransform, 0)
        preVerticalFlipAroundCenter(invCamTransform)
        if (hasCameraTransform) {
            preRotateAroundCenter(invCamTransform, sensorRotationDegrees.toFloat())
            if (isFrontFacing) {
                preHorizontalFlipAroundCenter(invCamTransform)
            }
        }
        Matrix.invertM(invCamTransform, 0, invCamTransform, 0)

        Matrix.setIdentityM(desiredTransform, 0)
        preVerticalFlipAroundCenter(desiredTransform)
        preRotateAroundCenter(desiredTransform, targetRot.toFloat())
        if (p.mirror) {
            preHorizontalFlipAroundCenter(desiredTransform)
        }

        Matrix.multiplyMM(additionalTransform, 0, invCamTransform, 0, desiredTransform, 0)
        Matrix.multiplyMM(finalTexMatrix, 0, texMatrix, 0, additionalTransform, 0)

        // Compute cover-crop scale in upright view UV space using CameraX target rotation
        val rotated90or270 = (targetRot % 180) != 0
        val effCamW = if (rotated90or270) cameraH.toFloat() else cameraW.toFloat()
        val effCamH = if (rotated90or270) cameraW.toFloat() else cameraH.toFloat()
        val camRatio = (effCamW / effCamH.coerceAtLeast(1f)).coerceAtLeast(0.1f)
        val viewRatio = (viewW.toFloat() / viewH.toFloat().coerceAtLeast(1f)).coerceAtLeast(0.1f)

        var cropX = 1f
        var cropY = 1f
        if (viewRatio > camRatio) {
            cropY = camRatio / viewRatio
        } else {
            cropX = viewRatio / camRatio
        }

        GLES20.glViewport(0, 0, viewW, viewH)
        GLES20.glClearColor(0.035f, 0.043f, 0.055f, 1f)
        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT)

        GLES20.glUseProgram(program)

        val aPos = locs["aPos"] ?: -1
        val aUv = locs["aUv"] ?: -1
        quadBuffer.position(0)
        GLES20.glEnableVertexAttribArray(aPos)
        GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 16, quadBuffer)
        quadBuffer.position(2)
        GLES20.glEnableVertexAttribArray(aUv)
        GLES20.glVertexAttribPointer(aUv, 2, GLES20.GL_FLOAT, false, 16, quadBuffer)

        GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, oesTextureId)

        GLES20.glUniformMatrix4fv(locs["uTexMatrix"] ?: -1, 1, false, finalTexMatrix, 0)
        GLES20.glUniform2f(locs["uCropScale"] ?: -1, cropX, cropY)
        GLES20.glUniform2f(
            locs["uTexel"] ?: -1,
            1f / cameraW.toFloat().coerceAtLeast(240f),
            1f / cameraH.toFloat().coerceAtLeast(240f)
        )
        GLES20.glUniform1f(locs["uQuality"] ?: -1, if (p.fluidQuality) 0f else 1f)
        GLES20.glUniform1f(locs["uCompareSplit"] ?: -1, if (p.compareSplit) 1f else 0f)

        GLES20.glUniform1f(locs["uSmoothness"] ?: -1, p.smoothness)
        GLES20.glUniform1f(locs["uBlemish"] ?: -1, p.blemishReduce)
        GLES20.glUniform1f(locs["uUnderEye"] ?: -1, p.underEyeLift)
        GLES20.glUniform1f(locs["uStudioGlow"] ?: -1, p.studioGlow)
        GLES20.glUniform1f(locs["uMatte"] ?: -1, p.matteControl)
        GLES20.glUniform1f(locs["uEyeBrighten"] ?: -1, p.eyeBrighten)
        GLES20.glUniform1f(locs["uTextureKeep"] ?: -1, p.skinTextureKeep)
        GLES20.glUniform1f(locs["uRosyBlush"] ?: -1, p.rosyBlush)
        GLES20.glUniform1f(locs["uLowLightDenoise"] ?: -1, p.lowLightDenoise)
        GLES20.glUniform1f(locs["uBrightness"] ?: -1, p.brightness)
        GLES20.glUniform1f(locs["uWarmth"] ?: -1, p.warmth)
        GLES20.glUniform1f(locs["uDefinition"] ?: -1, p.definition)
        GLES20.glUniform1f(locs["uColorFilter"] ?: -1, p.colorFilterIndex.toFloat())
        GLES20.glUniform1f(locs["uFilterIntensity"] ?: -1, p.filterIntensity)

        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
        EGLExt.eglPresentationTimeANDROID(eglDisplay, eglSurface, camSt.timestamp)
        EGL14.eglSwapBuffers(eglDisplay, eglSurface)
    }

    private fun compileShader(type: Int, src: String): Int {
        val sh = GLES20.glCreateShader(type)
        GLES20.glShaderSource(sh, src)
        GLES20.glCompileShader(sh)
        val ok = IntArray(1)
        GLES20.glGetShaderiv(sh, GLES20.GL_COMPILE_STATUS, ok, 0)
        if (ok[0] == 0) {
            GLES20.glDeleteShader(sh)
            return 0
        }
        return sh
    }

    private fun tearDownEglSurfaceOnly() {
        eglIsCurrent = false
        if (eglDisplay != EGL14.EGL_NO_DISPLAY && eglSurface != EGL14.EGL_NO_SURFACE) {
            EGL14.eglMakeCurrent(eglDisplay, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT)
            EGL14.eglDestroySurface(eglDisplay, eglSurface)
            eglSurface = EGL14.EGL_NO_SURFACE
        }
    }

    private fun tearDownGl() {
        cameraSurface?.release()
        cameraSurface = null
        cameraSurfaceTexture?.release()
        cameraSurfaceTexture = null
        if (oesTextureId != 0) {
            GLES20.glDeleteTextures(1, intArrayOf(oesTextureId), 0)
            oesTextureId = 0
        }
        if (program != 0) {
            GLES20.glDeleteProgram(program)
            program = 0
        }
        tearDownEglSurfaceOnly()
        if (eglDisplay != EGL14.EGL_NO_DISPLAY && eglContext != EGL14.EGL_NO_CONTEXT) {
            EGL14.eglDestroyContext(eglDisplay, eglContext)
            eglContext = EGL14.EGL_NO_CONTEXT
        }
        if (eglDisplay != EGL14.EGL_NO_DISPLAY) {
            EGL14.eglTerminate(eglDisplay)
            eglDisplay = EGL14.EGL_NO_DISPLAY
        }
    }

    companion object {
        private const val VERT_SHADER = """
attribute vec2 aPos;
attribute vec2 aUv;
uniform mat4 uTexMatrix;
uniform vec2 uCropScale;
varying vec2 vTexUv;
varying vec2 vScreenUv;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
  vScreenUv = vec2(aPos.x * 0.5 + 0.5, aPos.y * 0.5 + 0.5);
  vec2 centered = aUv - vec2(0.5);
  centered *= uCropScale;
  vec2 baseUv = centered + vec2(0.5);
  vTexUv = (uTexMatrix * vec4(baseUv, 0.0, 1.0)).xy;
}
"""

        private const val FRAG_SHADER = """
#extension GL_OES_EGL_image_external : require
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 vTexUv;
varying vec2 vScreenUv;

uniform samplerExternalOES uVideo;
uniform vec2 uTexel;
uniform float uQuality;
uniform float uCompareSplit;

uniform float uSmoothness;
uniform float uBlemish;
uniform float uUnderEye;
uniform float uStudioGlow;
uniform float uMatte;
uniform float uEyeBrighten;
uniform float uTextureKeep;
uniform float uRosyBlush;
uniform float uLowLightDenoise;
uniform float uBrightness;
uniform float uWarmth;
uniform float uDefinition;
uniform float uColorFilter;
uniform float uFilterIntensity;

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

float detectYCbCrSkin(vec3 rgb) {
  float cb = -0.168736 * rgb.r - 0.331264 * rgb.g + 0.5 * rgb.b + 0.5;
  float cr =  0.5 * rgb.r - 0.418688 * rgb.g - 0.081312 * rgb.b + 0.5;
  float wCb = smoothstep(0.28, 0.36, cb) * (1.0 - smoothstep(0.49, 0.56, cb));
  float wCr = smoothstep(0.51, 0.55, cr) * (1.0 - smoothstep(0.70, 0.78, cr));
  float y = luma(rgb);
  float wY = smoothstep(0.08, 0.22, y) * (1.0 - smoothstep(0.92, 0.99, y));
  return clamp(wCb * wCr * wY, 0.0, 1.0);
}

float detectYCbCrLip(vec3 rgb) {
  float cb = -0.168736 * rgb.r - 0.331264 * rgb.g + 0.5 * rgb.b + 0.5;
  float cr =  0.5 * rgb.r - 0.418688 * rgb.g - 0.081312 * rgb.b + 0.5;
  float wCr = smoothstep(0.60, 0.67, cr) * (1.0 - smoothstep(0.78, 0.86, cr));
  float wCb = smoothstep(0.32, 0.40, cb) * (1.0 - smoothstep(0.50, 0.57, cb));
  float redDom = smoothstep(0.10, 0.26, rgb.r - max(rgb.g, rgb.b * 0.95));
  return clamp(wCr * wCb * redDom, 0.0, 1.0);
}

vec3 sampleCam(vec2 uv) {
  return texture2D(uVideo, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
}

vec3 applyColorFilter(vec3 c, float filterId, float intensity) {
  if (filterId < 0.5 || intensity < 0.01) return c;
  vec3 graded = c;
  float y = luma(c);

  if (filterId < 1.5) {
    vec3 lift = vec3(0.032, 0.018, 0.016);
    graded = c * vec3(1.06, 1.01, 0.98) + lift * (1.0 - c);
    vec3 peach = vec3(1.04, 0.96, 0.94);
    graded = mix(graded, graded * peach, 0.35);
    graded = mix(vec3(luma(graded)), graded, 1.08);
    graded = mix(graded, graded * graded * (3.0 - 2.0 * graded), 0.14);
  } else if (filterId < 2.5) {
    graded = pow(max(c, vec3(0.0001)), vec3(0.95));
    graded = mix(graded, vec3(0.98, 0.94, 0.88), 0.08 * (1.0 - y * 0.45));
    graded = mix(vec3(luma(graded)), graded, 0.92);
    graded = clamp(graded * 1.03 + vec3(0.018, 0.015, 0.008), 0.0, 1.0);
  } else if (filterId < 3.5) {
    float mid = c.r * 0.3 + c.g * 0.5 + c.b * 0.2;
    vec3 hi = vec3(1.07, 1.02, 0.90);
    vec3 sh = vec3(1.02, 0.96, 0.89);
    graded = c * mix(sh, hi, smoothstep(0.25, 0.85, mid));
    graded = mix(vec3(luma(graded)), graded, 1.12);
    graded = mix(graded, graded * graded * (3.0 - 2.0 * graded), 0.16);
  } else if (filterId < 4.5) {
    graded = pow(max(c, vec3(0.0001)), vec3(0.96));
    graded = graded * vec3(0.98, 1.00, 1.04) + vec3(0.008, 0.012, 0.020);
    graded = mix(vec3(luma(graded)), graded, 0.96);
    graded = mix(graded, graded * graded * (3.0 - 2.0 * graded), 0.12);
  } else if (filterId < 5.5) {
    float shadowW = 1.0 - smoothstep(0.18, 0.58, y);
    float hiW = smoothstep(0.52, 0.92, y);
    graded = c;
    graded += vec3(-0.028, 0.018, 0.042) * shadowW;
    graded += vec3(0.045, 0.016, -0.026) * hiW;
    graded = mix(vec3(luma(graded)), graded, 1.06);
    graded = mix(graded, graded * graded * (3.0 - 2.0 * graded), 0.26);
  } else if (filterId < 6.5) {
    float gy = luma(c);
    float maxC = max(c.r, max(c.g, c.b));
    float minC = min(c.r, min(c.g, c.b));
    float sat = (maxC - minC) / max(0.001, maxC);
    float boost = mix(1.26, 1.06, sat);
    graded = mix(vec3(gy), c, boost);
    graded = mix(graded, graded * graded * (3.0 - 2.0 * graded), 0.22);
  } else {
    float mono = dot(c, vec3(0.32, 0.55, 0.13));
    mono = clamp(mono * 1.04 + 0.01, 0.0, 1.0);
    float monoS = mono * mono * (3.0 - 2.0 * mono);
    graded = vec3(mix(mono, monoS, 0.42));
  }

  return clamp(mix(c, clamp(graded, 0.0, 1.0), clamp(intensity, 0.0, 1.0)), 0.0, 1.0);
}

void main() {
  vec3 orig = sampleCam(vTexUv);

  // Built-in Before/After split seam (left half raw, right half GPU Beauty)
  if (uCompareSplit > 0.5) {
    if (abs(vScreenUv.x - 0.5) < 0.004) {
      gl_FragColor = vec4(0.831, 0.659, 0.325, 1.0);
      return;
    }
    if (vScreenUv.x < 0.5) {
      gl_FragColor = vec4(orig, 1.0);
      return;
    }
  }

  vec3 color = orig;
  float skinWeight = detectYCbCrSkin(orig);
  float lipWeight = detectYCbCrLip(orig);

  float activeBeauty = max(max(uSmoothness, uBlemish), max(uUnderEye, uMatte));
  vec3 highFreq = vec3(0.0);
  vec3 localAvg = orig;
  if (activeBeauty > 0.01 || uDefinition > 0.01 || uEyeBrighten > 0.01 || uLowLightDenoise > 0.01) {
    vec3 n1 = sampleCam(vTexUv + vec2( uTexel.x,  0.0));
    vec3 n2 = sampleCam(vTexUv + vec2(-uTexel.x,  0.0));
    vec3 n3 = sampleCam(vTexUv + vec2( 0.0,  uTexel.y));
    vec3 n4 = sampleCam(vTexUv + vec2( 0.0, -uTexel.y));
    localAvg = (n1 + n2 + n3 + n4) * 0.25;
    highFreq = orig - localAvg;
  }

  // Luma-preserving chroma noise reduction for low-light rooms
  vec3 workOrig = orig;
  if (uLowLightDenoise > 0.01) {
    float origY0 = luma(orig);
    float darkWeight = 1.0 - smoothstep(0.18, 0.62, origY0);
    float avgY0 = luma(localAvg);
    vec3 chromaOrig = orig - vec3(origY0);
    vec3 chromaAvg = localAvg - vec3(avgY0);
    float dChroma = length(chromaOrig - chromaAvg);
    float edgeKeep = exp(-dChroma * dChroma / 0.012);
    float dnAmt = uLowLightDenoise * mix(0.28, 0.82, darkWeight) * edgeKeep;
    workOrig = clamp(vec3(origY0) + mix(chromaOrig, chromaAvg, dnAmt), 0.0, 1.0);
    float lumaDn = uLowLightDenoise * darkWeight * edgeKeep * 0.22 * (1.0 - smoothstep(0.04, 0.14, abs(origY0 - avgY0)));
    workOrig = mix(workOrig, localAvg, lumaDn);
    color = workOrig;
  }

  // Quality-adaptive multi-ring bilateral + real frequency separation + matte control
  if (activeBeauty > 0.01 && skinWeight > 0.01) {
    float r1 = 1.6 + uSmoothness * 2.5;
    float r2 = 3.8 + uSmoothness * 5.2;
    float sigmaColor = mix(0.022, 0.090, max(uSmoothness, uBlemish));
    float invTwoSigma = 1.0 / max(0.001, 2.0 * sigmaColor * sigmaColor);

    vec3 sum = workOrig * 1.15;
    float wSum = 1.15;
    vec3 s; vec3 d; float w;

    // Precomputed unit-circle inner hex ring (zero per-pixel cos/sin)
    s = sampleCam(vTexUv + vec2( 1.0,       0.0      ) * r1 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); w = exp(-dot(d, d) * invTwoSigma) * 0.88; sum += s * w; wSum += w;
    s = sampleCam(vTexUv + vec2( 0.5,       0.8660254) * r1 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); w = exp(-dot(d, d) * invTwoSigma) * 0.88; sum += s * w; wSum += w;
    s = sampleCam(vTexUv + vec2(-0.5,       0.8660254) * r1 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); w = exp(-dot(d, d) * invTwoSigma) * 0.88; sum += s * w; wSum += w;
    s = sampleCam(vTexUv + vec2(-1.0,       0.0      ) * r1 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); w = exp(-dot(d, d) * invTwoSigma) * 0.88; sum += s * w; wSum += w;
    s = sampleCam(vTexUv + vec2(-0.5,      -0.8660254) * r1 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); w = exp(-dot(d, d) * invTwoSigma) * 0.88; sum += s * w; wSum += w;
    s = sampleCam(vTexUv + vec2( 0.5,      -0.8660254) * r1 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); w = exp(-dot(d, d) * invTwoSigma) * 0.88; sum += s * w; wSum += w;

    if (uQuality > 0.5) {
      s = sampleCam(vTexUv + vec2( 0.8660254,  0.5) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); w = exp(-dot(d, d) * invTwoSigma) * 0.62; sum += s * w; wSum += w;
      s = sampleCam(vTexUv + vec2( 0.0,        1.0) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); w = exp(-dot(d, d) * invTwoSigma) * 0.62; sum += s * w; wSum += w;
      s = sampleCam(vTexUv + vec2(-0.8660254,  0.5) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); w = exp(-dot(d, d) * invTwoSigma) * 0.62; sum += s * w; wSum += w;
      s = sampleCam(vTexUv + vec2(-0.8660254, -0.5) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); w = exp(-dot(d, d) * invTwoSigma) * 0.62; sum += s * w; wSum += w;
      s = sampleCam(vTexUv + vec2( 0.0,       -1.0) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); w = exp(-dot(d, d) * invTwoSigma) * 0.62; sum += s * w; wSum += w;
      s = sampleCam(vTexUv + vec2( 0.8660254, -0.5) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); w = exp(-dot(d, d) * invTwoSigma) * 0.62; sum += s * w; wSum += w;
    } else {
      s = sampleCam(vTexUv + vec2( 0.70710678,  0.70710678) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); w = exp(-dot(d, d) * invTwoSigma) * 0.64; sum += s * w; wSum += w;
      s = sampleCam(vTexUv + vec2(-0.70710678,  0.70710678) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); w = exp(-dot(d, d) * invTwoSigma) * 0.64; sum += s * w; wSum += w;
      s = sampleCam(vTexUv + vec2(-0.70710678, -0.70710678) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); w = exp(-dot(d, d) * invTwoSigma) * 0.64; sum += s * w; wSum += w;
      s = sampleCam(vTexUv + vec2( 0.70710678, -0.70710678) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); w = exp(-dot(d, d) * invTwoSigma) * 0.64; sum += s * w; wSum += w;
    }

    vec3 bilateral = sum / max(0.001, wSum);

    // Dark-spot & pore lifting + redness evening
    float darkSpot = max(0.0, luma(bilateral) - luma(workOrig));
    float spotLift = clamp(darkSpot * (5.2 + uBlemish * 5.0) * uBlemish, 0.0, 0.94);
    vec3 blemishFixed = mix(workOrig, bilateral * (1.0 + uBlemish * 0.03), spotLift);

    float redExcess = max(0.0, (workOrig.r - workOrig.g) - (bilateral.r - bilateral.g));
    float redFix = clamp(redExcess * 2.4 * max(uBlemish, uSmoothness * 0.7), 0.0, 0.48) * skinWeight;
    blemishFixed = mix(blemishFixed, bilateral, redFix);

    // Frequency separation: restore fine clamped micro-grain so skin stays natural/DSLR
    float smoothAlpha = clamp(uSmoothness * 0.86, 0.0, 0.88) * skinWeight;
    color = mix(blemishFixed, bilateral, smoothAlpha);
    color += clamp(highFreq, vec3(-0.042), vec3(0.042)) * (uTextureKeep * 0.62 * smoothAlpha);

    // Gentle radiant TikTok/B612 lift on darker skin midtones/under-eyes
    if (uUnderEye > 0.01) {
      float shadowMask = (1.0 - smoothstep(0.42, 0.78, luma(color))) * skinWeight;
      float lift = uUnderEye * shadowMask * 0.09;
      color = clamp(color + vec3(lift * 1.05, lift * 0.98, lift * 0.90), 0.0, 1.0);
    }

    // Anti-shine matte control on oily highlights
    if (uMatte > 0.01) {
      float spec = smoothstep(0.56, 0.86, luma(color)) * skinWeight;
      vec3 matteRef = mix(bilateral * 0.88, color * 0.84, 0.35);
      color = mix(color, min(color, matteRef), uMatte * spec * 0.65);
      float yM = luma(color);
      color = mix(vec3(yM), color, 1.0 + uMatte * spec * 0.14);
    }
  }

  // B612 healthy rosy skin warmth & subtle lip glow
  if (uRosyBlush > 0.01) {
    float cheekHint = skinWeight * smoothstep(0.32, 0.78, luma(color)) * (1.0 - lipWeight * 0.7);
    if (cheekHint > 0.01) {
      vec3 peachBlush = vec3(0.95, 0.56, 0.54);
      color = mix(color, mix(color, peachBlush, 0.32), uRosyBlush * cheekHint * 0.16);
    }
    if (lipWeight > 0.01) {
      vec3 roseLip = vec3(0.86, 0.38, 0.42);
      float lipAmt = uRosyBlush * lipWeight * 0.28;
      color = mix(color, mix(color, roseLip, 0.50), lipAmt);
      float yL = luma(color);
      color = mix(vec3(yL), color, 1.0 + lipAmt * 0.30);
    }
    color = clamp(color, 0.0, 1.0);
  }

  // Pearl glow on luminous skin highlights (damped softly with high matte control)
  if (uStudioGlow > 0.01 && skinWeight > 0.01) {
    float gMask = skinWeight * smoothstep(0.42, 0.84, luma(color));
    float g = uStudioGlow * gMask * 0.12 * (1.0 - uMatte * 0.28);
    color = clamp(color + vec3(1.0, 0.95, 0.90) * g, 0.0, 1.0);
  }

  // Subtle eye/neutral clarity & selective micro-sharpening
  if (uEyeBrighten > 0.01) {
    float yE = luma(color);
    float maxC = max(color.r, max(color.g, color.b));
    float minC = min(color.r, min(color.g, color.b));
    float satE = (maxC - minC) / max(0.001, maxC);
    float whiteMask = smoothstep(0.40, 0.68, yE) * (1.0 - smoothstep(0.20, 0.42, satE)) * (1.0 - skinWeight * 0.6);
    color += vec3(0.06, 0.07, 0.09) * (uEyeBrighten * whiteMask);
  }
  if (uDefinition > 0.01) {
    float detailMask = mix(1.0, 0.16, skinWeight);
    color = clamp(color + highFreq * (uDefinition * (1.15 + uEyeBrighten * 0.35) * detailMask), 0.0, 1.0);
  }

  // Filmic S-curve contrast & midtone-preserving brightness/warmth
  vec3 scurve = color * color * (3.0 - 2.0 * color);
  float sAmt = clamp(uDefinition * 0.16 - uSmoothness * 0.04, 0.0, 0.20);
  color = mix(color, scurve, sAmt);

  vec3 midBell = color * (1.0 - color) * 3.1 + 0.16;
  color = clamp(color + vec3(uBrightness * 0.54) * midBell, 0.0, 1.0);

  if (abs(uWarmth) > 0.001) {
    vec3 warmBell = color * (1.0 - color) * 2.8 + 0.22;
    color += vec3(uWarmth * 0.22, uWarmth * 0.08, -uWarmth * 0.15) * warmBell;
  }

  color = applyColorFilter(clamp(color, 0.0, 1.0), uColorFilter, uFilterIntensity);
  gl_FragColor = vec4(color, 1.0);
}
"""
    }
}
