import type { Slide } from '../types/studio';

/**
 * Clamps canvas devicePixelRatio to prevent excessive 3x-3.5x GPU overdraw on mobile WebViews
 * while preserving crisp retina clarity on tablets and desktops.
 */
export function resolveOptimalCanvasDpr(devicePixelRatio: number, constrained: boolean): number {
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const maxDpr = constrained ? 1.5 : 2.0;
  return Math.max(1, Math.min(maxDpr, safeDpr));
}

/**
 * Computes responsive outer stage padding around the 16:9 canvas so small phones maximize slide area.
 */
export function resolveCanvasPadding(viewportWidth: number): number {
  const w = Number.isFinite(viewportWidth) ? viewportWidth : 1024;
  if (w < 480) return 10;
  if (w < 768) return 14;
  if (w < 1024) return 24;
  return 36;
}

export interface LruCache<K, V> {
  get(key: K): V | undefined;
  set(key: K, value: V): void;
  delete(key: K): boolean;
  clear(): void;
  size(): number;
}

/**
 * Simple bounded Map-based LRU cache to keep decoded images from leaking WebView memory.
 */
export function createLruCache<K, V>(maxEntries: number): LruCache<K, V> {
  const limit = Math.max(1, Math.floor(maxEntries));
  const map = new Map<K, V>();

  return {
    get(key: K): V | undefined {
      if (!map.has(key)) return undefined;
      const val = map.get(key)!;
      map.delete(key);
      map.set(key, val);
      return val;
    },
    set(key: K, value: V): void {
      if (map.has(key)) {
        map.delete(key);
      } else if (map.size >= limit) {
        const oldestKey = map.keys().next().value;
        if (oldestKey !== undefined) {
          map.delete(oldestKey);
        }
      }
      map.set(key, value);
    },
    delete(key: K): boolean {
      return map.delete(key);
    },
    clear(): void {
      map.clear();
    },
    size(): number {
      return map.size;
    },
  };
}

/**
 * Fast O(n) thumbnail invalidation signature avoiding expensive JSON.stringify(slide.layers).
 */
export function buildSlideThumbSignature(slide: Slide): string {
  const adj = slide.adjustments;
  const sc = slide.scrim;
  const ab = slide.animatedBackdrop;
  let layerSig = `${slide.layers.length}`;
  for (let i = 0; i < slide.layers.length; i++) {
    const l = slide.layers[i];
    const extra =
      l.type === 'text'
        ? `${l.text.length}:${l.text.slice(0, 12)}:${l.color}:${l.fontSize}:${l.fontFamily}`
        : l.type === 'shape'
          ? `${Math.round(l.height)}:${l.fill}:${l.stroke}:${l.fillOpacity}`
          : l.type === 'image'
            ? `${Math.round(l.height)}:${l.src.length}`
            : `${Math.round(l.height)}:${l.assetKey.length}`;
    layerSig += `|${l.id}:${l.visible ? 1 : 0}:${Math.round(l.x)},${Math.round(l.y)},${Math.round(l.width)}:${Math.round(l.rotation)}:${l.opacity}:${extra}`;
  }
  return [
    slide.id,
    slide.backgroundColor,
    slide.baseImageSrc ? slide.baseImageSrc.length : 0,
    slide.retouchOps.length,
    adj.presetId || 'none',
    adj.brightness,
    adj.contrast,
    adj.saturation,
    adj.temperature,
    adj.sharpness,
    adj.vignette,
    adj.grain,
    adj.fitMode,
    adj.zoom,
    adj.panX,
    adj.panY,
    sc.direction,
    sc.tone,
    sc.intensity,
    ab ? `${ab.id}:${ab.intensity}` : 'no-ab',
    layerSig,
  ].join('~');
}

export interface FittedStageRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Maps a logical 16:9 canvas rect (e.g. facecam overlay) onto the actual object-contain
 * fitted slide rectangle inside a possibly letterboxed container, preventing circles from
 * stretching into ovals on tablets, phones, or Presenter Mode split layouts.
 */
export function mapCanvasRectToFittedStage(
  containerW: number,
  containerH: number,
  canvasRect: { x: number; y: number; w: number; h: number },
  canvasW = 1920,
  canvasH = 1080
): FittedStageRect {
  const cw = Number.isFinite(containerW) && containerW > 0 ? containerW : canvasW;
  const ch = Number.isFinite(containerH) && containerH > 0 ? containerH : canvasH;
  const scale = Math.min(cw / canvasW, ch / canvasH);
  const fittedW = canvasW * scale;
  const fittedH = canvasH * scale;
  const offsetX = (cw - fittedW) / 2;
  const offsetY = (ch - fittedH) / 2;
  return {
    left: offsetX + canvasRect.x * scale,
    top: offsetY + canvasRect.y * scale,
    width: canvasRect.w * scale,
    height: canvasRect.h * scale,
  };
}

