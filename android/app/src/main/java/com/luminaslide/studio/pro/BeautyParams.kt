package com.luminaslide.studio.pro

import org.json.JSONObject

data class BeautyParams(
    val smoothness: Float = 0.76f,
    val blemishReduce: Float = 0.78f,
    val underEyeLift: Float = 0.68f,
    val studioGlow: Float = 0.48f,
    val matteControl: Float = 0.56f,
    val eyeBrighten: Float = 0.46f,
    val skinTextureKeep: Float = 0.42f,
    val rosyBlush: Float = 0.16f,
    val lowLightDenoise: Float = 0.48f,
    val brightness: Float = 0.06f,
    val warmth: Float = 0.07f,
    val definition: Float = 0.70f,
    val colorFilterIndex: Int = 0,
    val filterIntensity: Float = 0.70f,
    val mirror: Boolean = true,
    val compareSplit: Boolean = false,
    val fluidQuality: Boolean = false,
) {
    companion object {
        private fun clamp(v: Double, min: Float, max: Float): Float {
            return v.toFloat().coerceIn(min, max)
        }

        fun fromJson(json: String): BeautyParams {
            return try {
                val obj = JSONObject(json)
                BeautyParams(
                    smoothness = clamp(obj.optDouble("smoothness", 76.0) / 100.0, 0f, 1f),
                    blemishReduce = clamp(obj.optDouble("blemishReduce", 78.0) / 100.0, 0f, 1f),
                    underEyeLift = clamp(obj.optDouble("underEyeLift", 68.0) / 100.0, 0f, 1f),
                    studioGlow = clamp(obj.optDouble("studioGlow", 48.0) / 100.0, 0f, 1f),
                    matteControl = clamp(obj.optDouble("matteControl", 56.0) / 100.0, 0f, 1f),
                    eyeBrighten = clamp(obj.optDouble("eyeBrighten", 46.0) / 100.0, 0f, 1f),
                    skinTextureKeep = clamp(obj.optDouble("skinTextureKeep", 42.0) / 100.0, 0f, 1f),
                    rosyBlush = clamp(obj.optDouble("rosyBlush", 16.0) / 100.0, 0f, 1f),
                    lowLightDenoise = clamp(obj.optDouble("lowLightDenoise", 48.0) / 100.0, 0f, 1f),
                    brightness = clamp(obj.optDouble("brightness", 6.0) / 100.0, -0.25f, 0.35f),
                    warmth = clamp(obj.optDouble("warmth", 7.0) / 100.0, -0.20f, 0.30f),
                    definition = clamp(obj.optDouble("definition", 70.0) / 100.0, 0f, 1f),
                    colorFilterIndex = obj.optInt("colorFilterIndex", 0).coerceIn(0, 7),
                    filterIntensity = clamp(obj.optDouble("filterIntensity", 70.0) / 100.0, 0f, 1f),
                    mirror = obj.optBoolean("mirror", true),
                    compareSplit = obj.optBoolean("compareSplit", false),
                    fluidQuality = obj.optBoolean("fluidQuality", false),
                )
            } catch (_: Throwable) {
                BeautyParams()
            }
        }
    }
}
