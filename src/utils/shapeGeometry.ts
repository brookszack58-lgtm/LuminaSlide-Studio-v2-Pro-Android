import type { ShapeKind } from '../types/studio';

export const POLYGON_SHAPE_KINDS: ReadonlyArray<ShapeKind> = [
  'arrow-right',
  'arrow-up',
  'triangle',
  'diamond',
  'hexagon',
  'star',
  'callout-bubble',
];

export function isPolygonShape(kind: ShapeKind): boolean {
  return POLYGON_SHAPE_KINDS.includes(kind);
}

/**
 * Returns flat [x0, y0, x1, y1, ...] vertex coordinates strictly inside [0..w, 0..h]
 * so Konva <Line closed /> and Canvas2D exporters render identical vector geometry.
 */
export function getShapePolygonPoints(kind: ShapeKind, w: number, h: number): number[] {
  const safeW = Math.max(1, w);
  const safeH = Math.max(1, h);

  switch (kind) {
    case 'arrow-right':
      return [
        0, safeH * 0.3,
        safeW * 0.64, safeH * 0.3,
        safeW * 0.64, 0,
        safeW, safeH * 0.5,
        safeW * 0.64, safeH,
        safeW * 0.64, safeH * 0.7,
        0, safeH * 0.7,
      ];
    case 'arrow-up':
      return [
        safeW * 0.5, 0,
        safeW, safeH * 0.38,
        safeW * 0.7, safeH * 0.38,
        safeW * 0.7, safeH,
        safeW * 0.3, safeH,
        safeW * 0.3, safeH * 0.38,
        0, safeH * 0.38,
      ];
    case 'triangle':
      return [
        safeW * 0.5, 0,
        safeW, safeH,
        0, safeH,
      ];
    case 'diamond':
      return [
        safeW * 0.5, 0,
        safeW, safeH * 0.5,
        safeW * 0.5, safeH,
        0, safeH * 0.5,
      ];
    case 'hexagon':
      return [
        safeW * 0.25, 0,
        safeW * 0.75, 0,
        safeW, safeH * 0.5,
        safeW * 0.75, safeH,
        safeW * 0.25, safeH,
        0, safeH * 0.5,
      ];
    case 'star': {
      const pts: number[] = [];
      const cx = safeW * 0.5;
      const cy = safeH * 0.5;
      for (let i = 0; i < 10; i++) {
        const angle = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? 0.5 : 0.22;
        pts.push(
          Math.max(0, Math.min(safeW, cx + Math.cos(angle) * safeW * r)),
          Math.max(0, Math.min(safeH, cy + Math.sin(angle) * safeH * r))
        );
      }
      return pts;
    }
    case 'callout-bubble':
      return [
        0, 0,
        safeW, 0,
        safeW, safeH * 0.76,
        safeW * 0.34, safeH * 0.76,
        safeW * 0.12, safeH,
        safeW * 0.18, safeH * 0.76,
        0, safeH * 0.76,
      ];
    default:
      return [0, 0, safeW, 0, safeW, safeH, 0, safeH];
  }
}
