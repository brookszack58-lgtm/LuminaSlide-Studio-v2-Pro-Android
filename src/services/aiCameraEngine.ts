import {
  FaceLandmarker,
  FilesetResolver,
  ImageSegmenter,
} from '@mediapipe/tasks-vision';
import { installMediaPipeLogRouter } from '../utils/consoleFilter';

installMediaPipeLogRouter();
import {
  DEFAULT_AUTO_FRAME_STATE,
  computeAutoFrameTarget,
  resolveCameraPerformanceProfile,
  smoothLandmarksEMA,
  stepAutoFrameState,
  type AutoFrameState,
  type FacecamConfig,
  type NormalizedLandmark2D,
} from '../utils/cameraBeauty';
import { getStudioBackgroundById } from '../data/studioBackgrounds';
import { WebGLBeautyRenderer } from '../utils/webglBeauty';
import { PhotoAvatarRenderer } from '../utils/photoAvatarRenderer';
import {
  DEFAULT_AVATAR_NEUTRAL_POSE,
  DEFAULT_AVATAR_RIG_STATE,
  DEFAULT_PHOTO_FACE_ANCHORS,
  computeDemoSpeechRig,
  computeIdleAvatarMotion,
  computeVoiceJawOpen,
  extractAvatarRigFromMediaPipe,
  extractPhotoFaceAnchors,
  extractRawNeutralPose,
  stepAvatarRigState,
  type AvatarNeutralPose,
  type AvatarRigState,
  type PhotoFaceAnchors,
} from '../utils/photoAvatarMath';

export type AIEngineStatus = 'idle' | 'loading' | 'ready' | 'fallback';

export interface AICameraStatusSnapshot {
  webglReady: boolean;
  faceMeshStatus: AIEngineStatus;
  segmenterStatus: AIEngineStatus;
  effectiveMode: 'fluid' | 'ultra';
  avgFrameMs: number;
  offlineModelsReady: boolean;
  photoAvatarStatus: 'idle' | 'preparing' | 'ready' | 'error';
  photoAvatarHasFaceRig: boolean;
  photoAvatarHasCutout: boolean;
  photoAvatarTrackingFace: boolean;
  photoAvatarDemoActive: boolean;
  photoAvatarVoiceLevel: number;
}

const LOCAL_MEDIAPIPE_WASM_URL = './mediapipe/wasm';
const CDN_MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';

const FACE_LANDMARKER_MODELS = [
  './mediapipe/models/face_landmarker.task',
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
];
const SELFIE_SEGMENTER_MODELS = [
  './mediapipe/models/selfie_segmenter_landscape.tflite',
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter_landscape/float16/latest/selfie_segmenter_landscape.tflite',
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite',
];

// Canonical MediaPipe 468-landmark polygon indices
const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152,
  148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];
const LEFT_EYE = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
const RIGHT_EYE = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];
const LEFT_BROW = [46, 53, 52, 65, 55, 70, 63, 105, 66, 107];
const RIGHT_BROW = [276, 283, 282, 295, 285, 300, 293, 334, 296, 336];
const LIPS_OUTER = [
  61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185,
];
const LEFT_UNDER_EYE = [33, 130, 110, 24, 23, 22, 26, 112, 243, 133, 155, 154, 153, 145, 144, 163];
const RIGHT_UNDER_EYE = [
  263, 359, 339, 254, 253, 252, 256, 341, 463, 362, 382, 381, 380, 374, 373, 390,
];
const NOSE_BRIDGE = [168, 6, 197, 195, 5, 4];
const LEFT_CHEEK_GLOW = [116, 117, 118, 119, 100, 126, 209, 50, 123];
const RIGHT_CHEEK_GLOW = [345, 346, 347, 348, 329, 355, 429, 280, 352];
const FOREHEAD_GLOW = [10, 109, 67, 108, 151, 337, 297, 338];
const MOUTH_INNER = [
  78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95,
];

function tracePoly(
  ctx: CanvasRenderingContext2D,
  pts: NormalizedLandmark2D[],
  indices: number[],
  w: number,
  h: number
) {
  if (indices.length === 0) return;
  ctx.beginPath();
  for (let i = 0; i < indices.length; i++) {
    const pt = pts[indices[i]];
    if (!pt) continue;
    const x = pt.x * w;
    const y = pt.y * h;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function fillFeatheredPoly(
  ctx: CanvasRenderingContext2D,
  pts: NormalizedLandmark2D[],
  indices: number[],
  w: number,
  h: number,
  fillColor: string,
  featherColor: string,
  featherWidth: number
) {
  tracePoly(ctx, pts, indices, w, h);
  ctx.lineJoin = 'round';
  ctx.lineWidth = featherWidth;
  ctx.strokeStyle = featherColor;
  ctx.stroke();
  ctx.fillStyle = fillColor;
  ctx.fill();
}

/**
 * Shared real-time AI + GPU WebGL Camera Engine.
 * Runs MediaPipe FaceLandmarker (468 points), SelfieSegmenter (body cutout),
 * Center Stage smart face auto-framing, and our GLSL Frequency-Separation Skin-Retouching
 * + Virtual Studio Background shader ONCE per frame. Loads bundled offline assets first.
 */
class AICameraStudioEngine {
  private renderer: WebGLBeautyRenderer | null = null;
  private photoAvatarRenderer: PhotoAvatarRenderer | null = null;
  private localResolverPromise: ReturnType<typeof FilesetResolver.forVisionTasks> | null = null;
  private cdnResolverPromise: ReturnType<typeof FilesetResolver.forVisionTasks> | null = null;
  private offlineModelsReady = false;

  private faceLandmarker: FaceLandmarker | null = null;
  private faceMeshStatus: AIEngineStatus = 'idle';
  private faceLoadingPromise: Promise<void> | null = null;

  private segmenter: ImageSegmenter | null = null;
  private segmenterStatus: AIEngineStatus = 'idle';
  private segmenterLoadingPromise: Promise<void> | null = null;

  private photoAvatarStatus: 'idle' | 'preparing' | 'ready' | 'error' = 'idle';
  private photoAvatarKey = '';
  private photoAvatarPreparePromise: Promise<void> | null = null;
  private photoAvatarHasFaceRig = false;
  private photoAvatarHasCutout = false;
  private photoAvatarTrackingFace = false;
  private photoAvatarNeutral: AvatarNeutralPose = { ...DEFAULT_AVATAR_NEUTRAL_POSE };
  private neutralSamples: AvatarNeutralPose[] = [];
  private avatarRigTarget: AvatarRigState = { ...DEFAULT_AVATAR_RIG_STATE };
  private avatarRigCurrent: AvatarRigState = { ...DEFAULT_AVATAR_RIG_STATE };
  private avatarMissedFrames = 0;
  private lastAvatarStepAt = 0;
  private voiceLevel = 0;
  private voiceFormant = 0.5;

  private faceMaskCanvas: HTMLCanvasElement;
  private faceMaskCtx: CanvasRenderingContext2D | null;
  private hasFaceMask = false;
  private smoothedLandmarks: NormalizedLandmark2D[] | null = null;
  private missedFaceFrames = 0;
  private lastFaceSeenAt = 0;
  private autoFrameState: AutoFrameState = { ...DEFAULT_AUTO_FRAME_STATE };

  private personMaskData: Uint8Array | null = null;
  private personMaskWidth = 0;
  private personMaskHeight = 0;
  private temporalPersonAlpha: Float32Array | null = null;
  private hasPersonMask = false;

  private bgImageCache = new Map<string, HTMLImageElement>();

  private lastFrameTimestamp = 0;
  private lastFaceDetectAt = 0;
  private lastSegmentAt = 0;
  private lastRenderAt = 0;
  private faceMaskVersion = 0;
  private personMaskVersion = 0;
  private lastVideoTime = -1;
  private lastConfigSignature = '';

  private effectiveMode: 'fluid' | 'ultra' = resolveCameraPerformanceProfile('auto').effectiveMode;
  private autoDowngradedToFluid = false;
  private batterySaver = false;
  private slowFrameStreak = 0;
  private avgFrameMs = 0;

  private demoSpeechStartAt = 0;
  private demoSpeechUntil = 0;
  private lastVoiceEmitAt = 0;

  private listeners = new Set<(snap: AICameraStatusSnapshot) => void>();

  public setBatterySaver(enabled: boolean) {
    this.batterySaver = Boolean(enabled);
    if (this.batterySaver && this.effectiveMode !== 'fluid') {
      this.effectiveMode = 'fluid';
      this.emitStatus();
    }
  }

  public setVoiceLevel(level: number, formant?: number) {
    const next = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0;
    const prev = this.voiceLevel;
    this.voiceLevel = next;
    if (next === 0) {
      this.voiceFormant = 0.5;
    } else if (typeof formant === 'number' && Number.isFinite(formant)) {
      this.voiceFormant = Math.max(0, Math.min(1, formant));
    }
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (
      (next === 0 && prev > 0) ||
      (Math.abs(next - prev) >= 0.04 && now - this.lastVoiceEmitAt >= 90)
    ) {
      this.lastVoiceEmitAt = now;
      this.emitStatus();
    }
  }

  public getVoiceLevel(): number {
    return this.voiceLevel;
  }

  public triggerDemoSpeech(durationMs = 4200) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this.demoSpeechUntil > now) {
      this.demoSpeechUntil = 0;
      this.emitStatus();
      return;
    }
    this.demoSpeechStartAt = now;
    this.demoSpeechUntil = now + Math.max(1500, durationMs);
    this.emitStatus();
  }

  public stopDemoSpeech() {
    if (this.demoSpeechUntil > 0) {
      this.demoSpeechUntil = 0;
      this.emitStatus();
    }
  }

  public recenterPhotoAvatar() {
    this.neutralSamples = [];
    this.photoAvatarNeutral = { ...DEFAULT_AVATAR_NEUTRAL_POSE };
  }

  constructor() {
    if (typeof document !== 'undefined') {
      this.faceMaskCanvas = document.createElement('canvas');
      this.faceMaskCanvas.width = 128;
      this.faceMaskCanvas.height = 72;
      this.faceMaskCtx = this.faceMaskCanvas.getContext('2d');
    } else {
      this.faceMaskCanvas = null as unknown as HTMLCanvasElement;
      this.faceMaskCtx = null;
    }
  }

  private ensureRenderer(): WebGLBeautyRenderer {
    if (!this.renderer) {
      this.renderer = new WebGLBeautyRenderer(720, 405);
      this.emitStatus();
    }
    return this.renderer;
  }

  private ensurePhotoAvatarRenderer(): PhotoAvatarRenderer {
    if (!this.photoAvatarRenderer) {
      this.photoAvatarRenderer = new PhotoAvatarRenderer(640, 480);
    }
    return this.photoAvatarRenderer;
  }

  public getStatus(): AICameraStatusSnapshot {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      webglReady: Boolean(this.renderer?.isSupported()),
      faceMeshStatus: this.faceMeshStatus,
      segmenterStatus: this.segmenterStatus,
      effectiveMode: this.effectiveMode,
      avgFrameMs: Math.round(this.avgFrameMs * 10) / 10,
      offlineModelsReady: this.offlineModelsReady,
      photoAvatarStatus: this.photoAvatarStatus,
      photoAvatarHasFaceRig: this.photoAvatarHasFaceRig,
      photoAvatarHasCutout: this.photoAvatarHasCutout,
      photoAvatarTrackingFace: this.photoAvatarTrackingFace,
      photoAvatarDemoActive: this.demoSpeechUntil > now,
      photoAvatarVoiceLevel: Math.round(this.voiceLevel * 100) / 100,
    };
  }

  public subscribeStatus(fn: (snap: AICameraStatusSnapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.getStatus());
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emitStatus() {
    const snap = this.getStatus();
    this.listeners.forEach((fn) => fn(snap));
  }

  private getVisionResolver(source: 'local' | 'cdn') {
    if (source === 'local') {
      if (!this.localResolverPromise) {
        this.localResolverPromise = FilesetResolver.forVisionTasks(LOCAL_MEDIAPIPE_WASM_URL);
      }
      return this.localResolverPromise;
    }
    if (!this.cdnResolverPromise) {
      this.cdnResolverPromise = FilesetResolver.forVisionTasks(CDN_MEDIAPIPE_WASM_URL);
    }
    return this.cdnResolverPromise;
  }

  public ensureFaceLandmarkerLoaded() {
    if (this.faceLandmarker || this.faceLoadingPromise || this.faceMeshStatus === 'fallback') {
      return;
    }
    this.faceMeshStatus = 'loading';
    this.emitStatus();

    this.faceLoadingPromise = (async () => {
      try {
        let created: FaceLandmarker | null = null;
        for (const wasmSource of ['local', 'cdn'] as const) {
          let vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;
          try {
            vision = await this.getVisionResolver(wasmSource);
          } catch {
            continue;
          }
          const candidateModels =
            wasmSource === 'local'
              ? FACE_LANDMARKER_MODELS.filter((u) => u.startsWith('./'))
              : FACE_LANDMARKER_MODELS.filter((u) => !u.startsWith('./'));
          for (const modelUrl of candidateModels) {
            for (const delegate of ['GPU', 'CPU'] as const) {
              try {
                created = await FaceLandmarker.createFromOptions(vision, {
                  baseOptions: {
                    modelAssetPath: modelUrl,
                    delegate,
                  },
                  runningMode: 'VIDEO',
                  numFaces: 1,
                  minFaceDetectionConfidence: 0.45,
                  minFacePresenceConfidence: 0.45,
                  minTrackingConfidence: 0.45,
                  outputFaceBlendshapes: true,
                  outputFacialTransformationMatrixes: true,
                });
              } catch {
                // Retry without blendshapes/matrixes before moving to the next delegate
                try {
                  created = await FaceLandmarker.createFromOptions(vision, {
                    baseOptions: {
                      modelAssetPath: modelUrl,
                      delegate,
                    },
                    runningMode: 'VIDEO',
                    numFaces: 1,
                    minFaceDetectionConfidence: 0.45,
                    minFacePresenceConfidence: 0.45,
                    minTrackingConfidence: 0.45,
                  });
                } catch {
                  created = null;
                }
              }
              if (created) {
                if (wasmSource === 'local' && modelUrl.startsWith('./')) {
                  this.offlineModelsReady = true;
                }
                break;
              }
            }
            if (created) break;
          }
          if (created) break;
        }
        if (created) {
          this.faceLandmarker = created;
          this.faceMeshStatus = 'ready';
        } else {
          this.faceMeshStatus = 'fallback';
        }
      } catch {
        this.faceMeshStatus = 'fallback';
      } finally {
        this.faceLoadingPromise = null;
        this.emitStatus();
      }
    })();
  }

  public ensureSegmenterLoaded() {
    if (this.segmenter || this.segmenterLoadingPromise || this.segmenterStatus === 'fallback') {
      return;
    }
    this.segmenterStatus = 'loading';
    this.emitStatus();

    this.segmenterLoadingPromise = (async () => {
      try {
        let created: ImageSegmenter | null = null;
        for (const wasmSource of ['local', 'cdn'] as const) {
          let vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;
          try {
            vision = await this.getVisionResolver(wasmSource);
          } catch {
            continue;
          }
          const candidateModels =
            wasmSource === 'local'
              ? SELFIE_SEGMENTER_MODELS.filter((u) => u.startsWith('./'))
              : SELFIE_SEGMENTER_MODELS.filter((u) => !u.startsWith('./'));
          for (const modelUrl of candidateModels) {
            for (const delegate of ['GPU', 'CPU'] as const) {
              try {
                created = await ImageSegmenter.createFromOptions(vision, {
                  baseOptions: {
                    modelAssetPath: modelUrl,
                    delegate,
                  },
                  runningMode: 'VIDEO',
                  outputCategoryMask: false,
                  outputConfidenceMasks: true,
                });
                if (created) {
                  if (wasmSource === 'local' && modelUrl.startsWith('./')) {
                    this.offlineModelsReady = true;
                  }
                  break;
                }
              } catch {
                // try next delegate / model / resolver
              }
            }
            if (created) break;
          }
          if (created) break;
        }

        if (created) {
          this.segmenter = created;
          this.segmenterStatus = 'ready';
        } else {
          this.segmenterStatus = 'fallback';
        }
      } catch {
        this.segmenterStatus = 'fallback';
      } finally {
        this.segmenterLoadingPromise = null;
        this.emitStatus();
      }
    })();
  }

  private getOrLoadBgImage(src: string | null): HTMLImageElement | null {
    if (!src) return null;
    const cached = this.bgImageCache.get(src);
    if (cached) return cached;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = src;
    this.bgImageCache.set(src, img);
    return img;
  }

  private updateFaceMask(video: HTMLVideoElement, tsMs: number) {
    if (!this.faceLandmarker || !this.faceMaskCtx) return;
    try {
      const result = this.faceLandmarker.detectForVideo(video, tsMs);
      const rawPts = result.faceLandmarks?.[0];
      const ctx = this.faceMaskCtx;
      const w = this.faceMaskCanvas.width;
      const h = this.faceMaskCanvas.height;

      if (!rawPts || rawPts.length < 400) {
        this.missedFaceFrames++;
        if (this.missedFaceFrames >= 2) {
          this.smoothedLandmarks = null;
          this.hasFaceMask = false;
          ctx.clearRect(0, 0, w, h);
          this.faceMaskVersion++;
        }
        return;
      }

      this.missedFaceFrames = 0;
      const pts = smoothLandmarksEMA(this.smoothedLandmarks, rawPts);
      this.smoothedLandmarks = pts;

      ctx.save();
      ctx.clearRect(0, 0, w, h);

      // 1) Red channel + Alpha=1: Full face skin oval (native feathered stroke, zero ctx.filter)
      fillFeatheredPoly(
        ctx,
        pts,
        FACE_OVAL,
        w,
        h,
        'rgba(255, 0, 0, 1)',
        'rgba(180, 0, 0, 0.55)',
        5
      );

      // 2) Green channel (additive): Targeted Under-Eye (Ojeras) lift crescents
      ctx.globalCompositeOperation = 'lighter';
      fillFeatheredPoly(
        ctx,
        pts,
        LEFT_UNDER_EYE,
        w,
        h,
        'rgba(0, 235, 0, 1)',
        'rgba(0, 120, 0, 1)',
        3.5
      );
      fillFeatheredPoly(
        ctx,
        pts,
        RIGHT_UNDER_EYE,
        w,
        h,
        'rgba(0, 235, 0, 1)',
        'rgba(0, 120, 0, 1)',
        3.5
      );

      // 3) Blue channel (additive): Dimensional Studio Key-Light Glow (cheekbones, forehead, nose)
      fillFeatheredPoly(
        ctx,
        pts,
        LEFT_CHEEK_GLOW,
        w,
        h,
        'rgba(0, 0, 215, 1)',
        'rgba(0, 0, 110, 1)',
        4.5
      );
      fillFeatheredPoly(
        ctx,
        pts,
        RIGHT_CHEEK_GLOW,
        w,
        h,
        'rgba(0, 0, 215, 1)',
        'rgba(0, 0, 110, 1)',
        4.5
      );
      fillFeatheredPoly(
        ctx,
        pts,
        FOREHEAD_GLOW,
        w,
        h,
        'rgba(0, 0, 215, 1)',
        'rgba(0, 0, 110, 1)',
        4.5
      );

      ctx.strokeStyle = 'rgba(0, 0, 225, 1)';
      ctx.lineWidth = Math.max(3, w * 0.032);
      ctx.lineCap = 'round';
      ctx.beginPath();
      NOSE_BRIDGE.forEach((idx, i) => {
        const pt = pts[idx];
        if (!pt) return;
        if (i === 0) ctx.moveTo(pt.x * w, pt.y * h);
        else ctx.lineTo(pt.x * w, pt.y * h);
      });
      ctx.stroke();

      // 4) Protect Eyebrows (R=0, G=0, B=0, Alpha=1)
      ctx.globalCompositeOperation = 'source-over';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 1.5;
      ctx.fillStyle = 'rgba(0, 0, 0, 1)';
      ctx.strokeStyle = 'rgba(0, 0, 0, 1)';
      for (const poly of [LEFT_BROW, RIGHT_BROW]) {
        tracePoly(ctx, pts, poly, w, h);
        ctx.fill();
        ctx.stroke();
      }

      // 4b) Protect & tag Outer Lips (R=0, G=0, B=220, Alpha=1 -> disjoint lipZone)
      ctx.lineWidth = 1.2;
      ctx.fillStyle = 'rgba(0, 0, 220, 1)';
      ctx.strokeStyle = 'rgba(0, 0, 220, 1)';
      tracePoly(ctx, pts, LIPS_OUTER, w, h);
      ctx.fill();
      ctx.stroke();

      // 5) Protect & tag Eyes & Inner Mouth (R=0, G=225, B=0, Alpha=1 -> enables eyeTeethZone)
      ctx.lineWidth = 1.2;
      ctx.fillStyle = 'rgba(0, 225, 0, 1)';
      ctx.strokeStyle = 'rgba(0, 225, 0, 1)';
      for (const poly of [LEFT_EYE, RIGHT_EYE, MOUTH_INNER]) {
        tracePoly(ctx, pts, poly, w, h);
        ctx.fill();
        ctx.stroke();
      }

      ctx.restore();
      this.hasFaceMask = true;
      this.faceMaskVersion++;
    } catch {
      // keep previous mask if a single frame fails
    }
  }

  private updatePersonMask(video: HTMLVideoElement, tsMs: number) {
    if (!this.segmenter) return;
    try {
      const result = this.segmenter.segmentForVideo(video, tsMs);
      const mask = result.confidenceMasks?.[0];
      if (!mask) {
        result.close();
        return;
      }

      const mw = mask.width;
      const mh = mask.height;
      const floats = mask.getAsFloat32Array();
      const count = mw * mh;

      if (
        !this.personMaskData ||
        !this.temporalPersonAlpha ||
        mw !== this.personMaskWidth ||
        mh !== this.personMaskHeight
      ) {
        this.personMaskWidth = mw;
        this.personMaskHeight = mh;
        this.personMaskData = new Uint8Array(count);
        this.temporalPersonAlpha = new Float32Array(count);
      }

      const data = this.personMaskData;
      const prev = this.temporalPersonAlpha;

      // Temporal smoothing eliminates flicker around hair strands & shoulders (1-byte LUMINANCE)
      for (let i = 0; i < count; i++) {
        const raw = floats[i];
        const smoothed = prev[i] * 0.28 + raw * 0.72;
        prev[i] = smoothed;
        data[i] = Math.max(0, Math.min(255, Math.round(smoothed * 255)));
      }

      this.hasPersonMask = true;
      this.personMaskVersion++;
      result.close();
    } catch {
      // preserve previous mask on transient error
    }
  }

  /**
   * Processes the current webcam frame ONCE (rate-capped by the active performance
   * profile so multiple callers in the same frame reuse the exact same GPU output canvas).
   * When Photo Avatar 2.5D mode is enabled, real camera video is strictly used ONLY for
   * hidden landmark/blendshape tracking and is NEVER drawn or returned.
   */
  public processFrame(
    video: HTMLVideoElement | null,
    config: FacecamConfig,
    isRemoteHd = false
  ): HTMLCanvasElement | null {
    if (config.photoAvatar?.enabled) {
      return this.processPhotoAvatarFrame(video, config);
    }

    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
      return null;
    }

    const renderer = this.ensureRenderer();
    if (!renderer.isSupported()) {
      return null;
    }

    if (config.performanceMode !== 'auto') {
      this.autoDowngradedToFluid = false;
      this.slowFrameStreak = 0;
    }

    const profile =
      this.batterySaver || (config.performanceMode === 'auto' && this.autoDowngradedToFluid)
        ? resolveCameraPerformanceProfile('fluid', undefined, isRemoteHd)
        : resolveCameraPerformanceProfile(config.performanceMode, undefined, isRemoteHd);

    if (profile.effectiveMode !== this.effectiveMode) {
      this.effectiveMode = profile.effectiveMode;
      this.emitStatus();
    }

    const now = performance.now();
    const minRenderInterval = this.batterySaver ? Math.max(56, profile.frameIntervalMs) : profile.frameIntervalMs;
    const minSegmentInterval = this.batterySaver ? Math.max(220, profile.segmentIntervalMs * 2) : profile.segmentIntervalMs;
    const minFaceInterval = this.batterySaver ? Math.max(140, profile.faceDetectIntervalMs * 2) : profile.faceDetectIntervalMs;

    const b = config.beauty;
    // Trigger lazy AI model loading based on active features
    const beautyActive =
      b.smoothness > 0 ||
      b.blemishReduce > 0 ||
      b.underEyeLift > 0 ||
      b.studioGlow > 0 ||
      b.matteControl > 0 ||
      b.eyeBrighten > 0 ||
      b.rosyBlush > 0 ||
      b.lowLightDenoise > 0 ||
      b.colorFilter !== 'none';
    const needsFaceMesh = beautyActive || Boolean(config.autoFrame);
    if (needsFaceMesh) {
      this.ensureFaceLandmarkerLoaded();
    }

    const needsSeg = config.virtualBg.mode !== 'none';
    if (needsSeg) {
      this.ensureSegmenterLoaded();
    }

    const configSig = `${config.mirror ? 1 : 0}|${profile.effectiveMode}|${profile.shaderQuality}|${config.autoFrame ? 1 : 0}|${config.virtualBg.mode}|${config.virtualBg.presetId}|${config.virtualBg.customImageUrl?.length || 0}|${config.virtualBg.bgBlur}|${config.virtualBg.edgeSoftness}|${b.smoothness}|${b.blemishReduce}|${b.underEyeLift}|${b.studioGlow}|${b.matteControl}|${b.eyeBrighten}|${b.skinTextureKeep}|${b.rosyBlush}|${b.lowLightDenoise}|${b.brightness}|${b.warmth}|${b.definition}|${b.colorFilter}|${b.filterIntensity}`;
    const willRunSeg = needsSeg && Boolean(this.segmenter) && now - this.lastSegmentAt >= minSegmentInterval;
    const willRunFace = !willRunSeg && needsFaceMesh && Boolean(this.faceLandmarker) && now - this.lastFaceDetectAt >= minFaceInterval;
    if (
      !willRunSeg &&
      !willRunFace &&
      video.currentTime === this.lastVideoTime &&
      configSig === this.lastConfigSignature &&
      now - this.lastRenderAt < 120
    ) {
      return renderer.canvas;
    }

    // Deduplicate calls within profile frame interval (shared by Stage, Popover, and Recorder)
    if (now - this.lastRenderAt < minRenderInterval) {
      return renderer.canvas;
    }
    this.lastRenderAt = now;
    this.lastVideoTime = video.currentTime;
    this.lastConfigSignature = configSig;
    const startMs = now;

    // Strictly monotonic timestamp for MediaPipe VIDEO mode
    const tsMs = Math.max(this.lastFrameTimestamp + 1, Math.round(now));
    this.lastFrameTimestamp = tsMs;

    // Stagger AI models so segmentation and face landmarks never block the same frame
    let ranAiThisFrame = false;
    if (willRunSeg) {
      this.lastSegmentAt = now;
      this.updatePersonMask(video, tsMs);
      ranAiThisFrame = true;
    }
    if (!ranAiThisFrame && willRunFace) {
      this.lastFaceDetectAt = now;
      this.updateFaceMask(video, tsMs);
    }

    // Update Center Stage smart face auto-framing
    if (config.autoFrame) {
      let target: AutoFrameState | null = null;
      if (this.smoothedLandmarks) {
        this.lastFaceSeenAt = now;
        target = computeAutoFrameTarget(this.smoothedLandmarks, true);
      } else if (now - this.lastFaceSeenAt > 1800) {
        target = DEFAULT_AUTO_FRAME_STATE;
      }
      if (target) {
        this.autoFrameState = stepAutoFrameState(this.autoFrameState, target, 0.09);
      }
    } else {
      this.autoFrameState = stepAutoFrameState(
        this.autoFrameState,
        DEFAULT_AUTO_FRAME_STATE,
        0.22
      );
    }

    // Resolve background image & ambient light-wrap tint
    let bgImage: HTMLImageElement | null = null;
    let ambientTint: [number, number, number] = [0.85, 0.85, 0.85];
    if (config.virtualBg.mode === 'preset') {
      const preset = getStudioBackgroundById(config.virtualBg.presetId);
      bgImage = this.getOrLoadBgImage(preset.src);
      ambientTint = preset.ambientTint;
    } else if (config.virtualBg.mode === 'custom' && config.virtualBg.customImageUrl) {
      bgImage = this.getOrLoadBgImage(config.virtualBg.customImageUrl);
    }

    const rendered = renderer.render({
      video,
      mirror: config.mirror,
      maxWidth: profile.maxWidth,
      quality: profile.shaderQuality,
      beauty: config.beauty,
      faceMaskCanvas: this.faceMaskCanvas,
      hasFaceMask: this.hasFaceMask,
      faceMaskVersion: this.faceMaskVersion,
      personMaskData: this.personMaskData,
      personMaskWidth: this.personMaskWidth,
      personMaskHeight: this.personMaskHeight,
      hasPersonMask: this.hasPersonMask,
      personMaskVersion: this.personMaskVersion,
      bgMode: config.virtualBg.mode,
      bgImage,
      bgBlur: config.virtualBg.bgBlur,
      edgeSoftness: config.virtualBg.edgeSoftness,
      ambientTint,
      cropCenter: [this.autoFrameState.cx, this.autoFrameState.cy],
      cropZoom: this.autoFrameState.zoom,
    });

    const elapsed = performance.now() - startMs;
    this.avgFrameMs = this.avgFrameMs === 0 ? elapsed : this.avgFrameMs * 0.85 + elapsed * 0.15;

    if (
      config.performanceMode === 'auto' &&
      !this.autoDowngradedToFluid &&
      profile.effectiveMode === 'ultra'
    ) {
      if (elapsed > 22) {
        this.slowFrameStreak++;
        if (this.slowFrameStreak >= 18) {
          this.autoDowngradedToFluid = true;
          this.effectiveMode = 'fluid';
          this.emitStatus();
        }
      } else if (elapsed <= 16 && this.slowFrameStreak > 0) {
        this.slowFrameStreak--;
      }
    }

    return rendered ? renderer.canvas : null;
  }

  /**
   * Lightweight single-frame face landmark detection for Oratory Coach eye-contact tracking.
   */
  public detectSingleFrameFaceLandmarks(
    video: HTMLVideoElement
  ): NormalizedLandmark2D[] | null {
    if (!video || video.readyState < 2) return null;
    this.ensureFaceLandmarkerLoaded();
    if (!this.faceLandmarker) return null;
    try {
      const tsMs = Math.max(this.lastFrameTimestamp + 1, Math.round(performance.now()));
      this.lastFrameTimestamp = tsMs;
      const result = this.faceLandmarker.detectForVideo(video, tsMs);
      const raw = result.faceLandmarks?.[0];
      if (!raw || raw.length < 264) return null;
      return raw.map((p) => ({ x: p.x, y: p.y }));
    } catch {
      return null;
    }
  }

  /**
   * Runs bundled offline MediaPipe SelfieSegmenter in IMAGE mode on a still photo
   * and returns a transparent PNG cutout DataURL (or null if unavailable).
   */
  public async segmentStillImageToCutout(
    img: HTMLImageElement,
    faceCenter?: { x: number; y: number }
  ): Promise<string | null> {
    if (typeof document === 'undefined' || !img || img.naturalWidth <= 0) return null;
    let imageSegmenter: ImageSegmenter | null = null;
    try {
      const vision = await this.getVisionResolver('local');
      imageSegmenter = await ImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: SELFIE_SEGMENTER_MODELS[0],
          delegate: 'CPU',
        },
        runningMode: 'IMAGE',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });

      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(2, Math.round(img.naturalWidth * scale));
      const h = Math.max(2, Math.round(img.naturalHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, w, h);

      const result = imageSegmenter.segment(canvas);
      const masks = result.confidenceMasks;
      const mask = masks && masks.length >= 2 ? masks[1] : masks?.[0];
      if (!mask) {
        result.close();
        return null;
      }

      const maskW = mask.width;
      const maskH = mask.height;
      const floats = mask.getAsFloat32Array();
      const sampleAt = (nx: number, ny: number) => {
        const mx = Math.max(0, Math.min(maskW - 1, Math.floor(nx * maskW)));
        const my = Math.max(0, Math.min(maskH - 1, Math.floor(ny * maskH)));
        return floats[my * maskW + mx] ?? 0;
      };
      const fc = faceCenter ?? { x: 0.5, y: 0.42 };
      const faceConf =
        (sampleAt(fc.x, fc.y) +
          sampleAt(fc.x - 0.05, fc.y) +
          sampleAt(fc.x + 0.05, fc.y) +
          sampleAt(fc.x, fc.y - 0.05) +
          sampleAt(fc.x, fc.y + 0.05)) /
        5;
      const cornerConf =
        (sampleAt(0.04, 0.04) +
          sampleAt(0.96, 0.04) +
          sampleAt(0.04, 0.96) +
          sampleAt(0.96, 0.96)) /
        4;
      const invertMask = faceConf < cornerConf - 0.12 || (faceConf < 0.35 && cornerConf > 0.55);
      const effectiveFaceConf = invertMask ? 1 - faceConf : faceConf;

      // Safety guard: never accept a cutout that erases the person's face!
      if (effectiveFaceConf < 0.45) {
        result.close();
        return null;
      }

      const imgData = ctx.getImageData(0, 0, w, h);
      const pixels = imgData.data;
      let opaqueCount = 0;

      for (let y = 0; y < h; y++) {
        const my = Math.min(maskH - 1, Math.floor((y / h) * maskH));
        for (let x = 0; x < w; x++) {
          const mx = Math.min(maskW - 1, Math.floor((x / w) * maskW));
          const rawConf = floats[my * maskW + mx] ?? 0;
          const conf = invertMask ? 1 - rawConf : rawConf;
          // Smooth threshold edge (0.32..0.66) for clean cutout halo
          const alpha = Math.max(0, Math.min(1, (conf - 0.32) / 0.34));
          if (alpha > 0.35) opaqueCount++;
          const idx = (y * w + x) * 4;
          pixels[idx + 3] = Math.round(pixels[idx + 3] * alpha);
        }
      }

      result.close();
      const coverage = opaqueCount / (w * h);
      if (coverage < 0.08 || coverage > 0.98) {
        return null;
      }

      ctx.putImageData(imgData, 0, 0);
      return canvas.toDataURL('image/png');
    } catch {
      return null;
    } finally {
      try {
        imageSegmenter?.close();
      } catch {
        // ignore
      }
    }
  }

  /**
   * Runs bundled offline MediaPipe FaceLandmarker in IMAGE mode on a still portrait photo
   * so the 2.5D avatar mesh, eyelids, eyebrows, and mouth cavity align to the user's photo.
   */
  public async detectStillPhotoFaceLandmarks(
    img: HTMLImageElement
  ): Promise<NormalizedLandmark2D[] | null> {
    if (typeof document === 'undefined' || !img || img.naturalWidth <= 0) return null;
    let landmarker: FaceLandmarker | null = null;
    try {
      for (const wasmSource of ['local', 'cdn'] as const) {
        let vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;
        try {
          vision = await this.getVisionResolver(wasmSource);
        } catch {
          continue;
        }
        const modelUrl =
          wasmSource === 'local'
            ? FACE_LANDMARKER_MODELS[0]
            : FACE_LANDMARKER_MODELS[FACE_LANDMARKER_MODELS.length - 1];
        try {
          landmarker = await FaceLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: modelUrl,
              delegate: 'CPU',
            },
            runningMode: 'IMAGE',
            numFaces: 1,
            minFaceDetectionConfidence: 0.35,
            minFacePresenceConfidence: 0.35,
          });
          if (landmarker) break;
        } catch {
          landmarker = null;
        }
      }
      if (!landmarker) return null;

      const maxDim = 768;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(2, Math.round(img.naturalWidth * scale));
      const h = Math.max(2, Math.round(img.naturalHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, w, h);

      const result = landmarker.detect(canvas);
      const raw = result.faceLandmarks?.[0];
      if (!raw || raw.length < 400) return null;
      return raw.map((p) => ({ x: p.x, y: p.y }));
    } catch {
      return null;
    } finally {
      try {
        landmarker?.close();
      } catch {
        // ignore
      }
    }
  }

  private loadHtmlImage(src: string): Promise<HTMLImageElement | null> {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  private withTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
    return new Promise((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(fallback);
        }
      }, timeoutMs);
      promise
        .then((val) => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            resolve(val);
          }
        })
        .catch(() => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            resolve(fallback);
          }
        });
    });
  }

  public async preparePhotoAvatar(
    photoDataUrl: string | null,
    removePhotoBg: boolean
  ): Promise<void> {
    const renderer = this.ensurePhotoAvatarRenderer();
    if (!photoDataUrl) {
      this.photoAvatarKey = '';
      this.photoAvatarStatus = 'idle';
      this.photoAvatarHasFaceRig = false;
      this.photoAvatarHasCutout = false;
      this.photoAvatarTrackingFace = false;
      this.demoSpeechUntil = 0;
      renderer.clearPhoto();
      this.emitStatus();
      return;
    }

    const key = `${photoDataUrl.length}:${photoDataUrl.slice(0, 64)}:${removePhotoBg ? 1 : 0}`;
    if (key === this.photoAvatarKey && (this.photoAvatarStatus === 'ready' || this.photoAvatarPreparePromise)) {
      return;
    }
    this.photoAvatarKey = key;
    this.photoAvatarStatus = 'preparing';
    this.photoAvatarHasFaceRig = false;
    this.photoAvatarHasCutout = false;
    this.emitStatus();

    let task: Promise<void> | null = null;
    task = (async () => {
      try {
        const img = await this.loadHtmlImage(photoDataUrl);
        if (!img || this.photoAvatarKey !== key) {
          if (this.photoAvatarKey === key) {
            this.photoAvatarStatus = 'error';
            this.emitStatus();
          }
          return;
        }

        // Show the uploaded photo IMMEDIATELY with default portrait anchors (never black/stalled)
        renderer.setPhoto(img, { ...DEFAULT_PHOTO_FACE_ANCHORS }, false);
        this.emitStatus();

        // Refine facial anchors asynchronously with a safety timeout
        const landmarks = await this.withTimeout(
          this.detectStillPhotoFaceLandmarks(img),
          6500,
          null
        );
        if (this.photoAvatarKey !== key) return;
        const anchors: PhotoFaceAnchors = extractPhotoFaceAnchors(landmarks);
        renderer.setPhoto(img, anchors, false);
        this.photoAvatarHasFaceRig = anchors.detected;
        this.emitStatus();

        let finalImg: HTMLImageElement = img;
        let hasCutout = false;
        if (removePhotoBg) {
          const cutoutUrl = await this.withTimeout(
            this.segmentStillImageToCutout(img, {
              x: anchors.cx,
              y: anchors.cy,
            }),
            6500,
            null
          );
          if (this.photoAvatarKey !== key) return;
          if (cutoutUrl) {
            const cutoutImg = await this.loadHtmlImage(cutoutUrl);
            if (this.photoAvatarKey !== key) return;
            if (cutoutImg) {
              finalImg = cutoutImg;
              hasCutout = true;
            }
          }
        }

        renderer.setPhoto(finalImg, anchors, hasCutout);
        this.photoAvatarHasFaceRig = anchors.detected;
        this.photoAvatarHasCutout = hasCutout;
        this.photoAvatarStatus = 'ready';
        this.recenterPhotoAvatar();
        this.emitStatus();
      } catch {
        if (this.photoAvatarKey === key) {
          // If the raw photo already loaded into the renderer, keep it usable instead of failing blank
          this.photoAvatarStatus = renderer.hasPhoto() ? 'ready' : 'error';
          this.emitStatus();
        }
      } finally {
        if (this.photoAvatarPreparePromise === task) {
          this.photoAvatarPreparePromise = null;
        }
      }
    })();

    this.photoAvatarPreparePromise = task;
    await task;
  }

  private processPhotoAvatarFrame(
    video: HTMLVideoElement | null,
    config: FacecamConfig
  ): HTMLCanvasElement {
    const renderer = this.ensurePhotoAvatarRenderer();
    const av = config.photoAvatar;

    if (!av.photoDataUrl) {
      if (this.photoAvatarKey !== '') {
        void this.preparePhotoAvatar(null, av.removePhotoBg);
      }
      return renderer.renderPlaceholder('Sube tu foto en Avatar');
    }

    const desiredKey = `${av.photoDataUrl.length}:${av.photoDataUrl.slice(0, 64)}:${av.removePhotoBg ? 1 : 0}`;
    if (desiredKey !== this.photoAvatarKey) {
      void this.preparePhotoAvatar(av.photoDataUrl, av.removePhotoBg);
    }

    if (!renderer.hasPhoto()) {
      const msg =
        this.photoAvatarStatus === 'error'
          ? 'No se pudo cargar la foto'
          : 'Preparando Avatar IA…';
      return renderer.renderPlaceholder(msg);
    }

    const now = performance.now();
    const dtSec = this.lastAvatarStepAt > 0 ? Math.min(0.1, (now - this.lastAvatarStepAt) / 1000) : 1 / 30;
    this.lastAvatarStepAt = now;

    // Lazy-load ONLY FaceLandmarker (never run SelfieSegmenter on live video in Avatar mode)
    if (video) {
      this.ensureFaceLandmarkerLoaded();
    }

    const minFaceInterval = this.batterySaver ? 90 : 48;
    const voiceJaw = computeVoiceJawOpen(this.voiceLevel);
    const voiceFunnel =
      voiceJaw > 0.08 ? Math.min(0.85, (1 - this.voiceFormant) * voiceJaw * 0.85) : 0;
    const voiceWide =
      voiceJaw > 0.08 ? Math.min(0.85, this.voiceFormant * voiceJaw * 0.75) : 0;
    const demoActive = this.demoSpeechUntil > now;
    if (this.demoSpeechUntil > 0 && !demoActive) {
      this.demoSpeechUntil = 0;
      this.emitStatus();
    }

    if (demoActive) {
      this.avatarRigTarget = computeDemoSpeechRig((now - this.demoSpeechStartAt) / 1000);
    } else if (
      video &&
      video.readyState >= 2 &&
      video.videoWidth > 0 &&
      this.faceLandmarker &&
      now - this.lastFaceDetectAt >= minFaceInterval
    ) {
      this.lastFaceDetectAt = now;
      const tsMs = Math.max(this.lastFrameTimestamp + 1, Math.round(now));
      this.lastFrameTimestamp = tsMs;
      try {
        const result = this.faceLandmarker.detectForVideo(video, tsMs);
        const rawPts = result.faceLandmarks?.[0];
        if (rawPts && rawPts.length >= 400) {
          this.avatarMissedFrames = 0;
          if (!this.photoAvatarTrackingFace) {
            this.photoAvatarTrackingFace = true;
            this.emitStatus();
          }

          // Auto-calibrate neutral resting pose across the first 10 valid frames
          if (this.neutralSamples.length < 10) {
            const rawPose = extractRawNeutralPose(rawPts);
            if (rawPose) {
              this.neutralSamples.push(rawPose);
              const n = this.neutralSamples.length;
              this.photoAvatarNeutral = {
                yaw: this.neutralSamples.reduce((s, p) => s + p.yaw, 0) / n,
                pitch: this.neutralSamples.reduce((s, p) => s + p.pitch, 0) / n,
                roll: this.neutralSamples.reduce((s, p) => s + p.roll, 0) / n,
                tx: this.neutralSamples.reduce((s, p) => s + p.tx, 0) / n,
                ty: this.neutralSamples.reduce((s, p) => s + p.ty, 0) / n,
              };
            }
          }

          const blendshapes = result.faceBlendshapes?.[0]?.categories ?? null;
          this.avatarRigTarget = extractAvatarRigFromMediaPipe({
            landmarks: rawPts,
            blendshapes,
            mirror: config.mirror,
            voiceLevel: this.voiceLevel,
            voiceFormant: this.voiceFormant,
            neutral: this.photoAvatarNeutral,
            headMobility: av.headMobility,
            expressionStrength: av.expressionStrength,
          });
        } else {
          this.avatarMissedFrames++;
          if (this.avatarMissedFrames >= 8 && this.photoAvatarTrackingFace) {
            this.photoAvatarTrackingFace = false;
            this.emitStatus();
          }
          if (this.avatarMissedFrames >= 8) {
            this.avatarRigTarget = {
              ...DEFAULT_AVATAR_RIG_STATE,
              jawOpen: voiceJaw,
              mouthPucker: voiceFunnel * 0.55,
              mouthFunnel: voiceFunnel,
              mouthWide: voiceWide,
            };
          }
        }
      } catch {
        // preserve previous target on transient MediaPipe error
      }
    } else if (!video || video.readyState < 2) {
      if (this.photoAvatarTrackingFace) {
        this.photoAvatarTrackingFace = false;
        this.emitStatus();
      }
      this.avatarRigTarget = {
        ...DEFAULT_AVATAR_RIG_STATE,
        jawOpen: voiceJaw,
        mouthPucker: voiceFunnel * 0.55,
        mouthFunnel: voiceFunnel,
        mouthWide: voiceWide,
      };
    } else {
      // Keep microphone lip-sync & vowel shaping ultra responsive between face-detect intervals
      this.avatarRigTarget = {
        ...this.avatarRigTarget,
        jawOpen: Math.max(this.avatarRigTarget.jawOpen, voiceJaw),
        mouthFunnel: Math.max(this.avatarRigTarget.mouthFunnel, voiceFunnel),
        mouthWide: Math.max(this.avatarRigTarget.mouthWide, voiceWide),
      };
    }

    const idle = computeIdleAvatarMotion(
      now / 1000,
      this.photoAvatarTrackingFace || demoActive,
      av.idleAlive
    );
    const hasLiveOrDemo = this.photoAvatarTrackingFace || demoActive;
    const targetWithIdle: AvatarRigState = {
      ...this.avatarRigTarget,
      yaw: this.avatarRigTarget.yaw + (hasLiveOrDemo ? 0 : idle.swayYaw),
      pitch: this.avatarRigTarget.pitch + (hasLiveOrDemo ? 0 : idle.swayPitch),
      blinkLeft: Math.max(this.avatarRigTarget.blinkLeft, idle.microBlink),
      blinkRight: Math.max(this.avatarRigTarget.blinkRight, idle.microBlink),
      eyeGazeX: hasLiveOrDemo ? this.avatarRigTarget.eyeGazeX : idle.gazeX,
      eyeGazeY: hasLiveOrDemo ? this.avatarRigTarget.eyeGazeY : idle.gazeY,
      jawOpen: Math.max(this.avatarRigTarget.jawOpen, voiceJaw),
      mouthFunnel: Math.max(this.avatarRigTarget.mouthFunnel, voiceFunnel),
      mouthWide: Math.max(this.avatarRigTarget.mouthWide, voiceWide),
    };

    this.avatarRigCurrent = stepAvatarRigState(
      this.avatarRigCurrent,
      targetWithIdle,
      demoActive ? 0.3 : av.smoothing / 100,
      dtSec
    );

    let bgImage: HTMLImageElement | null = null;
    if (av.bgMode === 'virtual-bg') {
      if (config.virtualBg.mode === 'preset') {
        const preset = getStudioBackgroundById(config.virtualBg.presetId);
        bgImage = this.getOrLoadBgImage(preset.src);
      } else if (config.virtualBg.mode === 'custom' && config.virtualBg.customImageUrl) {
        bgImage = this.getOrLoadBgImage(config.virtualBg.customImageUrl);
      }
    }

    renderer.render({
      rig: this.avatarRigCurrent,
      breath: idle.breath,
      bgMode: av.bgMode,
      bgImage,
      bgBlur: config.virtualBg.bgBlur,
      virtualBgMode: config.virtualBg.mode,
      beauty: config.beauty,
    });

    return renderer.canvas;
  }
}

export const aiCameraEngine = new AICameraStudioEngine();
