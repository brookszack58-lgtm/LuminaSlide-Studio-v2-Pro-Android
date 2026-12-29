function toHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function rgbDist2(
  a: [number, number, number],
  b: [number, number, number]
): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return dr * dr + dg * dg + db * db;
}

function saturationScore(rgb: [number, number, number]): number {
  const max = Math.max(rgb[0], rgb[1], rgb[2]);
  const min = Math.min(rgb[0], rgb[1], rgb[2]);
  return max - min;
}

function luminance(rgb: [number, number, number]): number {
  return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
}

/**
 * Extracts a harmonious 6-color palette directly from a slide canvas using
 * fast deterministic k-means clustering over an 80×45 downsampled frame,
 * guaranteeing bright text/accent representation even on dark slides.
 */
export function extractScenePalette(
  sourceCanvas: HTMLCanvasElement,
  count = 6
): string[] {
  const sw = 80;
  const sh = 45;
  const tmp = document.createElement('canvas');
  tmp.width = sw;
  tmp.height = sh;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  if (!ctx) return ['#D4A853', '#38BDF8', '#10B981', '#E2E8F0', '#1E293B', '#090B0E'];

  ctx.drawImage(sourceCanvas, 0, 0, sw, sh);
  const data = ctx.getImageData(0, 0, sw, sh).data;

  const pixels: Array<[number, number, number]> = [];
  const highlights: Array<[number, number, number]> = [];
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (lum >= 4 && lum <= 253) {
      pixels.push([r, g, b]);
      if (lum >= 95 || saturationScore([r, g, b]) >= 45) {
        highlights.push([r, g, b]);
      }
    }
  }

  if (pixels.length < count) {
    return ['#D4A853', '#38BDF8', '#10B981', '#E2E8F0', '#1E293B', '#090B0E'];
  }

  const sortedByLum = [...pixels].sort((a, b) => luminance(a) - luminance(b));
  const centroids: Array<[number, number, number]> = [];
  for (let i = 0; i < count; i++) {
    const idx = Math.min(
      sortedByLum.length - 1,
      Math.floor(((i + 0.5) / count) * sortedByLum.length)
    );
    centroids.push([...sortedByLum[idx]]);
  }

  // On very dark slides, seed 2 centroids from highlight/saturated pixels so palette isn't 6 black boxes
  if (highlights.length >= 2) {
    const hSorted = [...highlights].sort(
      (a, b) => saturationScore(b) + luminance(b) * 0.4 - (saturationScore(a) + luminance(a) * 0.4)
    );
    centroids[count - 1] = [...hSorted[0]];
    if (hSorted.length > 4) {
      centroids[count - 2] = [...hSorted[Math.floor(hSorted.length * 0.35)]];
    }
  }

  const sums: Array<[number, number, number, number]> = Array.from(
    { length: count },
    () => [0, 0, 0, 0]
  );

  for (let iter = 0; iter < 8; iter++) {
    for (let c = 0; c < count; c++) {
      sums[c][0] = 0;
      sums[c][1] = 0;
      sums[c][2] = 0;
      sums[c][3] = 0;
    }

    for (let p = 0; p < pixels.length; p++) {
      const px = pixels[p];
      let bestC = 0;
      let bestD = Infinity;
      for (let c = 0; c < count; c++) {
        const d = rgbDist2(px, centroids[c]);
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      sums[bestC][0] += px[0];
      sums[bestC][1] += px[1];
      sums[bestC][2] += px[2];
      sums[bestC][3] += 1;
    }

    for (let c = 0; c < count; c++) {
      const n = sums[c][3];
      if (n > 0) {
        centroids[c][0] = sums[c][0] / n;
        centroids[c][1] = sums[c][1] / n;
        centroids[c][2] = sums[c][2] / n;
      }
    }
  }

  centroids.sort((a, b) => {
    const scoreA = saturationScore(a) * 1.35 + luminance(a) * 0.3;
    const scoreB = saturationScore(b) * 1.35 + luminance(b) * 0.3;
    return scoreB - scoreA;
  });

  const unique: string[] = [];
  for (const c of centroids) {
    const hex = toHex(c[0], c[1], c[2]);
    if (!unique.includes(hex)) unique.push(hex);
  }
  // Ensure vibrant highlight survives if dark background absorbed everything
  if (unique.length < count && highlights.length > 0) {
    const hBest = [...highlights].sort((a, b) => luminance(b) - luminance(a));
    for (const px of hBest) {
      const hex = toHex(px[0], px[1], px[2]);
      if (!unique.includes(hex)) {
        unique.push(hex);
        if (unique.length >= count) break;
      }
    }
  }
  return unique.slice(0, count);
}

export function getContrastingTextColor(bgHex: string): string {
  const clean = (bgHex || '#11141A').replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.58 ? '#090B0E' : '#F8FAFC';
}
