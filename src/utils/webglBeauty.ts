import { getColorFilterIndex, type CameraBeautySettings, type VirtualBgMode } from './cameraBeauty';

export interface WebGLBeautyRenderParams {
  video: HTMLVideoElement;
  mirror: boolean;
  maxWidth: number;
  quality: 0 | 1;
  beauty: CameraBeautySettings;
  faceMaskCanvas: HTMLCanvasElement | null;
  hasFaceMask: boolean;
  personMaskData: Uint8Array | null;
  personMaskWidth: number;
  personMaskHeight: number;
  hasPersonMask: boolean;
  bgMode: VirtualBgMode;
  bgImage: HTMLImageElement | HTMLCanvasElement | null;
  bgBlur: number; // 0..100
  edgeSoftness: number; // 0..100
  ambientTint: [number, number, number];
  /** Normalized Center Stage crop center [0..1, 0..1] */
  cropCenter?: [number, number];
  /** Center Stage zoom factor >= 1.0 */
  cropZoom?: number;
  /** Monotonic mask version counters to skip redundant GPU uploads */
  faceMaskVersion?: number;
  personMaskVersion?: number;
}

const VERT_SHADER = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 1.0 - (aPos.y * 0.5 + 0.5));
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG_SHADER = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 vUv;

uniform sampler2D uVideo;
uniform sampler2D uFaceMask;
uniform sampler2D uPersonMask;
uniform sampler2D uBgTex;

uniform vec2 uTexel;
uniform float uMirror;
uniform vec2 uCropCenter;
uniform float uCropZoom;
uniform float uQuality;
uniform float uHasFaceMask;
uniform float uHasPersonMask;
uniform float uHasBgTex;
uniform float uBgMode; // 0=none, 1=blur, 2=transparent, 3=image
uniform float uBgBlur;
uniform float uEdgeSoftness;
uniform vec3 uAmbientTint;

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

// Smooth YCbCr skin detector covering light, olive, tan and deep skin tones
float detectYCbCrSkin(vec3 rgb) {
  float cb = -0.168736 * rgb.r - 0.331264 * rgb.g + 0.5 * rgb.b + 0.5;
  float cr =  0.5 * rgb.r - 0.418688 * rgb.g - 0.081312 * rgb.b + 0.5;
  float wCb = smoothstep(0.28, 0.36, cb) * (1.0 - smoothstep(0.49, 0.56, cb));
  float wCr = smoothstep(0.51, 0.55, cr) * (1.0 - smoothstep(0.70, 0.78, cr));
  // Protect pure darks (pupils/hair) and pure blown whites (sclera)
  float y = luma(rgb);
  float wY = smoothstep(0.08, 0.22, y) * (1.0 - smoothstep(0.92, 0.99, y));
  return clamp(wCb * wCr * wY, 0.0, 1.0);
}

vec2 mapFramedUv(vec2 uv) {
  vec2 mUv = vec2(uMirror > 0.5 ? (1.0 - uv.x) : uv.x, uv.y);
  vec2 z = vec2(max(1.0, uCropZoom));
  vec2 framed = (mUv - vec2(0.5)) / z + uCropCenter;
  return clamp(framed, vec2(0.001), vec2(0.999));
}

vec3 sampleVideoUv(vec2 rawUv) {
  return texture2D(uVideo, clamp(rawUv, vec2(0.001), vec2(0.999))).rgb;
}

vec3 sampleVideo(vec2 uv) {
  return sampleVideoUv(mapFramedUv(uv));
}

vec4 sampleFaceMask(vec2 uv) {
  return texture2D(uFaceMask, mapFramedUv(uv));
}

float samplePersonAlpha(vec2 uv) {
  vec2 mUv = mapFramedUv(uv);
  float spread = (0.8 + uEdgeSoftness * 2.2);
  vec2 dx = vec2(uTexel.x * spread, 0.0);
  vec2 dy = vec2(0.0, uTexel.y * spread);
  float c  = texture2D(uPersonMask, clamp(mUv, vec2(0.001), vec2(0.999))).r;
  float a1 = texture2D(uPersonMask, clamp(mUv + dx, vec2(0.001), vec2(0.999))).r;
  float a2 = texture2D(uPersonMask, clamp(mUv - dx, vec2(0.001), vec2(0.999))).r;
  float a3 = texture2D(uPersonMask, clamp(mUv + dy, vec2(0.001), vec2(0.999))).r;
  float a4 = texture2D(uPersonMask, clamp(mUv - dy, vec2(0.001), vec2(0.999))).r;
  float avg;
  if (uQuality < 0.5) {
    avg = (c * 3.0 + a1 + a2 + a3 + a4) / 7.0;
  } else {
    float d1 = texture2D(uPersonMask, clamp(mUv + dx + dy, vec2(0.001), vec2(0.999))).r;
    float d2 = texture2D(uPersonMask, clamp(mUv - dx - dy, vec2(0.001), vec2(0.999))).r;
    avg = (c * 3.0 + a1 + a2 + a3 + a4 + (d1 + d2) * 0.75) / 8.5;
  }
  float feather = mix(0.06, 0.22, uEdgeSoftness);
  return smoothstep(0.46 - feather, 0.54 + feather, avg);
}

// Quality-adaptive DSLR bokeh blur (5-tap fluid / 9-tap ultra)
vec3 sampleBokeh(sampler2D tex, vec2 uv, float radiusPx) {
  if (radiusPx < 0.5) return texture2D(tex, uv).rgb;
  if (uQuality < 0.5) {
    float r = radiusPx * 0.85;
    vec3 acc = texture2D(tex, uv).rgb * 0.28;
    acc += texture2D(tex, clamp(uv + vec2( r,  r) * uTexel, vec2(0.001), vec2(0.999))).rgb * 0.18;
    acc += texture2D(tex, clamp(uv + vec2(-r,  r) * uTexel, vec2(0.001), vec2(0.999))).rgb * 0.18;
    acc += texture2D(tex, clamp(uv + vec2( r, -r) * uTexel, vec2(0.001), vec2(0.999))).rgb * 0.18;
    acc += texture2D(tex, clamp(uv + vec2(-r, -r) * uTexel, vec2(0.001), vec2(0.999))).rgb * 0.18;
    return acc;
  }
  float r1 = radiusPx * 0.55;
  float r2 = radiusPx * 0.9;
  vec3 acc = texture2D(tex, uv).rgb * 0.20;
  acc += texture2D(tex, clamp(uv + vec2( r1,  0.0) * uTexel, vec2(0.001), vec2(0.999))).rgb * 0.10;
  acc += texture2D(tex, clamp(uv + vec2(-r1,  0.0) * uTexel, vec2(0.001), vec2(0.999))).rgb * 0.10;
  acc += texture2D(tex, clamp(uv + vec2( 0.0,  r1) * uTexel, vec2(0.001), vec2(0.999))).rgb * 0.10;
  acc += texture2D(tex, clamp(uv + vec2( 0.0, -r1) * uTexel, vec2(0.001), vec2(0.999))).rgb * 0.10;
  acc += texture2D(tex, clamp(uv + vec2( r2,  r2) * uTexel, vec2(0.001), vec2(0.999))).rgb * 0.10;
  acc += texture2D(tex, clamp(uv + vec2(-r2,  r2) * uTexel, vec2(0.001), vec2(0.999))).rgb * 0.10;
  acc += texture2D(tex, clamp(uv + vec2( r2, -r2) * uTexel, vec2(0.001), vec2(0.999))).rgb * 0.10;
  acc += texture2D(tex, clamp(uv + vec2(-r2, -r2) * uTexel, vec2(0.001), vec2(0.999))).rgb * 0.10;
  return acc;
}

// Modern editorial/B612 color grading (strict GLSL ES 1.00, no switch, NaN-safe)
vec3 applyColorFilter(vec3 c, float filterId, float intensity) {
  if (filterId < 0.5 || intensity < 0.01) return c;
  vec3 graded = c;
  float y = luma(c);

  if (filterId < 1.5) {
    // 1: Durazno B612 (luminous peach-rose, soft lifted shadows)
    vec3 lift = vec3(0.032, 0.018, 0.016);
    graded = c * vec3(1.06, 1.01, 0.98) + lift * (1.0 - c);
    vec3 peach = vec3(1.04, 0.96, 0.94);
    graded = mix(graded, graded * peach, 0.35);
    graded = mix(vec3(luma(graded)), graded, 1.08);
    graded = mix(graded, graded * graded * (3.0 - 2.0 * graded), 0.14);
  } else if (filterId < 2.5) {
    // 2: Crema Suave (airy studio cream highlights)
    graded = pow(max(c, vec3(0.0001)), vec3(0.95));
    graded = mix(graded, vec3(0.98, 0.94, 0.88), 0.08 * (1.0 - y * 0.45));
    graded = mix(vec3(luma(graded)), graded, 0.92);
    graded = clamp(graded * 1.03 + vec3(0.018, 0.015, 0.008), 0.0, 1.0);
  } else if (filterId < 3.5) {
    // 3: Hora Dorada (modern solar honey warmth)
    float mid = c.r * 0.3 + c.g * 0.5 + c.b * 0.2;
    vec3 hi = vec3(1.07, 1.02, 0.90);
    vec3 sh = vec3(1.02, 0.96, 0.89);
    graded = c * mix(sh, hi, smoothstep(0.25, 0.85, mid));
    graded = mix(vec3(luma(graded)), graded, 1.12);
    graded = mix(graded, graded * graded * (3.0 - 2.0 * graded), 0.16);
  } else if (filterId < 4.5) {
    // 4: Aire Limpio (pure whites, clean cool-neutral modern clarity)
    graded = pow(max(c, vec3(0.0001)), vec3(0.96));
    graded = graded * vec3(0.98, 1.00, 1.04) + vec3(0.008, 0.012, 0.020);
    graded = mix(vec3(luma(graded)), graded, 0.96);
    graded = mix(graded, graded * graded * (3.0 - 2.0 * graded), 0.12);
  } else if (filterId < 5.5) {
    // 5: Cine Moderno (deep cool shadows, natural warm midtones/skin)
    float shadowW = 1.0 - smoothstep(0.18, 0.58, y);
    float hiW = smoothstep(0.52, 0.92, y);
    graded = c;
    graded += vec3(-0.028, 0.018, 0.042) * shadowW;
    graded += vec3(0.045, 0.016, -0.026) * hiW;
    graded = mix(vec3(luma(graded)), graded, 1.06);
    graded = mix(graded, graded * graded * (3.0 - 2.0 * graded), 0.26);
  } else if (filterId < 6.5) {
    // 6: Vibrante HD (mirrorless crisp vivid pop)
    float gy = luma(c);
    float maxC = max(c.r, max(c.g, c.b));
    float minC = min(c.r, min(c.g, c.b));
    float sat = (maxC - minC) / max(0.001, maxC);
    float boost = mix(1.26, 1.06, sat);
    graded = mix(vec3(gy), c, boost);
    graded = mix(graded, graded * graded * (3.0 - 2.0 * graded), 0.22);
  } else {
    // 7: Blanco y Negro (high-dynamic-range editorial monochrome)
    float mono = dot(c, vec3(0.32, 0.55, 0.13));
    mono = clamp(mono * 1.04 + 0.01, 0.0, 1.0);
    float monoS = mono * mono * (3.0 - 2.0 * mono);
    graded = vec3(mix(mono, monoS, 0.42));
  }

  return clamp(mix(c, clamp(graded, 0.0, 1.0), clamp(intensity, 0.0, 1.0)), 0.0, 1.0);
}

void main() {
  vec2 baseUv = mapFramedUv(vUv);
  vec3 orig = sampleVideoUv(baseUv);
  vec3 color = orig;

  // 1) Determine disjoint skin, under-eye, eye/teeth, lip, cheek, and studio highlight masks
  float ycbcrSkin = detectYCbCrSkin(orig);
  vec4 fMask = uHasFaceMask > 0.5 ? texture2D(uFaceMask, baseUv) : vec4(0.0);
  // Disjoint 4-channel AI mask encoding:
  // - fMask.r = 1 inside face skin oval, 0 on eyes/eyebrows/lips
  // - fMask.g = 1 on under-eye crescents (where R is high) OR eyes/inner-mouth (where R=0, A=1)
  // - fMask.b = 1 on studio highlight zones (R high) OR outer lips (R=0, G=0, A=1)
  // - fMask.a = 1 inside whole face bounding zone (including protected features)
  float skinWeight = ycbcrSkin;
  if (uHasFaceMask > 0.5) {
    float outsideFaceNeck = ycbcrSkin * (1.0 - fMask.a) * 0.75;
    skinWeight = clamp(fMask.r * (0.55 + 0.45 * ycbcrSkin) + outsideFaceNeck, 0.0, 1.0);
  }

  float underEyeZone = uHasFaceMask > 0.5
    ? clamp(fMask.g * smoothstep(0.18, 0.45, fMask.r), 0.0, 1.0)
    : 0.0;
  float eyeTeethZone = (uHasFaceMask > 0.5 && fMask.a > 0.5)
    ? clamp(fMask.g * (1.0 - smoothstep(0.08, 0.28, fMask.r)), 0.0, 1.0)
    : 0.0;
  float lipZone = (uHasFaceMask > 0.5 && fMask.a > 0.5 && fMask.r < 0.2 && fMask.g < 0.2)
    ? fMask.b
    : 0.0;
  float glowZone = uHasFaceMask > 0.5
    ? (fMask.b * smoothstep(0.25, 0.6, fMask.r))
    : (ycbcrSkin * smoothstep(0.45, 0.85, luma(orig)) * 0.45);
  float cheekZone = uHasFaceMask > 0.5
    ? (fMask.b * smoothstep(0.25, 0.6, fMask.r))
    : (skinWeight * smoothstep(0.32, 0.78, luma(orig)) * 0.55);

  // Pre-sample 4 cardinal neighbors once for frequency separation, chroma denoise & unsharp masking
  float activeBeauty = max(max(uSmoothness, uBlemish), max(uUnderEye, uMatte));
  vec3 highFreq = vec3(0.0);
  vec3 localAvg = orig;
  if (activeBeauty > 0.01 || uDefinition > 0.01 || uEyeBrighten > 0.01 || uLowLightDenoise > 0.01) {
    vec3 n1 = sampleVideoUv(baseUv + vec2( uTexel.x,  0.0));
    vec3 n2 = sampleVideoUv(baseUv + vec2(-uTexel.x,  0.0));
    vec3 n3 = sampleVideoUv(baseUv + vec2( 0.0,  uTexel.y));
    vec3 n4 = sampleVideoUv(baseUv + vec2( 0.0, -uTexel.y));
    localAvg = (n1 + n2 + n3 + n4) * 0.25;
    highFreq = orig - localAvg;
  }

  // 1b) Luma-preserving chroma noise reduction for low-light rooms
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
    // Gentle luma micro-grain suppression in deepest shadows only
    float lumaDn = uLowLightDenoise * darkWeight * edgeKeep * 0.22 * (1.0 - smoothstep(0.04, 0.14, abs(origY0 - avgY0)));
    workOrig = mix(workOrig, localAvg, lumaDn);
    color = workOrig;
  }

  // 2) Quality-Adaptive Multi-Ring Bilateral + Real Frequency Separation + Anti-Shine
  if (activeBeauty > 0.01 && skinWeight > 0.01) {
    float r1 = 1.6 + uSmoothness * 2.5;
    float r2 = 3.8 + uSmoothness * 5.2;
    float sigmaColor = mix(0.022, 0.088, max(uSmoothness, uBlemish));
    float invTwoSigma = 1.0 / max(0.001, 2.0 * sigmaColor * sigmaColor);

    vec3 sum = workOrig * 1.15;
    float wSum = 1.15;
    vec3 s; vec3 d; float dist2; float w;

    // Precomputed unit-circle inner hex ring (zero per-pixel cos/sin)
    s = sampleVideoUv(baseUv + vec2( 1.0,       0.0      ) * r1 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); dist2 = dot(d, d); w = exp(-dist2 * invTwoSigma) * 0.88; sum += s * w; wSum += w;
    s = sampleVideoUv(baseUv + vec2( 0.5,       0.8660254) * r1 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); dist2 = dot(d, d); w = exp(-dist2 * invTwoSigma) * 0.88; sum += s * w; wSum += w;
    s = sampleVideoUv(baseUv + vec2(-0.5,       0.8660254) * r1 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); dist2 = dot(d, d); w = exp(-dist2 * invTwoSigma) * 0.88; sum += s * w; wSum += w;
    s = sampleVideoUv(baseUv + vec2(-1.0,       0.0      ) * r1 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); dist2 = dot(d, d); w = exp(-dist2 * invTwoSigma) * 0.88; sum += s * w; wSum += w;
    s = sampleVideoUv(baseUv + vec2(-0.5,      -0.8660254) * r1 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); dist2 = dot(d, d); w = exp(-dist2 * invTwoSigma) * 0.88; sum += s * w; wSum += w;
    s = sampleVideoUv(baseUv + vec2( 0.5,      -0.8660254) * r1 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); dist2 = dot(d, d); w = exp(-dist2 * invTwoSigma) * 0.88; sum += s * w; wSum += w;

    // Outer ring (6 taps ultra / 4 taps fluid)
    if (uQuality > 0.5) {
      s = sampleVideoUv(baseUv + vec2( 0.8660254,  0.5) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); dist2 = dot(d, d); w = exp(-dist2 * invTwoSigma) * 0.62; sum += s * w; wSum += w;
      s = sampleVideoUv(baseUv + vec2( 0.0,        1.0) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); dist2 = dot(d, d); w = exp(-dist2 * invTwoSigma) * 0.62; sum += s * w; wSum += w;
      s = sampleVideoUv(baseUv + vec2(-0.8660254,  0.5) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); dist2 = dot(d, d); w = exp(-dist2 * invTwoSigma) * 0.62; sum += s * w; wSum += w;
      s = sampleVideoUv(baseUv + vec2(-0.8660254, -0.5) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); dist2 = dot(d, d); w = exp(-dist2 * invTwoSigma) * 0.62; sum += s * w; wSum += w;
      s = sampleVideoUv(baseUv + vec2( 0.0,       -1.0) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); dist2 = dot(d, d); w = exp(-dist2 * invTwoSigma) * 0.62; sum += s * w; wSum += w;
      s = sampleVideoUv(baseUv + vec2( 0.8660254, -0.5) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); dist2 = dot(d, d); w = exp(-dist2 * invTwoSigma) * 0.62; sum += s * w; wSum += w;
    } else {
      s = sampleVideoUv(baseUv + vec2( 0.70710678,  0.70710678) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); dist2 = dot(d, d); w = exp(-dist2 * invTwoSigma) * 0.64; sum += s * w; wSum += w;
      s = sampleVideoUv(baseUv + vec2(-0.70710678,  0.70710678) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); dist2 = dot(d, d); w = exp(-dist2 * invTwoSigma) * 0.64; sum += s * w; wSum += w;
      s = sampleVideoUv(baseUv + vec2(-0.70710678, -0.70710678) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); dist2 = dot(d, d); w = exp(-dist2 * invTwoSigma) * 0.64; sum += s * w; wSum += w;
      s = sampleVideoUv(baseUv + vec2( 0.70710678, -0.70710678) * r2 * uTexel); d = (s - workOrig) * vec3(1.12, 1.24, 1.0); dist2 = dot(d, d); w = exp(-dist2 * invTwoSigma) * 0.64; sum += s * w; wSum += w;
    }

    vec3 bilateral = sum / max(0.001, wSum);

    // 2a) Targeted Dark-Spot / Pore Lift + subtle redness/blotch evening
    float origY = luma(workOrig);
    float smoothY = luma(bilateral);
    float darkSpot = max(0.0, smoothY - origY);
    float spotLift = clamp(darkSpot * (5.2 + uBlemish * 5.0) * uBlemish, 0.0, 0.94);
    vec3 blemishFixed = mix(workOrig, bilateral * (1.0 + uBlemish * 0.03), spotLift);

    float redExcess = max(0.0, (workOrig.r - workOrig.g) - (bilateral.r - bilateral.g));
    float redFix = clamp(redExcess * 2.4 * max(uBlemish, uSmoothness * 0.7), 0.0, 0.48) * skinWeight;
    blemishFixed = mix(blemishFixed, bilateral, redFix);

    // 2b) Frequency-separated smoothing (re-injects clamped micro-texture so skin looks real)
    float smoothAlpha = clamp(uSmoothness * 0.86, 0.0, 0.88) * skinWeight;
    color = mix(blemishFixed, bilateral, smoothAlpha);

    vec3 microGrain = clamp(highFreq, vec3(-0.042), vec3(0.042));
    color += microGrain * (uTextureKeep * 0.62 * smoothAlpha);

    // 2c) Even out blotchy skin tone gently toward balanced complexion
    float toneEven = clamp(uSmoothness * 0.22 + uBlemish * 0.2, 0.0, 0.38) * skinWeight;
    color = mix(color, mix(color, bilateral, 0.65), toneEven * 0.45);

    // 2d) Anti-Shine / Matte Control on oily specular highlights
    if (uMatte > 0.01) {
      float spec = smoothstep(0.56, 0.86, luma(color)) * skinWeight * (0.68 + 0.32 * glowZone);
      vec3 matteRef = mix(bilateral * 0.88, color * 0.84, 0.35);
      color = mix(color, min(color, matteRef), uMatte * spec * 0.65);
      float yM = luma(color);
      color = mix(vec3(yM), color, 1.0 + uMatte * spec * 0.14);
    }
  }

  // 3) AI Under-Eye (Ojeras) Shadow-Weighted Lift & Color Neutralization
  if (uUnderEye > 0.01 && underEyeZone > 0.01) {
    float shadowFactor = 1.0 - smoothstep(0.48, 0.84, luma(color));
    float lift = uUnderEye * underEyeZone * shadowFactor * 0.26;
    vec3 lifted = color + vec3(lift * 1.06, lift * 0.99, lift * 0.86);
    color = mix(color, clamp(lifted, 0.0, 1.0), 0.88);
  }

  // 4) Natural Eye & Teeth Brightening (strictly inside AI eye & inner-mouth masks)
  if (uEyeBrighten > 0.01 && eyeTeethZone > 0.01) {
    float yE = luma(color);
    float maxC = max(color.r, max(color.g, color.b));
    float minC = min(color.r, min(color.g, color.b));
    float satE = (maxC - minC) / max(0.001, maxC);
    float whiteMask = smoothstep(0.32, 0.58, yE) * (1.0 - smoothstep(0.24, 0.48, satE));
    color += vec3(0.08, 0.09, 0.11) * (uEyeBrighten * eyeTeethZone * whiteMask);
    color += highFreq * (uEyeBrighten * 0.45 * eyeTeethZone);
    color = clamp(color, 0.0, 1.0);
  }

  // 4b) B612 Healthy Rosy Cheek & Natural Lip Glow
  if (uRosyBlush > 0.01) {
    if (cheekZone > 0.01) {
      vec3 peachBlush = vec3(0.95, 0.56, 0.54);
      color = mix(color, clamp(mix(color, peachBlush, 0.35), 0.0, 1.0), uRosyBlush * cheekZone * 0.24);
    }
    if (lipZone > 0.01) {
      vec3 roseLip = vec3(0.86, 0.38, 0.42);
      float lipAmt = uRosyBlush * lipZone * 0.28;
      color = mix(color, mix(color, roseLip, 0.52), lipAmt);
      float yL = luma(color);
      color = mix(vec3(yL), color, 1.0 + lipAmt * 0.35);
    }
    color = clamp(color, 0.0, 1.0);
  }

  // 5) Dimensional Editorial Studio Glow (damped smoothly when matte control is high)
  if (uStudioGlow > 0.01 && glowZone > 0.01) {
    float matteDamp = 1.0 - uMatte * 0.28;
    float g = uStudioGlow * glowZone * 0.18 * matteDamp;
    vec3 pearlGlow = vec3(1.0, 0.95, 0.89);
    color = clamp(color + pearlGlow * g * (0.45 + 0.55 * luma(color)), 0.0, 1.0);
  }

  // 6) Selective Micro-Sharpening reusing pre-sampled highFreq
  if (uDefinition > 0.01) {
    float detailMask = mix(1.0, 0.14, skinWeight);
    if (uHasFaceMask > 0.5 && fMask.a > 0.5 && fMask.r < 0.2) {
      detailMask = 1.35;
    }
    color = clamp(color + highFreq * (uDefinition * 1.15 * detailMask), 0.0, 1.0);
  }

  // 7) Filmic S-Curve Contrast & Midtone-Preserving Lighting / Warmth
  vec3 scurve = color * color * (3.0 - 2.0 * color);
  float sAmt = clamp(uDefinition * 0.16 - uSmoothness * 0.04, 0.0, 0.20);
  color = mix(color, scurve, sAmt);

  vec3 midBell = color * (1.0 - color) * 3.1 + 0.16;
  color = clamp(color + vec3(uBrightness * 0.54) * midBell, 0.0, 1.0);

  if (abs(uWarmth) > 0.001) {
    vec3 warmBell = color * (1.0 - color) * 2.8 + 0.22;
    color += vec3(uWarmth * 0.22, uWarmth * 0.08, -uWarmth * 0.15) * warmBell;
  }
  color = clamp(color, 0.0, 1.0);

  // 7b) Modern B612 / Editorial Color Filter Grading (applied before virtual BG compositing)
  color = applyColorFilter(color, uColorFilter, uFilterIntensity);

  // 8) AI Virtual Background Compositing
  float outAlpha = 1.0;
  if (uBgMode > 0.5 && uHasPersonMask > 0.5) {
    float pAlpha = samplePersonAlpha(vUv);

    if (uBgMode > 1.5 && uBgMode < 2.5) {
      // Mode 2: Transparent Cutout (only presenter's body & face over slides)
      outAlpha = pAlpha;
      color = mix(color * 1.04, color, pAlpha);
    } else {
      vec3 bgCol;
      if (uBgMode < 1.5) {
        vec2 mUv = vec2(uMirror > 0.5 ? (1.0 - vUv.x) : vUv.x, vUv.y);
        float blurPx = 4.5 + uBgBlur * 16.0;
        bgCol = sampleBokeh(uVideo, mUv, blurPx);
      } else if (uHasBgTex > 0.5) {
        float studioBlurPx = uBgBlur * 7.5;
        bgCol = sampleBokeh(uBgTex, vUv, studioBlurPx);
      } else {
        bgCol = vec3(0.07, 0.08, 0.11);
      }

      // Realistic Ambient Light-Wrap along soft hair/shoulder boundary
      float edgeBand = pAlpha * (1.0 - pAlpha) * 4.0;
      vec3 wrappedPerson = mix(color, mix(color, bgCol * 0.65 + uAmbientTint * 0.35, 0.28), edgeBand * 0.55);
      color = mix(bgCol, wrappedPerson, pAlpha);
    }
  }

  gl_FragColor = vec4(color, outAlpha);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function createTexture(gl: WebGLRenderingContext): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  // Initialize with a 1x1 dummy pixel so unbound samplers never trigger WebGL warnings
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array([0, 0, 0, 255])
  );
  return tex;
}

export class WebGLBeautyRenderer {
  public readonly canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private videoTex: WebGLTexture | null = null;
  private faceMaskTex: WebGLTexture | null = null;
  private personMaskTex: WebGLTexture | null = null;
  private bgTex: WebGLTexture | null = null;
  private faceMaskTexW = 0;
  private faceMaskTexH = 0;
  private personMaskTexW = 0;
  private personMaskTexH = 0;
  private lastFaceMaskVersion = -1;
  private lastPersonMaskVersion = -1;
  private lastBgSource: HTMLImageElement | HTMLCanvasElement | null = null;
  private locs: Record<string, WebGLUniformLocation | null> = {};

  constructor(width = 720, height = 405) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.initWebGL();
  }

  public isSupported(): boolean {
    return Boolean(this.gl && this.program);
  }

  private initWebGL() {
    const gl = this.canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!gl) return;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SHADER);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return;
    }

    gl.useProgram(prog);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    const posLoc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    this.gl = gl;
    this.program = prog;
    this.videoTex = createTexture(gl);
    this.faceMaskTex = createTexture(gl);
    this.personMaskTex = createTexture(gl);
    this.bgTex = createTexture(gl);

    const uniformNames = [
      'uVideo',
      'uFaceMask',
      'uPersonMask',
      'uBgTex',
      'uTexel',
      'uMirror',
      'uCropCenter',
      'uCropZoom',
      'uQuality',
      'uHasFaceMask',
      'uHasPersonMask',
      'uHasBgTex',
      'uBgMode',
      'uBgBlur',
      'uEdgeSoftness',
      'uAmbientTint',
      'uSmoothness',
      'uBlemish',
      'uUnderEye',
      'uStudioGlow',
      'uMatte',
      'uEyeBrighten',
      'uTextureKeep',
      'uRosyBlush',
      'uLowLightDenoise',
      'uBrightness',
      'uWarmth',
      'uDefinition',
      'uColorFilter',
      'uFilterIntensity',
    ];
    for (const name of uniformNames) {
      this.locs[name] = gl.getUniformLocation(prog, name);
    }

    gl.uniform1i(this.locs.uVideo, 0);
    gl.uniform1i(this.locs.uFaceMask, 1);
    gl.uniform1i(this.locs.uPersonMask, 2);
    gl.uniform1i(this.locs.uBgTex, 3);
  }

  public render(params: WebGLBeautyRenderParams): boolean {
    const gl = this.gl;
    if (!gl || !this.program) return false;
    if (params.video.readyState < 2 || !params.video.videoWidth || !params.video.videoHeight) {
      return false;
    }

    // Match aspect ratio capped at the active performance profile width (480 fluid / 720 ultra)
    const maxW = Math.max(240, params.maxWidth);
    const targetW = Math.min(maxW, params.video.videoWidth);
    const targetH = Math.max(
      240,
      Math.round((targetW * params.video.videoHeight) / params.video.videoWidth)
    );
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      gl.viewport(0, 0, targetW, targetH);
    }

    gl.useProgram(this.program);

    // Upload webcam frame
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, params.video);

    // Upload AI 468-landmark face mask only when redrawn (or when version omitted)
    if (params.hasFaceMask && params.faceMaskCanvas) {
      const fVerChanged =
        params.faceMaskVersion === undefined || params.faceMaskVersion !== this.lastFaceMaskVersion;
      if (fVerChanged) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.faceMaskTex);
        const fw = params.faceMaskCanvas.width;
        const fh = params.faceMaskCanvas.height;
        if (fw === this.faceMaskTexW && fh === this.faceMaskTexH) {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, params.faceMaskCanvas);
        } else {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, params.faceMaskCanvas);
          this.faceMaskTexW = fw;
          this.faceMaskTexH = fh;
        }
        if (params.faceMaskVersion !== undefined) {
          this.lastFaceMaskVersion = params.faceMaskVersion;
        }
      }
    }

    // Upload AI person segmentation mask only when updated (compact 1-byte LUMINANCE texture)
    if (
      params.hasPersonMask &&
      params.personMaskData &&
      params.personMaskWidth > 0 &&
      params.personMaskHeight > 0
    ) {
      const pVerChanged =
        params.personMaskVersion === undefined ||
        params.personMaskVersion !== this.lastPersonMaskVersion;
      if (pVerChanged) {
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, this.personMaskTex);
        if (
          params.personMaskWidth === this.personMaskTexW &&
          params.personMaskHeight === this.personMaskTexH
        ) {
          gl.texSubImage2D(
            gl.TEXTURE_2D,
            0,
            0,
            0,
            params.personMaskWidth,
            params.personMaskHeight,
            gl.LUMINANCE,
            gl.UNSIGNED_BYTE,
            params.personMaskData
          );
        } else {
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.LUMINANCE,
            params.personMaskWidth,
            params.personMaskHeight,
            0,
            gl.LUMINANCE,
            gl.UNSIGNED_BYTE,
            params.personMaskData
          );
          this.personMaskTexW = params.personMaskWidth;
          this.personMaskTexH = params.personMaskHeight;
        }
        if (params.personMaskVersion !== undefined) {
          this.lastPersonMaskVersion = params.personMaskVersion;
        }
      }
    }

    // Upload virtual studio background only when changed (saves bandwidth)
    const hasBgImg = Boolean(
      params.bgImage &&
        (params.bgImage instanceof HTMLCanvasElement ||
          (params.bgImage.complete && params.bgImage.naturalWidth > 0))
    );
    if (hasBgImg && params.bgImage && params.bgImage !== this.lastBgSource) {
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, params.bgImage);
      this.lastBgSource = params.bgImage;
    }

    const bgModeNum =
      params.bgMode === 'blur'
        ? 1
        : params.bgMode === 'transparent'
          ? 2
          : params.bgMode === 'preset' || params.bgMode === 'custom'
            ? 3
            : 0;

    gl.uniform2f(this.locs.uTexel, 1 / targetW, 1 / targetH);
    gl.uniform1f(this.locs.uMirror, params.mirror ? 1.0 : 0.0);
    const cropCenter = params.cropCenter ?? [0.5, 0.5];
    const cropZoom = Math.max(1.0, Math.min(1.8, params.cropZoom ?? 1.0));
    gl.uniform2f(this.locs.uCropCenter, cropCenter[0], cropCenter[1]);
    gl.uniform1f(this.locs.uCropZoom, cropZoom);
    gl.uniform1f(this.locs.uQuality, params.quality >= 1 ? 1.0 : 0.0);
    gl.uniform1f(this.locs.uHasFaceMask, params.hasFaceMask ? 1.0 : 0.0);
    gl.uniform1f(this.locs.uHasPersonMask, params.hasPersonMask ? 1.0 : 0.0);
    gl.uniform1f(this.locs.uHasBgTex, hasBgImg ? 1.0 : 0.0);
    gl.uniform1f(this.locs.uBgMode, bgModeNum);
    gl.uniform1f(this.locs.uBgBlur, Math.max(0, Math.min(1, params.bgBlur / 100)));
    gl.uniform1f(this.locs.uEdgeSoftness, Math.max(0, Math.min(1, params.edgeSoftness / 100)));
    gl.uniform3f(
      this.locs.uAmbientTint,
      params.ambientTint[0],
      params.ambientTint[1],
      params.ambientTint[2]
    );

    const b = params.beauty;
    gl.uniform1f(this.locs.uSmoothness, Math.max(0, Math.min(1, b.smoothness / 100)));
    gl.uniform1f(this.locs.uBlemish, Math.max(0, Math.min(1, b.blemishReduce / 100)));
    gl.uniform1f(this.locs.uUnderEye, Math.max(0, Math.min(1, b.underEyeLift / 100)));
    gl.uniform1f(this.locs.uStudioGlow, Math.max(0, Math.min(1, b.studioGlow / 100)));
    gl.uniform1f(this.locs.uMatte, Math.max(0, Math.min(1, b.matteControl / 100)));
    gl.uniform1f(this.locs.uEyeBrighten, Math.max(0, Math.min(1, b.eyeBrighten / 100)));
    gl.uniform1f(this.locs.uTextureKeep, Math.max(0, Math.min(1, b.skinTextureKeep / 100)));
    gl.uniform1f(this.locs.uRosyBlush, Math.max(0, Math.min(1, b.rosyBlush / 100)));
    gl.uniform1f(this.locs.uLowLightDenoise, Math.max(0, Math.min(1, b.lowLightDenoise / 100)));
    gl.uniform1f(this.locs.uBrightness, Math.max(-0.25, Math.min(0.35, b.brightness / 100)));
    gl.uniform1f(this.locs.uWarmth, Math.max(-0.2, Math.min(0.3, b.warmth / 100)));
    gl.uniform1f(this.locs.uDefinition, Math.max(0, Math.min(1, b.definition / 100)));
    gl.uniform1f(this.locs.uColorFilter, getColorFilterIndex(b.colorFilter));
    gl.uniform1f(this.locs.uFilterIntensity, Math.max(0, Math.min(1, b.filterIntensity / 100)));

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    return true;
  }

  public dispose() {
    const gl = this.gl;
    if (!gl) return;
    if (this.videoTex) gl.deleteTexture(this.videoTex);
    if (this.faceMaskTex) gl.deleteTexture(this.faceMaskTex);
    if (this.personMaskTex) gl.deleteTexture(this.personMaskTex);
    if (this.bgTex) gl.deleteTexture(this.bgTex);
    if (this.program) gl.deleteProgram(this.program);
    this.faceMaskTexW = 0;
    this.faceMaskTexH = 0;
    this.personMaskTexW = 0;
    this.personMaskTexH = 0;
    this.lastFaceMaskVersion = -1;
    this.lastPersonMaskVersion = -1;
    this.gl = null;
    this.program = null;
  }
}
