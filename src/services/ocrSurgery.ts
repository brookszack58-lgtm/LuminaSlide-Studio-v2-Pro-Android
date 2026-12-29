import { PSM, createWorker, type Worker } from 'tesseract.js';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  createId,
  type DetectedOcrBlock,
} from '../types/studio';

let sharedWorkerPromise: Promise<Worker> | null = null;
let currentLogger: ((status: string, progress: number) => void) | null = null;

async function getOcrWorker(
  onProgress?: (status: string, progress: number) => void
): Promise<Worker> {
  currentLogger = onProgress || null;
  if (sharedWorkerPromise) return sharedWorkerPromise;

  const origin = window.location.origin;
  sharedWorkerPromise = createWorker('spa', 1, {
    workerPath: `${origin}/ocr/worker/worker.min.js`,
    corePath: `${origin}/ocr/core`,
    langPath: `${origin}/ocr/lang`,
    gzip: true,
    workerBlobURL: false,
    logger: (m) => {
      currentLogger?.(m.status, m.progress ?? 0);
    },
  }).catch((err) => {
    sharedWorkerPromise = null;
    throw err;
  });

  return sharedWorkerPromise;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/**
 * Returns fraction of pixels on the canvas that are dark (luminance < 100).
 */
function computeDarkFraction(canvas: HTMLCanvasElement): number {
  const sw = 64;
  const sh = 36;
  const tmp = document.createElement('canvas');
  tmp.width = sw;
  tmp.height = sh;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 0;
  ctx.drawImage(canvas, 0, 0, sw, sh);
  const d = ctx.getImageData(0, 0, sw, sh).data;
  let dark = 0;
  const total = sw * sh;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (lum < 100) dark++;
  }
  return dark / total;
}

function createInvertedCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = source.width;
  out.height = source.height;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0);
  const img = ctx.getImageData(0, 0, out.width, out.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = 255 - d[i];
    d[i + 1] = 255 - d[i + 1];
    d[i + 2] = 255 - d[i + 2];
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

function median(arr: number[]): number {
  if (arr.length === 0) return 128;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/**
 * Computes surrounding ring median luminance vs top-20% highest-contrast interior pixel luminance.
 * Used to verify word polarity (dark-on-light vs light-on-dark) and reject background noise.
 */
function measureLocalLuminanceContrast(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): { bgLum: number; fgLum: number } {
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const pad = 4;
  const rx = clamp(Math.floor(x - pad), 0, cw - 1);
  const ry = clamp(Math.floor(y - pad), 0, ch - 1);
  const rw = clamp(Math.ceil(w + pad * 2), 4, cw - rx);
  const rh = clamp(Math.ceil(h + pad * 2), 4, ch - ry);

  const img = ctx.getImageData(rx, ry, rw, rh).data;
  const ringLum: number[] = [];
  for (let py = 0; py < rh; py++) {
    for (let px = 0; px < rw; px++) {
      if (py < 3 || py >= rh - 3 || px < 3 || px >= rw - 3) {
        const idx = (py * rw + px) * 4;
        ringLum.push(0.299 * img[idx] + 0.587 * img[idx + 1] + 0.114 * img[idx + 2]);
      }
    }
  }
  const bgLum = median(ringLum);

  const interior: Array<{ dist: number; lum: number }> = [];
  const step = rw * rh > 16000 ? 2 : 1;
  for (let py = 3; py < rh - 3; py += step) {
    for (let px = 3; px < rw - 3; px += step) {
      const idx = (py * rw + px) * 4;
      const lum = 0.299 * img[idx] + 0.587 * img[idx + 1] + 0.114 * img[idx + 2];
      interior.push({ dist: Math.abs(lum - bgLum), lum });
    }
  }
  if (interior.length === 0) return { bgLum, fgLum: bgLum };
  interior.sort((a, b) => b.dist - a.dist);
  const take = Math.max(1, Math.floor(interior.length * 0.2));
  const fgLum = interior.slice(0, take).reduce((s, p) => s + p.lum, 0) / take;
  return { bgLum, fgLum };
}

function sampleTextColor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): string {
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const pad = 4;
  const rx = clamp(Math.floor(x - pad), 0, cw - 1);
  const ry = clamp(Math.floor(y - pad), 0, ch - 1);
  const rw = clamp(Math.ceil(w + pad * 2), 4, cw - rx);
  const rh = clamp(Math.ceil(h + pad * 2), 4, ch - ry);

  const img = ctx.getImageData(rx, ry, rw, rh).data;
  const ringR: number[] = [];
  const ringG: number[] = [];
  const ringB: number[] = [];

  for (let py = 0; py < rh; py++) {
    for (let px = 0; px < rw; px++) {
      if (py < 3 || py >= rh - 3 || px < 3 || px >= rw - 3) {
        const idx = (py * rw + px) * 4;
        ringR.push(img[idx]);
        ringG.push(img[idx + 1]);
        ringB.push(img[idx + 2]);
      }
    }
  }

  const bgR = median(ringR);
  const bgG = median(ringG);
  const bgB = median(ringB);

  const interior: Array<{ dist: number; r: number; g: number; b: number }> = [];
  const step = rw * rh > 25000 ? 2 : 1;
  for (let py = 3; py < rh - 3; py += step) {
    for (let px = 3; px < rw - 3; px += step) {
      const idx = (py * rw + px) * 4;
      const r = img[idx];
      const g = img[idx + 1];
      const b = img[idx + 2];
      const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
      interior.push({ dist, r, g, b });
    }
  }

  if (interior.length === 0) {
    const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
    return bgLum > 140 ? '#0F172A' : '#F8FAFC';
  }

  interior.sort((a, b) => b.dist - a.dist);
  const take = Math.max(1, Math.floor(interior.length * 0.2));
  let sr = 0;
  let sg = 0;
  let sb = 0;
  for (let i = 0; i < take; i++) {
    sr += interior[i].r;
    sg += interior[i].g;
    sb += interior[i].b;
  }
  return rgbToHex(sr / take, sg / take, sb / take);
}

interface CleanWord {
  text: string;
  confidence: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  w: number;
  h: number;
  cy: number;
}

interface LineSegment {
  text: string;
  words: CleanWord[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  w: number;
  h: number;
  avgConf: number;
}

function alnumRatio(text: string): number {
  const compact = text.replace(/\s+/g, '');
  if (!compact.length) return 0;
  const alnum = (compact.match(/[a-záéíóúüñ0-9]/gi) || []).length;
  return alnum / compact.length;
}

function isValidWord(w: CleanWord): boolean {
  const t = w.text.trim();
  if (!t) return false;
  if (w.w <= 0 || w.h < 12 || w.h > 190 || w.w > 720) return false;
  if (!/[a-záéíóúüñ0-9]/i.test(t)) return false;

  if (t.length === 1 && !/[0-9ayoeuáéóíú]/i.test(t)) {
    return false;
  }

  const ratio = alnumRatio(t);
  const isLargeDisplay = w.h >= 40 && ratio >= 0.72 && t.length >= 2;
  const okConf =
    w.confidence >= 48 ||
    (w.confidence >= 40 && t.length >= 4 && ratio >= 0.8) ||
    (isLargeDisplay && w.confidence >= 28);
  if (!okConf) return false;
  if (t.length >= 3 && ratio < 0.45) return false;
  return true;
}

function wordIoU(a: CleanWord, b: CleanWord): number {
  const ix0 = Math.max(a.x0, b.x0);
  const iy0 = Math.max(a.y0, b.y0);
  const ix1 = Math.min(a.x1, b.x1);
  const iy1 = Math.min(a.y1, b.y1);
  const iw = Math.max(0, ix1 - ix0);
  const ih = Math.max(0, iy1 - iy0);
  const inter = iw * ih;
  if (inter <= 0) return 0;
  const union = a.w * a.h + b.w * b.h - inter;
  return inter / Math.max(1, union);
}

function dedupeWords(words: CleanWord[]): CleanWord[] {
  const sorted = [...words].sort((a, b) => b.confidence - a.confidence);
  const kept: CleanWord[] = [];
  for (const w of sorted) {
    const overlaps = kept.some((k) => wordIoU(w, k) > 0.35);
    if (!overlaps) kept.push(w);
  }
  return kept;
}

function splitRowIntoSegments(rowWords: CleanWord[]): LineSegment[] {
  if (rowWords.length === 0) return [];
  const sorted = [...rowWords].sort((a, b) => a.x0 - b.x0);
  const avgH = median(sorted.map((w) => w.h));
  const maxGap = Math.max(avgH * 2.1, 75);

  const groups: CleanWord[][] = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = groups[groups.length - 1][groups[groups.length - 1].length - 1];
    const curr = sorted[i];
    if (curr.x0 - prev.x1 > maxGap) {
      groups.push([curr]);
    } else {
      groups[groups.length - 1].push(curr);
    }
  }

  const segments: LineSegment[] = [];
  for (const g of groups) {
    const text = g
      .map((w) => w.text.trim())
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    const avgConf = g.reduce((sum, w) => sum + w.confidence, 0) / g.length;
    const x0 = Math.min(...g.map((w) => w.x0));
    const y0 = Math.min(...g.map((w) => w.y0));
    const x1 = Math.max(...g.map((w) => w.x1));
    const y1 = Math.max(...g.map((w) => w.y1));
    const segH = y1 - y0;
    const minSegConf = segH >= 40 ? 32 : 50;
    if (text.length < 2 && !/^\d+$/.test(text)) continue;
    if (avgConf < minSegConf || alnumRatio(text) < 0.52) continue;

    segments.push({
      text,
      words: g,
      x0,
      y0,
      x1,
      y1,
      w: x1 - x0,
      h: segH,
      avgConf,
    });
  }
  return segments;
}

function shouldMergeSegments(cluster: LineSegment[], next: LineSegment): boolean {
  const prev = cluster[cluster.length - 1];
  const hRatio = Math.max(prev.h, next.h) / Math.max(1, Math.min(prev.h, next.h));
  if (hRatio > 1.32) return false;

  const vGap = next.y0 - prev.y1;
  if (vGap < -8 || vGap > Math.max(prev.h, next.h) * 0.78) return false;

  if (/^\d+[\.\)]\s/.test(next.text) || /^[•«"“]/.test(next.text)) {
    return false;
  }

  const clusterX0 = Math.min(...cluster.map((s) => s.x0));
  const clusterX1 = Math.max(...cluster.map((s) => s.x1));
  const clusterW = clusterX1 - clusterX0;
  const alignedLeft =
    Math.abs(clusterX0 - next.x0) <= Math.max(120, Math.min(clusterW, next.w) * 0.45);
  const overlapW = Math.max(0, Math.min(clusterX1, next.x1) - Math.max(clusterX0, next.x0));
  const overlapRatio = overlapW / Math.max(1, Math.min(clusterW, next.w));
  if (!alignedLeft && overlapRatio < 0.4) return false;

  const newX0 = Math.min(clusterX0, next.x0);
  const newY0 = Math.min(...cluster.map((s) => s.y0), next.y0);
  const newX1 = Math.max(clusterX1, next.x1);
  const newY1 = Math.max(...cluster.map((s) => s.y1), next.y1);
  if ((newX1 - newX0) * (newY1 - newY0) > CANVAS_WIDTH * CANVAS_HEIGHT * 0.42) {
    return false;
  }
  return true;
}

/**
 * Optional "Modo TED" preset (only triggered when the user clicks the button explicitly).
 */
export function classifyBlocksTedMode(blocks: DetectedOcrBlock[]): DetectedOcrBlock[] {
  if (blocks.length === 0) return blocks;
  let maxHeadlineScore = -1;
  let headlineId = blocks[0].id;

  for (const b of blocks) {
    const lower = b.text.toLowerCase();
    const isWatermark =
      b.y > 955 || lower.includes('notebooklm') || lower.includes('generado con');
    if (isWatermark) continue;
    const score = b.estimatedFontSize * 2 + (b.y < 420 ? 30 : 0);
    if (score > maxHeadlineScore) {
      maxHeadlineScore = score;
      headlineId = b.id;
    }
  }

  return blocks.map((b) => {
    const lower = b.text.toLowerCase();
    const words = b.text.trim().split(/\s+/).filter(Boolean).length;
    if (b.id === headlineId) return { ...b, action: 'to-layer' };
    if (
      b.y > 955 ||
      lower.includes('notebooklm') ||
      lower.includes('generado con') ||
      lower.includes('borrador v')
    ) {
      return { ...b, action: 'erase-only' };
    }
    if (words >= 7) return { ...b, action: 'to-script' };
    return { ...b, action: 'to-layer' };
  });
}

function extractWordsFromResult(
  resultData: { blocks?: Array<{ paragraphs?: Array<{ confidence?: number; lines?: Array<{ confidence?: number; words?: Array<{ text?: string; confidence?: number; bbox: { x0: number; y0: number; x1: number; y1: number } }> }> }> }> | null },
  origCtx: CanvasRenderingContext2D,
  polarity: 'dark-on-light' | 'light-on-dark'
): CleanWord[] {
  const words: CleanWord[] = [];
  for (const blk of resultData.blocks || []) {
    for (const para of blk.paragraphs || []) {
      for (const line of para.lines || []) {
        for (const wd of line.words || []) {
          const bb = wd.bbox;
          const cw: CleanWord = {
            text: wd.text || '',
            confidence: wd.confidence ?? line.confidence ?? para.confidence ?? 0,
            x0: bb.x0,
            y0: bb.y0,
            x1: bb.x1,
            y1: bb.y1,
            w: bb.x1 - bb.x0,
            h: bb.y1 - bb.y0,
            cy: (bb.y0 + bb.y1) / 2,
          };
          if (!isValidWord(cw)) continue;

          // Verify real ink contrast on the ORIGINAL image against local surrounding ring
          const { bgLum, fgLum } = measureLocalLuminanceContrast(
            origCtx,
            cw.x0,
            cw.y0,
            cw.w,
            cw.h
          );
          if (polarity === 'dark-on-light' && bgLum - fgLum < 16) continue;
          if (polarity === 'light-on-dark' && fgLum - bgLum < 16) continue;
          words.push(cw);
        }
      }
    }
  }
  return words;
}

/**
 * Dual-Polarity SPARSE_TEXT offline Spanish OCR.
 * Detects BOTH dark-on-light headlines/text AND light-on-dark text on split/dark slides.
 * Defaults EVERY block to `'ignore'` ("Intacto") so nothing is ever erased or changed
 * unless the user explicitly edits or marks it.
 */
export async function detectSlideTextBlocks(
  stageACanvas: HTMLCanvasElement,
  onProgress?: (label: string, progress: number) => void
): Promise<DetectedOcrBlock[]> {
  onProgress?.('Inicializando motor OCR local (español)...', 0.08);
  const worker = await getOcrWorker((status, progress) => {
    const labelMap: Record<string, string> = {
      'loading tesseract core': 'Cargando núcleo de visión local...',
      'initializing tesseract': 'Preparando motor de lectura...',
      'loading language traineddata': 'Cargando diccionario español...',
      'initializing api': 'Listo para analizar la lámina...',
      'recognizing text': 'Analizando texto en la diapositiva...',
    };
    onProgress?.(labelMap[status] || status, progress);
  });

  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SPARSE_TEXT,
  });

  const origCtx = stageACanvas.getContext('2d', { willReadFrequently: true })!;

  // Pass 1: Normal image (dark-on-light typography & large serif display headlines)
  onProgress?.('Analizando texto oscuro sobre fondo claro...', 0.25);
  const pass1 = await worker.recognize(stageACanvas, {}, { text: true, blocks: true });
  const words1 = extractWordsFromResult(pass1.data, origCtx, 'dark-on-light');

  // Pass 2: Inverted image when slide has substantial dark regions (>= 22%)
  let words2: CleanWord[] = [];
  const darkFrac = computeDarkFraction(stageACanvas);
  if (darkFrac >= 0.22) {
    onProgress?.('Analizando texto claro sobre fondo oscuro...', 0.65);
    const inv = createInvertedCanvas(stageACanvas);
    const pass2 = await worker.recognize(inv, {}, { text: true, blocks: true });
    words2 = extractWordsFromResult(pass2.data, origCtx, 'light-on-dark');
  }

  const allWords = dedupeWords([...words1, ...words2]);

  // Group words into visual rows
  const sortedByY = [...allWords].sort((a, b) => a.cy - b.cy);
  const rows: CleanWord[][] = [];
  for (const wd of sortedByY) {
    let placed = false;
    for (const row of rows) {
      const rowCy = row.reduce((sum, r) => sum + r.cy, 0) / row.length;
      const rowH = median(row.map((r) => r.h));
      if (Math.abs(wd.cy - rowCy) <= Math.min(rowH, wd.h) * 0.55) {
        row.push(wd);
        placed = true;
        break;
      }
    }
    if (!placed) rows.push([wd]);
  }

  const allSegments: LineSegment[] = [];
  for (const row of rows) {
    allSegments.push(...splitRowIntoSegments(row));
  }

  allSegments.sort((a, b) => {
    const yDiff = a.y0 - b.y0;
    if (Math.abs(yDiff) > 12) return yDiff;
    return a.x0 - b.x0;
  });

  const clusters: LineSegment[][] = [];
  for (const seg of allSegments) {
    let merged = false;
    for (let i = clusters.length - 1; i >= 0; i--) {
      if (shouldMergeSegments(clusters[i], seg)) {
        clusters[i].push(seg);
        merged = true;
        break;
      }
    }
    if (!merged) clusters.push([seg]);
  }

  const detected: DetectedOcrBlock[] = [];
  for (const cluster of clusters) {
    cluster.sort((a, b) => a.y0 - b.y0);
    const text = cluster.map((s) => s.text).join('\n').trim();
    if (text.length < 2) continue;

    const lineBoxes = cluster.map((s) => {
      const px = clamp(Math.floor(s.x0 - 6), 0, CANVAS_WIDTH - 10);
      const py = clamp(Math.floor(s.y0 - 5), 0, CANVAS_HEIGHT - 10);
      const pw = clamp(Math.ceil(s.w + 12), 14, CANVAS_WIDTH - px);
      const ph = clamp(Math.ceil(s.h + 10), 12, CANVAS_HEIGHT - py);
      return { x: px, y: py, width: pw, height: ph };
    });

    const x = Math.min(...lineBoxes.map((b) => b.x));
    const y = Math.min(...lineBoxes.map((b) => b.y));
    const x1 = Math.max(...lineBoxes.map((b) => b.x + b.width));
    const y1 = Math.max(...lineBoxes.map((b) => b.y + b.height));

    const medLineH = median(cluster.map((s) => s.h));
    const estimatedFontSize = clamp(Math.round(medLineH * 0.86), 18, 115);
    const avgConf = Math.round(
      cluster.reduce((sum, s) => sum + s.avgConf, 0) / cluster.length
    );

    const first = cluster[0];
    const sampledColor = sampleTextColor(origCtx, first.x0, first.y0, first.w, first.h);

    // NON-DESTRUCTIVE DEFAULT: every block starts as 'ignore' ("Intacto")
    detected.push({
      id: createId('ocr'),
      text,
      originalText: text,
      confidence: avgConf,
      x,
      y,
      width: x1 - x,
      height: y1 - y,
      estimatedFontSize,
      sampledColor,
      action: 'ignore',
      lineBoxes,
    });
  }

  return detected;
}
