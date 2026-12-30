import type { NormalizedLandmark2D } from './cameraBeauty';

export interface Landmark3D {
  x: number;
  y: number;
  z?: number;
}

export interface BlendshapeCategory {
  categoryName: string;
  score: number;
}

export interface PhotoFaceAnchors {
  cx: number;
  cy: number;
  faceRx: number;
  faceRy: number;
  noseX: number;
  noseY: number;
  leftEyeX: number;
  leftEyeY: number;
  leftEyeRx: number;
  leftEyeRy: number;
  rightEyeX: number;
  rightEyeY: number;
  rightEyeRx: number;
  rightEyeRy: number;
  leftBrowY: number;
  rightBrowY: number;
  mouthX: number;
  mouthY: number;
  mouthRx: number;
  mouthRy: number;
  chinY: number;
  neckY: number;
  detected: boolean;
}

export const DEFAULT_PHOTO_FACE_ANCHORS: PhotoFaceAnchors = {
  cx: 0.5,
  cy: 0.42,
  faceRx: 0.22,
  faceRy: 0.27,
  noseX: 0.5,
  noseY: 0.46,
  leftEyeX: 0.41,
  leftEyeY: 0.37,
  leftEyeRx: 0.048,
  leftEyeRy: 0.021,
  rightEyeX: 0.59,
  rightEyeY: 0.37,
  rightEyeRx: 0.048,
  rightEyeRy: 0.021,
  leftBrowY: 0.31,
  rightBrowY: 0.31,
  mouthX: 0.5,
  mouthY: 0.55,
  mouthRx: 0.085,
  mouthRy: 0.026,
  chinY: 0.68,
  neckY: 0.77,
  detected: false,
};

export interface AvatarNeutralPose {
  yaw: number;
  pitch: number;
  roll: number;
  tx: number;
  ty: number;
}

export const DEFAULT_AVATAR_NEUTRAL_POSE: AvatarNeutralPose = {
  yaw: 0,
  pitch: 0,
  roll: 0,
  tx: 0,
  ty: 0,
};

export interface AvatarRigState {
  yaw: number;
  pitch: number;
  roll: number;
  tx: number;
  ty: number;
  blinkLeft: number;
  blinkRight: number;
  browUp: number;
  browDown: number;
  smile: number;
  jawOpen: number;
  mouthPucker: number;
}

export const DEFAULT_AVATAR_RIG_STATE: AvatarRigState = {
  yaw: 0,
  pitch: 0,
  roll: 0,
  tx: 0,
  ty: 0,
  blinkLeft: 0,
  blinkRight: 0,
  browUp: 0,
  browDown: 0,
  smile: 0,
  jawOpen: 0,
  mouthPucker: 0,
};

export const MAX_AVATAR_YAW_RAD = 0.42; // ~24°
export const MAX_AVATAR_PITCH_RAD = 0.28; // ~16°
export const MAX_AVATAR_ROLL_RAD = 0.31; // ~18°

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

export function softClampAngle(rad: number, maxRad: number): number {
  if (!Number.isFinite(rad) || !Number.isFinite(maxRad) || maxRad <= 0) {
    return 0;
  }
  return maxRad * Math.tanh(rad / maxRad);
}

/**
 * Extracts normalized [0..1] portrait facial anchors from MediaPipe 468/478 landmarks
 * for accurate 2.5D head-dome relief, jaw rigging, eyelid blink, and mouth cavity placement.
 */
export function extractPhotoFaceAnchors(
  landmarks: NormalizedLandmark2D[] | null
): PhotoFaceAnchors {
  if (!landmarks || landmarks.length < 400) {
    return { ...DEFAULT_PHOTO_FACE_ANCHORS, detected: false };
  }

  const forehead = landmarks[10];
  const chin = landmarks[152];
  const leftCheek = landmarks[234];
  const rightCheek = landmarks[454];
  const nose = landmarks[1];

  const lEyeOuter = landmarks[33];
  const lEyeInner = landmarks[133];
  const lEyeTop = landmarks[159];
  const lEyeBottom = landmarks[145];

  const rEyeInner = landmarks[362];
  const rEyeOuter = landmarks[263];
  const rEyeTop = landmarks[386];
  const rEyeBottom = landmarks[374];

  const lBrowPts = [landmarks[70], landmarks[105], landmarks[107]];
  const rBrowPts = [landmarks[336], landmarks[334], landmarks[300]];

  const mouthLeft = landmarks[61];
  const mouthRight = landmarks[291];
  const mouthTop = landmarks[13];
  const mouthBottom = landmarks[14];

  if (
    !forehead ||
    !chin ||
    !leftCheek ||
    !rightCheek ||
    !nose ||
    !lEyeOuter ||
    !lEyeInner ||
    !lEyeTop ||
    !lEyeBottom ||
    !rEyeInner ||
    !rEyeOuter ||
    !rEyeTop ||
    !rEyeBottom ||
    !mouthLeft ||
    !mouthRight ||
    !mouthTop ||
    !mouthBottom
  ) {
    return { ...DEFAULT_PHOTO_FACE_ANCHORS, detected: false };
  }

  const faceW = Math.max(0.1, Math.abs(rightCheek.x - leftCheek.x));
  const faceH = Math.max(0.12, Math.abs(chin.y - forehead.y));
  const cx = clamp((leftCheek.x + rightCheek.x) * 0.5, 0.2, 0.8);
  const cy = clamp((forehead.y + chin.y) * 0.5, 0.15, 0.8);

  const leftEyeX = clamp((lEyeOuter.x + lEyeInner.x) * 0.5, 0.08, 0.92);
  const leftEyeY = clamp((lEyeTop.y + lEyeBottom.y) * 0.5, 0.08, 0.92);
  const leftEyeRx = clamp(Math.abs(lEyeInner.x - lEyeOuter.x) * 0.58, 0.025, 0.12);
  const leftEyeRy = clamp(Math.abs(lEyeBottom.y - lEyeTop.y) * 0.85, 0.014, 0.055);

  const rightEyeX = clamp((rEyeInner.x + rEyeOuter.x) * 0.5, 0.08, 0.92);
  const rightEyeY = clamp((rEyeTop.y + rEyeBottom.y) * 0.5, 0.08, 0.92);
  const rightEyeRx = clamp(Math.abs(rEyeOuter.x - rEyeInner.x) * 0.58, 0.025, 0.12);
  const rightEyeRy = clamp(Math.abs(rEyeBottom.y - rEyeTop.y) * 0.85, 0.014, 0.055);

  const validLBrow = lBrowPts.filter(Boolean);
  const validRBrow = rBrowPts.filter(Boolean);
  const leftBrowY = clamp(
    validLBrow.length > 0
      ? validLBrow.reduce((sum, p) => sum + p.y, 0) / validLBrow.length
      : leftEyeY - faceH * 0.1,
    0.05,
    0.85
  );
  const rightBrowY = clamp(
    validRBrow.length > 0
      ? validRBrow.reduce((sum, p) => sum + p.y, 0) / validRBrow.length
      : rightEyeY - faceH * 0.1,
    0.05,
    0.85
  );

  const mouthX = clamp((mouthLeft.x + mouthRight.x) * 0.5, 0.12, 0.88);
  const mouthY = clamp((mouthTop.y + mouthBottom.y) * 0.5, 0.2, 0.92);
  const mouthRx = clamp(Math.abs(mouthRight.x - mouthLeft.x) * 0.54, 0.04, 0.22);
  const mouthRy = clamp(Math.max(0.018, Math.abs(mouthBottom.y - mouthTop.y) * 0.9), 0.018, 0.08);

  const chinY = clamp(chin.y, 0.4, 0.92);
  const neckY = clamp(chin.y + faceH * 0.14, 0.55, 0.94);

  return {
    cx,
    cy,
    faceRx: clamp(faceW * 0.58, 0.12, 0.45),
    faceRy: clamp(faceH * 0.58, 0.15, 0.48),
    noseX: clamp(nose.x, 0.15, 0.85),
    noseY: clamp(nose.y, 0.15, 0.85),
    leftEyeX,
    leftEyeY,
    leftEyeRx,
    leftEyeRy,
    rightEyeX,
    rightEyeY,
    rightEyeRx,
    rightEyeRy,
    leftBrowY,
    rightBrowY,
    mouthX,
    mouthY,
    mouthRx,
    mouthRy,
    chinY,
    neckY,
    detected: true,
  };
}

/**
 * Extracts raw un-clamped head pose used for neutral calibration / re-centering.
 */
export function extractRawNeutralPose(
  landmarks: Landmark3D[] | null
): AvatarNeutralPose | null {
  if (!landmarks || landmarks.length < 400) return null;
  const forehead = landmarks[10];
  const chin = landmarks[152];
  const leftCheek = landmarks[234];
  const rightCheek = landmarks[454];
  const nose = landmarks[1];
  const leftEyeOuter = landmarks[33];
  const rightEyeOuter = landmarks[263];
  if (!forehead || !chin || !leftCheek || !rightCheek || !nose || !leftEyeOuter || !rightEyeOuter) {
    return null;
  }

  const faceW = Math.max(0.08, Math.hypot(rightCheek.x - leftCheek.x, rightCheek.y - leftCheek.y));
  const faceH = Math.max(0.08, Math.hypot(chin.x - forehead.x, chin.y - forehead.y));
  const rawRoll = Math.atan2(rightEyeOuter.y - leftEyeOuter.y, rightEyeOuter.x - leftEyeOuter.x);
  const cheekMidX = (leftCheek.x + rightCheek.x) * 0.5;
  const zYaw = ((leftCheek.z ?? 0) - (rightCheek.z ?? 0)) * 1.4;
  const rawYaw = ((nose.x - cheekMidX) / faceW) * 1.55 + zYaw;
  const noseRatioY = (nose.y - forehead.y) / faceH;
  const zPitch = ((forehead.z ?? 0) - (chin.z ?? 0)) * 0.9;
  const rawPitch = (noseRatioY - 0.52) * 1.65 + zPitch;
  const rawTx = clamp(cheekMidX - 0.5, -0.25, 0.25);
  const rawTy = clamp((forehead.y + chin.y) * 0.5 - 0.5, -0.25, 0.25);

  return { yaw: rawYaw, pitch: rawPitch, roll: rawRoll, tx: rawTx, ty: rawTy };
}

export interface ExtractAvatarRigInput {
  landmarks: Landmark3D[] | null;
  blendshapes?: BlendshapeCategory[] | null;
  mirror: boolean;
  voiceLevel: number;
  neutral: AvatarNeutralPose;
  headMobility: number;
  expressionStrength: number;
}

/**
 * Extracts soft-clamped 2.5D head pose + 52-blendshape (or geometric fallback) facial rig
 * fused with real-time microphone energy for responsive offline lip-sync.
 */
export function extractAvatarRigFromMediaPipe(input: ExtractAvatarRigInput): AvatarRigState {
  const { landmarks, blendshapes, mirror, voiceLevel, neutral, headMobility, expressionStrength } =
    input;
  const safeVoice = clamp(voiceLevel, 0, 1);
  const exprGain = 0.35 + (clamp(expressionStrength, 0, 100) / 100) * 0.95;

  if (!landmarks || landmarks.length < 400) {
    return {
      ...DEFAULT_AVATAR_RIG_STATE,
      jawOpen: clamp(safeVoice * 0.85, 0, 1),
    };
  }

  const rawPose = extractRawNeutralPose(landmarks);
  if (!rawPose) {
    return {
      ...DEFAULT_AVATAR_RIG_STATE,
      jawOpen: clamp(safeVoice * 0.85, 0, 1),
    };
  }

  const mobScale = 0.2 + (clamp(headMobility, 0, 100) / 100) * 1.05;
  const dYaw = (rawPose.yaw - neutral.yaw) * mobScale;
  const dPitch = (rawPose.pitch - neutral.pitch) * mobScale;
  const dRoll = (rawPose.roll - neutral.roll) * mobScale;
  const dTx = (rawPose.tx - neutral.tx) * mobScale * 0.45;
  const dTy = (rawPose.ty - neutral.ty) * mobScale * 0.45;

  const yaw = softClampAngle(mirror ? -dYaw : dYaw, MAX_AVATAR_YAW_RAD);
  const pitch = softClampAngle(dPitch, MAX_AVATAR_PITCH_RAD);
  const roll = softClampAngle(mirror ? -dRoll : dRoll, MAX_AVATAR_ROLL_RAD);
  const tx = clamp(mirror ? -dTx : dTx, -0.14, 0.14);
  const ty = clamp(dTy, -0.12, 0.12);

  let rawBlinkL = 0;
  let rawBlinkR = 0;
  let rawBrowUp = 0;
  let rawBrowDown = 0;
  let rawSmile = 0;
  let rawJawOpen = 0;
  let rawPucker = 0;

  if (blendshapes && blendshapes.length > 0) {
    const map = new Map<string, number>();
    for (let i = 0; i < blendshapes.length; i++) {
      const cat = blendshapes[i];
      if (cat && typeof cat.score === 'number') {
        map.set(cat.categoryName, clamp(cat.score, 0, 1));
      }
    }
    rawBlinkL = map.get('eyeBlinkLeft') ?? 0;
    rawBlinkR = map.get('eyeBlinkRight') ?? 0;
    rawBrowUp = Math.max(
      map.get('browInnerUp') ?? 0,
      ((map.get('browOuterUpLeft') ?? 0) + (map.get('browOuterUpRight') ?? 0)) * 0.5
    );
    rawBrowDown = ((map.get('browDownLeft') ?? 0) + (map.get('browDownRight') ?? 0)) * 0.5;
    rawSmile = ((map.get('mouthSmileLeft') ?? 0) + (map.get('mouthSmileRight') ?? 0)) * 0.5;
    rawJawOpen = map.get('jawOpen') ?? 0;
    rawPucker = map.get('mouthPucker') ?? 0;
  } else {
    // Geometric fallbacks when MediaPipe blendshapes are unavailable
    const lEyeOuter = landmarks[33];
    const lEyeInner = landmarks[133];
    const lEyeTop = landmarks[159];
    const lEyeBot = landmarks[145];
    const rEyeInner = landmarks[362];
    const rEyeOuter = landmarks[263];
    const rEyeTop = landmarks[386];
    const rEyeBot = landmarks[374];

    if (lEyeOuter && lEyeInner && lEyeTop && lEyeBot) {
      const w = Math.max(0.01, Math.hypot(lEyeInner.x - lEyeOuter.x, lEyeInner.y - lEyeOuter.y));
      const h = Math.hypot(lEyeBot.x - lEyeTop.x, lEyeBot.y - lEyeTop.y);
      const ear = h / w;
      rawBlinkL = clamp((0.26 - ear) / 0.14, 0, 1);
    }
    if (rEyeInner && rEyeOuter && rEyeTop && rEyeBot) {
      const w = Math.max(0.01, Math.hypot(rEyeOuter.x - rEyeInner.x, rEyeOuter.y - rEyeInner.y));
      const h = Math.hypot(rEyeBot.x - rEyeTop.x, rEyeBot.y - rEyeTop.y);
      const ear = h / w;
      rawBlinkR = clamp((0.26 - ear) / 0.14, 0, 1);
    }

    const mLeft = landmarks[61];
    const mRight = landmarks[291];
    const mTop = landmarks[13];
    const mBot = landmarks[14];
    if (mLeft && mRight && mTop && mBot) {
      const mw = Math.max(0.02, Math.hypot(mRight.x - mLeft.x, mRight.y - mLeft.y));
      const mh = Math.hypot(mBot.x - mTop.x, mBot.y - mTop.y);
      rawJawOpen = clamp((mh / mw - 0.08) / 0.42, 0, 1);

      const mouthCenterY = (mTop.y + mBot.y) * 0.5;
      const cornersY = (mLeft.y + mRight.y) * 0.5;
      const lift = (mouthCenterY - cornersY) / mw;
      rawSmile = clamp(lift * 5.2, 0, 1);
    }
  }

  const blinkLeft = clamp((mirror ? rawBlinkR : rawBlinkL) * exprGain, 0, 1);
  const blinkRight = clamp((mirror ? rawBlinkL : rawBlinkR) * exprGain, 0, 1);

  return {
    yaw,
    pitch,
    roll,
    tx,
    ty,
    blinkLeft,
    blinkRight,
    browUp: clamp(rawBrowUp * exprGain, 0, 1),
    browDown: clamp(rawBrowDown * exprGain, 0, 1),
    smile: clamp(rawSmile * exprGain, 0, 1),
    jawOpen: clamp(Math.max(rawJawOpen * exprGain, safeVoice * 0.85), 0, 1),
    mouthPucker: clamp(rawPucker * exprGain, 0, 1),
  };
}

export interface IdleAvatarMotion {
  breath: number;
  microBlink: number;
  swayYaw: number;
  swayPitch: number;
}

export function computeIdleAvatarMotion(
  timeSec: number,
  hasLiveFace: boolean,
  enabled: boolean
): IdleAvatarMotion {
  if (!enabled || !Number.isFinite(timeSec)) {
    return { breath: 0, microBlink: 0, swayYaw: 0, swayPitch: 0 };
  }
  const breath = Math.sin(timeSec * 1.45) * 0.0055;
  if (hasLiveFace) {
    return { breath, microBlink: 0, swayYaw: 0, swayPitch: 0 };
  }
  // Natural periodic micro-blink every ~4.2s when no live face is detected
  const phase = ((timeSec % 4.2) + 4.2) % 4.2;
  let microBlink = 0;
  if (phase > 3.92 && phase < 4.14) {
    const t = (phase - 3.92) / 0.22;
    microBlink = Math.sin(t * Math.PI);
  }
  return {
    breath,
    microBlink: clamp(microBlink, 0, 1),
    swayYaw: Math.sin(timeSec * 0.72) * 0.028,
    swayPitch: Math.cos(timeSec * 0.53) * 0.014,
  };
}

export function stepAvatarRigState(
  prev: AvatarRigState,
  target: AvatarRigState,
  smoothing01: number,
  dtSec: number
): AvatarRigState {
  const s = clamp(smoothing01, 0, 1);
  const dt = clamp(dtSec, 0.001, 0.12);
  // speed ranges from 18 (crisp/low smoothing) down to 6.5 (silky/high smoothing)
  const speed = 18 - s * 11.5;
  const alpha = clamp(1 - Math.exp(-speed * dt), 0, 1);
  // Eyelid blinks stay snappier than head rotation
  const blinkAlpha = clamp(1 - Math.exp(-speed * 2.2 * dt), 0, 1);

  const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

  return {
    yaw: clamp(lerp(prev.yaw, target.yaw, alpha), -MAX_AVATAR_YAW_RAD, MAX_AVATAR_YAW_RAD),
    pitch: clamp(lerp(prev.pitch, target.pitch, alpha), -MAX_AVATAR_PITCH_RAD, MAX_AVATAR_PITCH_RAD),
    roll: clamp(lerp(prev.roll, target.roll, alpha), -MAX_AVATAR_ROLL_RAD, MAX_AVATAR_ROLL_RAD),
    tx: clamp(lerp(prev.tx, target.tx, alpha), -0.16, 0.16),
    ty: clamp(lerp(prev.ty, target.ty, alpha), -0.14, 0.14),
    blinkLeft: clamp(lerp(prev.blinkLeft, target.blinkLeft, blinkAlpha), 0, 1),
    blinkRight: clamp(lerp(prev.blinkRight, target.blinkRight, blinkAlpha), 0, 1),
    browUp: clamp(lerp(prev.browUp, target.browUp, alpha), 0, 1),
    browDown: clamp(lerp(prev.browDown, target.browDown, alpha), 0, 1),
    smile: clamp(lerp(prev.smile, target.smile, alpha), 0, 1),
    jawOpen: clamp(lerp(prev.jawOpen, target.jawOpen, blinkAlpha), 0, 1),
    mouthPucker: clamp(lerp(prev.mouthPucker, target.mouthPucker, alpha), 0, 1),
  };
}
