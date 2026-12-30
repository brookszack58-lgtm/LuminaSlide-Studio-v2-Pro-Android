import {
  getColorFilterIndex,
  type CameraBeautySettings,
  type PhotoAvatarBgMode,
} from './cameraBeauty';
import {
  DEFAULT_PHOTO_FACE_ANCHORS,
  type AvatarRigState,
  type PhotoFaceAnchors,
} from './photoAvatarMath';

export interface PhotoAvatarRenderParams {
  rig: AvatarRigState;
  breath: number;
  bgMode: PhotoAvatarBgMode;
  bgImage: HTMLImageElement | null;
  bgBlur: number;
  virtualBgMode: 'none' | 'blur' | 'transparent' | 'preset' | 'custom';
  beauty: CameraBeautySettings;
}

const BG_VERT_SHADER = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
}
`;

const BG_FRAG_SHADER = `
precision mediump float;
varying vec2 vUv;
uniform float uBgMode;
uniform sampler2D uBgTex;
uniform vec2 uBgScale;
uniform vec2 uBgTexel;
uniform float uBgBlur;

void main() {
  if (uBgMode < 1.5) {
    // Rich dark obsidian & warm studio gold vignette
    vec2 d = vUv - vec2(0.5, 0.42);
    float r = length(d * vec2(1.0, 1.25));
    vec3 center = vec3(0.155, 0.140, 0.125);
    vec3 mid = vec3(0.075, 0.082, 0.102);
    vec3 edge = vec3(0.038, 0.042, 0.056);
    vec3 col = mix(center, mid, smoothstep(0.0, 0.52, r));
    col = mix(col, edge, smoothstep(0.45, 0.95, r));
    float halo = exp(-dot(d * vec2(1.3, 1.6), d * vec2(1.3, 1.6)) * 3.8);
    col += vec3(0.095, 0.068, 0.028) * halo;
    gl_FragColor = vec4(col, 1.0);
    return;
  }

  vec2 uv = (vUv - 0.5) * uBgScale + 0.5;
  vec3 col = texture2D(uBgTex, clamp(uv, 0.002, 0.998)).rgb;
  if (uBgBlur > 0.05) {
    vec2 stepUv = uBgTexel * (1.2 + uBgBlur * 4.5);
    vec3 blur = col * 0.28;
    blur += texture2D(uBgTex, clamp(uv + vec2(stepUv.x, 0.0), 0.002, 0.998)).rgb * 0.18;
    blur += texture2D(uBgTex, clamp(uv - vec2(stepUv.x, 0.0), 0.002, 0.998)).rgb * 0.18;
    blur += texture2D(uBgTex, clamp(uv + vec2(0.0, stepUv.y), 0.002, 0.998)).rgb * 0.18;
    blur += texture2D(uBgTex, clamp(uv - vec2(0.0, stepUv.y), 0.002, 0.998)).rgb * 0.18;
    col = blur;
  }
  // Subtle depth separation vignette behind avatar (ascending smoothstep edges for GLSL ES 1.00)
  float vig = 1.0 - smoothstep(0.22, 0.95, length((vUv - 0.5) * vec2(1.1, 1.15)));
  col *= mix(0.72, 1.0, vig);
  gl_FragColor = vec4(col, 1.0);
}
`;

const AVATAR_VERT_SHADER = `
precision mediump float;
attribute vec2 aUv;

uniform vec2 uPhotoCropScale;
uniform float uOverscan;
uniform float uPhotoAspect;
uniform float uCanvasAspect;

uniform vec2 uFaceCenter;
uniform vec2 uFaceRadius;
uniform vec2 uNoseTip;
uniform vec2 uLeftEye;
uniform vec2 uRightEye;
uniform float uLeftBrowY;
uniform float uRightBrowY;
uniform vec2 uMouthCenter;
uniform vec2 uMouthRadius;
uniform float uNeckY;

uniform float uYaw;
uniform float uPitch;
uniform float uRoll;
uniform vec2 uTranslate;
uniform float uBreath;
uniform float uJawOpen;
uniform float uMouthPucker;
uniform float uMouthFunnel;
uniform float uMouthWide;
uniform float uSmile;
uniform float uBrowUp;
uniform float uBrowDown;

varying vec2 vPhotoUv;

void main() {
  vPhotoUv = aUv;

  // Local facial vertex rigging in portrait UV space (0,0 = top-left)
  vec2 uv = aUv;

  // Natural chin & lower-jaw silhouette descent (coordinated with fragment anatomical lip-parting)
  float jawStart = uMouthCenter.y + max(0.006, uMouthRadius.y * 0.35);
  float jawEnd = uMouthCenter.y + max(0.032, uMouthRadius.y * 1.85);
  float jawRegion = smoothstep(jawStart, jawEnd, aUv.y);
  float jx = (aUv.x - uMouthCenter.x) / max(0.06, uFaceRadius.x * 0.82);
  float jawHoriz = exp(-(jx * jx) * 0.85);
  float jfLo = min(uMouthCenter.y + uFaceRadius.y * 0.64, uNeckY + 0.04);
  float jfHi = max(jfLo + 0.03, uNeckY + 0.11);
  float jawFalloff = 1.0 - smoothstep(jfLo, jfHi, aUv.y);
  // Gentle, natural chin follow-through coordinated with fragment lip-parting (never over-stretches jaw)
  uv.y += uJawOpen * max(0.014, uFaceRadius.y * 0.075) * jawRegion * jawHoriz * jawFalloff;

  // Subtle vowel corner shaping (keeps corners clean and well-ordered)
  float mDx = (aUv.x - uMouthCenter.x) / max(0.04, uMouthRadius.x);
  float mDy = (aUv.y - uMouthCenter.y) / max(0.025, uMouthRadius.y * 2.2);
  float mc = abs(mDx) - 0.88;
  float cornerMask = exp(-(mc * mc) * 3.2) * exp(-mDy * mDy * 1.8);
  uv.y -= uSmile * 0.010 * cornerMask;
  float cornerWidthShift = (uSmile * 0.006 + uMouthWide * 0.005) - (uMouthPucker * 0.007 + uMouthFunnel * 0.006);
  uv.x += sign(mDx) * cornerWidthShift * cornerMask;

  // Subtle cheek lift on genuine smile
  float lcDx = (aUv.x - (uMouthCenter.x - uFaceRadius.x * 0.42)) / max(0.05, uFaceRadius.x * 0.36);
  float rcDx = (aUv.x - (uMouthCenter.x + uFaceRadius.x * 0.42)) / max(0.05, uFaceRadius.x * 0.36);
  float cDy = (aUv.y - (uMouthCenter.y - uFaceRadius.y * 0.22)) / max(0.04, uFaceRadius.y * 0.28);
  float cheekMask = exp(-(lcDx * lcDx + cDy * cDy)) + exp(-(rcDx * rcDx + cDy * cDy));
  uv.y -= uSmile * 0.007 * cheekMask;

  // Eyebrow lift / furrow
  float browDelta = (uBrowUp - uBrowDown * 0.65) * 0.020;
  float lbx = (aUv.x - uLeftEye.x) / max(0.04, uFaceRadius.x * 0.36);
  float lby = (aUv.y - uLeftBrowY) / 0.045;
  float lBrowMask = exp(-(lbx * lbx + lby * lby));
  float rbx = (aUv.x - uRightEye.x) / max(0.04, uFaceRadius.x * 0.36);
  float rby = (aUv.y - uRightBrowY) / 0.045;
  float rBrowMask = exp(-(rbx * rbx + rby * rby));
  uv.y -= browDelta * (lBrowMask + rBrowMask);

  // Subtle chest/shoulder breathing
  float shoulderMask = smoothstep(uNeckY - 0.08, 1.0, aUv.y);
  uv.y -= uBreath * shoulderMask;

  // Smooth 3D relief depth z (head dome + nose protrusion + cheek contour)
  vec2 hd = (uv - uFaceCenter) / max(vec2(0.08), uFaceRadius);
  float headDome = 0.16 * exp(-dot(hd, hd) * 1.25);
  vec2 nd = (uv - uNoseTip) / max(vec2(0.04), uFaceRadius * vec2(0.28, 0.38));
  float noseRelief = 0.13 * exp(-dot(nd, nd) * 1.7);
  float cheekRelief = 0.06 * exp(-dot(hd * vec2(0.85, 1.1), hd * vec2(0.85, 1.1)) * 0.9);
  float z = headDome + noseRelief + cheekRelief;

  // Keep shoulders anchored while head rotates freely in 2.5D (ascending smoothstep edges)
  float hwLo = max(0.05, uNeckY - 0.05);
  float hwHi = hwLo + 0.21;
  float headWeight = 1.0 - smoothstep(hwLo, hwHi, aUv.y);
  float motionWeight = 0.16 + 0.84 * headWeight;

  float yaw = uYaw * motionWeight;
  float pitch = uPitch * motionWeight;
  float roll = uRoll * motionWeight;

  // Rotate around face center in aspect-corrected space
  vec3 p = vec3((uv.x - uFaceCenter.x) * uPhotoAspect, -(uv.y - uFaceCenter.y), z);

  // Roll (Z axis)
  float cr = cos(roll);
  float sr = sin(roll);
  p.xy = mat2(cr, -sr, sr, cr) * p.xy;

  // Pitch (X axis)
  float cp = cos(pitch);
  float sp = sin(pitch);
  p.yz = mat2(cp, -sp, sp, cp) * p.yz;

  // Yaw (Y axis)
  float cy = cos(yaw);
  float sy = sin(yaw);
  p.xz = mat2(cy, sy, -sy, cy) * p.xz;

  // Normalized perspective projection (rest pose 0,0,0 -> exact identity, zero distortion!)
  float D = 2.6;
  float persp = D / max(0.8, D - p.z);
  float persp0 = D / max(0.8, D - z);
  vec2 proj = p.xy * (persp / persp0);

  vec2 outUv;
  outUv.x = (proj.x / max(0.2, uPhotoAspect)) + uFaceCenter.x + uTranslate.x * motionWeight;
  outUv.y = -proj.y + uFaceCenter.y + uTranslate.y * motionWeight;

  // Map portrait UV into output canvas aspect cleanly (cover-crop + subtle overscan when opaque)
  vec2 centered = outUv - vec2(0.5);
  centered.x = centered.x * uPhotoCropScale.x * uOverscan;
  centered.y = centered.y * uPhotoCropScale.y * uOverscan;

  gl_Position = vec4(centered.x * 2.0, -centered.y * 2.0, 0.0, 1.0);
}
`;

const AVATAR_FRAG_SHADER = `
precision mediump float;
varying vec2 vPhotoUv;

uniform sampler2D uPhoto;
uniform float uHasCutout;

uniform vec2 uFaceRadius;
uniform vec2 uLeftEye;
uniform vec2 uLeftEyeR;
uniform vec2 uRightEye;
uniform vec2 uRightEyeR;
uniform vec2 uMouthCenter;
uniform vec2 uMouthRadius;

uniform float uBlinkL;
uniform float uBlinkR;
uniform float uEyeGazeX;
uniform float uEyeGazeY;
uniform float uJawOpen;
uniform float uMouthPucker;
uniform float uMouthFunnel;
uniform float uMouthWide;
uniform float uYaw;
uniform float uPitch;
uniform float uBrightness;
uniform float uWarmth;
uniform float uColorFilter;
uniform float uFilterIntensity;

vec3 applyColorFilter(vec3 col, float filterId, float intensity) {
  if (filterId < 0.5 || intensity <= 0.001) return col;
  vec3 target = col;
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  if (filterId < 1.5) {
    target = col * vec3(1.06, 1.0, 0.99) + vec3(0.02, 0.0, 0.0);
  } else if (filterId < 2.5) {
    target = mix(col, vec3(luma) * vec3(1.05, 1.02, 0.96) + 0.03, 0.4);
  } else if (filterId < 3.5) {
    target = col * vec3(1.09, 1.02, 0.90);
  } else if (filterId < 4.5) {
    target = mix(vec3(luma), col * vec3(0.96, 1.01, 1.06), 0.85) + 0.015;
  } else if (filterId < 5.5) {
    target = mix(col * vec3(0.90, 1.02, 1.08), col * vec3(1.08, 1.01, 0.94), smoothstep(0.25, 0.72, luma));
  } else if (filterId < 6.5) {
    target = mix(vec3(luma), col, 1.24);
  } else {
    float bw = clamp((luma - 0.5) * 1.15 + 0.5, 0.0, 1.0);
    target = vec3(bw);
  }
  return mix(col, clamp(target, 0.0, 1.0), intensity);
}

// Live iris/pupil gaze UV shift inside each eye socket (outer eyelids stay locked)
vec2 applyEyeGazeUv(vec2 uv, vec2 eyeCenter, vec2 eyeR, float blinkAmount) {
  if (abs(uEyeGazeX) < 0.01 && abs(uEyeGazeY) < 0.01) return uv;
  vec2 d = (uv - eyeCenter) / max(vec2(0.01), eyeR * vec2(1.08, 1.12));
  float dist = length(d);
  if (dist >= 0.95) return uv;
  float mask = (1.0 - smoothstep(0.32, 0.94, dist)) * (1.0 - smoothstep(0.2, 0.75, blinkAmount));
  vec2 shift = vec2(uEyeGazeX * eyeR.x * 0.32, uEyeGazeY * eyeR.y * 0.28) * mask;
  return clamp(uv - shift, 0.002, 0.998);
}

// Natural skin-matched eyelid blink avoiding dark eyebrow contamination
vec4 sampleEyeBlink(vec4 base, vec2 eyeCenter, vec2 eyeR, float blinkAmount) {
  if (blinkAmount <= 0.02) return base;
  vec2 d = (vPhotoUv - eyeCenter) / max(vec2(0.01), eyeR * vec2(1.20, 1.38));
  float dist = length(d);
  float ovalMask = 1.0 - smoothstep(0.66, 1.04, dist);
  if (ovalMask <= 0.001) return base;

  // Closing eyelid sweeps naturally from upper lid downward with gentle arch
  float archCurve = d.x * d.x * 0.14;
  float sweepY = mix(-1.08, 0.88, blinkAmount) - archCurve;
  float lidCover = 1.0 - smoothstep(sweepY - 0.22, sweepY + 0.14, d.y);
  float mask = ovalMask * lidCover;

  // Sample BOTH immediate upper eyelid skin and clean under-eye cheek skin; prefer brighter clean skin
  vec2 aboveUv = clamp(vec2(vPhotoUv.x, eyeCenter.y - eyeR.y * 1.12), 0.005, 0.995);
  vec2 belowUv = clamp(vec2(eyeCenter.x + (vPhotoUv.x - eyeCenter.x) * 0.4, eyeCenter.y + eyeR.y * 1.85), 0.005, 0.995);
  vec3 aboveSkin = texture2D(uPhoto, aboveUv).rgb;
  vec3 belowSkin = texture2D(uPhoto, belowUv).rgb;
  float lAbove = dot(aboveSkin, vec3(0.299, 0.587, 0.114));
  float lBelow = dot(belowSkin, vec3(0.299, 0.587, 0.114));
  // If upper sample hits dark eyebrow hair, blend cleanly toward cheek skin tone
  float browAvoid = smoothstep(0.03, 0.20, lBelow - lAbove);
  vec3 cleanSkin = mix(aboveSkin, belowSkin, 0.35 + browAvoid * 0.60);

  // Subtle 3D rounded eyelid shading (slightly warmer center highlight, soft crease shadow near top)
  float lidDome = 0.92 + 0.09 * (1.0 - clamp(abs(d.y + 0.15), 0.0, 1.0));
  vec3 lidColor = cleanSkin * lidDome;

  // Delicate curved lash line at the closing eyelid edge
  float lt = (d.y - sweepY) * 5.8;
  float lashLine = exp(-(lt * lt)) * ovalMask * smoothstep(0.16, 0.55, blinkAmount);
  vec3 rgb = mix(base.rgb, lidColor, mask * 0.95);
  rgb = mix(rgb, cleanSkin * 0.28, lashLine * 0.68);
  return vec4(rgb, base.a);
}

void main() {
  vec2 edge = smoothstep(vec2(0.0), vec2(0.018), vPhotoUv) *
              smoothstep(vec2(0.0), vec2(0.018), vec2(1.0) - vPhotoUv);
  float boundsAlpha = edge.x * edge.y;
  if (boundsAlpha <= 0.001) discard;

  // 1) True Anatomical Lip-Parting UV Remapping:
  //    Parts the REAL upper and lower lips apart cleanly instead of stamping an oval on top of them!
  vec2 sampleUv = vPhotoUv;
  float apertureMask = 0.0;
  float innerRimShadow = 0.0;
  float mouthVy = 0.0;
  float mouthNx = 0.0;

  if (uJawOpen > 0.02) {
    // Keep inner lip opening neatly tucked inside the real lip corners (never wider than the lips)
    float widthMod = clamp(0.76 + uMouthWide * 0.10 - uMouthFunnel * 0.22 - uMouthPucker * 0.18, 0.48, 0.88);
    float mouthHalfW = max(0.026, uMouthRadius.x * widthMod);
    float nx = (vPhotoUv.x - uMouthCenter.x) / mouthHalfW;
    mouthNx = nx;

    float nxFade = 1.0 - smoothstep(0.84, 1.32, abs(nx));
    if (nxFade > 0.001) {
      float t = clamp(1.0 - nx * nx, 0.0, 1.0);
      // Clean, tidy almond-oval lip arch that pinches smoothly into natural mouth corners
      float arch = t * t;
      float cupid = 0.08 * exp(-(nx * nx) * 14.0);
      // Compact, natural conversational mouth span (~13.5%–17% of face half-height, never cavern-like)
      float baseOpenSpan = min(uFaceRadius.y * 0.17, max(uFaceRadius.y * 0.135, uMouthRadius.x * 0.44));
      float vowelHeightMod = 1.0 + uMouthFunnel * 0.14 - uMouthWide * 0.06;
      float openTotal = uJawOpen * baseOpenSpan * vowelHeightMod;
      // Upper lip stays nearly anchored; lower lip carries ~88% of the drop cleanly
      float upperLift = openTotal * 0.12 * arch * (1.0 - cupid);
      float lowerDrop = openTotal * 0.88 * arch;
      float upperEdge = uMouthCenter.y - upperLift;
      float lowerEdge = uMouthCenter.y + lowerDrop;

      if (vPhotoUv.y < upperEdge) {
        // Above opening: gentle upper-lip lift preserving cupid's bow
        float distUp = upperEdge - vPhotoUv.y;
        float upFade = 1.0 - smoothstep(0.0, max(0.024, uFaceRadius.y * 0.12), distUp);
        sampleUv.y = vPhotoUv.y + upperLift * upFade * nxFade;
        innerRimShadow = (1.0 - smoothstep(0.0, max(0.0035, openTotal * 0.24), distUp)) * arch * smoothstep(0.04, 0.18, uJawOpen);
      } else if (vPhotoUv.y > lowerEdge) {
        // Below opening: carry the REAL lower lip rigidly 1:1 (zero squishing!), then ease smoothly into chin skin
        float distDn = vPhotoUv.y - lowerEdge;
        float lowerLipBand = max(0.014, uFaceRadius.y * 0.075);
        float dnFade = 1.0 - smoothstep(lowerLipBand, max(lowerLipBand + 0.042, uFaceRadius.y * 0.42), distDn);
        sampleUv.y = vPhotoUv.y - lowerDrop * dnFade * nxFade;
        innerRimShadow = (1.0 - smoothstep(0.0, max(0.004, openTotal * 0.25), distDn)) * arch * smoothstep(0.04, 0.18, uJawOpen);
      } else {
        // Inside the parted lip aperture
        float span = max(0.0018, lowerEdge - upperEdge);
        mouthVy = clamp((vPhotoUv.y - upperEdge) / span, 0.0, 1.0);
        float aa = max(0.0015, openTotal * 0.09);
        float inTop = smoothstep(upperEdge - aa, upperEdge + aa, vPhotoUv.y);
        float inBot = 1.0 - smoothstep(lowerEdge - aa, lowerEdge + aa, vPhotoUv.y);
        float inX = 1.0 - smoothstep(0.84, 1.0, abs(nx));
        apertureMask = inTop * inBot * inX * smoothstep(0.02, 0.09, uJawOpen);
      }
    }
  }

  // 2) Live Eye Gaze UV shift (moves irises naturally inside eye sockets)
  sampleUv = applyEyeGazeUv(sampleUv, uLeftEye, uLeftEyeR, uBlinkL);
  sampleUv = applyEyeGazeUv(sampleUv, uRightEye, uRightEyeR, uBlinkR);

  vec4 tex = texture2D(uPhoto, clamp(sampleUv, 0.001, 0.999));
  float alpha = uHasCutout > 0.5 ? tex.a * boundsAlpha : boundsAlpha;
  if (alpha <= 0.01) discard;

  // Soft anatomical lip-crease ambient occlusion along parted lip rims
  if (innerRimShadow > 0.001) {
    tex.rgb = mix(tex.rgb, tex.rgb * vec3(0.78, 0.68, 0.68), innerRimShadow * 0.36);
  }

  // 3) Clean, Restrained Oral Cavity + Subtle Recessed Upper Teeth inside the parted lips
  if (apertureMask > 0.001) {
    vec2 skinRefUv = clamp(vec2(uMouthCenter.x, uMouthCenter.y - uMouthRadius.y * 2.1), 0.01, 0.99);
    vec2 lipRefUv = clamp(vec2(uMouthCenter.x, uMouthCenter.y + uMouthRadius.y * 0.38), 0.01, 0.99);
    vec3 skinRef = texture2D(uPhoto, skinRefUv).rgb;
    vec3 lipRef = texture2D(uPhoto, lipRefUv).rgb;
    float faceLuma = clamp(dot(skinRef, vec3(0.299, 0.587, 0.114)), 0.24, 0.88);

    // Clean, deep oral cavity matched to photo exposure + natural corner shadowing
    float cornerDepth = 1.0 - 0.60 * clamp(mouthNx * mouthNx, 0.0, 1.0);
    vec3 deepCavity = vec3(0.055, 0.016, 0.020) * (0.52 + 0.50 * faceLuma);
    // Very subtle dark warm interior depth near lower center only on clearer vowels (never bright pink)
    float tongueY = smoothstep(0.62, 0.94, mouthVy);
    float tongueX = 1.0 - smoothstep(0.22, 0.68, abs(mouthNx));
    vec3 tongueCol = mix(deepCavity, lipRef * vec3(0.36, 0.22, 0.24), 0.45);
    vec3 cavity = mix(deepCavity, tongueCol, tongueY * tongueX * smoothstep(0.35, 0.72, uJawOpen));

    // Subtle, tidy recessed upper teeth tucked right behind the upper lip edge
    float teethVy = mouthVy + mouthNx * mouthNx * 0.10;
    float teethTop = smoothstep(0.04, 0.17, teethVy);
    float teethBot = 1.0 - smoothstep(0.24, 0.37, teethVy);
    float teethX = 1.0 - smoothstep(0.34, 0.68, abs(mouthNx));
    float teethMask = teethTop * teethBot * teethX * smoothstep(0.14, 0.36, uJawOpen);
    // Soft upper-lip cast shadow & natural photo-matched tooth luminance (never stark white)
    float upperCastShadow = 0.56 + 0.44 * smoothstep(0.05, 0.28, mouthVy);
    float incisorShade = 0.95 + 0.05 * cos(mouthNx * 16.0);
    vec3 teethBase = mix(vec3(0.86, 0.83, 0.78), skinRef * 0.65 + vec3(0.35), 0.30);
    vec3 teethCol = teethBase * clamp(faceLuma * 1.04, 0.38, 0.82) * upperCastShadow * (0.62 + 0.38 * cornerDepth) * incisorShade;

    vec3 inner = mix(cavity, teethCol, teethMask * 0.74);

    // Seamless vermilion inner-lip edge blend for an orderly, natural outline
    float edgeLip = (1.0 - smoothstep(0.0, 0.14, mouthVy)) + smoothstep(0.84, 1.0, mouthVy);
    inner = mix(inner, lipRef * 0.52, clamp(edgeLip, 0.0, 1.0) * 0.52);

    tex.rgb = mix(tex.rgb, inner, apertureMask * 0.95);
  }

  // 4) Natural skin-matched left & right eyelid blinks
  tex = sampleEyeBlink(tex, uLeftEye, uLeftEyeR, uBlinkL);
  tex = sampleEyeBlink(tex, uRightEye, uRightEyeR, uBlinkR);

  // Subtle 3D directional studio relighting reacting to head yaw/pitch
  float relight = ((vPhotoUv.x - 0.5) * uYaw * 0.24 - (vPhotoUv.y - 0.42) * uPitch * 0.18);
  vec3 col = tex.rgb * (1.0 + clamp(relight, -0.065, 0.065));

  // Studio brightness & warmth
  col *= 1.0 + uBrightness * 0.008;
  col.r *= 1.0 + uWarmth * 0.006;
  col.b *= 1.0 - uWarmth * 0.005;

  // Match active modern color grading filter
  col = applyColorFilter(clamp(col, 0.0, 1.0), uColorFilter, clamp(uFilterIntensity * 0.01, 0.0, 1.0));
  vec3 finalCol = clamp(col, 0.0, 1.0);

  // Premultiplied alpha output for rock-solid WebGL -> Canvas 2D drawImage on Android WebView
  gl_FragColor = vec4(finalCol * alpha, alpha);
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

function createProgram(
  gl: WebGLRenderingContext,
  vsSrc: string,
  fsSrc: string
): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

const GRID_SEGMENTS = 48;

export class PhotoAvatarRenderer {
  public canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;

  private bgProgram: WebGLProgram | null = null;
  private bgQuadBuf: WebGLBuffer | null = null;
  private bgLocs: Record<string, WebGLUniformLocation | null> = {};
  private bgAttrPos = -1;

  private avatarProgram: WebGLProgram | null = null;
  private meshUvBuf: WebGLBuffer | null = null;
  private meshIdxBuf: WebGLBuffer | null = null;
  private meshIndexCount = 0;
  private avatarLocs: Record<string, WebGLUniformLocation | null> = {};
  private avatarAttrUv = -1;

  private photoTex: WebGLTexture | null = null;
  private bgTex: WebGLTexture | null = null;
  private lastBgSrc = '';

  private photoImg: HTMLImageElement | null = null;
  private photoAspect = 1;
  private hasCutoutAlpha = false;
  private anchors: PhotoFaceAnchors = { ...DEFAULT_PHOTO_FACE_ANCHORS };
  private photoLoaded = false;

  constructor(width = 640, height = 480) {
    if (typeof document === 'undefined') {
      this.canvas = null as unknown as HTMLCanvasElement;
      return;
    }
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;

    try {
      const gl = this.canvas.getContext('webgl', {
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
        premultipliedAlpha: true,
      });
      if (gl) {
        this.gl = gl;
        this.canvas.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          this.switchToFallback2D();
        });
        this.initGl(gl);
      } else {
        this.ctx2d = this.canvas.getContext('2d');
      }
    } catch {
      this.gl = null;
      this.ctx2d = this.canvas.getContext('2d');
    }
  }

  private switchToFallback2D() {
    this.gl = null;
    this.bgProgram = null;
    this.avatarProgram = null;
    this.photoTex = null;
    this.bgTex = null;
    if (typeof document === 'undefined') return;
    const fallbackCanvas = document.createElement('canvas');
    fallbackCanvas.width = this.canvas?.width || 640;
    fallbackCanvas.height = this.canvas?.height || 480;
    this.canvas = fallbackCanvas;
    this.ctx2d = fallbackCanvas.getContext('2d');
  }

  private initGl(gl: WebGLRenderingContext) {
    this.bgProgram = createProgram(gl, BG_VERT_SHADER, BG_FRAG_SHADER);
    this.avatarProgram = createProgram(gl, AVATAR_VERT_SHADER, AVATAR_FRAG_SHADER);
    if (!this.bgProgram || !this.avatarProgram) {
      console.warn('[PhotoAvatarRenderer] WebGL shader link failed; falling back to fresh Canvas 2D');
      this.switchToFallback2D();
      return;
    }

    // Background fullscreen quad
    this.bgQuadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bgQuadBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    this.bgAttrPos = gl.getAttribLocation(this.bgProgram, 'aPos');
    for (const name of ['uBgMode', 'uBgTex', 'uBgScale', 'uBgTexel', 'uBgBlur']) {
      this.bgLocs[name] = gl.getUniformLocation(this.bgProgram, name);
    }

    // 48x48 portrait mesh (2,401 vertices, 13,824 indices) uploaded ONCE
    const cols = GRID_SEGMENTS + 1;
    const uvs = new Float32Array(cols * cols * 2);
    let ptr = 0;
    for (let y = 0; y <= GRID_SEGMENTS; y++) {
      const v = y / GRID_SEGMENTS;
      for (let x = 0; x <= GRID_SEGMENTS; x++) {
        uvs[ptr++] = x / GRID_SEGMENTS;
        uvs[ptr++] = v;
      }
    }

    const indices = new Uint16Array(GRID_SEGMENTS * GRID_SEGMENTS * 6);
    let idx = 0;
    for (let y = 0; y < GRID_SEGMENTS; y++) {
      for (let x = 0; x < GRID_SEGMENTS; x++) {
        const i0 = y * cols + x;
        const i1 = i0 + 1;
        const i2 = i0 + cols;
        const i3 = i2 + 1;
        indices[idx++] = i0;
        indices[idx++] = i2;
        indices[idx++] = i1;
        indices[idx++] = i1;
        indices[idx++] = i2;
        indices[idx++] = i3;
      }
    }
    this.meshIndexCount = indices.length;

    this.meshUvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.meshUvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, uvs, gl.STATIC_DRAW);

    this.meshIdxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.meshIdxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    this.avatarAttrUv = gl.getAttribLocation(this.avatarProgram, 'aUv');
    for (const name of [
      'uPhoto',
      'uHasCutout',
      'uPhotoCropScale',
      'uOverscan',
      'uPhotoAspect',
      'uCanvasAspect',
      'uFaceCenter',
      'uFaceRadius',
      'uNoseTip',
      'uLeftEye',
      'uLeftEyeR',
      'uRightEye',
      'uRightEyeR',
      'uLeftBrowY',
      'uRightBrowY',
      'uMouthCenter',
      'uMouthRadius',
      'uNeckY',
      'uYaw',
      'uPitch',
      'uRoll',
      'uTranslate',
      'uBreath',
      'uJawOpen',
      'uMouthPucker',
      'uMouthFunnel',
      'uMouthWide',
      'uSmile',
      'uBrowUp',
      'uBrowDown',
      'uBlinkL',
      'uBlinkR',
      'uEyeGazeX',
      'uEyeGazeY',
      'uBrightness',
      'uWarmth',
      'uColorFilter',
      'uFilterIntensity',
    ]) {
      this.avatarLocs[name] = gl.getUniformLocation(this.avatarProgram, name);
    }

    this.photoTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.photoTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.bgTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  public hasPhoto(): boolean {
    return this.photoLoaded && Boolean(this.photoImg);
  }

  public setPhoto(img: HTMLImageElement, anchors: PhotoFaceAnchors, hasCutoutAlpha: boolean) {
    this.photoImg = img;
    this.anchors = anchors;
    this.hasCutoutAlpha = hasCutoutAlpha;
    this.photoAspect = Math.max(0.4, (img.naturalWidth || img.width || 1) / Math.max(1, img.naturalHeight || img.height || 1));
    this.photoLoaded = Boolean((img.naturalWidth || img.width) > 0);

    const gl = this.gl;
    if (gl && !gl.isContextLost() && this.photoTex && this.photoLoaded) {
      try {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.photoTex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      } catch {
        this.switchToFallback2D();
      }
    }
  }

  public clearPhoto() {
    this.photoImg = null;
    this.photoLoaded = false;
    this.hasCutoutAlpha = false;
    this.anchors = { ...DEFAULT_PHOTO_FACE_ANCHORS };
  }

  public render(params: PhotoAvatarRenderParams): boolean {
    if (!this.canvas || !this.photoLoaded || !this.photoImg) {
      return false;
    }

    const gl = this.gl;
    if (!gl || gl.isContextLost() || !this.bgProgram || !this.avatarProgram || !this.photoTex) {
      if (gl && gl.isContextLost()) {
        this.switchToFallback2D();
      }
      return this.renderFallback2D(params);
    }

    const w = this.canvas.width;
    const h = this.canvas.height;
    const canvasAspect = w / Math.max(1, h);

    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);

    const effectiveBgTransparent =
      params.bgMode === 'transparent' ||
      (params.bgMode === 'virtual-bg' && params.virtualBgMode === 'transparent');

    // 1) Draw background pass (skipped when transparent)
    if (!effectiveBgTransparent) {
      gl.disable(gl.BLEND);
      gl.useProgram(this.bgProgram);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bgQuadBuf);
      gl.enableVertexAttribArray(this.bgAttrPos);
      gl.vertexAttribPointer(this.bgAttrPos, 2, gl.FLOAT, false, 0, 0);

      const useBgImg =
        params.bgMode === 'virtual-bg' &&
        params.bgImage &&
        params.bgImage.complete &&
        params.bgImage.naturalWidth > 0 &&
        this.bgTex;

      if (useBgImg && params.bgImage && this.bgTex) {
        const bgSrcKey = params.bgImage.currentSrc || params.bgImage.src || 'bg';
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
        if (this.lastBgSrc !== bgSrcKey) {
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, params.bgImage);
          this.lastBgSrc = bgSrcKey;
        }
        const bgRatio = params.bgImage.naturalWidth / Math.max(1, params.bgImage.naturalHeight);
        let sx = 1;
        let sy = 1;
        if (canvasAspect > bgRatio) {
          sy = bgRatio / canvasAspect;
        } else {
          sx = canvasAspect / bgRatio;
        }
        gl.uniform1f(this.bgLocs['uBgMode'], 2.0);
        gl.uniform1i(this.bgLocs['uBgTex'], 1);
        gl.uniform2f(this.bgLocs['uBgScale'], sx, sy);
        gl.uniform2f(
          this.bgLocs['uBgTexel'],
          1 / Math.max(64, params.bgImage.naturalWidth),
          1 / Math.max(64, params.bgImage.naturalHeight)
        );
        gl.uniform1f(this.bgLocs['uBgBlur'], Math.max(0, Math.min(1, params.bgBlur * 0.01)));
      } else {
        gl.uniform1f(this.bgLocs['uBgMode'], 1.0);
        gl.uniform2f(this.bgLocs['uBgScale'], 1, 1);
        gl.uniform2f(this.bgLocs['uBgTexel'], 0.005, 0.005);
        gl.uniform1f(this.bgLocs['uBgBlur'], 0);
      }

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (this.bgAttrPos >= 0) {
        gl.disableVertexAttribArray(this.bgAttrPos);
      }
    }

    // 2) Draw 2.5D animated portrait mesh pass (premultiplied alpha blend)
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.avatarProgram);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.meshUvBuf);
    gl.enableVertexAttribArray(this.avatarAttrUv);
    gl.vertexAttribPointer(this.avatarAttrUv, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.meshIdxBuf);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.photoTex);

    // Cover-crop photo aspect ratio against output canvas aspect
    let cropX = 1;
    let cropY = 1;
    if (this.hasCutoutAlpha) {
      // Fit portrait cleanly so shoulders/head aren't over-cropped on cutout photos
      if (canvasAspect > this.photoAspect) {
        cropX = this.photoAspect / canvasAspect;
      } else {
        cropY = canvasAspect / this.photoAspect;
      }
    } else {
      if (canvasAspect > this.photoAspect) {
        cropY = canvasAspect / this.photoAspect;
      } else {
        cropX = this.photoAspect / canvasAspect;
      }
    }

    const a = this.anchors;
    const r = params.rig;
    const b = params.beauty;

    gl.uniform1i(this.avatarLocs['uPhoto'], 0);
    gl.uniform1f(this.avatarLocs['uHasCutout'], this.hasCutoutAlpha ? 1.0 : 0.0);
    gl.uniform2f(this.avatarLocs['uPhotoCropScale'], cropX, cropY);
    gl.uniform1f(this.avatarLocs['uOverscan'], this.hasCutoutAlpha ? 1.0 : 1.07);
    gl.uniform1f(this.avatarLocs['uPhotoAspect'], this.photoAspect);
    gl.uniform1f(this.avatarLocs['uCanvasAspect'], canvasAspect);

    gl.uniform2f(this.avatarLocs['uFaceCenter'], a.cx, a.cy);
    gl.uniform2f(this.avatarLocs['uFaceRadius'], a.faceRx, a.faceRy);
    gl.uniform2f(this.avatarLocs['uNoseTip'], a.noseX, a.noseY);
    gl.uniform2f(this.avatarLocs['uLeftEye'], a.leftEyeX, a.leftEyeY);
    gl.uniform2f(this.avatarLocs['uLeftEyeR'], a.leftEyeRx, a.leftEyeRy);
    gl.uniform2f(this.avatarLocs['uRightEye'], a.rightEyeX, a.rightEyeY);
    gl.uniform2f(this.avatarLocs['uRightEyeR'], a.rightEyeRx, a.rightEyeRy);
    gl.uniform1f(this.avatarLocs['uLeftBrowY'], a.leftBrowY);
    gl.uniform1f(this.avatarLocs['uRightBrowY'], a.rightBrowY);
    gl.uniform2f(this.avatarLocs['uMouthCenter'], a.mouthX, a.mouthY);
    gl.uniform2f(this.avatarLocs['uMouthRadius'], a.mouthRx, a.mouthRy);
    gl.uniform1f(this.avatarLocs['uNeckY'], a.neckY);

    gl.uniform1f(this.avatarLocs['uYaw'], r.yaw);
    gl.uniform1f(this.avatarLocs['uPitch'], r.pitch);
    gl.uniform1f(this.avatarLocs['uRoll'], r.roll);
    gl.uniform2f(this.avatarLocs['uTranslate'], r.tx, r.ty);
    gl.uniform1f(this.avatarLocs['uBreath'], params.breath);
    gl.uniform1f(this.avatarLocs['uJawOpen'], r.jawOpen);
    gl.uniform1f(this.avatarLocs['uMouthPucker'], r.mouthPucker);
    gl.uniform1f(this.avatarLocs['uMouthFunnel'], r.mouthFunnel);
    gl.uniform1f(this.avatarLocs['uMouthWide'], r.mouthWide);
    gl.uniform1f(this.avatarLocs['uSmile'], r.smile);
    gl.uniform1f(this.avatarLocs['uBrowUp'], r.browUp);
    gl.uniform1f(this.avatarLocs['uBrowDown'], r.browDown);
    gl.uniform1f(this.avatarLocs['uBlinkL'], r.blinkLeft);
    gl.uniform1f(this.avatarLocs['uBlinkR'], r.blinkRight);
    gl.uniform1f(this.avatarLocs['uEyeGazeX'], r.eyeGazeX);
    gl.uniform1f(this.avatarLocs['uEyeGazeY'], r.eyeGazeY);

    gl.uniform1f(this.avatarLocs['uBrightness'], b.brightness);
    gl.uniform1f(this.avatarLocs['uWarmth'], b.warmth);
    gl.uniform1f(this.avatarLocs['uColorFilter'], getColorFilterIndex(b.colorFilter));
    gl.uniform1f(this.avatarLocs['uFilterIntensity'], b.filterIntensity);

    gl.drawElements(gl.TRIANGLES, this.meshIndexCount, gl.UNSIGNED_SHORT, 0);
    if (this.avatarAttrUv >= 0) {
      gl.disableVertexAttribArray(this.avatarAttrUv);
    }
    return true;
  }

  private renderFallback2D(params: PhotoAvatarRenderParams): boolean {
    const ctx = this.ctx2d;
    const img = this.photoImg;
    if (!ctx || !img) return false;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    const effectiveBgTransparent =
      params.bgMode === 'transparent' ||
      (params.bgMode === 'virtual-bg' && params.virtualBgMode === 'transparent');

    if (!effectiveBgTransparent) {
      const useBgImg =
        params.bgMode === 'virtual-bg' &&
        params.bgImage &&
        params.bgImage.complete &&
        params.bgImage.naturalWidth > 0;
      if (useBgImg && params.bgImage) {
        const bgW = params.bgImage.naturalWidth;
        const bgH = params.bgImage.naturalHeight;
        const bgScale = Math.max(w / Math.max(1, bgW), h / Math.max(1, bgH));
        const bdw = bgW * bgScale;
        const bdh = bgH * bgScale;
        ctx.drawImage(params.bgImage, (w - bdw) / 2, (h - bdh) / 2, bdw, bdh);
      } else {
        const grad = ctx.createRadialGradient(w * 0.5, h * 0.4, w * 0.05, w * 0.5, h * 0.5, w * 0.72);
        grad.addColorStop(0, '#272320');
        grad.addColorStop(0.55, '#13151A');
        grad.addColorStop(1, '#090B0E');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }
    }

    const imgW = Math.max(1, img.naturalWidth || img.width);
    const imgH = Math.max(1, img.naturalHeight || img.height);
    const scale = this.hasCutoutAlpha
      ? Math.min(w / imgW, h / imgH) * 1.02
      : Math.max(w / imgW, h / imgH) * 1.06;
    const dw = imgW * scale;
    const dh = imgH * scale;

    const a = this.anchors;
    const r = params.rig;

    ctx.save();
    ctx.translate(
      w * 0.5 + (r.tx + r.yaw * 0.08) * w * 0.45,
      h * 0.5 + (r.ty + r.pitch * 0.08 - params.breath) * h * 0.45
    );
    ctx.rotate(r.roll * 0.65);

    const left = -dw / 2;
    const top = -dh / 2;

    // Base portrait
    ctx.drawImage(img, left, top, dw, dh);

    // Restrained anatomical lip-parting in 2D fallback (lower lip drops intact below dark cavity)
    if (r.jawOpen > 0.03) {
      const mx = left + a.mouthX * dw;
      const my = top + a.mouthY * dh;
      const widthMod = Math.max(0.48, Math.min(0.88, 0.76 + r.mouthWide * 0.10 - r.mouthFunnel * 0.22 - r.mouthPucker * 0.18));
      const mrx = Math.max(8, a.mouthRx * dw * widthMod);
      const baseSpanPx = Math.min(a.faceRy * dh * 0.17, Math.max(a.faceRy * dh * 0.135, a.mouthRx * dw * 0.44));
      const openDropPx = Math.max(2, r.jawOpen * baseSpanPx);

      const cavRy = Math.max(1.8, openDropPx * 0.56);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(mx - mrx, my);
      ctx.quadraticCurveTo(mx, my - cavRy * 0.24, mx + mrx, my);
      ctx.quadraticCurveTo(mx, my + cavRy * 1.4, mx - mrx, my);
      ctx.closePath();
      ctx.fillStyle = '#160608';
      ctx.fill();
      ctx.clip();

      if (r.jawOpen > 0.14) {
        ctx.fillStyle = 'rgba(206, 198, 186, 0.72)';
        ctx.beginPath();
        ctx.ellipse(mx, my + cavRy * 0.10, mrx * 0.48, Math.max(1.4, cavRy * 0.24), 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      const jawW = Math.max(mrx * 2.4, a.faceRx * dw * 1.1);
      const jawH = Math.max(openDropPx * 2.5, (a.chinY - a.mouthY + 0.05) * dh);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(mx - jawW * 0.55, my + openDropPx * 0.15);
      ctx.quadraticCurveTo(mx, my + cavRy * 1.38, mx + jawW * 0.55, my + openDropPx * 0.15);
      ctx.lineTo(mx + jawW * 0.55, my + jawH + openDropPx);
      ctx.lineTo(mx - jawW * 0.55, my + jawH + openDropPx);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(img, left, top + openDropPx * 0.85, dw, dh);
      ctx.restore();
    }

    // Animated eyelid blinks
    const drawBlink2D = (exNorm: number, eyNorm: number, rxNorm: number, ryNorm: number, amt: number) => {
      if (amt <= 0.05) return;
      const ex = left + exNorm * dw;
      const ey = top + eyNorm * dh;
      const erx = Math.max(6, rxNorm * dw * 1.15);
      const ery = Math.max(4, ryNorm * dh * 1.32);
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(ex, ey, erx, ery, 0, 0, Math.PI * 2);
      ctx.clip();
      const lidBottom = ey - ery + ery * 2 * Math.min(1, amt);
      ctx.fillStyle = 'rgba(186, 146, 122, 0.85)';
      ctx.fillRect(ex - erx - 2, ey - ery - 2, erx * 2 + 4, Math.max(0, lidBottom - (ey - ery) + 2));
      ctx.strokeStyle = 'rgba(32, 24, 22, 0.78)';
      ctx.lineWidth = Math.max(1.4, ery * 0.24);
      ctx.beginPath();
      ctx.moveTo(ex - erx * 0.9, lidBottom);
      ctx.quadraticCurveTo(ex, lidBottom + ery * 0.22, ex + erx * 0.9, lidBottom);
      ctx.stroke();
      ctx.restore();
    };

    drawBlink2D(a.leftEyeX, a.leftEyeY, a.leftEyeRx, a.leftEyeRy, r.blinkLeft);
    drawBlink2D(a.rightEyeX, a.rightEyeY, a.rightEyeRx, a.rightEyeRy, r.blinkRight);

    ctx.restore();
    return true;
  }

  /**
   * Draws an obsidian-gold privacy placeholder card when Photo Avatar mode is ON
   * without a photo loaded yet, guaranteeing real camera video NEVER leaks.
   */
  public renderPlaceholder(message = 'Sube tu foto en Avatar'): HTMLCanvasElement {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const gl = this.gl;
    if (gl && !gl.isContextLost() && this.bgProgram && this.bgQuadBuf) {
      const tmp = document.createElement('canvas');
      tmp.width = w;
      tmp.height = h;
      const tctx = tmp.getContext('2d');
      if (tctx) {
        drawPlaceholderCard(tctx, w, h, message);
        if (this.bgTex) {
          gl.viewport(0, 0, w, h);
          gl.clearColor(0.035, 0.043, 0.055, 1.0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.disable(gl.BLEND);
          gl.useProgram(this.bgProgram);
          gl.bindBuffer(gl.ARRAY_BUFFER, this.bgQuadBuf);
          gl.enableVertexAttribArray(this.bgAttrPos);
          gl.vertexAttribPointer(this.bgAttrPos, 2, gl.FLOAT, false, 0, 0);
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tmp);
          this.lastBgSrc = '__placeholder__';
          gl.uniform1f(this.bgLocs['uBgMode'], 2.0);
          gl.uniform1i(this.bgLocs['uBgTex'], 1);
          gl.uniform2f(this.bgLocs['uBgScale'], 1, 1);
          gl.uniform2f(this.bgLocs['uBgTexel'], 1 / w, 1 / h);
          gl.uniform1f(this.bgLocs['uBgBlur'], 0);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          if (this.bgAttrPos >= 0) {
            gl.disableVertexAttribArray(this.bgAttrPos);
          }
        }
      }
      return this.canvas;
    }

    if (gl && gl.isContextLost()) {
      this.switchToFallback2D();
    }
    const ctx = this.ctx2d;
    if (ctx) {
      drawPlaceholderCard(ctx, w, h, message);
    }
    return this.canvas;
  }

  public dispose() {
    const gl = this.gl;
    if (gl) {
      if (this.photoTex) gl.deleteTexture(this.photoTex);
      if (this.bgTex) gl.deleteTexture(this.bgTex);
      if (this.bgQuadBuf) gl.deleteBuffer(this.bgQuadBuf);
      if (this.meshUvBuf) gl.deleteBuffer(this.meshUvBuf);
      if (this.meshIdxBuf) gl.deleteBuffer(this.meshIdxBuf);
      if (this.bgProgram) gl.deleteProgram(this.bgProgram);
      if (this.avatarProgram) gl.deleteProgram(this.avatarProgram);
    }
    this.gl = null;
  }
}

function drawPlaceholderCard(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  message: string
) {
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.42, w * 0.04, w * 0.5, h * 0.5, w * 0.72);
  grad.addColorStop(0, '#1D1B1A');
  grad.addColorStop(1, '#090B0E');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Minimal gold silhouette icon
  const cx = w * 0.5;
  const cy = h * 0.42;
  ctx.strokeStyle = 'rgba(212, 168, 83, 0.75)';
  ctx.fillStyle = 'rgba(212, 168, 83, 0.14)';
  ctx.lineWidth = Math.max(2, Math.round(w * 0.006));

  ctx.beginPath();
  ctx.arc(cx, cy - h * 0.06, Math.min(w, h) * 0.11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy + h * 0.22, Math.min(w, h) * 0.21, Math.PI * 1.12, Math.PI * 1.88);
  ctx.stroke();

  ctx.fillStyle = '#F3CF86';
  ctx.font = `600 ${Math.max(18, Math.round(w * 0.042))}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('AVATAR 2.5D', cx, h * 0.77);

  ctx.fillStyle = '#94A3B8';
  ctx.font = `500 ${Math.max(14, Math.round(w * 0.032))}px Inter, system-ui, sans-serif`;
  ctx.fillText(message, cx, h * 0.85);
}
