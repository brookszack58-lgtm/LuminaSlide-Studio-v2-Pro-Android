import type { AnimatedBackdropId } from '../types/studio';
import { drawAnimatedBackdrop } from './animatedBackdrops';

export type BroadcastThemeId = 'gold-obsidian' | 'crimson-news' | 'sky-tech' | 'emerald-pro';

export interface BroadcastThemeConfig {
  id: BroadcastThemeId;
  label: string;
  accent: string;
  accentSecondary: string;
  bg: string;
  text: string;
  badgeText: string;
}

export const BROADCAST_THEMES: Record<BroadcastThemeId, BroadcastThemeConfig> = {
  'gold-obsidian': {
    id: 'gold-obsidian',
    label: 'Oro & Obsidiana',
    accent: '#D4A853',
    accentSecondary: '#F3CF86',
    bg: 'rgba(11, 13, 18, 0.92)',
    text: '#F8FAFC',
    badgeText: '#090B0E',
  },
  'crimson-news': {
    id: 'crimson-news',
    label: 'Noticiero Rojo',
    accent: '#EF4444',
    accentSecondary: '#FCA5A5',
    bg: 'rgba(17, 9, 12, 0.93)',
    text: '#FFFFFF',
    badgeText: '#FFFFFF',
  },
  'sky-tech': {
    id: 'sky-tech',
    label: 'Keynote Azul',
    accent: '#38BDF8',
    accentSecondary: '#BAE6FD',
    bg: 'rgba(6, 13, 28, 0.92)',
    text: '#F1F5F9',
    badgeText: '#06101F',
  },
  'emerald-pro': {
    id: 'emerald-pro',
    label: 'Ejecutivo Esmeralda',
    accent: '#10B981',
    accentSecondary: '#6EE7B7',
    bg: 'rgba(5, 19, 15, 0.92)',
    text: '#F8FAFC',
    badgeText: '#04140F',
  },
};

export interface LowerThirdItem {
  id: string;
  kicker: string;
  name: string;
  role: string;
}

export interface BroadcastCountdownState {
  active: boolean;
  totalSec: number;
  remainingSec: number;
  title: string;
  subtitle: string;
  backdropId: AnimatedBackdropId;
}

export interface BroadcastTickerState {
  enabled: boolean;
  badge: string;
  text: string;
  speedPxPerSec: number; // 40..220
  startedAtMs: number;
}

export interface BroadcastCornerLogoState {
  enabled: boolean;
  dataUrl: string | null;
  textLabel: string;
  position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  sizePct: number; // 6..20
  opacity: number; // 0.2..1
}

export interface BroadcastOverlayState {
  themeId: BroadcastThemeId;
  countdown: BroadcastCountdownState;
  lowerThirds: LowerThirdItem[];
  activeLowerThirdId: string | null;
  lowerThirdShownAtMs: number;
  ticker: BroadcastTickerState;
  cornerLogo: BroadcastCornerLogoState;
}

export function createDefaultBroadcastState(projectName = 'LuminaSlide En Vivo'): BroadcastOverlayState {
  return {
    themeId: 'gold-obsidian',
    countdown: {
      active: false,
      totalSec: 180,
      remainingSec: 180,
      title: 'Empezamos en breve',
      subtitle: projectName || 'Transmisión en vivo',
      backdropId: 'aurora-gold',
    },
    lowerThirds: [
      {
        id: 'lt_host',
        kicker: 'PRESENTADOR',
        name: 'Tu Nombre',
        role: projectName || 'Presentación en vivo',
      },
      {
        id: 'lt_topic',
        kicker: 'TEMA ACTUAL',
        name: 'Puntos clave de hoy',
        role: 'Envía tus preguntas por el chat',
      },
      {
        id: 'lt_cta',
        kicker: 'CONECTA',
        name: 'Suscríbete y comparte',
        role: 'Gracias por acompañarnos en vivo',
      },
    ],
    activeLowerThirdId: null,
    lowerThirdShownAtMs: 0,
    ticker: {
      enabled: false,
      badge: 'EN VIVO',
      text: `${projectName} · Comparte esta transmisión y deja tus preguntas en el chat · `,
      speedPxPerSec: 95,
      startedAtMs: Date.now(),
    },
    cornerLogo: {
      enabled: false,
      dataUrl: null,
      textLabel: 'EN VIVO',
      position: 'top-right',
      sizePct: 11,
      opacity: 0.9,
    },
  };
}

export function formatCountdownClock(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/**
 * Ease-out cubic slide-in progress (0..1) for lower-third entrance animation.
 */
export function computeLowerThirdSlideProgress(
  shownAtMs: number,
  nowMs: number,
  durationMs = 420
): number {
  const elapsed = Math.max(0, nowMs - shownAtMs);
  const raw = Math.min(1, elapsed / Math.max(1, durationMs));
  return 1 - Math.pow(1 - raw, 3);
}

/**
 * Returns positive wrap-around scroll offset in pixels for the broadcast news ticker.
 */
export function computeTickerOffsetPx(
  elapsedSec: number,
  speedPxPerSec: number,
  stripWidthPx: number
): number {
  const w = Math.max(1, stripWidthPx);
  const raw = Math.max(0, elapsedSec) * Math.max(10, speedPxPerSec);
  return raw % w;
}

/**
 * Composites active Broadcast Overlays (Countdown screen, Corner Logo, Lower-Third, Ticker)
 * onto any Canvas2D stage, recording, HDMI/Wi-Fi projector, or RTMP feed.
 */
export function drawBroadcastOverlaysToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: BroadcastOverlayState,
  nowMs: number,
  logoImg?: HTMLImageElement | null
): void {
  const theme = BROADCAST_THEMES[state.themeId] ?? BROADCAST_THEMES['gold-obsidian'];
  const unit = Math.min(width, height);

  ctx.save();

  // 1) Full-screen Countdown Pre-Show Screen
  if (state.countdown.active) {
    const tSec = nowMs / 1000;
    if (state.countdown.backdropId && state.countdown.backdropId !== 'none') {
      drawAnimatedBackdrop(
        ctx,
        width,
        height,
        { id: state.countdown.backdropId, speed: 0.9, intensity: 85 },
        tSec,
        true
      );
    } else {
      ctx.fillStyle = '#07090D';
      ctx.fillRect(0, 0, width, height);
    }

    // Subtle dark scrim for crisp text legibility
    ctx.fillStyle = 'rgba(5, 7, 12, 0.42)';
    ctx.fillRect(0, 0, width, height);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Top live pill
    const pillW = Math.round(unit * 0.28);
    const pillH = Math.round(unit * 0.056);
    const pillX = (width - pillW) / 2;
    const pillY = height * 0.24;
    ctx.fillStyle = theme.accent;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.fillStyle = theme.badgeText;
    ctx.font = `700 ${Math.round(unit * 0.024)}px "Inter", sans-serif`;
    ctx.fillText('PRÓXIMAMENTE · EN VIVO', width / 2, pillY + pillH / 2 + 1);

    // Title
    ctx.fillStyle = theme.text;
    ctx.font = `700 ${Math.round(unit * 0.075)}px "Playfair Display", "Inter", serif`;
    ctx.fillText(state.countdown.title || 'Empezamos en breve', width / 2, height * 0.39);

    // Giant countdown clock
    ctx.fillStyle = theme.accentSecondary;
    ctx.font = `700 ${Math.round(unit * 0.21)}px "JetBrains Mono", monospace`;
    ctx.fillText(formatCountdownClock(state.countdown.remainingSec), width / 2, height * 0.58);

    // Subtitle
    if (state.countdown.subtitle.trim()) {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.86)';
      ctx.font = `500 ${Math.round(unit * 0.034)}px "Inter", sans-serif`;
      ctx.fillText(state.countdown.subtitle.trim(), width / 2, height * 0.75);
    }

    ctx.restore();
    return;
  }

  // 2) Corner Logo / Watermark Bug
  if (state.cornerLogo.enabled) {
    const pad = Math.round(unit * 0.032);
    const alpha = Math.max(0.15, Math.min(1, state.cornerLogo.opacity ?? 0.9));
    ctx.save();
    ctx.globalAlpha = alpha;

    if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
      const targetW = Math.round(width * (state.cornerLogo.sizePct / 100));
      const ratio = logoImg.naturalHeight / logoImg.naturalWidth;
      const targetH = Math.round(targetW * ratio);
      const x = state.cornerLogo.position.includes('right') ? width - targetW - pad : pad;
      const y = state.cornerLogo.position.includes('bottom')
        ? height - targetH - pad - (state.ticker.enabled ? Math.round(unit * 0.068) : 0)
        : pad;
      ctx.drawImage(logoImg, x, y, targetW, targetH);
    } else {
      const label = (state.cornerLogo.textLabel || 'EN VIVO').trim();
      const fontSize = Math.round(unit * 0.025);
      ctx.font = `700 ${fontSize}px "Inter", sans-serif`;
      const tw = ctx.measureText(label).width;
      const bw = tw + Math.round(unit * 0.05);
      const bh = Math.round(unit * 0.056);
      const x = state.cornerLogo.position.includes('right') ? width - bw - pad : pad;
      const y = state.cornerLogo.position.includes('bottom')
        ? height - bh - pad - (state.ticker.enabled ? Math.round(unit * 0.068) : 0)
        : pad;
      ctx.fillStyle = theme.bg;
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = Math.max(1.5, unit * 0.0028);
      ctx.beginPath();
      ctx.roundRect(x, y, bw, bh, Math.round(bh * 0.25));
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = theme.accent;
      ctx.beginPath();
      ctx.arc(x + Math.round(bh * 0.36), y + bh / 2, Math.max(3, Math.round(bh * 0.14)), 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = theme.text;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + Math.round(bh * 0.65), y + bh / 2 + 1);
    }
    ctx.restore();
  }

  // 3) Animated Lower-Third Card
  if (state.activeLowerThirdId) {
    const lt = state.lowerThirds.find((item) => item.id === state.activeLowerThirdId);
    if (lt) {
      const p = computeLowerThirdSlideProgress(state.lowerThirdShownAtMs, nowMs);
      const tickerH = state.ticker.enabled ? Math.round(unit * 0.062) : 0;
      const marginX = Math.round(unit * 0.042);
      const cardH = Math.round(unit * 0.135);
      const baseY = height - tickerH - cardH - Math.round(unit * 0.04);
      const slideOffset = (1 - p) * (-width * 0.35);

      ctx.save();
      ctx.globalAlpha = Math.max(0.05, Math.min(1, p * 1.15));
      ctx.translate(slideOffset, 0);

      const nameSize = Math.round(unit * 0.046);
      const roleSize = Math.round(unit * 0.026);
      const kickerSize = Math.round(unit * 0.019);

      ctx.font = `700 ${nameSize}px "Inter", sans-serif`;
      const nameW = ctx.measureText(lt.name || '').width;
      ctx.font = `500 ${roleSize}px "Inter", sans-serif`;
      const roleW = ctx.measureText(lt.role || '').width;
      const cardW = Math.min(width - marginX * 2, Math.max(unit * 0.42, Math.max(nameW, roleW) + unit * 0.1));
      const barW = Math.max(6, Math.round(unit * 0.011));

      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 18;
      ctx.fillStyle = theme.bg;
      ctx.beginPath();
      ctx.roundRect(marginX, baseY, cardW, cardH, Math.round(unit * 0.016));
      ctx.fill();
      ctx.shadowColor = 'transparent';

      // Left accent bar
      ctx.fillStyle = theme.accent;
      ctx.beginPath();
      ctx.roundRect(marginX, baseY, barW, cardH, Math.round(unit * 0.008));
      ctx.fill();

      const tx = marginX + barW + Math.round(unit * 0.026);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';

      if (lt.kicker.trim()) {
        ctx.fillStyle = theme.accentSecondary;
        ctx.font = `700 ${kickerSize}px "Inter", sans-serif`;
        ctx.fillText(lt.kicker.toUpperCase(), tx, baseY + Math.round(cardH * 0.14));
      }

      ctx.fillStyle = theme.text;
      ctx.font = `700 ${nameSize}px "Inter", sans-serif`;
      ctx.fillText(lt.name, tx, baseY + Math.round(cardH * 0.34));

      if (lt.role.trim()) {
        ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
        ctx.font = `500 ${roleSize}px "Inter", sans-serif`;
        ctx.fillText(lt.role, tx, baseY + Math.round(cardH * 0.72));
      }

      ctx.restore();
    }
  }

  // 4) Bottom Scrolling News Ticker
  if (state.ticker.enabled && state.ticker.text.trim()) {
    const tickerH = Math.round(unit * 0.062);
    const ty = height - tickerH;
    const badgeLabel = (state.ticker.badge || 'EN VIVO').trim().toUpperCase();
    const badgeFontSize = Math.round(tickerH * 0.42);
    const textFontSize = Math.round(tickerH * 0.45);

    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, ty, width, tickerH);
    ctx.fillStyle = theme.accent;
    ctx.fillRect(0, ty, width, Math.max(2, Math.round(tickerH * 0.07)));

    ctx.font = `800 ${badgeFontSize}px "Inter", sans-serif`;
    const badgeW = Math.round(ctx.measureText(badgeLabel).width + tickerH * 0.8);

    // Scrolling text clipped right of badge
    ctx.save();
    ctx.beginPath();
    ctx.rect(badgeW, ty, Math.max(0, width - badgeW), tickerH);
    ctx.clip();

    const chunk = `${state.ticker.text.trim()}   •   `;
    ctx.font = `600 ${textFontSize}px "Inter", sans-serif`;
    const chunkW = Math.max(120, ctx.measureText(chunk).width);
    const elapsedSec = Math.max(0, (nowMs - (state.ticker.startedAtMs || nowMs)) / 1000);
    const offset = computeTickerOffsetPx(elapsedSec, state.ticker.speedPxPerSec, chunkW);

    ctx.fillStyle = theme.text;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let x = badgeW - offset;
    while (x < width + chunkW) {
      ctx.fillText(chunk, x, ty + tickerH / 2 + 1);
      x += chunkW;
    }
    ctx.restore();

    // Left badge pill
    ctx.fillStyle = theme.accent;
    ctx.fillRect(0, ty, badgeW, tickerH);
    ctx.fillStyle = theme.badgeText;
    ctx.font = `800 ${badgeFontSize}px "Inter", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeLabel, badgeW / 2, ty + tickerH / 2 + 1);
  }

  ctx.restore();
}
