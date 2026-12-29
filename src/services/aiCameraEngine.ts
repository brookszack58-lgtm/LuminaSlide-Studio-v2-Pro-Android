import {
  FaceLandmarker,
  FilesetResolver,
  ImageSegmenter,
} from '@mediapipe/tasks-vision';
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

export type AIEngineStatus = 'idle' | 'loading' | 'ready' | 'fallback';

export interface AICameraStatusSnapshot {
  webglReady: boolean;
  faceMeshStatus: AIEngineStatus;
  segmenterStatus: AIEngineStatus;
  effectiveMode: 'fluid' | 'ultra';
  avgFrameMs: number;
  offlineModelsReady: boolean;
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
  private localResolverPromise: ReturnType<typeof FilesetResolver.forVisionTasks> | null = null;
  private cdnResolverPromise: ReturnType<typeof FilesetResolver.forVisionTasks> | null = null;
  private offlineModelsReady = false;

  private faceLandmarker: FaceLandmarker | null = null;
  private faceMeshStatus: AIEngineStatus = 'idle';
  private faceLoadingPromise: Promise<void> | null = null;

  private segmenter: ImageSegmenter | null = null;
  private segmenterStatus: AIEngineStatus = 'idle';
  private segmenterLoadingPromise: Promise<void> | null = null;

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

  private listeners = new Set<(snap: AICameraStatusSnapshot) => void>();

  public setBatterySaver(enabled: boolean) {
    this.batterySaver = Boolean(enabled);
    if (this.batterySaver && this.effectiveMode !== 'fluid') {
      this.effectiveMode = 'fluid';
      this.emitStatus();
    }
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

  public getStatus(): AICameraStatusSnapshot {
    return {
      webglReady: Boolean(this.renderer?.isSupported()),
      faceMeshStatus: this.faceMeshStatus,
      segmenterStatus: this.segmenterStatus,
      effectiveMode: this.effectiveMode,
      avgFrameMs: Math.round(this.avgFrameMs * 10) / 10,
      offlineModelsReady: this.offlineModelsReady,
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
   */
  public processFrame(
    video: HTMLVideoElement,
    config: FacecamConfig,
    isRemoteHd = false
  ): HTMLCanvasElement | null {
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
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
  public async segmentStillImageToCutout(img: HTMLImageElement): Promise<string | null> {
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
      const mask = result.confidenceMasks?.[0];
      if (!mask) {
        result.close();
        return null;
      }

      const maskW = mask.width;
      const maskH = mask.height;
      const floats = mask.getAsFloat32Array();
      const imgData = ctx.getImageData(0, 0, w, h);
      const pixels = imgData.data;

      for (let y = 0; y < h; y++) {
        const my = Math.min(maskH - 1, Math.floor((y / h) * maskH));
        for (let x = 0; x < w; x++) {
          const mx = Math.min(maskW - 1, Math.floor((x / w) * maskW));
          const conf = floats[my * maskW + mx] ?? 0;
          // Smooth threshold edge (0.35..0.68) for clean cutout halo
          const alpha = Math.max(0, Math.min(1, (conf - 0.35) / 0.33));
          const idx = (y * w + x) * 4;
          pixels[idx + 3] = Math.round(pixels[idx + 3] * alpha);
        }
      }

      ctx.putImageData(imgData, 0, 0);
      result.close();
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
}

export const aiCameraEngine = new AICameraStudioEngine();
