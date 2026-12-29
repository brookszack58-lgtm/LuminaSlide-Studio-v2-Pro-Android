import type { AnimatedBackdropId } from '../types/studio';
import { drawAnimatedBackdrop } from './animatedBackdrops';

export type ThumbnailAspect = '16:9' | '9:16';
export type ThumbnailSafeZonePreset = 'none' | 'youtube' | 'tiktok-reels';
export type ThumbnailPresetId =
  | 'gold-editorial'
  | 'crimson-impact'
  | 'tech-blue'
  | 'clean-light'
  | 'emerald-authority'
  | 'reels-punch';

export interface ThumbnailPresetMeta {
  id: ThumbnailPresetId;
  label: string;
  swatch: string;
  backdropId: AnimatedBackdropId;
  kickerColor: string;
  titleColor: string;
  subtitleColor: string;
  outlineColor: string;
  fontFamily: string;
  overlayTint: string;
}

export const THUMBNAIL_PRESETS: ThumbnailPresetMeta[] = [
  {
    id: 'gold-editorial',
    label: 'Oro Editorial',
    swatch: 'linear-gradient(135deg, #0b0d12 0%, #6b4c1c 55%, #d4a853 100%)',
    backdropId: 'aurora-gold',
    kickerColor: '#D4A853',
    titleColor: '#FFFFFF',
    subtitleColor: '#E2E8F0',
    outlineColor: '#D4A853',
    fontFamily: 'Playfair Display',
    overlayTint: 'rgba(8,10,16,0.42)',
  },
  {
    id: 'crimson-impact',
    label: 'Impacto Viral',
    swatch: 'linear-gradient(135deg, #1b060a 0%, #dc2626 55%, #fde047 100%)',
    backdropId: 'spotlight-dust',
    kickerColor: '#FDE047',
    titleColor: '#FFFFFF',
    subtitleColor: '#FECACA',
    outlineColor: '#FDE047',
    fontFamily: 'Anton',
    overlayTint: 'rgba(22,6,10,0.46)',
  },
  {
    id: 'tech-blue',
    label: 'Keynote Tech',
    swatch: 'linear-gradient(135deg, #04091a 0%, #1d4ed8 55%, #38bdf8 100%)',
    backdropId: 'nebula-blue',
    kickerColor: '#38BDF8',
    titleColor: '#FFFFFF',
    subtitleColor: '#BAE6FD',
    outlineColor: '#38BDF8',
    fontFamily: 'Space Grotesk',
    overlayTint: 'rgba(5,12,28,0.42)',
  },
  {
    id: 'clean-light',
    label: 'Revista Clara',
    swatch: 'linear-gradient(135deg, #f8fafc 0%, #e2e8f0 55%, #94a3b8 100%)',
    backdropId: 'none',
    kickerColor: '#B45309',
    titleColor: '#0F172A',
    subtitleColor: '#334155',
    outlineColor: '#0F172A',
    fontFamily: 'Bodoni Moda',
    overlayTint: 'rgba(248,250,252,0.88)',
  },
  {
    id: 'emerald-authority',
    label: 'Autoridad Verde',
    swatch: 'linear-gradient(135deg, #041914 0%, #0f766e 55%, #34d399 100%)',
    backdropId: 'emerald-flow',
    kickerColor: '#34D399',
    titleColor: '#FFFFFF',
    subtitleColor: '#A7F3D0',
    outlineColor: '#34D399',
    fontFamily: 'Montserrat',
    overlayTint: 'rgba(4,20,16,0.45)',
  },
  {
    id: 'reels-punch',
    label: 'Reels Dinámico',
    swatch: 'linear-gradient(135deg, #1a0f0c 0%, #b4532a 55%, #fcd34d 100%)',
    backdropId: 'silk-warm',
    kickerColor: '#FCD34D',
    titleColor: '#FFFFFF',
    subtitleColor: '#FED7AA',
    outlineColor: '#FFFFFF',
    fontFamily: 'Bebas Neue',
    overlayTint: 'rgba(20,10,8,0.38)',
  },
];

export interface ThumbnailConfig {
  aspect: ThumbnailAspect;
  safeZone: ThumbnailSafeZonePreset;
  presetId: ThumbnailPresetId;
  bgSource: 'slide' | 'backdrop' | 'custom';
  backdropId: AnimatedBackdropId;
  kicker: string;
  title: string;
  subtitle: string;
  fontFamily: string;
  titleScale: number; // 0.6..1.5
  kickerColor: string;
  titleColor: string;
  subtitleColor: string;
  subjectEnabled: boolean;
  subjectScale: number; // 0.4..1.6
  subjectX: number; // 0..1
  subjectY: number; // 0..1
  stickerGlow: boolean;
  stickerColor: string;
  stickerWidth: number; // 2..20
}

export interface SafeZoneRect {
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'danger' | 'safe';
}

export function resolveThumbnailDimensions(aspect: ThumbnailAspect): {
  width: number;
  height: number;
} {
  return aspect === '9:16'
    ? { width: 1080, height: 1920 }
    : { width: 1280, height: 720 };
}

export function createDefaultThumbnailConfig(slideTitle = 'Tu Titular Principal'): ThumbnailConfig {
  const p = THUMBNAIL_PRESETS[0];
  return {
    aspect: '16:9',
    safeZone: 'youtube',
    presetId: p.id,
    bgSource: 'backdrop',
    backdropId: p.backdropId,
    kicker: 'NUEVO VIDEO',
    title: (slideTitle || 'Tu Titular Principal').slice(0, 60),
    subtitle: 'Guía práctica paso a paso',
    fontFamily: p.fontFamily,
    titleScale: 1,
    kickerColor: p.kickerColor,
    titleColor: p.titleColor,
    subtitleColor: p.subtitleColor,
    subjectEnabled: true,
    subjectScale: 0.95,
    subjectX: 0.76,
    subjectY: 0.58,
    stickerGlow: true,
    stickerColor: p.outlineColor,
    stickerWidth: 8,
  };
}

/**
 * Returns non-exported preview overlays showing where YouTube / TikTok / Reels UI elements sit.
 */
export function getThumbnailSafeZoneRects(
  aspect: ThumbnailAspect,
  preset: ThumbnailSafeZonePreset
): SafeZoneRect[] {
  if (preset === 'none') return [];
  const { width, height } = resolveThumbnailDimensions(aspect);

  if (preset === 'youtube') {
    return [
      {
        label: 'Zona segura de texto',
        x: Math.round(width * 0.05),
        y: Math.round(height * 0.07),
        w: Math.round(width * 0.9),
        h: Math.round(height * 0.86),
        kind: 'safe',
      },
      {
        label: 'Duración YT',
        x: Math.round(width * 0.84),
        y: Math.round(height * 0.84),
        w: Math.round(width * 0.14),
        h: Math.round(height * 0.12),
        kind: 'danger',
      },
    ];
  }

  // tiktok-reels
  return [
    {
      label: 'Barra superior Reels/TikTok',
      x: 0,
      y: 0,
      w: width,
      h: Math.round(height * 0.11),
      kind: 'danger',
    },
    {
      label: 'Iconos derecha',
      x: Math.round(width * 0.81),
      y: Math.round(height * 0.44),
      w: Math.round(width * 0.19),
      h: Math.round(height * 0.38),
      kind: 'danger',
    },
    {
      label: 'Descripción / Audio',
      x: 0,
      y: Math.round(height * 0.8),
      w: width,
      h: Math.round(height * 0.2),
      kind: 'danger',
    },
    {
      label: 'Zona segura portada',
      x: Math.round(width * 0.07),
      y: Math.round(height * 0.13),
      w: Math.round(width * 0.72),
      h: Math.round(height * 0.65),
      kind: 'safe',
    },
  ];
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width > maxW && current) {
      lines.push(current);
      current = w;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function renderThumbnailToCanvas(
  canvas: HTMLCanvasElement,
  config: ThumbnailConfig,
  assets: {
    slideCanvas?: HTMLCanvasElement | null;
    customBgImage?: HTMLImageElement | null;
    subjectImage?: HTMLImageElement | null;
    includeSafeZones?: boolean;
  }
): void {
  const { width, height } = resolveThumbnailDimensions(config.aspect);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const preset =
    THUMBNAIL_PRESETS.find((p) => p.id === config.presetId) ?? THUMBNAIL_PRESETS[0];

  ctx.save();
  // 1) Background
  ctx.fillStyle = '#090B0E';
  ctx.fillRect(0, 0, width, height);

  if (config.bgSource === 'custom' && assets.customBgImage && assets.customBgImage.naturalWidth > 0) {
    const img = assets.customBgImage;
    const sc = Math.max(width / img.naturalWidth, height / img.naturalHeight);
    const dw = img.naturalWidth * sc;
    const dh = img.naturalHeight * sc;
    ctx.drawImage(img, (width - dw) / 2, (height - dh) / 2, dw, dh);
  } else if (config.bgSource === 'slide' && assets.slideCanvas) {
    const sc = Math.max(width / assets.slideCanvas.width, height / assets.slideCanvas.height);
    const dw = assets.slideCanvas.width * sc;
    const dh = assets.slideCanvas.height * sc;
    ctx.drawImage(assets.slideCanvas, (width - dw) / 2, (height - dh) / 2, dw, dh);
  } else if (config.backdropId && config.backdropId !== 'none') {
    drawAnimatedBackdrop(
      ctx,
      width,
      height,
      { id: config.backdropId, speed: 1, intensity: 95 },
      2.6,
      true
    );
  }

  // Contrast tint
  ctx.fillStyle = preset.overlayTint;
  ctx.fillRect(0, 0, width, height);

  // Directional readability gradient
  const grad =
    config.aspect === '16:9'
      ? ctx.createLinearGradient(0, 0, width * 0.72, 0)
      : ctx.createLinearGradient(0, 0, 0, height * 0.72);
  const isLight = config.presetId === 'clean-light';
  grad.addColorStop(0, isLight ? 'rgba(248,250,252,0.85)' : 'rgba(5,7,12,0.78)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // 2) Subject photo / cutout with optional sticker outline glow
  if (config.subjectEnabled && assets.subjectImage && assets.subjectImage.naturalWidth > 0) {
    const img = assets.subjectImage;
    const baseH = height * (config.aspect === '16:9' ? 0.92 : 0.56);
    const dh = baseH * config.subjectScale;
    const dw = dh * (img.naturalWidth / img.naturalHeight);
    const cx = width * config.subjectX;
    const cy = height * config.subjectY;
    const dx = cx - dw / 2;
    const dy = cy - dh / 2;

    if (config.stickerGlow) {
      ctx.save();
      ctx.shadowColor = config.stickerColor || '#D4A853';
      ctx.shadowBlur = Math.max(8, config.stickerWidth * 2.8);
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.shadowBlur = Math.max(4, config.stickerWidth * 1.1);
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.restore();
    }
    ctx.drawImage(img, dx, dy, dw, dh);
  }

  // 3) Editorial Typography
  const isVertical = config.aspect === '9:16';
  const textX = Math.round(width * (isVertical ? 0.08 : 0.065));
  const maxTextW = Math.round(
    width * (isVertical ? 0.72 : assets.subjectImage && config.subjectEnabled ? 0.54 : 0.85)
  );
  let cursorY = Math.round(height * (isVertical ? 0.16 : 0.19));

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  if (config.kicker.trim()) {
    const kSize = Math.round((isVertical ? 34 : 26) * Math.min(1.25, config.titleScale));
    ctx.font = `800 ${kSize}px "Inter", sans-serif`;
    const kw = ctx.measureText(config.kicker.toUpperCase()).width + 34;
    const kh = Math.round(kSize * 1.65);
    ctx.fillStyle = config.kickerColor;
    ctx.beginPath();
    ctx.roundRect(textX, cursorY, kw, kh, 10);
    ctx.fill();
    ctx.fillStyle = isLight ? '#FFFFFF' : '#090B0E';
    ctx.fillText(config.kicker.toUpperCase(), textX + 17, cursorY + Math.round((kh - kSize) / 2));
    cursorY += kh + (isVertical ? 36 : 26);
  }

  if (config.title.trim()) {
    const tSize = Math.round((isVertical ? 104 : 84) * config.titleScale);
    ctx.font = `800 ${tSize}px "${config.fontFamily}", "Inter", sans-serif`;
    const lines = wrapLines(ctx, config.title, maxTextW).slice(0, 4);
    ctx.save();
    if (!isLight) {
      ctx.shadowColor = 'rgba(0,0,0,0.68)';
      ctx.shadowBlur = 22;
      ctx.shadowOffsetY = 6;
    }
    ctx.fillStyle = config.titleColor;
    const lineH = Math.round(tSize * 1.06);
    for (const line of lines) {
      ctx.fillText(line, textX, cursorY);
      cursorY += lineH;
    }
    ctx.restore();
    cursorY += isVertical ? 26 : 18;
  }

  if (config.subtitle.trim()) {
    const sSize = Math.round((isVertical ? 40 : 31) * Math.min(1.2, config.titleScale));
    ctx.font = `600 ${sSize}px "Inter", sans-serif`;
    const subLines = wrapLines(ctx, config.subtitle, maxTextW).slice(0, 2);
    ctx.fillStyle = config.subtitleColor;
    for (const line of subLines) {
      ctx.fillText(line, textX, cursorY);
      cursorY += Math.round(sSize * 1.28);
    }
  }

  // 4) Preview-only Safe Zone Guides
  if (assets.includeSafeZones && config.safeZone !== 'none') {
    const rects = getThumbnailSafeZoneRects(config.aspect, config.safeZone);
    for (const r of rects) {
      ctx.save();
      if (r.kind === 'danger') {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.85)';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        ctx.strokeRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);
      } else {
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.8)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([12, 8]);
        ctx.strokeRect(r.x, r.y, r.w, r.h);
      }
      ctx.setLineDash([]);
      ctx.fillStyle = r.kind === 'danger' ? 'rgba(248,113,113,0.95)' : 'rgba(52,211,153,0.95)';
      ctx.font = `700 ${isVertical ? 22 : 16}px "Inter", sans-serif`;
      ctx.fillText(r.label, r.x + 10, r.y + 8);
      ctx.restore();
    }
  }

  ctx.restore();
}
