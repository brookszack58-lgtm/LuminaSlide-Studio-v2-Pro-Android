export type HandsFreeAction = 'next' | 'prev' | 'toggle-pause';

export interface GestureZoneScores {
  left: number; // 0..1 normalized motion intensity
  right: number;
  topCenter: number;
  centerFace: number;
}

export interface GestureDetectionState {
  leftStreak: number;
  rightStreak: number;
  topStreak: number;
  lastTriggerAt: number;
}

export const INITIAL_GESTURE_STATE: GestureDetectionState = {
  leftStreak: 0,
  rightStreak: 0,
  topStreak: 0,
  lastTriggerAt: 0,
};

export interface SlidePaceStatus {
  slideElapsedSec: number;
  slideTargetSec: number;
  progressPct: number;
  remainingSec: number;
  status: 'on-track' | 'warning' | 'overtime';
  label: string;
  deckElapsedSec: number;
  deckTargetSec: number;
  deckProgressPct: number;
}

/**
 * Pure classifier converting per-frame optical motion scores across 4 camera zones
 * into stable hands-free actions with streak gating, shake rejection, and cooldown.
 */
export function classifyZoneMotion(
  scores: GestureZoneScores,
  state: GestureDetectionState,
  nowMs: number,
  options?: {
    mirrored?: boolean;
    cooldownMs?: number;
    motionThreshold?: number;
    holdThreshold?: number;
  }
): { action: HandsFreeAction | null; nextState: GestureDetectionState } {
  const mirrored = options?.mirrored ?? true;
  const cooldownMs = options?.cooldownMs ?? 1400;
  const motionThr = options?.motionThreshold ?? 0.13;
  const holdThr = options?.holdThreshold ?? 0.11;

  if (nowMs - state.lastTriggerAt < cooldownMs) {
    return {
      action: null,
      nextState: { ...state, leftStreak: 0, rightStreak: 0, topStreak: 0 },
    };
  }

  // Reject global camera shake / walking by checking center face motion
  if (scores.centerFace > 0.35) {
    return {
      action: null,
      nextState: { ...state, leftStreak: 0, rightStreak: 0, topStreak: 0 },
    };
  }

  const leftActive = scores.left >= motionThr && scores.left > scores.right * 1.35;
  const rightActive = scores.right >= motionThr && scores.right > scores.left * 1.35;
  const topActive =
    scores.topCenter >= holdThr &&
    scores.topCenter >= scores.left * 0.9 &&
    scores.topCenter >= scores.right * 0.9;

  const nextLeft = leftActive ? state.leftStreak + 1 : 0;
  const nextRight = rightActive ? state.rightStreak + 1 : 0;
  const nextTop = topActive ? state.topStreak + 1 : 0;

  if (nextTop >= 5) {
    return {
      action: 'toggle-pause',
      nextState: { leftStreak: 0, rightStreak: 0, topStreak: 0, lastTriggerAt: nowMs },
    };
  }

  if (nextRight >= 3) {
    return {
      action: mirrored ? 'prev' : 'next',
      nextState: { leftStreak: 0, rightStreak: 0, topStreak: 0, lastTriggerAt: nowMs },
    };
  }

  if (nextLeft >= 3) {
    return {
      action: mirrored ? 'next' : 'prev',
      nextState: { leftStreak: 0, rightStreak: 0, topStreak: 0, lastTriggerAt: nowMs },
    };
  }

  return {
    action: null,
    nextState: {
      leftStreak: nextLeft,
      rightStreak: nextRight,
      topStreak: nextTop,
      lastTriggerAt: state.lastTriggerAt,
    },
  };
}

/**
 * Computes slide-level and deck-level visual pacing telemetry.
 */
export function computeSlidePaceStatus(
  slideElapsedSec: number,
  slideTargetSec: number,
  deckElapsedSec: number,
  deckTargetSec: number
): SlidePaceStatus {
  const sElapsed = Math.max(0, Number.isFinite(slideElapsedSec) ? slideElapsedSec : 0);
  const sTarget = Math.max(10, Number.isFinite(slideTargetSec) && slideTargetSec > 0 ? slideTargetSec : 45);
  const dElapsed = Math.max(0, Number.isFinite(deckElapsedSec) ? deckElapsedSec : 0);
  const dTarget = Math.max(sTarget, Number.isFinite(deckTargetSec) && deckTargetSec > 0 ? deckTargetSec : sTarget);

  const ratio = sElapsed / sTarget;
  const progressPct = Math.round(ratio * 100);
  const remainingSec = Math.round(sTarget - sElapsed);
  const status: SlidePaceStatus['status'] =
    ratio > 1 ? 'overtime' : ratio >= 0.75 ? 'warning' : 'on-track';
  const label =
    status === 'overtime'
      ? 'Tiempo excedido'
      : status === 'warning'
        ? 'Cierre próximo'
        : 'En ritmo';

  return {
    slideElapsedSec: Math.round(sElapsed),
    slideTargetSec: Math.round(sTarget),
    progressPct,
    remainingSec,
    status,
    label,
    deckElapsedSec: Math.round(dElapsed),
    deckTargetSec: Math.round(dTarget),
    deckProgressPct: Math.min(100, Math.round((dElapsed / dTarget) * 100)),
  };
}

/**
 * Lightweight zero-dependency camera hand-gesture detector using 64x36 frame diffs.
 */
export class CameraHandGestureDetector {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private prevLuma: Float32Array | null = null;
  private state: GestureDetectionState = { ...INITIAL_GESTURE_STATE };
  private timer: number | null = null;
  private readonly w = 64;
  private readonly h = 36;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.w;
    this.canvas.height = this.h;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
  }

  public start(
    getVideo: () => HTMLVideoElement | null,
    onAction: (action: HandsFreeAction) => void,
    options?: { mirrored?: () => boolean; batterySaver?: () => boolean }
  ) {
    this.stop();
    this.prevLuma = null;
    this.state = { ...INITIAL_GESTURE_STATE };

    const intervalMs = options?.batterySaver?.() ? 160 : 125;
    this.timer = window.setInterval(() => {
      const video = getVideo();
      if (!video || video.readyState < 2 || !this.ctx) return;

      this.ctx.drawImage(video, 0, 0, this.w, this.h);
      const data = this.ctx.getImageData(0, 0, this.w, this.h).data;
      const luma = new Float32Array(this.w * this.h);
      for (let i = 0, p = 0; i < luma.length; i++, p += 4) {
        luma[i] = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255;
      }

      if (!this.prevLuma) {
        this.prevLuma = luma;
        return;
      }

      let leftSum = 0,
        leftCnt = 0;
      let rightSum = 0,
        rightCnt = 0;
      let topSum = 0,
        topCnt = 0;
      let centerSum = 0,
        centerCnt = 0;

      for (let y = 0; y < this.h; y++) {
        for (let x = 0; x < this.w; x++) {
          const idx = y * this.w + x;
          const diff = Math.abs(luma[idx] - this.prevLuma[idx]);
          const active = diff > 0.085 ? Math.min(1, diff * 2.2) : 0;

          if (x < this.w * 0.24 && y >= this.h * 0.18 && y <= this.h * 0.85) {
            leftSum += active;
            leftCnt++;
          } else if (x >= this.w * 0.76 && y >= this.h * 0.18 && y <= this.h * 0.85) {
            rightSum += active;
            rightCnt++;
          } else if (y < this.h * 0.24 && x >= this.w * 0.3 && x <= this.w * 0.7) {
            topSum += active;
            topCnt++;
          } else if (x >= this.w * 0.32 && x <= this.w * 0.68 && y >= this.h * 0.3 && y <= this.h * 0.78) {
            centerSum += active;
            centerCnt++;
          }
        }
      }

      this.prevLuma = luma;

      const scores: GestureZoneScores = {
        left: leftCnt > 0 ? leftSum / leftCnt : 0,
        right: rightCnt > 0 ? rightSum / rightCnt : 0,
        topCenter: topCnt > 0 ? topSum / topCnt : 0,
        centerFace: centerCnt > 0 ? centerSum / centerCnt : 0,
      };

      const res = classifyZoneMotion(scores, this.state, Date.now(), {
        mirrored: options?.mirrored?.() ?? true,
      });
      this.state = res.nextState;
      if (res.action) {
        onAction(res.action);
      }
    }, intervalMs);
  }

  public stop() {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    this.prevLuma = null;
    this.state = { ...INITIAL_GESTURE_STATE };
  }
}
