import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_FACECAM_CONFIG, DEFAULT_PHOTO_AVATAR } from './cameraBeauty';
import {
  DEFAULT_AVATAR_NEUTRAL_POSE,
  DEFAULT_AVATAR_RIG_STATE,
  MAX_AVATAR_PITCH_RAD,
  MAX_AVATAR_ROLL_RAD,
  MAX_AVATAR_YAW_RAD,
  computeDemoSpeechRig,
  computeIdleAvatarMotion,
  computeVoiceJawOpen,
  extractAvatarRigFromMediaPipe,
  extractPhotoFaceAnchors,
  extractRawNeutralPose,
  softClampAngle,
  stepAvatarRigState,
  type Landmark3D,
} from './photoAvatarMath';

function makeSyntheticFace(overrides?: Partial<Record<number, Landmark3D>>): Landmark3D[] {
  const pts: Landmark3D[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.45, z: 0 }));
  // Canonical anchor indices
  pts[10] = { x: 0.5, y: 0.18, z: 0 }; // forehead
  pts[152] = { x: 0.5, y: 0.72, z: 0 }; // chin
  pts[234] = { x: 0.28, y: 0.45, z: 0 }; // left cheek
  pts[454] = { x: 0.72, y: 0.45, z: 0 }; // right cheek
  pts[1] = { x: 0.5, y: 0.46, z: -0.05 }; // nose tip

  // Left eye
  pts[33] = { x: 0.36, y: 0.37, z: 0 };
  pts[133] = { x: 0.44, y: 0.37, z: 0 };
  pts[159] = { x: 0.4, y: 0.355, z: 0 };
  pts[145] = { x: 0.4, y: 0.385, z: 0 };

  // Right eye
  pts[362] = { x: 0.56, y: 0.37, z: 0 };
  pts[263] = { x: 0.64, y: 0.37, z: 0 };
  pts[386] = { x: 0.6, y: 0.355, z: 0 };
  pts[374] = { x: 0.6, y: 0.385, z: 0 };

  // Brows
  pts[70] = { x: 0.36, y: 0.31, z: 0 };
  pts[105] = { x: 0.4, y: 0.3, z: 0 };
  pts[107] = { x: 0.44, y: 0.31, z: 0 };
  pts[336] = { x: 0.56, y: 0.31, z: 0 };
  pts[334] = { x: 0.6, y: 0.3, z: 0 };
  pts[300] = { x: 0.64, y: 0.31, z: 0 };

  // Mouth
  pts[61] = { x: 0.42, y: 0.56, z: 0 };
  pts[291] = { x: 0.58, y: 0.56, z: 0 };
  pts[13] = { x: 0.5, y: 0.555, z: 0 };
  pts[14] = { x: 0.5, y: 0.575, z: 0 };

  if (overrides) {
    for (const [k, v] of Object.entries(overrides)) {
      if (v) pts[Number(k)] = v;
    }
  }
  return pts;
}

test('DEFAULT_FACECAM_CONFIG exposes safe offline Photo Avatar 2.5D defaults', () => {
  assert.equal(DEFAULT_FACECAM_CONFIG.photoAvatar.enabled, false);
  assert.equal(DEFAULT_FACECAM_CONFIG.photoAvatar.photoDataUrl, null);
  assert.equal(DEFAULT_FACECAM_CONFIG.photoAvatar.removePhotoBg, true);
  assert.equal(DEFAULT_FACECAM_CONFIG.photoAvatar.bgMode, 'studio');
  assert.deepEqual(DEFAULT_FACECAM_CONFIG.photoAvatar, DEFAULT_PHOTO_AVATAR);
});

test('extractPhotoFaceAnchors extracts valid portrait bounds and falls back cleanly on null/short input', () => {
  const fallbackNull = extractPhotoFaceAnchors(null);
  assert.equal(fallbackNull.detected, false);
  assert.equal(fallbackNull.cx, 0.5);

  const fallbackShort = extractPhotoFaceAnchors([{ x: 0.5, y: 0.5 }]);
  assert.equal(fallbackShort.detected, false);

  const anchors = extractPhotoFaceAnchors(makeSyntheticFace());
  assert.equal(anchors.detected, true);
  assert.ok(Math.abs(anchors.cx - 0.5) < 0.001);
  assert.ok(anchors.leftEyeX < anchors.noseX && anchors.noseX < anchors.rightEyeX);
  assert.ok(anchors.leftBrowY < anchors.leftEyeY);
  assert.ok(anchors.mouthY > anchors.noseY && anchors.mouthY < anchors.chinY);
  assert.ok(anchors.neckY > anchors.chinY && anchors.neckY <= 0.94);
});

test('softClampAngle is monotonic, strictly bounded, and rejects NaN/non-positive maxRad', () => {
  assert.equal(softClampAngle(0, 0.42), 0);
  assert.equal(softClampAngle(Number.NaN, 0.42), 0);
  assert.equal(softClampAngle(0.5, 0), 0);
  assert.ok(softClampAngle(0.2, 0.42) > softClampAngle(0.1, 0.42));
  assert.ok(softClampAngle(5, 0.42) < 0.42);
  assert.ok(softClampAngle(-5, 0.42) > -0.42);
  assert.ok(Math.abs(softClampAngle(0.2, 0.42) + softClampAngle(-0.2, 0.42)) < 1e-9);
});

test('extractAvatarRigFromMediaPipe handles yaw/pitch/roll, mirror swap, blendshapes, fallback, voice sync, and neutral pose', () => {
  const turned = makeSyntheticFace({
    1: { x: 0.62, y: 0.52, z: -0.05 }, // turned right & slightly down
    234: { x: 0.28, y: 0.45, z: 0.06 },
    454: { x: 0.72, y: 0.45, z: -0.06 },
    263: { x: 0.64, y: 0.41, z: 0 }, // tilted roll
  });

  const rigUnmirrored = extractAvatarRigFromMediaPipe({
    landmarks: turned,
    blendshapes: [
      { categoryName: 'eyeBlinkLeft', score: 0.85 },
      { categoryName: 'eyeBlinkRight', score: 0.05 },
      { categoryName: 'browInnerUp', score: 0.6 },
      { categoryName: 'mouthSmileLeft', score: 0.7 },
      { categoryName: 'mouthSmileRight', score: 0.7 },
      { categoryName: 'jawOpen', score: 0.1 },
    ],
    mirror: false,
    voiceLevel: 0.0,
    neutral: DEFAULT_AVATAR_NEUTRAL_POSE,
    headMobility: 80,
    expressionStrength: 75,
  });

  assert.ok(rigUnmirrored.yaw > 0 && rigUnmirrored.yaw <= MAX_AVATAR_YAW_RAD);
  assert.ok(rigUnmirrored.pitch > 0 && rigUnmirrored.pitch <= MAX_AVATAR_PITCH_RAD);
  assert.ok(rigUnmirrored.roll > 0 && rigUnmirrored.roll <= MAX_AVATAR_ROLL_RAD);
  assert.ok(rigUnmirrored.blinkLeft > rigUnmirrored.blinkRight);
  assert.ok(rigUnmirrored.browUp > 0.4);
  assert.ok(rigUnmirrored.smile > 0.5);

  // Mirror flips yaw/roll sign and swaps left/right blink eyes
  const rigMirrored = extractAvatarRigFromMediaPipe({
    landmarks: turned,
    blendshapes: [
      { categoryName: 'eyeBlinkLeft', score: 0.85 },
      { categoryName: 'eyeBlinkRight', score: 0.05 },
    ],
    mirror: true,
    voiceLevel: 0.9,
    neutral: DEFAULT_AVATAR_NEUTRAL_POSE,
    headMobility: 80,
    expressionStrength: 75,
  });

  assert.ok(rigMirrored.yaw < 0);
  assert.ok(rigMirrored.roll < 0);
  assert.ok(rigMirrored.blinkRight > rigMirrored.blinkLeft);
  assert.ok(rigMirrored.jawOpen >= 0.55 && rigMirrored.jawOpen <= 0.78); // natural non-exaggerated microphone voice sync

  // Neutral calibration cancels out resting offset
  const rawNeutral = extractRawNeutralPose(turned);
  assert.ok(rawNeutral !== null);
  const rigRecentered = extractAvatarRigFromMediaPipe({
    landmarks: turned,
    blendshapes: null,
    mirror: false,
    voiceLevel: 0,
    neutral: rawNeutral,
    headMobility: 80,
    expressionStrength: 75,
  });
  assert.ok(Math.abs(rigRecentered.yaw) < 0.001);
  assert.ok(Math.abs(rigRecentered.pitch) < 0.001);
  assert.ok(Math.abs(rigRecentered.roll) < 0.001);

  // Landmark-only geometric fallback detects closed eyes & open jaw without blendshapes
  const closedMouthOpen = makeSyntheticFace({
    159: { x: 0.4, y: 0.369, z: 0 },
    145: { x: 0.4, y: 0.371, z: 0 },
    13: { x: 0.5, y: 0.52, z: 0 },
    14: { x: 0.5, y: 0.61, z: 0 },
  });
  const rigFallback = extractAvatarRigFromMediaPipe({
    landmarks: closedMouthOpen,
    blendshapes: null,
    mirror: false,
    voiceLevel: 0,
    neutral: DEFAULT_AVATAR_NEUTRAL_POSE,
    headMobility: 75,
    expressionStrength: 80,
  });
  assert.ok(rigFallback.blinkLeft > 0.7);
  assert.ok(rigFallback.jawOpen > 0.35 && rigFallback.jawOpen <= 0.78);
});

test('stepAvatarRigState converges smoothly within clamps and computeIdleAvatarMotion breathes/blinks', () => {
  const target = {
    ...DEFAULT_AVATAR_RIG_STATE,
    yaw: 0.99, // intentionally above max
    blinkLeft: 1,
    jawOpen: 0.8,
  };
  let curr = { ...DEFAULT_AVATAR_RIG_STATE };
  for (let i = 0; i < 40; i++) {
    curr = stepAvatarRigState(curr, target, 0.65, 1 / 30);
  }
  assert.ok(curr.yaw > 0.35 && curr.yaw <= MAX_AVATAR_YAW_RAD);
  assert.ok(curr.blinkLeft > 0.95);
  assert.ok(curr.jawOpen > 0.75);

  const idleOff = computeIdleAvatarMotion(4.0, false, false);
  assert.equal(idleOff.breath, 0);
  assert.equal(idleOff.microBlink, 0);

  const idleBlink = computeIdleAvatarMotion(4.03, false, true);
  assert.ok(idleBlink.microBlink > 0.5);
  assert.notEqual(idleBlink.swayYaw, 0);

  const idleLive = computeIdleAvatarMotion(4.03, true, true);
  assert.equal(idleLive.microBlink, 0);
  assert.equal(idleLive.swayYaw, 0);
});

test('photoAvatarRenderer GLSL ES 1.00 shaders avoid pow() NaN, reversed smoothstep, and bind TEXTURE0 on upload', () => {
  const src = readFileSync(new URL('./photoAvatarRenderer.ts', import.meta.url), 'utf8');
  assert.equal(src.includes('pow('), false, 'GLSL ES 1.00 pow(neg, 2.0) causes NaN on mobile GPUs');
  assert.equal(
    src.includes('smoothstep(0.95, 0.22'),
    false,
    'Reversed smoothstep edges are undefined in GLSL ES 1.00'
  );
  assert.equal(
    src.includes('smoothstep(uNeckY + 0.16, uNeckY - 0.05'),
    false,
    'Reversed headWeight smoothstep edges are undefined in GLSL ES 1.00'
  );
  const setPhotoIdx = src.indexOf('public setPhoto(');
  assert.ok(setPhotoIdx > 0);
  const setPhotoBody = src.slice(setPhotoIdx, setPhotoIdx + 900);
  assert.ok(
    setPhotoBody.includes('gl.activeTexture(gl.TEXTURE0)'),
    'setPhoto must activate TEXTURE0 before uploading photo texture'
  );
  assert.ok(
    src.includes('premultipliedAlpha: true'),
    'WebGL context must use premultipliedAlpha: true for reliable Android WebView canvas compositing'
  );
  assert.ok(
    src.includes('isContextLost()'),
    'Renderer must guard against WebGL context loss and switch to Canvas 2D fallback'
  );
  const vertStart = src.indexOf('const AVATAR_VERT_SHADER');
  const fragStart = src.indexOf('const AVATAR_FRAG_SHADER');
  assert.ok(vertStart > 0 && fragStart > vertStart);
  assert.ok(
    src.slice(vertStart, fragStart).includes('precision mediump float;'),
    'AVATAR_VERT_SHADER must declare precision mediump float to match AVATAR_FRAG_SHADER shared uniforms in GLSL ES 1.00'
  );
});

test('computeVoiceJawOpen gates silence and keeps speech opening natural and non-exaggerated', () => {
  assert.equal(computeVoiceJawOpen(0), 0);
  assert.equal(computeVoiceJawOpen(0.03), 0);
  assert.equal(computeVoiceJawOpen(Number.NaN), 0);
  const normalTalk = computeVoiceJawOpen(0.45);
  assert.ok(normalTalk > 0.2 && normalTalk < 0.48, `Expected natural conversational opening, got ${normalTalk}`);
  const loudTalk = computeVoiceJawOpen(0.95);
  assert.ok(loudTalk >= 0.6 && loudTalk <= 0.72, `Loud speech must stay restrained (<=0.72), got ${loudTalk}`);
});

test('computeDemoSpeechRig generates bounded, natural jaw opening, vowel shapes, eye gaze, blinks, and head motion', () => {
  const zero = computeDemoSpeechRig(-1);
  assert.equal(zero.jawOpen, 0);

  let maxJaw = 0;
  let minJaw = 1;
  let maxBlink = 0;
  let maxAbsYaw = 0;
  let maxFunnel = 0;
  let maxWide = 0;
  let maxAbsGaze = 0;
  for (let t = 0; t <= 4.0; t += 0.05) {
    const rig = computeDemoSpeechRig(t);
    assert.ok(rig.jawOpen >= 0 && rig.jawOpen <= 0.65);
    assert.ok(rig.mouthFunnel >= 0 && rig.mouthFunnel <= 1);
    assert.ok(rig.mouthWide >= 0 && rig.mouthWide <= 1);
    assert.ok(rig.eyeGazeX >= -1 && rig.eyeGazeX <= 1);
    assert.ok(rig.eyeGazeY >= -1 && rig.eyeGazeY <= 1);
    assert.ok(Math.abs(rig.yaw) <= MAX_AVATAR_YAW_RAD);
    assert.ok(Math.abs(rig.pitch) <= MAX_AVATAR_PITCH_RAD);
    assert.ok(Math.abs(rig.roll) <= MAX_AVATAR_ROLL_RAD);
    maxJaw = Math.max(maxJaw, rig.jawOpen);
    minJaw = Math.min(minJaw, rig.jawOpen);
    maxBlink = Math.max(maxBlink, rig.blinkLeft);
    maxAbsYaw = Math.max(maxAbsYaw, Math.abs(rig.yaw));
    maxFunnel = Math.max(maxFunnel, rig.mouthFunnel);
    maxWide = Math.max(maxWide, rig.mouthWide);
    maxAbsGaze = Math.max(maxAbsGaze, Math.abs(rig.eyeGazeX));
  }
  assert.ok(maxJaw > 0.45 && maxJaw <= 0.65, 'Demo speech must open clearly without exaggeration');
  assert.equal(minJaw, 0, 'Demo speech must include clean closed-lip pauses between syllables');
  assert.ok(maxFunnel > 0.15, 'Demo speech must include rounded O/U vowel funneling');
  assert.ok(maxWide > 0.15, 'Demo speech must include wide A/E vowel spreading');
  assert.ok(maxAbsGaze > 0.3, 'Demo speech must include natural eye-gaze motion');
  assert.ok(maxBlink > 0.8, 'Demo speech must include crisp eye blinks');
  assert.ok(maxAbsYaw > 0.1, 'Demo speech must include subtle 2.5D head motion');
});

test('extractAvatarRigFromMediaPipe enforces mouthClose lip-seal, mirrors eye gaze, and shapes vowels from blendshapes & formants', () => {
  const face = makeSyntheticFace();

  // 1) mouthClose suppresses false resting jaw opening when lips are pressed together
  const sealed = extractAvatarRigFromMediaPipe({
    landmarks: face,
    blendshapes: [
      { categoryName: 'jawOpen', score: 0.22 },
      { categoryName: 'mouthClose', score: 0.35 },
    ],
    mirror: false,
    voiceLevel: 0,
    neutral: DEFAULT_AVATAR_NEUTRAL_POSE,
    headMobility: 80,
    expressionStrength: 80,
  });
  assert.equal(sealed.jawOpen, 0, 'Pressed lips (mouthClose) must keep jawOpen sealed at 0');

  // 2) Eye gaze extracts signed X/Y look vectors and flips X cleanly under mirror=true
  const lookBlendshapes = [
    { categoryName: 'eyeLookInLeft', score: 0.75 },
    { categoryName: 'eyeLookOutRight', score: 0.7 },
    { categoryName: 'eyeLookUpLeft', score: 0.6 },
    { categoryName: 'eyeLookUpRight', score: 0.6 },
  ];
  const gazeRaw = extractAvatarRigFromMediaPipe({
    landmarks: face,
    blendshapes: lookBlendshapes,
    mirror: false,
    voiceLevel: 0,
    neutral: DEFAULT_AVATAR_NEUTRAL_POSE,
    headMobility: 80,
    expressionStrength: 80,
  });
  const gazeMirrored = extractAvatarRigFromMediaPipe({
    landmarks: face,
    blendshapes: lookBlendshapes,
    mirror: true,
    voiceLevel: 0,
    neutral: DEFAULT_AVATAR_NEUTRAL_POSE,
    headMobility: 80,
    expressionStrength: 80,
  });
  assert.ok(gazeRaw.eyeGazeX > 0.4 && gazeRaw.eyeGazeX <= 1);
  assert.ok(gazeRaw.eyeGazeY < -0.3 && gazeRaw.eyeGazeY >= -1);
  assert.ok(Math.abs(gazeRaw.eyeGazeX + gazeMirrored.eyeGazeX) < 1e-6, 'Mirror must invert eyeGazeX');
  assert.ok(Math.abs(gazeRaw.eyeGazeY - gazeMirrored.eyeGazeY) < 1e-6, 'Mirror must preserve eyeGazeY');

  // 3) Spectral voiceFormant differentiates rounded O/U (low formant) vs bright A/E/I (high formant)
  const voiceRounded = extractAvatarRigFromMediaPipe({
    landmarks: null,
    blendshapes: null,
    mirror: false,
    voiceLevel: 0.65,
    voiceFormant: 0.15,
    neutral: DEFAULT_AVATAR_NEUTRAL_POSE,
    headMobility: 80,
    expressionStrength: 80,
  });
  const voiceBright = extractAvatarRigFromMediaPipe({
    landmarks: null,
    blendshapes: null,
    mirror: false,
    voiceLevel: 0.65,
    voiceFormant: 0.88,
    neutral: DEFAULT_AVATAR_NEUTRAL_POSE,
    headMobility: 80,
    expressionStrength: 80,
  });
  assert.ok(
    voiceRounded.mouthFunnel > voiceRounded.mouthWide * 2,
    'Low spectral formant must shape a rounded O/U mouthFunnel'
  );
  assert.ok(
    voiceBright.mouthWide > voiceBright.mouthFunnel * 2,
    'High spectral formant must shape a wide A/E/I mouthWide'
  );
});

test('videoRecorder declares audio helpers before paintFrame to prevent TDZ ReferenceError when recording with Photo Avatar', () => {
  const src = readFileSync(new URL('../services/videoRecorder.ts', import.meta.url), 'utf8');
  const getAudioIdx = src.indexOf('const getAudioLevel =');
  const getAvatarMetricsIdx = src.indexOf('const getAvatarVoiceMetrics =');
  const paintFrameIdx = src.indexOf('const paintFrame =');
  const firstPaintCallIdx = src.indexOf('paintFrame();');
  assert.ok(getAudioIdx > 0, 'getAudioLevel must be defined');
  assert.ok(getAvatarMetricsIdx > 0, 'getAvatarVoiceMetrics must be defined');
  assert.ok(paintFrameIdx > 0 && firstPaintCallIdx > paintFrameIdx);
  assert.ok(
    getAudioIdx < paintFrameIdx && getAvatarMetricsIdx < paintFrameIdx,
    'Audio helper const declarations must precede paintFrame() so initial synchronous frame render never throws TDZ ReferenceError'
  );
});



