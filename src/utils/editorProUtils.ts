import { CANVAS_HEIGHT, CANVAS_WIDTH, type ShapeLayer, type SlideLayer, type TextLayer } from '../types/studio';

export type MultiLayerAlignment = 'left' | 'center-h' | 'right' | 'top' | 'center-v' | 'bottom';

export type CopiedLayerStyle =
  | {
      kind: 'text';
      fontFamily: string;
      fontSize: number;
      fontWeight: number;
      fontStyle: 'normal' | 'italic';
      uppercase: boolean;
      letterSpacing: number;
      lineHeight: number;
      color: string;
      shadowEnabled: boolean;
      shadowColor: string;
      shadowBlur: number;
      shadowOffsetX: number;
      shadowOffsetY: number;
      outlineEnabled: boolean;
      outlineColor: string;
      outlineWidth: number;
      bgEnabled: boolean;
      bgColor: string;
      bgOpacity: number;
      bgRadius: number;
      bgPadding: number;
      bgBorderColor: string;
      bgBorderWidth: number;
      opacity: number;
      blendMode?: SlideLayer['blendMode'];
    }
  | {
      kind: 'shape';
      fill: string;
      fillOpacity: number;
      stroke: string;
      strokeWidth: number;
      cornerRadius: number;
      opacity: number;
      blendMode?: SlideLayer['blendMode'];
    };

export function extractLayerStyle(layer: SlideLayer): CopiedLayerStyle | null {
  if (layer.type === 'text') {
    const t = layer as TextLayer;
    return {
      kind: 'text',
      fontFamily: t.fontFamily,
      fontSize: t.fontSize,
      fontWeight: t.fontWeight,
      fontStyle: t.fontStyle,
      uppercase: t.uppercase,
      letterSpacing: t.letterSpacing,
      lineHeight: t.lineHeight,
      color: t.color,
      shadowEnabled: t.shadowEnabled,
      shadowColor: t.shadowColor,
      shadowBlur: t.shadowBlur,
      shadowOffsetX: t.shadowOffsetX,
      shadowOffsetY: t.shadowOffsetY,
      outlineEnabled: t.outlineEnabled,
      outlineColor: t.outlineColor,
      outlineWidth: t.outlineWidth,
      bgEnabled: t.bgEnabled,
      bgColor: t.bgColor,
      bgOpacity: t.bgOpacity,
      bgRadius: t.bgRadius,
      bgPadding: t.bgPadding,
      bgBorderColor: t.bgBorderColor,
      bgBorderWidth: t.bgBorderWidth,
      opacity: t.opacity,
      blendMode: t.blendMode,
    };
  }
  if (layer.type === 'shape') {
    const s = layer as ShapeLayer;
    return {
      kind: 'shape',
      fill: s.fill,
      fillOpacity: s.fillOpacity,
      stroke: s.stroke,
      strokeWidth: s.strokeWidth,
      cornerRadius: s.cornerRadius,
      opacity: s.opacity,
      blendMode: s.blendMode,
    };
  }
  return null;
}

/**
 * Returns a style patch iff [style.kind] matches [layer.type]; rejects cross-type pastes cleanly.
 */
export function buildStylePatchForLayer(
  layer: SlideLayer,
  style: CopiedLayerStyle
): Partial<SlideLayer> | null {
  if (style.kind === 'text' && layer.type === 'text') {
    const { kind: _k, ...rest } = style;
    return rest;
  }
  if (style.kind === 'shape' && layer.type === 'shape') {
    const { kind: _k, ...rest } = style;
    return rest;
  }
  return null;
}

function estimateLayerHeight(layer: SlideLayer): number {
  if (layer.type === 'text') {
    const t = layer as TextLayer;
    return Math.max(
      t.fontSize * 1.3,
      t.text.split('\n').length * t.fontSize * (t.lineHeight || 1.2) + (t.bgEnabled ? t.bgPadding * 2 : 0)
    );
  }
  return layer.height;
}

export function computeMultiAlignPatches(
  layers: SlideLayer[],
  selectedIds: string[],
  alignment: MultiLayerAlignment
): Record<string, Partial<SlideLayer>> {
  const idSet = new Set(selectedIds);
  const targets = layers.filter((l) => idSet.has(l.id) && !l.locked);
  const patches: Record<string, Partial<SlideLayer>> = {};
  if (targets.length === 0) return patches;

  if (targets.length === 1) {
    const l = targets[0];
    const h = estimateLayerHeight(l);
    const p: Partial<SlideLayer> = {};
    if (alignment === 'left') p.x = 96;
    else if (alignment === 'center-h') p.x = Math.round((CANVAS_WIDTH - l.width) / 2);
    else if (alignment === 'right') p.x = Math.round(CANVAS_WIDTH - l.width - 96);
    else if (alignment === 'top') p.y = 64;
    else if (alignment === 'center-v') p.y = Math.round((CANVAS_HEIGHT - h) / 2);
    else if (alignment === 'bottom') p.y = Math.round(CANVAS_HEIGHT - h - 64);
    patches[l.id] = p;
    return patches;
  }

  // Multi-selection: align relative to the collective bounding box
  const minX = Math.min(...targets.map((l) => l.x));
  const maxX = Math.max(...targets.map((l) => l.x + l.width));
  const minY = Math.min(...targets.map((l) => l.y));
  const maxY = Math.max(...targets.map((l) => l.y + estimateLayerHeight(l)));
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;

  for (const l of targets) {
    const h = estimateLayerHeight(l);
    if (alignment === 'left') patches[l.id] = { x: Math.round(minX) };
    else if (alignment === 'center-h') patches[l.id] = { x: Math.round(midX - l.width / 2) };
    else if (alignment === 'right') patches[l.id] = { x: Math.round(maxX - l.width) };
    else if (alignment === 'top') patches[l.id] = { y: Math.round(minY) };
    else if (alignment === 'center-v') patches[l.id] = { y: Math.round(midY - h / 2) };
    else if (alignment === 'bottom') patches[l.id] = { y: Math.round(maxY - h) };
  }
  return patches;
}

export function computeMultiNudgePatches(
  layers: SlideLayer[],
  selectedIds: string[],
  dx: number,
  dy: number
): Record<string, Partial<SlideLayer>> {
  const idSet = new Set(selectedIds);
  const patches: Record<string, Partial<SlideLayer>> = {};
  for (const l of layers) {
    if (!idSet.has(l.id) || l.locked) continue;
    patches[l.id] = {
      x: Math.round(l.x + dx),
      y: Math.round(l.y + dy),
    };
  }
  return patches;
}
