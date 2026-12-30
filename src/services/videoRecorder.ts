import type { CameraWaypoint, ProjectData, TransitionType } from '../types/studio';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from '../types/studio';
import { renderFullSlideToCanvas } from './exporters';
import {
  DEFAULT_FACECAM_CONFIG,
  computeFacecamRect,
  createBeautyScratchBuffers,
  drawBeautifiedCameraFrame,
  drawProcessedFacecamToContext,
  type FacecamConfig,
  type FacecamRect,
} from '../utils/cameraBeauty';
import { aiCameraEngine } from './aiCameraEngine';
import { computeNoiseGateGain, liveAudioStudio } from './liveAudioStudio';
import {
  drawBroadcastOverlaysToCanvas,
  type BroadcastOverlayState,
} from './broadcastOverlay';
import { injectWebmDuration } from '../utils/webmDuration';
import {
  jumpCutAndExportVideoNative,
  saveBlobCrossPlatform,
  saveVideoToGalleryCrossPlatform,
  shareVideoCrossPlatform,
  trimAndExportVideoNative,
} from '../utils/nativeBridge';
import { buildJumpCutFileName } from '../services/jumpCutEngine';

export type RecordingSourceMode = 'stage' | 'screen';
export type RecordingAudioSource = 'local' | 'remote' | 'both' | 'none';
export type RecordingAspect = '16:9' | '9:16';
export type RecordingResolution = '480p' | '720p' | '1080p' | '1440p' | '2160p';
export type VerticalLayoutMode = 'split' | 'camera-card' | 'slide-focus';

export interface RecordingResolutionOption {
  id: RecordingResolution;
  shortLabel: string;
  label: string;
  longEdge: number;
  shortEdge: number;
  videoBitsPerSecond: number;
  hint: string;
}

export const RECORDING_RESOLUTION_OPTIONS: readonly RecordingResolutionOption[] = [
  {
    id: '480p',
    shortLabel: '480p',
    label: '480p SD',
    longEdge: 854,
    shortEdge: 480,
    videoBitsPerSecond: 3_000_000,
    hint: 'Ligero · Rápido',
  },
  {
    id: '720p',
    shortLabel: '720p',
    label: '720p HD',
    longEdge: 1280,
    shortEdge: 720,
    videoBitsPerSecond: 7_500_000,
    hint: 'HD estándar',
  },
  {
    id: '1080p',
    shortLabel: '1080p',
    label: '1080p Full HD',
    longEdge: 1920,
    shortEdge: 1080,
    videoBitsPerSecond: 14_000_000,
    hint: 'Recomendada · Nativa',
  },
  {
    id: '1440p',
    shortLabel: '2K',
    label: '1440p 2K',
    longEdge: 2560,
    shortEdge: 1440,
    videoBitsPerSecond: 22_000_000,
    hint: 'Alta nitidez QHD',
  },
  {
    id: '2160p',
    shortLabel: '4K',
    label: '2160p 4K',
    longEdge: 3840,
    shortEdge: 2160,
    videoBitsPerSecond: 36_000_000,
    hint: 'Ultra HD (exige GPU/RAM)',
  },
] as const;

export const DEFAULT_RECORDING_RESOLUTION: RecordingResolution = '1080p';

export function resolveRecordingResolutionSpec(
  resolution: RecordingResolution = '720p'
): RecordingResolutionOption {
  return (
    RECORDING_RESOLUTION_OPTIONS.find((opt) => opt.id === resolution) ||
    RECORDING_RESOLUTION_OPTIONS[1]
  );
}

export function resolveRecordingBitrate(resolution: RecordingResolution = '720p'): number {
  return resolveRecordingResolutionSpec(resolution).videoBitsPerSecond;
}

export interface LiveStrokeFrame {
  color: string;
  points: Array<{ x: number; y: number }>;
}

export interface LiveRecordingFrameState {
  currentCanvas: HTMLCanvasElement | null;
  previousCanvas: HTMLCanvasElement | null;
  transition: TransitionType;
  transitionStartMs: number;
  transitionDurationMs: number;
  direction: 'forward' | 'backward';
  blackout: boolean;
  cameraWaypoint: CameraWaypoint | null;
  stageTool: 'none' | 'laser' | 'spotlight' | 'draw';
  pointer: { nx: number; ny: number } | null;
  strokes: LiveStrokeFrame[];
  facecamVideo: HTMLVideoElement | null;
  facecamConfig: FacecamConfig;
  isRemoteFacecam?: boolean;
  broadcastState?: BroadcastOverlayState;
  broadcastLogoImage?: HTMLImageElement | null;
}

export interface CompletedRecording {
  blob: Blob;
  url: string;
  durationMs: number;
  mimeType: string;
  fileExt: 'webm' | 'mp4';
  hasAudio: boolean;
  hasMicAudio: boolean;
  hasSystemAudio: boolean;
  mode: RecordingSourceMode;
  aspect: RecordingAspect;
  resolution: RecordingResolution;
  width: number;
  height: number;
  fileName: string;
}

export interface LiveStudioRecordingHandle {
  stop: () => Promise<CompletedRecording>;
  pause: () => void;
  resume: () => void;
  isPaused: () => boolean;
  getElapsedMs: () => number;
  /** Live normalized voice/audio VU meter level 0..1 */
  getAudioLevel: () => number;
  setNoiseReduction?: (enabled: boolean) => void;
  hasMicAudio: boolean;
  hasSystemAudio: boolean;
  audioSourceUsed: RecordingAudioSource;
  micWarning: string | null;
  mode: RecordingSourceMode;
  aspect: RecordingAspect;
  resolution: RecordingResolution;
}

export function resolveRecordingDimensions(
  aspect: RecordingAspect,
  resolution: RecordingResolution = '720p'
): {
  width: number;
  height: number;
} {
  const spec = resolveRecordingResolutionSpec(resolution);
  return aspect === '9:16'
    ? { width: spec.shortEdge, height: spec.longEdge }
    : { width: spec.longEdge, height: spec.shortEdge };
}

export interface VerticalLayoutRects {
  cameraRect: FacecamRect | null;
  slideRect: { x: number; y: number; w: number; h: number; radius: number };
  isCameraUnderSlide: boolean;
  dividerY: number | null;
}

export function computeVerticalLayoutRects(
  width: number,
  height: number,
  layout: VerticalLayoutMode,
  hasCamera: boolean
): VerticalLayoutRects {
  const rScale = width / 720;
  if (!hasCamera) {
    const sw = width - Math.round(32 * rScale);
    const sh = Math.round((sw * 9) / 16);
    return {
      cameraRect: null,
      slideRect: {
        x: Math.round(16 * rScale),
        y: Math.round((height - sh) / 2),
        w: sw,
        h: sh,
        radius: Math.round(18 * rScale),
      },
      isCameraUnderSlide: false,
      dividerY: null,
    };
  }

  if (layout === 'camera-card') {
    const sw = Math.round(width * 0.88);
    const sh = Math.round((sw * 9) / 16);
    return {
      cameraRect: { x: 0, y: 0, w: width, h: height, radius: 0 },
      slideRect: {
        x: Math.round((width - sw) / 2),
        y: height - sh - Math.round(height * 0.1),
        w: sw,
        h: sh,
        radius: Math.round(20 * rScale),
      },
      isCameraUnderSlide: true,
      dividerY: null,
    };
  }

  if (layout === 'slide-focus') {
    const sw = width - Math.round(28 * rScale);
    const sh = Math.round((sw * 9) / 16);
    const cw = Math.round(width * 0.56);
    const ch = Math.round(height * 0.34);
    return {
      cameraRect: {
        x: Math.round((width - cw) / 2),
        y: Math.round(height * 0.55),
        w: cw,
        h: ch,
        radius: Math.round(26 * rScale),
      },
      slideRect: {
        x: Math.round(14 * rScale),
        y: Math.round(height * 0.14),
        w: sw,
        h: sh,
        radius: Math.round(16 * rScale),
      },
      isCameraUnderSlide: false,
      dividerY: null,
    };
  }

  // Default: 'split' — Camera top 54%, Slide bottom 46%
  const splitY = Math.round(height * 0.54);
  const sw = width - Math.round(40 * rScale);
  const sh = Math.round((sw * 9) / 16);
  const bottomH = height - splitY;
  return {
    cameraRect: { x: 0, y: 0, w: width, h: splitY, radius: 0 },
    slideRect: {
      x: Math.round(20 * rScale),
      y: splitY + Math.round((bottomH - sh) / 2),
      w: sw,
      h: sh,
      radius: Math.round(18 * rScale),
    },
    isCameraUnderSlide: false,
    dividerY: splitY,
  };
}

export function clampTrimRange(
  startSec: number,
  endSec: number,
  durationSec: number,
  minLenSec = 0.5
): { startSec: number; endSec: number; isTrimmed: boolean } {
  const dur = Math.max(0, Number.isFinite(durationSec) ? durationSec : 0);
  if (dur <= minLenSec) {
    return { startSec: 0, endSec: dur, isTrimmed: false };
  }
  const s = Math.max(0, Math.min(dur - minLenSec, Number.isFinite(startSec) ? startSec : 0));
  const e = Math.max(s + minLenSec, Math.min(dur, Number.isFinite(endSec) ? endSec : dur));
  const isTrimmed = s > 0.08 || e < dur - 0.08;
  return {
    startSec: Number(s.toFixed(2)),
    endSec: Number(e.toFixed(2)),
    isTrimmed,
  };
}

export function buildTrimmedFileName(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot > 0) {
    return `${fileName.slice(0, dot)}_Recorte${fileName.slice(dot)}`;
  }
  return `${fileName}_Recorte`;
}

export function pickSupportedMime(
  withAudio: boolean,
  preferMp4 = true,
  isSupportedFn?: (mime: string) => boolean
): string {
  const check =
    isSupportedFn ??
    ((mime: string) =>
      typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime));

  const mp4Candidates = withAudio
    ? [
        'video/mp4;codecs=avc1.640033,mp4a.40.2',
        'video/mp4;codecs=avc1.64002A,mp4a.40.2',
        'video/mp4;codecs=avc1.640028,mp4a.40.2',
        'video/mp4;codecs=avc1.4D4028,mp4a.40.2',
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4;codecs=avc1,mp4a.40.2',
        'video/mp4',
      ]
    : [
        'video/mp4;codecs=avc1.640033',
        'video/mp4;codecs=avc1.64002A',
        'video/mp4;codecs=avc1.640028',
        'video/mp4;codecs=avc1.4D4028',
        'video/mp4;codecs=avc1.42E01E',
        'video/mp4;codecs=avc1',
        'video/mp4',
      ];

  const webmCandidates = withAudio
    ? [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=h264,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ]
    : ['video/webm;codecs=vp9', 'video/webm;codecs=h264', 'video/webm;codecs=vp8', 'video/webm'];

  const candidates = preferMp4
    ? [...mp4Candidates, ...webmCandidates]
    : [...webmCandidates, ...mp4Candidates];

  for (const mime of candidates) {
    if (check(mime)) {
      return mime;
    }
  }
  return '';
}

export function createSafeMediaRecorder(
  stream: MediaStream,
  preferredMime: string,
  videoBitsPerSecond: number,
  hasAudioTrack: boolean
): MediaRecorder {
  const audioBitsPerSecond = hasAudioTrack ? 160_000 : undefined;
  try {
    const recOpts: MediaRecorderOptions = {
      videoBitsPerSecond,
      audioBitsPerSecond,
    };
    if (preferredMime) recOpts.mimeType = preferredMime;
    return new MediaRecorder(stream, recOpts);
  } catch {
    try {
      if (preferredMime) {
        return new MediaRecorder(stream, { mimeType: preferredMime });
      }
    } catch {
      // fall through to WebM fallback
    }
    try {
      const webmFallback = pickSupportedMime(hasAudioTrack, false);
      if (webmFallback) {
        return new MediaRecorder(stream, { mimeType: webmFallback });
      }
    } catch {
      // fall through to browser defaults
    }
    return new MediaRecorder(stream);
  }
}

function sanitizeFileBase(name: string): string {
  return (
    (name || 'LuminaSlide')
      .trim()
      .replace(/[^\p{L}\p{N}\-_\s]/gu, '')
      .replace(/\s+/g, '_')
      .slice(0, 64) || 'LuminaSlide'
  );
}

export function downloadVideoBlob(blob: Blob, filename: string) {
  void saveBlobCrossPlatform(blob, filename, true);
}

/**
 * Draws a transition frame between `prev` and `curr` onto `ctx` (width x height).
 */
export function drawTransitionFrame(
  ctx: CanvasRenderingContext2D,
  prev: HTMLCanvasElement | null,
  curr: HTMLCanvasElement,
  width: number,
  height: number,
  transition: TransitionType,
  rawP: number,
  direction: 'forward' | 'backward'
) {
  const p = 1 - Math.pow(1 - Math.max(0, Math.min(1, rawP)), 3);
  const sign = direction === 'backward' ? -1 : 1;

  if (!prev || transition === 'cut' || rawP >= 1) {
    ctx.drawImage(curr, 0, 0, width, height);
    return;
  }

  if (transition === 'fade-black') {
    if (rawP < 0.45) {
      ctx.globalAlpha = Math.max(0, 1 - rawP / 0.45);
      ctx.drawImage(prev, 0, 0, width, height);
    } else {
      ctx.globalAlpha = Math.min(1, (rawP - 0.45) / 0.55);
      ctx.drawImage(curr, 0, 0, width, height);
    }
  } else if (transition === 'slide-left') {
    ctx.globalAlpha = 1 - p * 0.7;
    ctx.drawImage(prev, -width * 0.25 * p * sign, 0, width, height);
    ctx.globalAlpha = 1;
    ctx.drawImage(curr, width * (1 - p) * sign, 0, width, height);
  } else if (transition === 'slide-up') {
    ctx.globalAlpha = 1 - p;
    ctx.drawImage(prev, 0, -height * 0.08 * p * sign, width, height);
    ctx.globalAlpha = p;
    ctx.drawImage(curr, 0, height * 0.16 * (1 - p) * sign, width, height);
  } else if (transition === 'zoom-in') {
    ctx.globalAlpha = 1 - p;
    const prevScale = 1 + 0.08 * p;
    ctx.drawImage(
      prev,
      (width - width * prevScale) / 2,
      (height - height * prevScale) / 2,
      width * prevScale,
      height * prevScale
    );
    ctx.globalAlpha = p;
    const currScale = 0.9 + 0.1 * p;
    ctx.drawImage(
      curr,
      (width - width * currScale) / 2,
      (height - height * currScale) / 2,
      width * currScale,
      height * currScale
    );
  } else if (transition === 'zoom-out') {
    ctx.globalAlpha = 1 - p;
    const prevScale = 1 - 0.08 * p;
    ctx.drawImage(
      prev,
      (width - width * prevScale) / 2,
      (height - height * prevScale) / 2,
      width * prevScale,
      height * prevScale
    );
    ctx.globalAlpha = p;
    const currScale = 1.1 - 0.1 * p;
    ctx.drawImage(
      curr,
      (width - width * currScale) / 2,
      (height - height * currScale) / 2,
      width * currScale,
      height * currScale
    );
  } else if (transition === 'curtain-wipe') {
    ctx.drawImage(prev, 0, 0, width, height);
    ctx.save();
    ctx.beginPath();
    if (direction === 'backward') {
      ctx.rect(width * (1 - p), 0, width * p, height);
    } else {
      ctx.rect(0, 0, width * p, height);
    }
    ctx.clip();
    ctx.drawImage(curr, 0, 0, width, height);
    ctx.restore();
  } else if (transition === 'flip-3d') {
    if (rawP < 0.5) {
      const sx = Math.max(0.02, Math.cos((rawP / 0.5) * (Math.PI / 2)));
      ctx.save();
      ctx.translate(width / 2, height / 2);
      ctx.scale(sx, 0.95 + 0.05 * sx);
      ctx.drawImage(prev, -width / 2, -height / 2, width, height);
      ctx.restore();
    } else {
      const sx = Math.max(0.02, Math.sin(((rawP - 0.5) / 0.5) * (Math.PI / 2)));
      ctx.save();
      ctx.translate(width / 2, height / 2);
      ctx.scale(sx, 0.95 + 0.05 * sx);
      ctx.drawImage(curr, -width / 2, -height / 2, width, height);
      ctx.restore();
    }
  } else if (transition === 'fade-white') {
    ctx.drawImage(rawP < 0.45 ? prev : curr, 0, 0, width, height);
    const flashAlpha =
      rawP < 0.45 ? Math.min(1, rawP / 0.45) : Math.max(0, 1 - (rawP - 0.45) / 0.55);
    ctx.fillStyle = `rgba(255,255,255,${flashAlpha.toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  } else if (transition === 'slide-down') {
    ctx.globalAlpha = 1 - p;
    ctx.drawImage(prev, 0, height * 0.08 * p * sign, width, height);
    ctx.globalAlpha = p;
    ctx.drawImage(curr, 0, -height * 0.16 * (1 - p) * sign, width, height);
  } else if (transition === 'push-left') {
    ctx.drawImage(prev, -width * p * sign, 0, width, height);
    ctx.drawImage(curr, width * (1 - p) * sign, 0, width, height);
  } else if (transition === 'cover-left') {
    ctx.save();
    ctx.globalAlpha = 1 - p * 0.25;
    const prevScale = 1 - 0.05 * p;
    ctx.drawImage(
      prev,
      (width - width * prevScale) / 2,
      (height - height * prevScale) / 2,
      width * prevScale,
      height * prevScale
    );
    ctx.restore();
    ctx.drawImage(curr, width * (1 - p) * sign, 0, width, height);
  } else if (transition === 'swirl-zoom') {
    ctx.save();
    ctx.globalAlpha = 1 - p;
    ctx.translate(width / 2, height / 2);
    ctx.rotate(0.08 * p);
    const sPrev = 1 + 0.16 * p;
    ctx.scale(sPrev, sPrev);
    ctx.drawImage(prev, -width / 2, -height / 2, width, height);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = p;
    ctx.translate(width / 2, height / 2);
    ctx.rotate(-0.12 * (1 - p));
    const sCurr = 0.72 + 0.28 * p;
    ctx.scale(sCurr, sCurr);
    ctx.drawImage(curr, -width / 2, -height / 2, width, height);
    ctx.restore();
  } else if (transition === 'diagonal-wipe') {
    ctx.drawImage(prev, 0, 0, width, height);
    ctx.save();
    ctx.beginPath();
    const edge = (width + height * 0.35) * p;
    if (direction === 'backward') {
      ctx.moveTo(width, 0);
      ctx.lineTo(width - edge, 0);
      ctx.lineTo(width - edge + height * 0.35, height);
      ctx.lineTo(width, height);
    } else {
      ctx.moveTo(0, 0);
      ctx.lineTo(edge, 0);
      ctx.lineTo(edge - height * 0.35, height);
      ctx.lineTo(0, height);
    }
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(curr, 0, 0, width, height);
    ctx.restore();
  } else if (transition === 'blinds-vertical') {
    ctx.drawImage(prev, 0, 0, width, height);
    ctx.save();
    const bandH = height * p;
    ctx.beginPath();
    ctx.rect(0, (height - bandH) / 2, width, bandH);
    ctx.clip();
    ctx.drawImage(curr, 0, 0, width, height);
    ctx.restore();
  } else if (transition === 'iris-circle') {
    ctx.drawImage(prev, 0, 0, width, height);
    ctx.save();
    ctx.beginPath();
    const maxR = Math.hypot(width, height) * 0.55;
    ctx.arc(width / 2, height / 2, maxR * p, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(curr, 0, 0, width, height);
    ctx.restore();
  } else if (transition === 'door-open') {
    ctx.save();
    ctx.globalAlpha = 0.25 + 0.75 * p;
    const sc = 0.88 + 0.12 * p;
    ctx.drawImage(curr, (width - width * sc) / 2, (height - height * sc) / 2, width * sc, height * sc);
    ctx.restore();
    const panelW = (width / 2) * (1 - p);
    if (panelW > 1) {
      ctx.drawImage(prev, 0, 0, width / 2, height, 0, 0, panelW, height);
      ctx.drawImage(prev, width / 2, 0, width / 2, height, width - panelW, 0, panelW, height);
    }
  } else if (transition === 'cube-3d') {
    const split = width * (direction === 'backward' ? p : 1 - p);
    if (direction === 'backward') {
      if (split > 1) ctx.drawImage(curr, 0, 0, split, height);
      if (width - split > 1) ctx.drawImage(prev, split, 0, width - split, height);
    } else {
      if (split > 1) ctx.drawImage(prev, 0, 0, split, height);
      if (width - split > 1) ctx.drawImage(curr, split, 0, width - split, height);
    }
  } else if (transition === 'blur-dissolve') {
    ctx.save();
    ctx.filter = `blur(${((1 - p) * 10).toFixed(1)}px)`;
    ctx.globalAlpha = 1 - p;
    ctx.drawImage(prev, 0, 0, width, height);
    ctx.globalAlpha = p;
    ctx.drawImage(curr, 0, 0, width, height);
    ctx.filter = 'none';
    ctx.restore();
  } else {
    // crossfade / ken-burns
    ctx.globalAlpha = 1;
    ctx.drawImage(prev, 0, 0, width, height);
    ctx.globalAlpha = p;
    ctx.drawImage(curr, 0, 0, width, height);
  }
}

function drawStageOverlaysToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: Pick<LiveRecordingFrameState, 'stageTool' | 'pointer' | 'strokes'>
) {
  const scale = Math.max(0.75, height / 720);

  // 1) Freehand strokes
  if (state.strokes.length > 0) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, Math.round(width * 0.0055));
    for (const stroke of state.strokes) {
      if (stroke.points.length === 0) continue;
      ctx.strokeStyle = stroke.color;
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x * width, stroke.points[0].y * height);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x * width, stroke.points[i].y * height);
      }
      if (stroke.points.length === 1) {
        ctx.lineTo(stroke.points[0].x * width + 0.5, stroke.points[0].y * height + 0.5);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // 2) Spotlight halo
  if (state.stageTool === 'spotlight' && state.pointer) {
    const px = state.pointer.nx * width;
    const py = state.pointer.ny * height;
    const radius = Math.round(height * 0.24);
    const grad = ctx.createRadialGradient(px, py, radius * 0.2, px, py, radius * 1.45);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.6, 'rgba(0,0,0,0.22)');
    grad.addColorStop(1, 'rgba(0,0,0,0.84)');
    ctx.save();
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // 3) Glowing Laser Pointer
  if (state.stageTool === 'laser' && state.pointer) {
    const px = state.pointer.nx * width;
    const py = state.pointer.ny * height;
    ctx.save();
    ctx.shadowColor = 'rgba(239, 68, 68, 0.9)';
    ctx.shadowBlur = Math.round(18 * scale);
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(px, py, 9 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, 2 * scale);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.stroke();
    ctx.restore();
  }
}

export interface StartLiveStudioRecordingOptions {
  projectName: string;
  mode: RecordingSourceMode;
  aspect?: RecordingAspect;
  resolution?: RecordingResolution;
  verticalLayout?: VerticalLayoutMode;
  includeMic: boolean;
  audioSource?: RecordingAudioSource;
  remoteAudioStream?: MediaStream | null;
  extraAudioStream?: MediaStream | null;
  noiseReduction?: boolean;
  onVoiceLevel?: (level01: number) => void;
  preferMp4?: boolean;
  getFrameState: () => LiveRecordingFrameState;
  onExternalStop?: () => void;
}

/**
 * Starts a reliable 30fps live studio recording in 480p, 720p, 1080p, 2K (1440p) or 4K (2160p):
 * - Prefers MP4 (H.264/AAC) ready for WhatsApp & social media, falling back to WebM
 * - Supports Clean Presentation Stage (16:9 / 9:16 Reels-TikTok layouts) OR Screen/Tab capture
 * - Composites the live beautified Facecam overlay (including Center Stage & remote 1080p)
 * - Mixes local and/or remote phone microphone through a broadcast voice compressor chain
 * - Supports true Pause / Resume with accurate active duration tracking
 */
export async function startLiveStudioRecording(
  options: StartLiveStudioRecordingOptions
): Promise<LiveStudioRecordingHandle> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Tu navegador no admite grabación de video (MediaRecorder).');
  }

  const aspect: RecordingAspect = options.aspect ?? '16:9';
  const resolution: RecordingResolution = options.resolution ?? DEFAULT_RECORDING_RESOLUTION;
  const resolutionSpec = resolveRecordingResolutionSpec(resolution);
  const verticalLayout: VerticalLayoutMode = options.verticalLayout ?? 'split';
  const { width, height } = resolveRecordingDimensions(aspect, resolution);
  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;
  const ctx = outCanvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('No se pudo inicializar el lienzo de grabación.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Offscreen 16:9 slide stage used when recording vertical 9:16 so transitions, zoom & overlays stay crisp
  const slideStageCanvas = aspect === '9:16' ? document.createElement('canvas') : null;
  let slideStageCtx: CanvasRenderingContext2D | null = null;
  if (slideStageCanvas) {
    const stageDims = resolveRecordingDimensions('16:9', resolution);
    slideStageCanvas.width = stageDims.width;
    slideStageCanvas.height = stageDims.height;
    slideStageCtx = slideStageCanvas.getContext('2d', { alpha: false });
    if (slideStageCtx) {
      slideStageCtx.imageSmoothingEnabled = true;
      slideStageCtx.imageSmoothingQuality = 'high';
    }
  }

  let displayStream: MediaStream | null = null;
  let displayVideo: HTMLVideoElement | null = null;
  let micStream: MediaStream | null = null;
  let hasMicAudio = false;
  let hasRemoteMicAudio = false;
  let hasSystemAudio = false;
  let micWarning: string | null = null;

  // 1) If Screen/Tab recording mode is selected, request display capture first
  if (options.mode === 'screen') {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new Error(
        'Tu navegador no permite grabar pantalla aquí. Usa el modo "Escena 16:9 Limpia".'
      );
    }
    try {
      const displayConstraints: DisplayMediaStreamOptions & {
        preferCurrentTab?: boolean;
        selfBrowserSurface?: string;
      } = {
        video: {
          frameRate: { ideal: 30, max: 60 },
          width: { ideal: width },
          height: { ideal: height },
        },
        audio: true,
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
      };
      displayStream = await navigator.mediaDevices.getDisplayMedia(displayConstraints);
      displayVideo = document.createElement('video');
      displayVideo.srcObject = displayStream;
      displayVideo.muted = true;
      displayVideo.playsInline = true;
      await displayVideo.play().catch(() => {});

      const videoTrack = displayStream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          options.onExternalStop?.();
        };
      }
    } catch (err) {
      const msg =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Se canceló la selección de pantalla/pestaña.'
          : 'No se pudo iniciar la captura de pantalla. Prueba con "Escena 16:9 Limpia".';
      throw new Error(msg);
    }
  }

  // 2) Resolve requested audio source (local / remote / both / none)
  let requestedSource: RecordingAudioSource =
    options.audioSource ?? (options.includeMic ? 'local' : 'none');

  const remoteAudioTracks =
    options.remoteAudioStream?.getAudioTracks().filter((t) => t.readyState === 'live') ?? [];
  const remoteAvailable = remoteAudioTracks.length > 0;

  if (requestedSource === 'remote' && !remoteAvailable) {
    micWarning = 'El micrófono del teléfono remoto no está activo; usando micrófono local.';
    requestedSource = 'local';
  } else if (requestedSource === 'both' && !remoteAvailable) {
    micWarning = 'Micrófono remoto inactivo; grabando solo con micrófono local.';
    requestedSource = 'local';
  }

  const wantsLocalMic = requestedSource === 'local' || requestedSource === 'both';
  const wantsRemoteMic = (requestedSource === 'remote' || requestedSource === 'both') && remoteAvailable;

  if (wantsLocalMic) {
    if (!navigator.mediaDevices?.getUserMedia) {
      micWarning =
        micWarning || 'El navegador no soporta captura de micrófono. Se grabará solo video.';
    } else {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        hasMicAudio = micStream.getAudioTracks().length > 0;
      } catch (err) {
        hasMicAudio = false;
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          micWarning = 'Permiso de micrófono denegado. Se grabará sin tu voz local.';
        } else if (err instanceof DOMException && err.name === 'NotFoundError') {
          micWarning = 'No se encontró un micrófono conectado.';
        } else {
          micWarning = 'No se pudo activar el micrófono local.';
        }
      }
    }
  }

  if (wantsRemoteMic) {
    hasRemoteMicAudio = remoteAudioTracks.length > 0;
  }

  const audioSourceUsed: RecordingAudioSource =
    hasMicAudio && hasRemoteMicAudio
      ? 'both'
      : hasRemoteMicAudio
        ? 'remote'
        : hasMicAudio
          ? 'local'
          : 'none';

  // 3) Set up Web Audio mixer + broadcast voice processing chain + noise reduction + studio music/SFX bus
  let audioCtx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let voiceAnalyser: AnalyserNode | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  let analyserData: Uint8Array<ArrayBuffer> | null = null;
  let voiceAnalyserData: Uint8Array<ArrayBuffer> | null = null;
  let noiseGateGain: GainNode | null = null;
  let highpassFilter: BiquadFilterNode | null = null;
  let deBoomFilter: BiquadFilterNode | null = null;
  let presenceFilter: BiquadFilterNode | null = null;
  let noiseReductionEnabled = options.noiseReduction ?? true;

  const displayAudioTracks = displayStream?.getAudioTracks() || [];
  hasSystemAudio = displayAudioTracks.length > 0;
  const extraAudioTracks = options.extraAudioStream?.getAudioTracks() || [];
  const hasExtraAudio = extraAudioTracks.length > 0;
  const hasAnyAudio = hasMicAudio || hasRemoteMicAudio || hasSystemAudio || hasExtraAudio;

  if (hasAnyAudio && typeof AudioContext !== 'undefined') {
    try {
      audioCtx = new AudioContext();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
      audioDest = audioCtx.createMediaStreamDestination();
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      analyserData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

      // Dedicated voice-only analyser so background music/SFX never self-duck
      voiceAnalyser = audioCtx.createAnalyser();
      voiceAnalyser.fftSize = 256;
      voiceAnalyser.smoothingTimeConstant = 0.65;
      voiceAnalyserData = new Uint8Array(new ArrayBuffer(voiceAnalyser.frequencyBinCount));

      // Broadcast voice processing chain + ambient noise reduction EQ/gate
      highpassFilter = audioCtx.createBiquadFilter();
      highpassFilter.type = 'highpass';
      highpassFilter.frequency.value = noiseReductionEnabled ? 125 : 85;

      deBoomFilter = audioCtx.createBiquadFilter();
      deBoomFilter.type = 'lowshelf';
      deBoomFilter.frequency.value = 220;
      deBoomFilter.gain.value = noiseReductionEnabled ? -4 : 0;

      presenceFilter = audioCtx.createBiquadFilter();
      presenceFilter.type = 'peaking';
      presenceFilter.frequency.value = 3200;
      presenceFilter.Q.value = 1.0;
      presenceFilter.gain.value = noiseReductionEnabled ? 2.5 : 0;

      noiseGateGain = audioCtx.createGain();
      noiseGateGain.gain.value = 1.0;

      const compressor = audioCtx.createDynamicsCompressor();
      compressor.threshold.value = -22;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.18;

      const makeupGain = audioCtx.createGain();
      makeupGain.gain.value = 1.25;

      highpassFilter.connect(deBoomFilter);
      deBoomFilter.connect(presenceFilter);
      presenceFilter.connect(voiceAnalyser);
      voiceAnalyser.connect(noiseGateGain);
      noiseGateGain.connect(compressor);
      compressor.connect(makeupGain);
      makeupGain.connect(analyser);
      makeupGain.connect(audioDest);

      if (micStream && hasMicAudio) {
        const micSource = audioCtx.createMediaStreamSource(micStream);
        micSource.connect(highpassFilter);
      }

      if (wantsRemoteMic && hasRemoteMicAudio) {
        const remoteStreamOnly = new MediaStream(remoteAudioTracks);
        const remoteSource = audioCtx.createMediaStreamSource(remoteStreamOnly);
        remoteSource.connect(highpassFilter);
      }

      if (displayStream && hasSystemAudio) {
        const sysStream = new MediaStream(displayAudioTracks);
        const sysSource = audioCtx.createMediaStreamSource(sysStream);
        const sysGain = audioCtx.createGain();
        sysGain.gain.value = 0.9;
        sysSource.connect(sysGain);
        sysGain.connect(analyser);
        sysGain.connect(audioDest);
      }

      if (hasExtraAudio && options.extraAudioStream) {
        const busStream = new MediaStream(extraAudioTracks);
        const busSource = audioCtx.createMediaStreamSource(busStream);
        const studioBusGain = audioCtx.createGain();
        studioBusGain.gain.value = 1.0;
        busSource.connect(studioBusGain);
        studioBusGain.connect(audioDest);
      }
    } catch {
      // Fallback: attach raw audio track directly if AudioContext fails
      audioCtx = null;
      audioDest = null;
      analyser = null;
      voiceAnalyser = null;
      noiseGateGain = null;
    }
  }

  // Smooth camera 2.5D interpolation state inside the compositor
  let camScale = 1;
  let camTx = 0;
  let camTy = 0;
  let paused = false;
  let pausedAtMs = 0;
  let pausedAccumMs = 0;
  const beautyBuffers = createBeautyScratchBuffers();

  // Defined BEFORE paintFrame() so initial synchronous frame render never hits a TDZ ReferenceError
  const getAudioLevel = (): number => {
    if (!analyser || !analyserData) return 0;
    analyser.getByteTimeDomainData(analyserData);
    let sumSq = 0;
    for (let i = 0; i < analyserData.length; i++) {
      const v = (analyserData[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / analyserData.length);
    return Math.min(1, rms * 3.8);
  };

  let avatarFreqData: Uint8Array<ArrayBuffer> | null = null;
  let smoothedAvatarFormant = 0.5;
  const getAvatarVoiceMetrics = (): { level: number; formant: number } => {
    const activeAnalyser = voiceAnalyser ?? analyser;
    const activeBuf = voiceAnalyser ? voiceAnalyserData : analyserData;
    if (!activeAnalyser || !activeBuf) {
      return { level: 0, formant: 0.5 };
    }
    activeAnalyser.getByteTimeDomainData(activeBuf);
    let sumSq = 0;
    for (let i = 0; i < activeBuf.length; i++) {
      const v = (activeBuf[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / activeBuf.length);
    const level = Math.min(1, rms * 3.8);
    if (level >= 0.04 && audioCtx) {
      if (!avatarFreqData || avatarFreqData.length !== activeAnalyser.frequencyBinCount) {
        avatarFreqData = new Uint8Array(new ArrayBuffer(activeAnalyser.frequencyBinCount));
      }
      activeAnalyser.getByteFrequencyData(avatarFreqData);
      const hzPerBin = (audioCtx.sampleRate || 48000) / activeAnalyser.fftSize;
      const lowStart = Math.max(1, Math.floor(150 / hzPerBin));
      const lowEnd = Math.min(avatarFreqData.length - 1, Math.ceil(650 / hzPerBin));
      const highStart = Math.max(lowEnd + 1, Math.floor(900 / hzPerBin));
      const highEnd = Math.min(avatarFreqData.length - 1, Math.ceil(2800 / hzPerBin));
      let lowE = 0;
      let highE = 0;
      for (let i = lowStart; i <= lowEnd; i++) lowE += avatarFreqData[i];
      for (let i = highStart; i <= highEnd; i++) highE += avatarFreqData[i];
      const lowAvg = lowE / Math.max(1, lowEnd - lowStart + 1);
      const highAvg = highE / Math.max(1, highEnd - highStart + 1);
      const rawFormant = highAvg / Math.max(1, lowAvg * 0.72 + highAvg);
      smoothedAvatarFormant = smoothedAvatarFormant * 0.65 + Math.max(0, Math.min(1, rawFormant)) * 0.35;
    }
    return { level, formant: smoothedAvatarFormant };
  };

  const drawRoundedCard = (
    targetCtx: CanvasRenderingContext2D,
    src: HTMLCanvasElement,
    rect: { x: number; y: number; w: number; h: number; radius: number }
  ) => {
    targetCtx.save();
    targetCtx.shadowColor = 'rgba(0, 0, 0, 0.52)';
    targetCtx.shadowBlur = 24;
    targetCtx.shadowOffsetY = 10;
    targetCtx.beginPath();
    targetCtx.roundRect(rect.x, rect.y, rect.w, rect.h, rect.radius);
    targetCtx.fillStyle = '#090B0E';
    targetCtx.fill();
    targetCtx.restore();

    targetCtx.save();
    targetCtx.beginPath();
    targetCtx.roundRect(rect.x, rect.y, rect.w, rect.h, rect.radius);
    targetCtx.clip();
    targetCtx.drawImage(src, rect.x, rect.y, rect.w, rect.h);
    targetCtx.restore();

    targetCtx.save();
    targetCtx.beginPath();
    targetCtx.roundRect(rect.x, rect.y, rect.w, rect.h, rect.radius);
    targetCtx.lineWidth = 2;
    targetCtx.strokeStyle = 'rgba(212, 168, 83, 0.6)';
    targetCtx.stroke();
    targetCtx.restore();
  };

  const renderSlideInto = (
    targetCtx: CanvasRenderingContext2D,
    tw: number,
    th: number,
    state: LiveRecordingFrameState
  ) => {
    targetCtx.fillStyle = '#07090D';
    targetCtx.fillRect(0, 0, tw, th);
    if (options.mode === 'screen' && displayVideo && displayVideo.readyState >= 2) {
      const vw = displayVideo.videoWidth || tw;
      const vh = displayVideo.videoHeight || th;
      const scale = Math.min(tw / vw, th / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      targetCtx.drawImage(displayVideo, (tw - dw) / 2, (th - dh) / 2, dw, dh);
      return;
    }
    if (state.blackout) {
      targetCtx.fillStyle = '#000000';
      targetCtx.fillRect(0, 0, tw, th);
      return;
    }
    if (state.currentCanvas) {
      const wp = state.cameraWaypoint;
      const targetScale = wp
        ? Math.max(1, Math.min(4.2, CANVAS_WIDTH / Math.max(160, wp.width)))
        : 1;
      const targetTx = wp
        ? ((CANVAS_WIDTH / 2 - (wp.x + wp.width / 2)) / CANVAS_WIDTH) * tw
        : 0;
      const targetTy = wp
        ? ((CANVAS_HEIGHT / 2 - (wp.y + wp.height / 2)) / CANVAS_HEIGHT) * th
        : 0;
      camScale += (targetScale - camScale) * 0.16;
      camTx += (targetTx - camTx) * 0.16;
      camTy += (targetTy - camTy) * 0.16;

      targetCtx.save();
      targetCtx.translate(tw / 2, th / 2);
      targetCtx.scale(camScale, camScale);
      targetCtx.translate(camTx - tw / 2, camTy - th / 2);

      const elapsedTrans = performance.now() - state.transitionStartMs;
      const dur = Math.max(1, state.transitionDurationMs);
      const rawP = state.previousCanvas && elapsedTrans < dur ? elapsedTrans / dur : 1;

      drawTransitionFrame(
        targetCtx,
        state.previousCanvas,
        state.currentCanvas,
        tw,
        th,
        state.transition,
        rawP,
        state.direction
      );
      targetCtx.restore();

      drawStageOverlaysToCanvas(targetCtx, tw, th, state);
    }
  };

  const renderCameraInto = (
    state: LiveRecordingFrameState,
    rect: FacecamRect,
    drawFrameBorder: boolean
  ) => {
    const avatarOn = Boolean(state.facecamConfig.photoAvatar?.enabled);
    if (!avatarOn && (!state.facecamVideo || state.facecamVideo.readyState < 2)) return;
    const processed = aiCameraEngine.processFrame(
      state.facecamVideo,
      state.facecamConfig,
      Boolean(state.isRemoteFacecam)
    );
    const isTransparentCutout = avatarOn
      ? state.facecamConfig.photoAvatar.bgMode === 'transparent' ||
        (state.facecamConfig.photoAvatar.bgMode === 'virtual-bg' &&
          state.facecamConfig.virtualBg.mode === 'transparent')
      : state.facecamConfig.virtualBg.mode === 'transparent';

    if (processed) {
      drawProcessedFacecamToContext(ctx, processed, rect, {
        transparentCutout: isTransparentCutout && drawFrameBorder,
        drawFrameBorder,
      });
    } else if (!avatarOn && state.facecamVideo && state.facecamVideo.readyState >= 2) {
      drawBeautifiedCameraFrame(
        ctx,
        state.facecamVideo,
        rect,
        state.facecamConfig,
        beautyBuffers
      );
    }
  };

  const paintFrame = () => {
    const state = options.getFrameState();
    const avatarOn = Boolean(state.facecamConfig.photoAvatar?.enabled);
    if (avatarOn) {
      const voice = getAvatarVoiceMetrics();
      aiCameraEngine.setVoiceLevel(voice.level, voice.formant);
    }
    const isCamTransparent = avatarOn
      ? state.facecamConfig.photoAvatar.bgMode === 'transparent' ||
        (state.facecamConfig.photoAvatar.bgMode === 'virtual-bg' &&
          state.facecamConfig.virtualBg.mode === 'transparent')
      : state.facecamConfig.virtualBg.mode === 'transparent';
    const hasCam = Boolean(
      state.facecamConfig.enabled &&
        ((state.facecamVideo && state.facecamVideo.readyState >= 2) ||
          (avatarOn && Boolean(state.facecamConfig.photoAvatar.photoDataUrl)))
    );

    ctx.save();
    if (aspect === '9:16' && slideStageCanvas && slideStageCtx) {
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, '#0D121B');
      grad.addColorStop(0.5, '#090C12');
      grad.addColorStop(1, '#06070B');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      renderSlideInto(slideStageCtx, slideStageCanvas.width, slideStageCanvas.height, state);
      const rects = computeVerticalLayoutRects(width, height, verticalLayout, hasCam);

      if (rects.isCameraUnderSlide && rects.cameraRect) {
        renderCameraInto(state, rects.cameraRect, false);
        drawRoundedCard(ctx, slideStageCanvas, rects.slideRect);
      } else {
        if (rects.cameraRect) {
          renderCameraInto(
            state,
            rects.cameraRect,
            verticalLayout === 'slide-focus' && !isCamTransparent
          );
        }
        if (rects.dividerY !== null) {
          ctx.fillStyle = 'rgba(212, 168, 83, 0.72)';
          ctx.fillRect(0, rects.dividerY - 2, width, 4);
        }
        drawRoundedCard(ctx, slideStageCanvas, rects.slideRect);
      }
    } else {
      renderSlideInto(ctx, width, height, state);
      if (hasCam) {
        const rect = computeFacecamRect(width, height, state.facecamConfig);
        renderCameraInto(state, rect, !isCamTransparent);
      }
    }
    if (state.broadcastState) {
      drawBroadcastOverlaysToCanvas(
        ctx,
        width,
        height,
        state.broadcastState,
        Date.now(),
        state.broadcastLogoImage ?? null
      );
    }
    ctx.restore();
  };

  // Paint initial frame synchronously BEFORE captureStream so track starts with real pixels
  paintFrame();

  const canvasStream = outCanvas.captureStream(30);
  const combinedStream = new MediaStream();
  canvasStream.getVideoTracks().forEach((t) => combinedStream.addTrack(t));

  if (audioDest && audioDest.stream.getAudioTracks().length > 0) {
    audioDest.stream.getAudioTracks().forEach((t) => combinedStream.addTrack(t));
  } else if (wantsRemoteMic && remoteAudioTracks.length > 0) {
    combinedStream.addTrack(remoteAudioTracks[0]);
  } else if (micStream && hasMicAudio) {
    micStream.getAudioTracks().forEach((t) => combinedStream.addTrack(t));
  } else if (displayAudioTracks.length > 0) {
    combinedStream.addTrack(displayAudioTracks[0]);
  }

  const hasAudioTrack = combinedStream.getAudioTracks().length > 0;
  const preferredMime = pickSupportedMime(hasAudioTrack, options.preferMp4 ?? true);

  const recorder = createSafeMediaRecorder(
    combinedStream,
    preferredMime,
    resolveRecordingBitrate(resolution),
    hasAudioTrack
  );

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  // Start continuous 30fps paint loop (skips frames while paused)
  const frameIntervalId = window.setInterval(() => {
    if (!paused) paintFrame();
  }, 33);

  // Voice-only RMS monitor driving noise gate + live background music auto-ducking
  const voicePollIntervalId = window.setInterval(() => {
    if (paused || !voiceAnalyser || !voiceAnalyserData || !audioCtx) return;
    voiceAnalyser.getByteTimeDomainData(voiceAnalyserData);
    let sumSq = 0;
    for (let i = 0; i < voiceAnalyserData.length; i++) {
      const v = (voiceAnalyserData[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / voiceAnalyserData.length);
    if (noiseGateGain) {
      const gate = computeNoiseGateGain(rms, noiseReductionEnabled);
      noiseGateGain.gain.setTargetAtTime(gate, audioCtx.currentTime, gate < 1 ? 0.06 : 0.015);
    }
    const voiceLevel = Math.min(1, rms * 3.8);
    liveAudioStudio.updateSpeechLevel(voiceLevel);
    options.onVoiceLevel?.(voiceLevel);
  }, 40);

  const startedAt = performance.now();
  recorder.start(250);

  const getElapsedMs = () => {
    const refNow = paused ? pausedAtMs : performance.now();
    return Math.max(0, refNow - startedAt - pausedAccumMs);
  };

  const pause = () => {
    if (paused || recorder.state !== 'recording') return;
    paused = true;
    pausedAtMs = performance.now();
    try {
      recorder.pause();
    } catch {
      // ignore if browser doesn't support MediaRecorder.pause
    }
  };

  const resume = () => {
    if (!paused) return;
    pausedAccumMs += Math.max(0, performance.now() - pausedAtMs);
    paused = false;
    pausedAtMs = 0;
    try {
      if (recorder.state === 'paused') {
        recorder.resume();
      }
    } catch {
      // ignore
    }
  };

  let stopPromise: Promise<CompletedRecording> | null = null;

  const cleanupResources = () => {
    window.clearInterval(frameIntervalId);
    window.clearInterval(voicePollIntervalId);
    canvasStream.getTracks().forEach((t) => t.stop());
    micStream?.getTracks().forEach((t) => t.stop());
    displayStream?.getTracks().forEach((t) => t.stop());
    // Do NOT stop options.extraAudioStream tracks; owned by liveAudioStudio
    if (displayVideo) {
      displayVideo.srcObject = null;
    }
    if (audioCtx && audioCtx.state !== 'closed') {
      audioCtx.close().catch(() => {});
    }
  };

  const stop = (): Promise<CompletedRecording> => {
    if (stopPromise) return stopPromise;

    stopPromise = new Promise<CompletedRecording>((resolve) => {
      if (paused && pausedAtMs > 0) {
        pausedAccumMs += Math.max(0, performance.now() - pausedAtMs);
        paused = false;
        pausedAtMs = 0;
      }
      const durationMs = Math.max(500, Math.round(performance.now() - startedAt - pausedAccumMs));

      const finalize = async () => {
        cleanupResources();
        const actualMime =
          recorder.mimeType || preferredMime || (chunks[0] instanceof Blob ? chunks[0].type : '') || 'video/webm';
        const isMp4 = actualMime.toLowerCase().includes('mp4');
        const rawBlob = new Blob(chunks, { type: actualMime });
        const finalBlob = isMp4 ? rawBlob : await injectWebmDuration(rawBlob, durationMs);
        const fileExt: 'webm' | 'mp4' = isMp4 ? 'mp4' : 'webm';
        const suffix = options.mode === 'screen' ? 'Pantalla' : 'EnVivo';
        const aspectTag = aspect === '9:16' ? '_Vertical9x16' : '';
        const fileName = `${sanitizeFileBase(options.projectName)}_${suffix}${aspectTag}_${resolutionSpec.shortLabel}.${fileExt}`;

        resolve({
          blob: finalBlob,
          url: URL.createObjectURL(finalBlob),
          durationMs,
          mimeType: actualMime,
          fileExt,
          hasAudio: hasAudioTrack,
          hasMicAudio: hasMicAudio || hasRemoteMicAudio,
          hasSystemAudio,
          mode: options.mode,
          aspect,
          resolution,
          width,
          height,
          fileName,
        });
      };

      recorder.onstop = () => {
        void finalize();
      };

      try {
        paintFrame();
        if (recorder.state === 'recording' || recorder.state === 'paused') {
          try {
            recorder.requestData();
          } catch {
            // ignore browsers that disallow requestData before stop
          }
          recorder.stop();
        } else {
          void finalize();
        }
      } catch {
        void finalize();
      }
    });

    return stopPromise;
  };

  const setNoiseReduction = (enabled: boolean) => {
    noiseReductionEnabled = Boolean(enabled);
    if (!audioCtx || audioCtx.state === 'closed') return;
    const t = audioCtx.currentTime;
    highpassFilter?.frequency.setTargetAtTime(noiseReductionEnabled ? 125 : 85, t, 0.03);
    deBoomFilter?.gain.setTargetAtTime(noiseReductionEnabled ? -4 : 0, t, 0.03);
    presenceFilter?.gain.setTargetAtTime(noiseReductionEnabled ? 2.5 : 0, t, 0.03);
    if (!noiseReductionEnabled && noiseGateGain) {
      noiseGateGain.gain.setTargetAtTime(1, t, 0.03);
    }
  };

  return {
    stop,
    pause,
    resume,
    isPaused: () => paused,
    getElapsedMs,
    getAudioLevel,
    setNoiseReduction,
    hasMicAudio: hasMicAudio || hasRemoteMicAudio,
    hasSystemAudio,
    audioSourceUsed,
    micWarning,
    mode: options.mode,
    aspect,
    resolution,
  };
}

/**
 * Browser fallback video trimmer used when running outside the Android native container
 * (Android uses lossless MediaExtractor + MediaMuxer via NativeVideoTrimmer.kt).
 */
export async function trimVideoBlobInBrowser(
  blob: Blob,
  startSec: number,
  endSec: number,
  mimeType: string
): Promise<Blob> {
  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.src = url;
  video.playsInline = true;
  video.muted = false;
  video.preload = 'auto';

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('No se pudo cargar el video para recortar.'));
    });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, video.videoWidth || 1280);
    canvas.height = Math.max(2, video.videoHeight || 720);
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('No se pudo inicializar el lienzo de recorte.');

    const stream = canvas.captureStream(30);
    let audioCtx: AudioContext | null = null;
    try {
      if (typeof AudioContext !== 'undefined') {
        audioCtx = new AudioContext();
        const src = audioCtx.createMediaElementSource(video);
        const dest = audioCtx.createMediaStreamDestination();
        src.connect(dest);
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      }
    } catch {
      audioCtx = null;
    }

    const chosenMime =
      pickSupportedMime(stream.getAudioTracks().length > 0, true) || mimeType || 'video/webm';
    const recorder = new MediaRecorder(stream, chosenMime ? { mimeType: chosenMime } : undefined);
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const done = new Promise<Blob>((resolve) => {
      recorder.onstop = () => {
        const finalType = recorder.mimeType || chosenMime || blob.type;
        resolve(new Blob(chunks, { type: finalType }));
      };
    });

    video.currentTime = Math.max(0, startSec);
    await new Promise<void>((resolve) => {
      const onSeek = () => {
        video.removeEventListener('seeked', onSeek);
        resolve();
      };
      video.addEventListener('seeked', onSeek);
    });

    const drawTimer = window.setInterval(() => {
      if (video.readyState >= 2) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      }
    }, 33);

    recorder.start(200);
    await video.play().catch(() => {});

    await new Promise<void>((resolve) => {
      const check = () => {
        if (video.currentTime >= endSec || video.ended) {
          resolve();
          return;
        }
        window.setTimeout(check, 60);
      };
      check();
    });

    window.clearInterval(drawTimer);
    video.pause();
    if (recorder.state !== 'inactive') recorder.stop();
    const outBlob = await done;
    if (audioCtx && audioCtx.state !== 'closed') {
      await audioCtx.close().catch(() => {});
    }
    stream.getTracks().forEach((t) => t.stop());
    return outBlob.size > 0 ? outBlob : blob;
  } finally {
    video.src = '';
    URL.revokeObjectURL(url);
  }
}

/**
 * Browser fallback multi-segment splicer used outside the Android native container
 * (Android uses lossless MediaExtractor + MediaMuxer via NativeJumpCutProcessor.kt).
 */
export async function spliceVideoSegmentsInBrowser(
  blob: Blob,
  segments: Array<{ startSec: number; endSec: number }>,
  mimeType: string
): Promise<Blob> {
  const valid = segments
    .filter((s) => Number.isFinite(s.startSec) && Number.isFinite(s.endSec) && s.endSec > s.startSec + 0.12)
    .sort((a, b) => a.startSec - b.startSec);
  if (!valid.length) return blob;
  if (valid.length === 1) {
    return trimVideoBlobInBrowser(blob, valid[0].startSec, valid[0].endSec, mimeType);
  }

  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.src = url;
  video.playsInline = true;
  video.muted = false;
  video.preload = 'auto';

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('No se pudo cargar el video para aplicar Jump-Cut.'));
    });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, video.videoWidth || 1280);
    canvas.height = Math.max(2, video.videoHeight || 720);
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('No se pudo inicializar el lienzo de Jump-Cut.');

    const stream = canvas.captureStream(30);
    let audioCtx: AudioContext | null = null;
    try {
      if (typeof AudioContext !== 'undefined') {
        audioCtx = new AudioContext();
        const src = audioCtx.createMediaElementSource(video);
        const dest = audioCtx.createMediaStreamDestination();
        src.connect(dest);
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      }
    } catch {
      audioCtx = null;
    }

    const chosenMime =
      pickSupportedMime(stream.getAudioTracks().length > 0, true) || mimeType || 'video/webm';
    const recorder = new MediaRecorder(stream, chosenMime ? { mimeType: chosenMime } : undefined);
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const done = new Promise<Blob>((resolve) => {
      recorder.onstop = () => {
        const finalType = recorder.mimeType || chosenMime || blob.type;
        resolve(new Blob(chunks, { type: finalType }));
      };
    });

    let recordingActive = false;
    const drawTimer = window.setInterval(() => {
      if (recordingActive && video.readyState >= 2) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      }
    }, 33);

    recorder.start(200);

    for (const seg of valid) {
      video.pause();
      if (recorder.state === 'recording') {
        try {
          recorder.pause();
        } catch {
          // ignore
        }
      }
      recordingActive = false;

      video.currentTime = Math.max(0, seg.startSec);
      await new Promise<void>((resolve) => {
        const onSeek = () => {
          video.removeEventListener('seeked', onSeek);
          resolve();
        };
        video.addEventListener('seeked', onSeek);
      });

      if (recorder.state === 'paused') {
        try {
          recorder.resume();
        } catch {
          // ignore
        }
      }
      recordingActive = true;
      await video.play().catch(() => {});

      await new Promise<void>((resolve) => {
        const check = () => {
          if (video.currentTime >= seg.endSec || video.ended) {
            resolve();
            return;
          }
          window.setTimeout(check, 45);
        };
        check();
      });
    }

    recordingActive = false;
    window.clearInterval(drawTimer);
    video.pause();
    if (recorder.state !== 'inactive') recorder.stop();
    const outBlob = await done;
    if (audioCtx && audioCtx.state !== 'closed') {
      await audioCtx.close().catch(() => {});
    }
    stream.getTracks().forEach((t) => t.stop());
    return outBlob.size > 0 ? outBlob : blob;
  } finally {
    video.src = '';
    URL.revokeObjectURL(url);
  }
}

export async function exportCompletedRecording(
  recording: CompletedRecording,
  options: {
    destination: 'gallery' | 'share-only';
    startSec?: number;
    endSec?: number;
    durationSec?: number;
    jumpCutSegments?: Array<{ startSec: number; endSec: number }>;
  }
): Promise<{ message: string; trimmed: boolean }> {
  const durationSec =
    typeof options.durationSec === 'number' &&
    Number.isFinite(options.durationSec) &&
    options.durationSec > 0.5
      ? options.durationSec
      : Math.max(0.5, recording.durationMs / 1000);
  const clamped = clampTrimRange(
    options.startSec ?? 0,
    options.endSec ?? durationSec,
    durationSec
  );

  // Jump-Cut multi-segment export takes priority when enabled
  if (options.jumpCutSegments && options.jumpCutSegments.length > 0) {
    const clipped = options.jumpCutSegments
      .map((seg) => ({
        startSec: Math.max(clamped.startSec, seg.startSec),
        endSec: Math.min(clamped.endSec, seg.endSec),
      }))
      .filter((seg) => seg.endSec - seg.startSec >= 0.15);

    if (clipped.length > 0) {
      const nativeRes = await jumpCutAndExportVideoNative(
        recording.blob,
        recording.fileName,
        clipped,
        options.destination,
        options.destination === 'share-only'
      );
      if (nativeRes) {
        if (!nativeRes.ok) {
          throw new Error(nativeRes.message || 'No se pudo aplicar Jump-Cut.');
        }
        return { message: nativeRes.message, trimmed: true };
      }

      const cutBlob = await spliceVideoSegmentsInBrowser(
        recording.blob,
        clipped,
        recording.mimeType
      );
      const cutName = buildJumpCutFileName(recording.fileName);
      if (options.destination === 'share-only') {
        await shareVideoCrossPlatform(cutBlob, cutName);
        return {
          message: `Video sin silencios listo para compartir (${cutName})`,
          trimmed: true,
        };
      }
      await saveVideoToGalleryCrossPlatform(cutBlob, cutName);
      return { message: `Jump-Cut guardado (${cutName})`, trimmed: true };
    }
  }

  if (clamped.isTrimmed) {
    const nativeRes = await trimAndExportVideoNative(
      recording.blob,
      recording.fileName,
      clamped.startSec * 1000,
      clamped.endSec * 1000,
      options.destination,
      options.destination === 'share-only'
    );
    if (nativeRes) {
      if (!nativeRes.ok) {
        throw new Error(nativeRes.message || 'No se pudo recortar el video.');
      }
      return { message: nativeRes.message, trimmed: true };
    }

    const trimmedBlob = await trimVideoBlobInBrowser(
      recording.blob,
      clamped.startSec,
      clamped.endSec,
      recording.mimeType
    );
    const trimmedName = buildTrimmedFileName(recording.fileName);
    if (options.destination === 'share-only') {
      await shareVideoCrossPlatform(trimmedBlob, trimmedName);
      return { message: `Clip recortado listo para compartir (${trimmedName})`, trimmed: true };
    }
    await saveVideoToGalleryCrossPlatform(trimmedBlob, trimmedName);
    return { message: `Clip recortado guardado (${trimmedName})`, trimmed: true };
  }

  if (options.destination === 'share-only') {
    await shareVideoCrossPlatform(recording.blob, recording.fileName);
    return { message: 'Menú de compartir abierto', trimmed: false };
  }
  await saveVideoToGalleryCrossPlatform(recording.blob, recording.fileName);
  return {
    message: `Guardado en Galería · Movies/LuminaSlide/${recording.fileName}`,
    trimmed: false,
  };
}

export interface ActiveRecording {
  stop: () => Promise<Blob>;
  hasMicAudio: boolean;
}

/**
 * Simple canvas + microphone recorder (used by RehearsalCoachModal), backed by
 * the continuous 30fps studio compositor and EBML WebM duration injector.
 */
export async function startCanvasVoiceRecording(
  stageCanvasOrGetter: HTMLCanvasElement | (() => HTMLCanvasElement | null),
  withMic: boolean
): Promise<ActiveRecording> {
  const getCanvas =
    typeof stageCanvasOrGetter === 'function'
      ? stageCanvasOrGetter
      : () => stageCanvasOrGetter;

  const handle = await startLiveStudioRecording({
    projectName: 'Ensayo',
    mode: 'stage',
    includeMic: withMic,
    getFrameState: () => ({
      currentCanvas: getCanvas(),
      previousCanvas: null,
      transition: 'cut',
      transitionStartMs: 0,
      transitionDurationMs: 0,
      direction: 'forward',
      blackout: false,
      cameraWaypoint: null,
      stageTool: 'none',
      pointer: null,
      strokes: [],
      facecamVideo: null,
      facecamConfig: DEFAULT_FACECAM_CONFIG,
    }),
  });

  return {
    hasMicAudio: handle.hasMicAudio,
    stop: async () => {
      const completed = await handle.stop();
      URL.revokeObjectURL(completed.url);
      return completed.blob;
    },
  };
}

/**
 * Generates an automated 30fps Showcase video (480p up to 4K) cycling through
 * every slide with smooth transitions and accurate WebM duration metadata.
 */
export async function exportAutomatedVideoShowcase(
  project: ProjectData,
  onProgress?: (label: string, pct: number) => void,
  resolution: RecordingResolution = DEFAULT_RECORDING_RESOLUTION
): Promise<string> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Tu navegador no admite grabación de video MediaRecorder.');
  }

  const spec = resolveRecordingResolutionSpec(resolution);
  const { width, height } = resolveRecordingDimensions('16:9', resolution);
  const renderScale = Math.min(2, Math.max(1, width / CANVAS_WIDTH));

  onProgress?.(`Renderizando láminas en ${spec.label}...`, 8);
  const renderedSlides: HTMLCanvasElement[] = [];
  for (let i = 0; i < project.slides.length; i++) {
    const c = await renderFullSlideToCanvas(project.slides[i], undefined, renderScale);
    renderedSlides.push(c);
    onProgress?.(
      `Preparando lámina ${i + 1} de ${project.slides.length}...`,
      Math.round(10 + ((i + 1) / project.slides.length) * 35)
    );
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;
  const ctx = outCanvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (renderedSlides[0]) {
    ctx.drawImage(renderedSlides[0], 0, 0, width, height);
  }

  const stream = outCanvas.captureStream(30);
  const mimeType = pickSupportedMime(false) || 'video/webm';
  const recorder = createSafeMediaRecorder(
    stream,
    mimeType,
    resolveRecordingBitrate(resolution),
    false
  );

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopPromise = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      const actualMime = recorder.mimeType || mimeType || 'video/webm';
      resolve(new Blob(chunks, { type: actualMime }));
    };
  });

  const slideDurationMs = 2400;
  const transitionMs = 600;
  const frameStepMs = 33; // ~30fps
  const startedAt = performance.now();

  recorder.start(150);

  const totalMs = renderedSlides.length * slideDurationMs;
  let elapsed = 0;

  for (let sIdx = 0; sIdx < renderedSlides.length; sIdx++) {
    const curr = renderedSlides[sIdx];
    const prev = sIdx > 0 ? renderedSlides[sIdx - 1] : null;
    const activeTransition =
      project.slides[sIdx]?.transitionOverride || project.defaultTransition || 'ken-burns';
    const frames = Math.floor(slideDurationMs / frameStepMs);

    for (let f = 0; f < frames; f++) {
      const localMs = f * frameStepMs;
      const t = localMs / slideDurationMs;
      const zoom = activeTransition === 'ken-burns' ? 1 + t * 0.045 : 1;
      const dw = width * zoom;
      const dh = height * zoom;
      const dx = (width - dw) / 2;
      const dy = (height - dh) / 2;

      ctx.save();
      ctx.fillStyle = '#07090D';
      ctx.fillRect(0, 0, width, height);

      if (prev && activeTransition !== 'cut' && localMs < transitionMs) {
        const rawP = Math.min(1, localMs / transitionMs);
        drawTransitionFrame(ctx, prev, curr, width, height, activeTransition, rawP, 'forward');
      } else {
        ctx.drawImage(curr, dx, dy, dw, dh);
      }
      ctx.restore();

      elapsed += frameStepMs;
      if (f % 6 === 0) {
        onProgress?.(
          `Grabando video ${spec.shortLabel} · Lámina ${sIdx + 1} de ${renderedSlides.length}...`,
          Math.min(96, Math.round(45 + (elapsed / totalMs) * 51))
        );
      }

      await new Promise((r) => setTimeout(r, frameStepMs));
    }
  }

  recorder.stop();
  const rawBlob = await stopPromise;
  stream.getTracks().forEach((t) => t.stop());

  const finalMime = rawBlob.type || mimeType;
  const actualDurationMs = Math.max(totalMs, Math.round(performance.now() - startedAt));
  const finalBlob = finalMime.includes('mp4')
    ? rawBlob
    : await injectWebmDuration(rawBlob, actualDurationMs);

  const fileName = `${sanitizeFileBase(project.name)}_Showcase_${spec.shortLabel}.${finalMime.includes('mp4') ? 'mp4' : 'webm'}`;
  downloadVideoBlob(finalBlob, fileName);
  onProgress?.(`Video ${spec.shortLabel} descargado`, 100);
  return fileName;
}
