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
];

// Global image cache to keep canvas rendering at 60fps
const imageCache = new Map<string, Promise<HTMLImageElement>>();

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

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, dx, dy, dw, dh);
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
