export type BeautyPresetId =
  | 'editorial-pro'
  | 'tiktok-b612'
  | 'b612-warm'
  | 'natural-hombre'
  | 'piel-uniforme'
  | 'estudio-matte'
  | 'original';

export type CameraColorFilterId =
  | 'none'
  | 'b612-peach'
  | 'b612-cream'
  | 'golden-hour'
  | 'nordic-clean'
  | 'cinema-teal'
  | 'vivid-pop'
  | 'mono-editorial';

export const CAMERA_COLOR_FILTERS: Array<{
  id: CameraColorFilterId;
  index: number;
  name: string;
  subtitle: string;
  swatch: string;
}> = [
  {
    id: 'none',
    index: 0,
    name: 'Original',
    subtitle: 'Color real de la cámara',
    swatch: '#94A3B8',
  },
  {
    id: 'b612-peach',
    index: 1,
    name: 'Durazno B612',
    subtitle: 'Piel luminosa rosada y sombras suaves',
    swatch: '#F4A6A0',
  },
  {
    id: 'b612-cream',
    index: 2,
    name: 'Crema Suave',
    subtitle: 'Tono aireado limpio tipo estudio',
    swatch: '#F1DEC9',
  },
  {
    id: 'golden-hour',
    index: 3,
    name: 'Hora Dorada',
    subtitle: 'Calidez solar moderna y tono miel',
    swatch: '#EAB354',
  },
  {
    id: 'nordic-clean',
    index: 4,
    name: 'Aire Limpio',
    subtitle: 'Blancos puros y claridad moderna',
    swatch: '#BAE6FD',
  },
  {
    id: 'cinema-teal',
    index: 5,
    name: 'Cine Moderno',
    subtitle: 'Sombras profundas con piel natural',
    swatch: '#2DD4BF',
  },
  {
    id: 'vivid-pop',
    index: 6,
    name: 'Vibrante HD',
    subtitle: 'Color vivo tipo cámara mirrorless',
    swatch: '#A78BFA',
  },
  {
    id: 'mono-editorial',
    index: 7,
    name: 'Blanco y Negro',
    subtitle: 'Monocromático editorial de alto rango',
    swatch: '#E2E8F0',
  },
];

export function getColorFilterIndex(id: CameraColorFilterId | undefined): number {
  const match = CAMERA_COLOR_FILTERS.find((f) => f.id === id);
  return match ? match.index : 0;
}

export type CameraEnginePreference = 'native' | 'webgl';

export type FacecamShape = 'circle' | 'card' | 'wide';
export type FacecamPosition = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

export type VirtualBgMode = 'none' | 'blur' | 'transparent' | 'preset' | 'custom';
export type StudioBgPresetId =
  | 'study-library'
  | 'wood-studio'
  | 'dark-editorial'
  | 'daylight-minimal';

export interface VirtualBgConfig {
  mode: VirtualBgMode;
  presetId: StudioBgPresetId;
  customImageUrl: string | null;
  /** 0..100 DSLR depth-of-field blur on real background or virtual studio room */
  bgBlur: number;
  /** 0..100 edge feathering smoothness for hair & shoulders */
  edgeSoftness: number;
}

export type CameraPerformanceMode = 'auto' | 'fluid' | 'ultra';

export interface CameraPerformanceProfile {
  effectiveMode: 'fluid' | 'ultra';
  maxWidth: number;
  frameIntervalMs: number;
  faceDetectIntervalMs: number;
  segmentIntervalMs: number;
  shaderQuality: 0 | 1;
}

export interface NormalizedLandmark2D {
  x: number;
  y: number;
}

export interface CameraBeautySettings {
  presetId: BeautyPresetId;
  /** 0..100 GPU bilateral skin smoothing (erases pores while keeping eyes/hair razor sharp) */
  smoothness: number;
  /** 0..100 targeted dark-spot, blackhead & redness lifting */
  blemishReduce: number;
  /** 0..100 targeted AI under-eye (ojeras) brightening */
  underEyeLift: number;
  /** 0..100 dimensional studio key-light glow on cheekbones & nose bridge */
  studioGlow: number;
  /** 0..100 anti-shine / specular oil glare suppression on forehead, nose, cheeks */
  matteControl: number;
  /** 0..100 natural eye sparkle & subtle teeth/sclera brightening inside AI eye/mouth zones */
  eyeBrighten: number;
  /** 0..100 frequency-separation micro-texture preservation so smoothed skin looks real/DSLR */
  skinTextureKeep: number;
  /** 0..100 subtle B612 healthy rosy cheek & natural lip glow */
  rosyBlush: number;
  /** 0..100 luma-preserving chroma noise reduction for low-light rooms */
  lowLightDenoise: number;
  /** -20..30 subtle studio key-light brightness */
  brightness: number;
  /** -15..25 warm natural studio complexion balance */
  warmth: number;
  /** 0..100 selective micro-sharpening for eyes, eyebrows, hair & beard */
  definition: number;
  /** Modern color grading filter */
  colorFilter: CameraColorFilterId;
  /** 0..100 intensity for the selected modern color filter */
  filterIntensity: number;
}

export type PhotoAvatarBgMode = 'studio' | 'transparent' | 'virtual-bg';

export interface PhotoAvatarConfig {
  enabled: boolean;
  photoDataUrl: string | null;
  /** Automatically segment head & shoulders from the uploaded photo using offline SelfieSegmenter */
  removePhotoBg: boolean;
  /** Background behind the segmented 2.5D photo avatar */
  bgMode: PhotoAvatarBgMode;
  /** 0..100 head turn/tilt mobility (soft-clamped to ±24° yaw, ±16° pitch, ±18° roll) */
  headMobility: number;
  /** 0..100 facial expression sensitivity (blink, eyebrows, smile, jaw/lip sync) */
  expressionStrength: number;
  /** 0..100 temporal damping smoothness */
  smoothing: number;
  /** Subtle breathing & periodic micro-blinks when still or between face frames */
  idleAlive: boolean;
}

export const DEFAULT_PHOTO_AVATAR: PhotoAvatarConfig = {
  enabled: false,
  photoDataUrl: null,
  removePhotoBg: true,
  bgMode: 'studio',
  headMobility: 75,
  expressionStrength: 75,
  smoothing: 65,
  idleAlive: true,
};

export interface FacecamConfig {
  enabled: boolean;
  shape: FacecamShape;
  position: FacecamPosition;
  /** 14..34 percentage of stage width */
  sizePct: number;
  mirror: boolean;
  /** Smart Center Stage face auto-framing using 468-landmark tracking */
  autoFrame: boolean;
  performanceMode: CameraPerformanceMode;
  cameraEnginePreference: CameraEnginePreference;
  beauty: CameraBeautySettings;
  virtualBg: VirtualBgConfig;
  photoAvatar: PhotoAvatarConfig;
}

export const BEAUTY_PRESETS: Array<{
  id: BeautyPresetId;
  name: string;
  subtitle: string;
  settings: Omit<CameraBeautySettings, 'presetId'>;
}> = [
  {
    id: 'editorial-pro',
    name: 'Estudio Pro',
    subtitle: 'Piel real tipo DSLR, sin poros ni brillo',
    settings: {
      smoothness: 76,
      blemishReduce: 78,
      underEyeLift: 68,
      studioGlow: 48,
      matteControl: 56,
      eyeBrighten: 46,
      skinTextureKeep: 42,
      rosyBlush: 16,
      lowLightDenoise: 48,
      brightness: 6,
      warmth: 7,
      definition: 70,
      colorFilter: 'none',
      filterIntensity: 70,
    },
  },
  {
    id: 'tiktok-b612',
    name: 'TikTok / B612 Pro',
    subtitle: 'Piel porcelana luminosa, ojos brillantes y tono fresco',
    settings: {
      smoothness: 88,
      blemishReduce: 88,
      underEyeLift: 80,
      studioGlow: 62,
      matteControl: 58,
      eyeBrighten: 68,
      skinTextureKeep: 28,
      rosyBlush: 46,
      lowLightDenoise: 62,
      brightness: 12,
      warmth: 8,
      definition: 74,
      colorFilter: 'b612-peach',
      filterIntensity: 62,
    },
  },
  {
    id: 'b612-warm',
    name: 'B612 Cálido',
    subtitle: 'Suavizado porcelana, rubor suave y tono cálido B612',
    settings: {
      smoothness: 84,
      blemishReduce: 82,
      underEyeLift: 74,
      studioGlow: 56,
      matteControl: 52,
      eyeBrighten: 58,
      skinTextureKeep: 32,
      rosyBlush: 42,
      lowLightDenoise: 58,
      brightness: 10,
      warmth: 13,
      definition: 68,
      colorFilter: 'golden-hour',
      filterIntensity: 54,
    },
  },
  {
    id: 'natural-hombre',
    name: 'Natural Hombre',
    subtitle: 'Piel mate natural, textura real, barba nítida',
    settings: {
      smoothness: 58,
      blemishReduce: 68,
      underEyeLift: 52,
      studioGlow: 14,
      matteControl: 72,
      eyeBrighten: 32,
      skinTextureKeep: 62,
      rosyBlush: 8,
      lowLightDenoise: 46,
      brightness: 5,
      warmth: 5,
      definition: 76,
      colorFilter: 'none',
      filterIntensity: 65,
    },
  },
  {
    id: 'piel-uniforme',
    name: 'Piel Uniforme HD',
    subtitle: 'Máxima limpieza de manchas y tono uniforme',
    settings: {
      smoothness: 86,
      blemishReduce: 88,
      underEyeLift: 74,
      studioGlow: 36,
      matteControl: 64,
      eyeBrighten: 48,
      skinTextureKeep: 30,
      rosyBlush: 22,
      lowLightDenoise: 58,
      brightness: 8,
      warmth: 6,
      definition: 64,
      colorFilter: 'b612-cream',
      filterIntensity: 38,
    },
  },
  {
    id: 'estudio-matte',
    name: 'Estudio Sutil',
    subtitle: 'Retoque editorial discreto anti-brillo',
    settings: {
      smoothness: 38,
      blemishReduce: 42,
      underEyeLift: 32,
      studioGlow: 10,
      matteControl: 68,
      eyeBrighten: 28,
      skinTextureKeep: 74,
      rosyBlush: 10,
      lowLightDenoise: 42,
      brightness: 4,
      warmth: 3,
      definition: 68,
      colorFilter: 'nordic-clean',
      filterIntensity: 35,
    },
  },
  {
    id: 'original',
    name: 'Original',
    subtitle: 'Sin filtro de belleza',
    settings: {
      smoothness: 0,
      blemishReduce: 0,
      underEyeLift: 0,
      studioGlow: 0,
      matteControl: 0,
      eyeBrighten: 0,
      skinTextureKeep: 100,
      rosyBlush: 0,
      lowLightDenoise: 0,
      brightness: 0,
      warmth: 0,
      definition: 0,
      colorFilter: 'none',
      filterIntensity: 0,
    },
  },
];

export const DEFAULT_VIRTUAL_BG: VirtualBgConfig = {
  mode: 'none',
  presetId: 'study-library',
  customImageUrl: null,
  bgBlur: 22,
  edgeSoftness: 55,
};

export const DEFAULT_FACECAM_CONFIG: FacecamConfig = {
  enabled: false,
  shape: 'circle',
  position: 'bottom-right',
  sizePct: 22,
  mirror: true,
  autoFrame: false,
  performanceMode: 'auto',
  cameraEnginePreference: 'native',
  beauty: {
    presetId: 'editorial-pro',
    ...BEAUTY_PRESETS[0].settings,
  },
  virtualBg: { ...DEFAULT_VIRTUAL_BG },
  photoAvatar: { ...DEFAULT_PHOTO_AVATAR },
};

export interface AutoFrameState {
  cx: number;
  cy: number;
  zoom: number;
}

export const DEFAULT_AUTO_FRAME_STATE: AutoFrameState = {
  cx: 0.5,
  cy: 0.5,
  zoom: 1,
};

export function computeAutoFrameTarget(
  landmarks: NormalizedLandmark2D[] | null,
  enabled: boolean
): AutoFrameState {
  if (!enabled || !landmarks || landmarks.length < 400) {
    return { ...DEFAULT_AUTO_FRAME_STATE };
  }
  const top = landmarks[10];
  const chin = landmarks[152];
  const left = landmarks[234];
  const right = landmarks[454];
  const nose = landmarks[1];
  if (!top || !chin || !left || !right) {
    return { ...DEFAULT_AUTO_FRAME_STATE };
  }
  const faceH = Math.max(0.08, Math.abs(chin.y - top.y));
  const rawCx = nose ? (left.x + right.x + nose.x) / 3 : (left.x + right.x) * 0.5;
  const rawCy = (top.y + chin.y) * 0.5 - faceH * 0.06;
  const targetZoom = faceH >= 0.44 ? 1.0 : clamp(0.38 / Math.max(0.14, faceH), 1.08, 1.58);
  const halfSpan = 0.5 / targetZoom;
  return {
    cx: clamp(rawCx, halfSpan, 1 - halfSpan),
    cy: clamp(rawCy, halfSpan, 1 - halfSpan),
    zoom: targetZoom,
  };
}

export function stepAutoFrameState(
  prev: AutoFrameState,
  target: AutoFrameState,
  alpha = 0.09
): AutoFrameState {
  const k = clamp(alpha, 0.01, 1);
  const nextCx = Math.abs(target.cx - prev.cx) < 0.004 ? prev.cx : prev.cx + (target.cx - prev.cx) * k;
  const nextCy = Math.abs(target.cy - prev.cy) < 0.004 ? prev.cy : prev.cy + (target.cy - prev.cy) * k;
  const rawZoom =
    Math.abs(target.zoom - prev.zoom) < 0.004 ? prev.zoom : prev.zoom + (target.zoom - prev.zoom) * k;
  const zoom = clamp(rawZoom, 1, 1.65);
  const halfSpan = 0.5 / zoom;
  return {
    cx: clamp(nextCx, halfSpan, 1 - halfSpan),
    cy: clamp(nextCy, halfSpan, 1 - halfSpan),
    zoom,
  };
}

export function detectConstrainedDevice(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') {
    return false;
  }
  const cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : 8;
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  return cores <= 4 || isMobileUa || window.innerWidth < 768;
}

export function resolveCameraPerformanceProfile(
  mode: CameraPerformanceMode,
  constrainedHint?: boolean,
  isRemoteHd = false
): CameraPerformanceProfile {
  const useFluid =
    mode === 'fluid' || (mode === 'auto' && (constrainedHint ?? detectConstrainedDevice()));
  if (useFluid) {
    return {
      effectiveMode: 'fluid',
      maxWidth: isRemoteHd ? 640 : 480,
      frameIntervalMs: 30,
      faceDetectIntervalMs: 80,
      segmentIntervalMs: 55,
      shaderQuality: 0,
    };
  }
  return {
    effectiveMode: 'ultra',
    maxWidth: isRemoteHd ? 960 : 720,
    frameIntervalMs: 26,
    faceDetectIntervalMs: 50,
    segmentIntervalMs: 36,
    shaderQuality: 1,
  };
}

const LANDMARK_ANCHOR_INDICES = [1, 33, 263, 152, 10];

export function smoothLandmarksEMA(
  prev: NormalizedLandmark2D[] | null,
  next: NormalizedLandmark2D[]
): NormalizedLandmark2D[] {
  if (!prev || prev.length !== next.length || next.length === 0) {
    return next.map((p) => ({ x: p.x, y: p.y }));
  }

  let motionSum = 0;
  let count = 0;
  for (const idx of LANDMARK_ANCHOR_INDICES) {
    const pPrev = prev[idx];
    const pNext = next[idx];
    if (!pPrev || !pNext) continue;
    motionSum += Math.hypot(pNext.x - pPrev.x, pNext.y - pPrev.y);
    count++;
  }
  if (count === 0) {
    motionSum = Math.hypot(next[0].x - prev[0].x, next[0].y - prev[0].y);
    count = 1;
  }

  const motion = motionSum / count;
  const alpha = clamp(0.38 + motion * 11.0, 0.38, 0.84);
  const inv = 1 - alpha;

  const out: NormalizedLandmark2D[] = new Array(next.length);
  for (let i = 0; i < next.length; i++) {
    out[i] = {
      x: prev[i].x * inv + next[i].x * alpha,
      y: prev[i].y * inv + next[i].y * alpha,
    };
  }
  return out;
}

export interface FacecamRect {
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function computeFacecamRect(
  canvasW: number,
  canvasH: number,
  cfg: Pick<FacecamConfig, 'shape' | 'position' | 'sizePct'>
): FacecamRect {
  const pct = clamp(cfg.sizePct, 12, 38) / 100;
  const margin = Math.round(Math.min(canvasW, canvasH) * 0.032);

  let w: number;
  let h: number;
  let radius: number;

  if (cfg.shape === 'circle') {
    const diameter = Math.round(canvasW * pct);
    w = diameter;
    h = diameter;
    radius = diameter / 2;
  } else if (cfg.shape === 'card') {
    w = Math.round(canvasW * pct);
    h = Math.round(w * 1.18);
    radius = Math.round(w * 0.12);
  } else {
    w = Math.round(canvasW * (pct * 1.24));
    h = Math.round((w * 9) / 16);
    radius = Math.round(h * 0.12);
  }

  // Clamp within canvas bounds
  w = Math.min(w, Math.round(canvasW * 0.46));
  h = Math.min(h, Math.round(canvasH * 0.58));
  if (cfg.shape === 'circle') {
    const d = Math.min(w, h);
    w = d;
    h = d;
    radius = d / 2;
  }

  let x = margin;
  let y = margin;
  if (cfg.position === 'bottom-right' || cfg.position === 'top-right') {
    x = canvasW - w - margin;
  }
  if (cfg.position === 'bottom-right' || cfg.position === 'bottom-left') {
    y = canvasH - h - margin;
  }

  return { x, y, w, h, radius };
}

export function buildBaseColorFilter(beauty: CameraBeautySettings): string {
  const b = 1 + clamp(beauty.brightness, -25, 35) / 140;
  const smoothFactor = clamp(beauty.smoothness, 0, 100) / 100;
  const defFactor = clamp(beauty.definition, 0, 100) / 100;
  const contrast = 1 - smoothFactor * 0.05 + defFactor * 0.08;
  const sat = 1 - smoothFactor * 0.02 + clamp(beauty.warmth, -15, 25) / 260;
  const sepia = Math.max(0, clamp(beauty.warmth, -15, 25)) * 0.0042;
  return `brightness(${b.toFixed(3)}) contrast(${contrast.toFixed(3)}) saturate(${sat.toFixed(3)}) sepia(${sepia.toFixed(3)})`;
}

export function drawRoundedClipPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export interface BeautyScratchBuffers {
  sharp: HTMLCanvasElement;
  smooth: HTMLCanvasElement;
}

export function createBeautyScratchBuffers(): BeautyScratchBuffers {
  return {
    sharp: document.createElement('canvas'),
    smooth: document.createElement('canvas'),
  };
}

/**
 * Draws a pre-processed GPU AI camera canvas (or raw video fallback) into `rect`
 * with cover-crop, rounded/circular framing, or borderless transparent person cutout.
 */
export function drawProcessedFacecamToContext(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement | HTMLVideoElement,
  rect: FacecamRect,
  options?: {
    transparentCutout?: boolean;
    drawFrameBorder?: boolean;
  }
): void {
  const srcW =
    source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const srcH =
    source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  if (!srcW || !srcH) return;

  const { x, y, w, h, radius } = rect;
  const targetRatio = w / h;
  const srcRatio = srcW / srcH;

  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;
  if (srcRatio > targetRatio) {
    sw = srcH * targetRatio;
    sx = (srcW - sw) / 2;
  } else {
    sh = srcW / targetRatio;
    sy = (srcH - sh) / 2;
  }

  // Transparent person cutout floats naturally over the slide without a solid box/border
  if (options?.transparentCutout) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 4;
    ctx.drawImage(source, sx, sy, sw, sh, x, y, w, h);
    ctx.restore();
    return;
  }

  ctx.save();
  if (options?.drawFrameBorder !== false) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    drawRoundedClipPath(ctx, x, y, w, h, radius);
    ctx.fillStyle = '#0B0D12';
    ctx.fill();
  }
  ctx.restore();

  ctx.save();
  drawRoundedClipPath(ctx, x, y, w, h, radius);
  ctx.clip();
  ctx.drawImage(source, sx, sy, sw, sh, x, y, w, h);
  ctx.restore();

  if (options?.drawFrameBorder !== false) {
    ctx.save();
    drawRoundedClipPath(ctx, x, y, w, h, radius);
    ctx.lineWidth = Math.max(2, Math.round(Math.min(w, h) * 0.015));
    ctx.strokeStyle = 'rgba(212, 168, 83, 0.85)';
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Fallback Canvas 2D beauty renderer used only if WebGL is unavailable.
 */
export function drawBeautifiedCameraFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  rect: FacecamRect,
  cfg: Pick<FacecamConfig, 'mirror' | 'beauty'>,
  buffers: BeautyScratchBuffers,
  options?: { drawFrameBorder?: boolean }
): void {
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;

  const { w, h } = rect;
  const beauty = cfg.beauty;
  const bw = Math.max(120, Math.min(480, Math.round(w)));
  const bh = Math.max(120, Math.min(480, Math.round(h)));

  if (buffers.sharp.width !== bw || buffers.sharp.height !== bh) {
    buffers.sharp.width = bw;
    buffers.sharp.height = bh;
    buffers.smooth.width = bw;
    buffers.smooth.height = bh;
  }

  const sCtx = buffers.sharp.getContext('2d');
  const bCtx = buffers.smooth.getContext('2d');
  if (!sCtx || !bCtx) return;

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const targetRatio = bw / bh;
  const srcRatio = vw / vh;
  let sx = 0;
  let sy = 0;
  let sw = vw;
  let sh = vh;
  if (srcRatio > targetRatio) {
    sw = vh * targetRatio;
    sx = (vw - sw) / 2;
  } else {
    sh = vw / targetRatio;
    sy = (vh - sh) / 2;
  }

  sCtx.save();
  sCtx.clearRect(0, 0, bw, bh);
  if (cfg.mirror) {
    sCtx.translate(bw, 0);
    sCtx.scale(-1, 1);
  }
  sCtx.filter = buildBaseColorFilter(beauty);
  sCtx.drawImage(video, sx, sy, sw, sh, 0, 0, bw, bh);
  sCtx.restore();

  const smoothNorm = clamp(beauty.smoothness, 0, 100) / 100;
  const blemishNorm = clamp(beauty.blemishReduce, 0, 100) / 100;
  const defNorm = clamp(beauty.definition, 0, 100) / 100;

  if (smoothNorm > 0.01 || blemishNorm > 0.01) {
    const blurPx = 1.8 + smoothNorm * 4.6;
    bCtx.save();
    bCtx.clearRect(0, 0, bw, bh);
    bCtx.filter = `blur(${blurPx.toFixed(1)}px) brightness(${(1.02 + blemishNorm * 0.09).toFixed(3)})`;
    bCtx.drawImage(buffers.sharp, 0, 0);
    bCtx.restore();

    if (blemishNorm > 0.01) {
      sCtx.save();
      sCtx.globalCompositeOperation = 'lighten';
      sCtx.globalAlpha = clamp(blemishNorm * 0.5, 0, 0.52);
      sCtx.drawImage(buffers.smooth, 0, 0);
      sCtx.restore();
    }

    if (smoothNorm > 0.01) {
      sCtx.save();
      sCtx.globalCompositeOperation = 'source-over';
      sCtx.globalAlpha = clamp(smoothNorm * 0.38, 0, 0.42);
      sCtx.drawImage(buffers.smooth, 0, 0);
      sCtx.restore();
    }

    if (defNorm > 0.05) {
      sCtx.save();
      sCtx.globalCompositeOperation = 'soft-light';
      sCtx.globalAlpha = clamp(defNorm * 0.18, 0, 0.2);
      sCtx.drawImage(buffers.sharp, 0, 0);
      sCtx.restore();
    }
  }

  drawProcessedFacecamToContext(ctx, buffers.sharp, rect, options);
}
