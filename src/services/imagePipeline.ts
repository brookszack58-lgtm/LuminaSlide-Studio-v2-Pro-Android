import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  type Slide,
  type StylePreset,
} from '../types/studio';
import {
  applyBatchLinePatch,
  applyCloneStamp,
  applySmartPatchBrush,
  applySmartPatchRect,
} from './inpainting';
import { drawAnimatedBackdrop } from './animatedBackdrops';
import { createLruCache } from '../utils/performanceUtils';

export const STYLE_PRESETS: StylePreset[] = [
  {
    id: 'none',
    name: 'Original',
    subtitle: 'Sin filtro',
    swatch: 'linear-gradient(135deg, #27303f 0%, #4b5563 100%)',
    adjustments: {
      brightness: 0,
      contrast: 0,
      saturation: 0,
      temperature: 0,
      sharpness: 0,
      vignette: 0,
      grain: 0,
      presetId: 'none',
    },
  },
  {
    id: 'obsidiana-oro',
    name: 'Obsidiana & Oro',
    subtitle: 'Lujo editorial',
    swatch: 'linear-gradient(135deg, #0b0d12 0%, #6b4f1d 58%, #d4a853 100%)',
    adjustments: {
      brightness: -4,
      contrast: 16,
      saturation: -12,
      temperature: 22,
      sharpness: 16,
      vignette: 36,
      grain: 12,
      presetId: 'obsidiana-oro',
    },
    scrim: { direction: 'left', tone: 'dark', intensity: 45 },
  },
  {
    id: 'museo-calido',
    name: 'Museo Cálido',
    subtitle: 'Galería de arte',
    swatch: 'linear-gradient(135deg, #2a211a 0%, #8c6a4a 55%, #e6d3b3 100%)',
    adjustments: {
      brightness: 4,
      contrast: 12,
      saturation: -18,
      temperature: 34,
      sharpness: 10,
      vignette: 34,
      grain: 20,
      presetId: 'museo-calido',
    },
    scrim: { direction: 'bottom', tone: 'dark', intensity: 48 },
  },
  {
    id: 'cine-nocturno',
    name: 'Cine Nocturno',
    subtitle: 'Atmósfera fría',
    swatch: 'linear-gradient(135deg, #050a14 0%, #153459 55%, #38bdf8 100%)',
    adjustments: {
      brightness: -4,
      contrast: 16,
      saturation: 8,
      temperature: -26,
      sharpness: 16,
      vignette: 34,
      grain: 12,
      presetId: 'cine-nocturno',
    },
    scrim: { direction: 'radial', tone: 'dark', intensity: 28 },
  },
  {
    id: 'editorial-minimal',
    name: 'Editorial Minimal',
    subtitle: 'Limpio y sereno',
    swatch: 'linear-gradient(135deg, #e2e8f0 0%, #94a3b8 55%, #334155 100%)',
    adjustments: {
      brightness: 8,
      contrast: 8,
      saturation: -35,
      temperature: -6,
      sharpness: 12,
      vignette: 14,
      grain: 6,
      presetId: 'editorial-minimal',
    },
    scrim: { direction: 'left', tone: 'light', intensity: 42 },
  },
  {
    id: 'alto-contraste',
    name: 'Alto Contraste',
    subtitle: 'Impacto escénico',
    swatch: 'linear-gradient(135deg, #000000 0%, #3f3f46 50%, #f8fafc 100%)',
    adjustments: {
      brightness: -6,
      contrast: 44,
      saturation: -28,
      temperature: 4,
      sharpness: 32,
      vignette: 45,
      grain: 12,
      presetId: 'alto-contraste',
    },
    scrim: { direction: 'bottom', tone: 'dark', intensity: 66 },
  },
  {
    id: 'esmeralda-ejecutivo',
    name: 'Esmeralda Ejecutivo',
    subtitle: 'Banca & estrategia',
    swatch: 'linear-gradient(135deg, #06221c 0%, #0f766e 55%, #6ee7b7 100%)',
    adjustments: {
      brightness: -2,
      contrast: 18,
      saturation: -8,
      temperature: -14,
      sharpness: 18,
      vignette: 32,
      grain: 8,
      presetId: 'esmeralda-ejecutivo',
    },
    scrim: { direction: 'left', tone: 'dark', intensity: 46 },
  },
  {
    id: 'marfil-revista',
    name: 'Marfil Revista',
    subtitle: 'Papel editorial claro',
    swatch: 'linear-gradient(135deg, #f8f5ef 0%, #e5dac6 58%, #9f8a6e 100%)',
    adjustments: {
      brightness: 14,
      contrast: 6,
      saturation: -22,
      temperature: 20,
      sharpness: 10,
      vignette: 12,
      grain: 10,
      presetId: 'marfil-revista',
    },
    scrim: { direction: 'left', tone: 'light', intensity: 52 },
  },
  {
    id: 'zafiro-conferencia',
    name: 'Zafiro Conferencia',
    subtitle: 'Keynote tecnológico',
    swatch: 'linear-gradient(135deg, #0b1630 0%, #1d4ed8 55%, #60a5fa 100%)',
    adjustments: {
      brightness: -3,
      contrast: 22,
      saturation: 12,
      temperature: -30,
      sharpness: 20,
      vignette: 36,
      grain: 6,
      presetId: 'zafiro-conferencia',
    },
    scrim: { direction: 'bottom', tone: 'dark', intensity: 44 },
  },
  {
    id: 'terracota-calida',
    name: 'Terracota Cálida',
    subtitle: 'Humano & cercano',
    swatch: 'linear-gradient(135deg, #3b1d14 0%, #b4532a 56%, #f4c39b 100%)',
    adjustments: {
      brightness: 5,
      contrast: 14,
      saturation: 6,
      temperature: 42,
      sharpness: 12,
      vignette: 26,
      grain: 14,
      presetId: 'terracota-calida',
    },
    scrim: { direction: 'left', tone: 'dark', intensity: 40 },
  },
  {
    id: 'plata-monocromo',
    name: 'Plata Monocromo',
    subtitle: 'Blanco y negro puro',
    swatch: 'linear-gradient(135deg, #111827 0%, #6b7280 54%, #f3f4f6 100%)',
    adjustments: {
      brightness: 2,
      contrast: 28,
      saturation: -100,
      temperature: 0,
      sharpness: 24,
      vignette: 30,
      grain: 18,
      presetId: 'plata-monocromo',
    },
    scrim: { direction: 'radial', tone: 'dark', intensity: 34 },
  },
  {
    id: 'atardecer-ambar',
    name: 'Atardecer Ámbar',
    subtitle: 'Dorado inspirador',
    swatch: 'linear-gradient(135deg, #2b1408 0%, #d97706 54%, #fde68a 100%)',
    adjustments: {
      brightness: 6,
      contrast: 16,
      saturation: 18,
      temperature: 48,
      sharpness: 14,
      vignette: 24,
      grain: 10,
      presetId: 'atardecer-ambar',
    },
    scrim: { direction: 'bottom', tone: 'dark', intensity: 42 },
  },
  {
    id: 'grafito-tech',
    name: 'Grafito Tech',
    subtitle: 'Sobrio & preciso',
    swatch: 'linear-gradient(135deg, #090b0f 0%, #334155 58%, #94a3b8 100%)',
    adjustments: {
      brightness: -5,
      contrast: 24,
      saturation: -42,
      temperature: -10,
      sharpness: 28,
      vignette: 28,
      grain: 4,
      presetId: 'grafito-tech',
    },
    scrim: { direction: 'left', tone: 'dark', intensity: 50 },
  },
  {
    id: 'bosque-sereno',
    name: 'Bosque Sereno',
    subtitle: 'Orgánico & calmado',
    swatch: 'linear-gradient(135deg, #0f1f14 0%, #365314 56%, #a3b18a 100%)',
    adjustments: {
      brightness: 0,
      contrast: 14,
      saturation: -16,
      temperature: 14,
      sharpness: 16,
      vignette: 28,
      grain: 16,
      presetId: 'bosque-sereno',
    },
    scrim: { direction: 'bottom', tone: 'dark', intensity: 40 },
  },
  {
    id: 'carmesi-escena',
    name: 'Carmesí Escena',
    subtitle: 'Drama & liderazgo',
    swatch: 'linear-gradient(135deg, #1f060a 0%, #9f1239 55%, #fda4af 100%)',
    adjustments: {
      brightness: -4,
      contrast: 26,
      saturation: 10,
      temperature: 18,
      sharpness: 22,
      vignette: 42,
      grain: 12,
      presetId: 'carmesi-escena',
    },
    scrim: { direction: 'left', tone: 'dark', intensity: 48 },
  },
  {
    id: 'luz-dia-nitida',
    name: 'Luz Día Nítida',
    subtitle: 'Brillante & clara',
    swatch: 'linear-gradient(135deg, #e0f2fe 0%, #ffffff 55%, #bae6fd 100%)',
    adjustments: {
      brightness: 16,
      contrast: 14,
      saturation: 8,
      temperature: -8,
      sharpness: 26,
      vignette: 0,
      grain: 0,
      presetId: 'luz-dia-nitida',
    },
    scrim: { direction: 'bottom', tone: 'light', intensity: 36 },
  },
];

// Bounded LRU image cache (48 entries) to keep canvas rendering smooth without leaking RAM
const imageCache = createLruCache<string, Promise<HTMLImageElement>>(48);

export function loadImageCached(src: string): Promise<HTMLImageElement> {
  const existing = imageCache.get(src);
  if (existing) return existing;

  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => {
      imageCache.delete(src);
      reject(err);
    };
    img.src = src;
  });
  imageCache.set(src, promise);
  return promise;
}

// Cached monochrome film grain pattern tile (256x256)
let grainTileCanvas: HTMLCanvasElement | null = null;

function getGrainTile(): HTMLCanvasElement {
  if (grainTileCanvas) return grainTileCanvas;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.floor(rand() * 255);
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  grainTileCanvas = c;
  return c;
}

/**
 * STAGE A: Draws background color, pan/zoom cropped source image, and applies
 * all ordered retouch operations (smart patch rect, brush, clone stamp, AI inpaint).
 */
export async function renderBaseAndRetouchCanvas(
  slide: Slide,
  targetCanvas?: HTMLCanvasElement
): Promise<HTMLCanvasElement> {
  const canvas = targetCanvas || document.createElement('canvas');
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  ctx.fillStyle = slide.backgroundColor || '#0E1117';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  const hasAnimatedBackdrop = Boolean(
    slide.animatedBackdrop && slide.animatedBackdrop.id !== 'none' && slide.animatedBackdrop.intensity > 0
  );
  if (hasAnimatedBackdrop) {
    drawAnimatedBackdrop(ctx, CANVAS_WIDTH, CANVAS_HEIGHT, slide.animatedBackdrop, 2.4, true);
  }

  if (slide.baseImageSrc) {
    try {
      const img = await loadImageCached(slide.baseImageSrc);
      const iw = img.naturalWidth || CANVAS_WIDTH;
      const ih = img.naturalHeight || CANVAS_HEIGHT;
      const { fitMode, zoom, panX, panY } = slide.adjustments;

      const scaleBase =
        fitMode === 'contain'
          ? Math.min(CANVAS_WIDTH / iw, CANVAS_HEIGHT / ih)
          : Math.max(CANVAS_WIDTH / iw, CANVAS_HEIGHT / ih);

      const finalScale = scaleBase * Math.max(0.25, zoom || 1);
      const dw = iw * finalScale;
      const dh = ih * finalScale;
      const dx = (CANVAS_WIDTH - dw) / 2 + (panX || 0);
      const dy = (CANVAS_HEIGHT - dh) / 2 + (panY || 0);

      ctx.save();
      if (hasAnimatedBackdrop) ctx.globalAlpha = 0.72;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.restore();
    } catch {
      // If image failed to decode, keep solid background
    }
  }

  // Apply ordered retouch operations onto Stage A
  if (slide.retouchOps.length > 0) {
    let cloneSnapshot: HTMLCanvasElement | null = null;

    for (const op of slide.retouchOps) {
      if (op.kind === 'smart-patch-rect') {
        applySmartPatchRect(ctx, op);
        cloneSnapshot = null;
      } else if (op.kind === 'smart-patch-multi-rect') {
        applyBatchLinePatch(ctx, op.rects);
        cloneSnapshot = null;
      } else if (op.kind === 'smart-patch-brush') {
        applySmartPatchBrush(ctx, op);
        cloneSnapshot = null;
      } else if (op.kind === 'clone-stamp') {
        if (!cloneSnapshot) {
          cloneSnapshot = document.createElement('canvas');
          cloneSnapshot.width = CANVAS_WIDTH;
          cloneSnapshot.height = CANVAS_HEIGHT;
          cloneSnapshot.getContext('2d')!.drawImage(canvas, 0, 0);
        }
        applyCloneStamp(ctx, cloneSnapshot, op);
        cloneSnapshot = null;
      } else if (op.kind === 'ai-inpaint') {
        try {
          const patchImg = await loadImageCached(op.patchDataUrl);
          ctx.drawImage(patchImg, op.x, op.y, op.width, op.height);
        } catch {
          // ignore broken patch
        }
        cloneSnapshot = null;
      }
    }
  }

  return canvas;
}

/**
 * STAGE B: Non-destructive cinematic grading (brightness, contrast, saturation,
 * temperature, sharpness, vignette, film grain) + 1-click reading scrims.
 */
export async function renderBackgroundPlateCanvas(
  slide: Slide,
  preRenderedStageA?: HTMLCanvasElement,
  targetCanvas?: HTMLCanvasElement
): Promise<HTMLCanvasElement> {
  const stageA = preRenderedStageA || (await renderBaseAndRetouchCanvas(slide));
  const canvas = targetCanvas || document.createElement('canvas');
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext('2d')!;

  const adj = slide.adjustments;
  const bPct = Math.max(15, 100 + adj.brightness);
  const cPct = Math.max(20, 100 + adj.contrast * 1.15);
  const sPct = Math.max(0, 100 + adj.saturation * 1.1);

  ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  ctx.save();
  ctx.filter = `brightness(${bPct}%) contrast(${cPct}%) saturate(${sPct}%)`;
  ctx.drawImage(stageA, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  ctx.restore();

  // Sharpness (fast unsharp approximation using soft-light contrast layer)
  if (adj.sharpness > 0) {
    const strength = Math.min(0.45, adj.sharpness / 220);
    ctx.save();
    ctx.globalAlpha = strength;
    ctx.globalCompositeOperation = 'overlay';
    ctx.filter = 'contrast(135%)';
    ctx.drawImage(stageA, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.restore();
  }

  // Temperature (warm amber vs cool sapphire tint)
  if (adj.temperature !== 0) {
    const t = Math.abs(adj.temperature) / 100;
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle =
      adj.temperature > 0
        ? `rgba(255, 168, 76, ${Math.min(0.55, t * 0.55)})`
        : `rgba(72, 162, 255, ${Math.min(0.55, t * 0.55)})`;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    ctx.globalCompositeOperation = 'color';
    ctx.fillStyle =
      adj.temperature > 0
        ? `rgba(240, 162, 68, ${Math.min(0.22, t * 0.2)})`
        : `rgba(60, 148, 255, ${Math.min(0.22, t * 0.2)})`;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.restore();
  }

  // Cinematic Vignette
  if (adj.vignette > 0) {
    const vAlpha = Math.min(0.88, (adj.vignette / 100) * 0.85);
    const grad = ctx.createRadialGradient(
      CANVAS_WIDTH / 2,
      CANVAS_HEIGHT / 2,
      CANVAS_WIDTH * 0.24,
      CANVAS_WIDTH / 2,
      CANVAS_HEIGHT / 2,
      CANVAS_WIDTH * 0.68
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.65, `rgba(4,6,10,${vAlpha * 0.4})`);
    grad.addColorStop(1, `rgba(4,6,10,${vAlpha})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  }

  // Subtle Film Grain
  if (adj.grain > 0) {
    const pattern = ctx.createPattern(getGrainTile(), 'repeat');
    if (pattern) {
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = Math.min(0.22, (adj.grain / 100) * 0.18);
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.restore();
    }
  }

  // Reading Scrim (1-click directional contrast layer for perfect text legibility)
  const scrim = slide.scrim;
  if (scrim && scrim.direction !== 'none' && scrim.intensity > 0) {
    const rgb = scrim.tone === 'light' ? '248, 250, 252' : '7, 9, 13';
    const maxA = Math.min(0.92, (scrim.intensity / 100) * 0.92);

    ctx.save();
    if (scrim.direction === 'left') {
      const g = ctx.createLinearGradient(0, 0, CANVAS_WIDTH * 0.72, 0);
      g.addColorStop(0, `rgba(${rgb}, ${maxA})`);
      g.addColorStop(0.45, `rgba(${rgb}, ${maxA * 0.72})`);
      g.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = g;
    } else if (scrim.direction === 'bottom') {
      const g = ctx.createLinearGradient(0, CANVAS_HEIGHT * 0.25, 0, CANVAS_HEIGHT);
      g.addColorStop(0, `rgba(${rgb}, 0)`);
      g.addColorStop(0.55, `rgba(${rgb}, ${maxA * 0.65})`);
      g.addColorStop(1, `rgba(${rgb}, ${maxA})`);
      ctx.fillStyle = g;
    } else if (scrim.direction === 'top') {
      const g = ctx.createLinearGradient(0, 0, 0, CANVAS_HEIGHT * 0.68);
      g.addColorStop(0, `rgba(${rgb}, ${maxA})`);
      g.addColorStop(0.55, `rgba(${rgb}, ${maxA * 0.55})`);
      g.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = g;
    } else if (scrim.direction === 'radial') {
      const g = ctx.createRadialGradient(
        CANVAS_WIDTH * 0.5,
        CANVAS_HEIGHT * 0.5,
        CANVAS_WIDTH * 0.08,
        CANVAS_WIDTH * 0.5,
        CANVAS_HEIGHT * 0.5,
        CANVAS_WIDTH * 0.58
      );
      g.addColorStop(0, `rgba(${rgb}, ${maxA * 0.86})`);
      g.addColorStop(0.6, `rgba(${rgb}, ${maxA * 0.35})`);
      g.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = `rgba(${rgb}, ${maxA * 0.78})`;
    }
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.restore();
  }

  return canvas;
}
