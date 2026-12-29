import type {
  AISettings,
  CloneStampOp,
  SmartPatchBrushOp,
  SmartPatchRectOp,
} from '../types/studio';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function deterministicNoise(x: number, y: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

function medianVal(arr: number[]): number {
  if (arr.length === 0) return 128;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/**
 * Shared border-filtered inpainting solver:
 * 1. Trimmed-median outlier filter strips neighboring dark ink or adjacent photo edges
 *    from boundary samples so they never smear inside the patch.
 * 2. Crisp fast path for clean solid/gradient slide backgrounds (zero blur/halos).
 * 3. Hard outer-edge clipping: never blends interior masked pixels back with old ink.
 */
function solveHarmonicInpaint(
  imgData: ImageData,
  mask: Uint8Array,
  _featherPx: number
): void {
  const { width, height, data } = imgData;
  const total = width * height;

  const rawBorder: Array<{ x: number; y: number; r: number; g: number; b: number }> = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (mask[idx] === 0) {
        const isAdjacent =
          (x > 0 && mask[idx - 1] === 1) ||
          (x < width - 1 && mask[idx + 1] === 1) ||
          (y > 0 && mask[idx - width] === 1) ||
          (y < height - 1 && mask[idx + width] === 1);
        if (isAdjacent) {
          const p = idx * 4;
          rawBorder.push({ x, y, r: data[p], g: data[p + 1], b: data[p + 2] });
        }
      }
    }
  }

  if (rawBorder.length === 0) return;

  // Outlier-trimmed median filter on boundary pixels
  const medR = medianVal(rawBorder.map((s) => s.r));
  const medG = medianVal(rawBorder.map((s) => s.g));
  const medB = medianVal(rawBorder.map((s) => s.b));
  const dists = rawBorder.map((s) => Math.hypot(s.r - medR, s.g - medG, s.b - medB));
  const mad = medianVal(dists);
  const maxAllowedDist = Math.max(38, 1.8 * mad);

  const filteredBorder = rawBorder.filter((_, i) => dists[i] <= maxAllowedDist);
  const borderSamples = filteredBorder.length >= Math.max(6, rawBorder.length * 0.25)
    ? filteredBorder
    : rawBorder;

  let borderSumLum = 0;
  let borderSumLum2 = 0;
  for (const s of borderSamples) {
    const lum = 0.299 * s.r + 0.587 * s.g + 0.114 * s.b;
    borderSumLum += lum;
    borderSumLum2 += lum * lum;
  }
  const meanLum = borderSumLum / borderSamples.length;
  const variance = Math.max(0, borderSumLum2 / borderSamples.length - meanLum * meanLum);
  const rawStdDev = Math.sqrt(variance);

  // Subsample clean border for fast IDW directional initialization
  const step = Math.max(1, Math.floor(borderSamples.length / 180));
  const subSamples: typeof borderSamples = [];
  for (let i = 0; i < borderSamples.length; i += step) {
    subSamples.push(borderSamples[i]);
  }

  const rBuf = new Float32Array(total);
  const gBuf = new Float32Array(total);
  const bBuf = new Float32Array(total);
  const maskedIndices: number[] = [];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const p = idx * 4;
      if (mask[idx] === 1) {
        maskedIndices.push(idx);
        // Fast crisp IDW from outlier-trimmed clean boundary samples
        let wSum = 0;
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        for (let i = 0; i < subSamples.length; i++) {
          const s = subSamples[i];
          const dx = x - s.x;
          const dy = y - s.y;
          const d2 = dx * dx + dy * dy + 1.0;
          const w = 1 / (d2 * d2);
          wSum += w;
          rSum += s.r * w;
          gSum += s.g * w;
          bSum += s.b * w;
        }
        rBuf[idx] = rSum / wSum;
        gBuf[idx] = gSum / wSum;
        bBuf[idx] = bSum / wSum;
      } else {
        // Keep unmasked outlier pixels snapped to median during harmonic diffusion so ink doesn't leak in
        const d = Math.hypot(data[p] - medR, data[p + 1] - medG, data[p + 2] - medB);
        if (d > maxAllowedDist && filteredBorder.length >= 6) {
          rBuf[idx] = medR;
          gBuf[idx] = medG;
          bBuf[idx] = medB;
        } else {
          rBuf[idx] = data[p];
          gBuf[idx] = data[p + 1];
          bBuf[idx] = data[p + 2];
        }
      }
    }
  }

  // Sharp Clean-Background Fast Path: uniform/gradient panels need minimal smoothing and zero noise blur
  const isCleanPanel = rawStdDev < 18;
  const iterations = isCleanPanel ? 8 : 22;
  const omega = isCleanPanel ? 1.0 : 1.2;

  for (let iter = 0; iter < iterations; iter++) {
    const reverse = iter % 2 === 1;
    const start = reverse ? maskedIndices.length - 1 : 0;
    const end = reverse ? -1 : maskedIndices.length;
    const inc = reverse ? -1 : 1;

    for (let i = start; i !== end; i += inc) {
      const idx = maskedIndices[i];
      const y = Math.floor(idx / width);
      const x = idx - y * width;

      let count = 0;
      let rs = 0;
      let gs = 0;
      let bs = 0;

      if (x > 0) {
        rs += rBuf[idx - 1];
        gs += gBuf[idx - 1];
        bs += bBuf[idx - 1];
        count++;
      }
      if (x < width - 1) {
        rs += rBuf[idx + 1];
        gs += gBuf[idx + 1];
        bs += bBuf[idx + 1];
        count++;
      }
      if (y > 0) {
        rs += rBuf[idx - width];
        gs += gBuf[idx - width];
        bs += bBuf[idx - width];
        count++;
      }
      if (y < height - 1) {
        rs += rBuf[idx + width];
        gs += gBuf[idx + width];
        bs += bBuf[idx + width];
        count++;
      }

      if (count > 0) {
        rBuf[idx] = rBuf[idx] + omega * (rs / count - rBuf[idx]);
        gBuf[idx] = gBuf[idx] + omega * (gs / count - gBuf[idx]);
        bBuf[idx] = bBuf[idx] + omega * (bs / count - bBuf[idx]);
      }
    }
  }

  const noiseAmp = isCleanPanel ? Math.min(1.5, rawStdDev * 0.12) : Math.min(5.0, rawStdDev * 0.22);

  // Write crisp filled pixels with zero interior ink bleed (only 1.5px transition on outermost edge)
  for (let i = 0; i < maskedIndices.length; i++) {
    const idx = maskedIndices[i];
    const y = Math.floor(idx / width);
    const x = idx - y * width;

    const touchesEdge =
      (x > 0 && mask[idx - 1] === 0) ||
      (x < width - 1 && mask[idx + 1] === 0) ||
      (y > 0 && mask[idx - width] === 0) ||
      (y < height - 1 && mask[idx + width] === 0);

    const alpha = touchesEdge ? 0.85 : 1.0;
    const noise = noiseAmp > 0.35 ? deterministicNoise(x, y) * noiseAmp : 0;

    const p = idx * 4;
    const targetR = clamp(rBuf[idx] + noise, 0, 255);
    const targetG = clamp(gBuf[idx] + noise, 0, 255);
    const targetB = clamp(bBuf[idx] + noise, 0, 255);

    data[p] = Math.round(data[p] * (1 - alpha) + targetR * alpha);
    data[p + 1] = Math.round(data[p + 1] * (1 - alpha) + targetG * alpha);
    data[p + 2] = Math.round(data[p + 2] * (1 - alpha) + targetB * alpha);
  }
}

/**
 * Masks and inpaints multiple tight line rectangles of a single text block SIMULTANEOUSLY
 * on a shared mask buffer so adjacent lines never bleed ink into each other.
 */
export function applyBatchLinePatch(
  ctx: CanvasRenderingContext2D,
  rects: Array<{ x: number; y: number; width: number; height: number }>
): void {
  if (!rects || rects.length === 0) return;
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const pad = 10;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const r of rects) {
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.width > maxX) maxX = r.x + r.width;
    if (r.y + r.height > maxY) maxY = r.y + r.height;
  }

  const bx = clamp(Math.floor(minX - pad), 0, cw - 1);
  const by = clamp(Math.floor(minY - pad), 0, ch - 1);
  const bw = clamp(Math.ceil(maxX + pad) - bx, 1, cw - bx);
  const bh = clamp(Math.ceil(maxY + pad) - by, 1, ch - by);

  if (bw < 3 || bh < 3) return;

  const imgData = ctx.getImageData(bx, by, bw, bh);
  const mask = new Uint8Array(bw * bh);

  for (const r of rects) {
    const lx0 = clamp(Math.floor(r.x - bx), 0, bw - 1);
    const ly0 = clamp(Math.floor(r.y - by), 0, bh - 1);
    const lx1 = clamp(Math.ceil(r.x + r.width - bx), lx0 + 1, bw);
    const ly1 = clamp(Math.ceil(r.y + r.height - by), ly0 + 1, bh);
    for (let y = ly0; y < ly1; y++) {
      for (let x = lx0; x < lx1; x++) {
        mask[y * bw + x] = 1;
      }
    }
  }

  // Solve crisp inpaint without Gaussian blur bleed outside mask
  if (bw * bh > 520000) {
    const scale = Math.sqrt(420000 / (bw * bh));
    const sw = Math.max(8, Math.round(bw * scale));
    const sh = Math.max(8, Math.round(bh * scale));

    const tmp = document.createElement('canvas');
    tmp.width = bw;
    tmp.height = bh;
    tmp.getContext('2d')!.putImageData(imgData, 0, 0);

    const small = document.createElement('canvas');
    small.width = sw;
    small.height = sh;
    const sctx = small.getContext('2d')!;
    sctx.drawImage(tmp, 0, 0, sw, sh);
    const sImg = sctx.getImageData(0, 0, sw, sh);
    const sMask = new Uint8Array(sw * sh);
    for (const r of rects) {
      const slx0 = clamp(Math.floor((r.x - bx) * scale), 0, sw - 1);
      const sly0 = clamp(Math.floor((r.y - by) * scale), 0, sh - 1);
      const slx1 = clamp(Math.ceil((r.x + r.width - bx) * scale), slx0 + 1, sw);
      const sly1 = clamp(Math.ceil((r.y + r.height - by) * scale), sly0 + 1, sh);
      for (let y = sly0; y < sly1; y++) {
        for (let x = slx0; x < slx1; x++) {
          sMask[y * sw + x] = 1;
        }
      }
    }
    solveHarmonicInpaint(sImg, sMask, 2);
    sctx.putImageData(sImg, 0, 0);

    // Strictly clip back ONLY inside the exact requested rectangles (zero outer blur/smear)
    for (const r of rects) {
      const rx = clamp(Math.floor(r.x), 0, cw - 1);
      const ry = clamp(Math.floor(r.y), 0, ch - 1);
      const rw = clamp(Math.ceil(r.width), 1, cw - rx);
      const rh = clamp(Math.ceil(r.height), 1, ch - ry);
      ctx.drawImage(
        small,
        (rx - bx) * scale,
        (ry - by) * scale,
        Math.max(1, rw * scale),
        Math.max(1, rh * scale),
        rx,
        ry,
        rw,
        rh
      );
    }
    return;
  }

  solveHarmonicInpaint(imgData, mask, 2);
  ctx.putImageData(imgData, bx, by);
}

export function applySmartPatchRect(
  ctx: CanvasRenderingContext2D,
  op: SmartPatchRectOp
): void {
  applyBatchLinePatch(ctx, [
    { x: op.x, y: op.y, width: op.width, height: op.height },
  ]);
}

export function applySmartPatchBrush(
  ctx: CanvasRenderingContext2D,
  op: SmartPatchBrushOp
): void {
  if (op.points.length < 2) return;
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const radius = Math.max(6, op.radius);
  const pad = Math.ceil(radius + 14);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < op.points.length; i += 2) {
    const px = op.points[i];
    const py = op.points[i + 1];
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }

  const bx = clamp(Math.floor(minX - pad), 0, cw - 1);
  const by = clamp(Math.floor(minY - pad), 0, ch - 1);
  const bw = clamp(Math.ceil(maxX + pad) - bx, 1, cw - bx);
  const bh = clamp(Math.ceil(maxY + pad) - by, 1, ch - by);

  if (bw < 4 || bh < 4) return;

  // Rasterize stroke mask
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = bw;
  maskCanvas.height = bh;
  const mctx = maskCanvas.getContext('2d')!;
  mctx.lineCap = 'round';
  mctx.lineJoin = 'round';
  mctx.strokeStyle = '#fff';
  mctx.fillStyle = '#fff';
  mctx.lineWidth = radius * 2;
  mctx.beginPath();
  mctx.moveTo(op.points[0] - bx, op.points[1] - by);
  if (op.points.length === 2) {
    mctx.arc(op.points[0] - bx, op.points[1] - by, radius, 0, Math.PI * 2);
    mctx.fill();
  } else {
    for (let i = 2; i < op.points.length; i += 2) {
      mctx.lineTo(op.points[i] - bx, op.points[i + 1] - by);
    }
    mctx.stroke();
  }

  const maskData = mctx.getImageData(0, 0, bw, bh).data;
  const imgData = ctx.getImageData(bx, by, bw, bh);

  if (bw * bh > 280000) {
    const scale = Math.sqrt(260000 / (bw * bh));
    const sw = Math.max(8, Math.round(bw * scale));
    const sh = Math.max(8, Math.round(bh * scale));

    const tmp = document.createElement('canvas');
    tmp.width = bw;
    tmp.height = bh;
    tmp.getContext('2d')!.putImageData(imgData, 0, 0);

    const small = document.createElement('canvas');
    small.width = sw;
    small.height = sh;
    const sctx = small.getContext('2d')!;
    sctx.drawImage(tmp, 0, 0, sw, sh);
    const sImg = sctx.getImageData(0, 0, sw, sh);

    const smallMask = document.createElement('canvas');
    smallMask.width = sw;
    smallMask.height = sh;
    const smctx = smallMask.getContext('2d')!;
    smctx.drawImage(maskCanvas, 0, 0, sw, sh);
    const smData = smctx.getImageData(0, 0, sw, sh).data;
    const sMask = new Uint8Array(sw * sh);
    for (let i = 0; i < sw * sh; i++) {
      sMask[i] = smData[i * 4 + 3] > 60 ? 1 : 0;
    }

    solveHarmonicInpaint(sImg, sMask, Math.max(2, radius * 0.35 * scale));
    sctx.putImageData(sImg, 0, 0);

    const composite = document.createElement('canvas');
    composite.width = bw;
    composite.height = bh;
    const cctx = composite.getContext('2d')!;
    cctx.filter = `blur(${Math.max(1.5, radius * 0.14)}px)`;
    cctx.drawImage(maskCanvas, 0, 0);
    cctx.filter = 'none';
    cctx.globalCompositeOperation = 'source-in';
    cctx.drawImage(small, 0, 0, bw, bh);
    ctx.drawImage(composite, bx, by);
    return;
  }

  const mask = new Uint8Array(bw * bh);
  for (let i = 0; i < bw * bh; i++) {
    mask[i] = maskData[i * 4 + 3] > 80 ? 1 : 0;
  }

  solveHarmonicInpaint(imgData, mask, Math.max(3, radius * 0.35));
  ctx.putImageData(imgData, bx, by);
}

/**
 * Photoshop-style Clone Stamp aligned offset cloning with radial feather & opacity.
 */
export function applyCloneStamp(
  ctx: CanvasRenderingContext2D,
  sourceSnapshot: HTMLCanvasElement,
  op: CloneStampOp
): void {
  if (op.points.length < 2) return;
  const radius = clamp(op.radius, 6, 220);
  const diameter = radius * 2;
  const hardness = clamp(op.hardness, 0, 100) / 100;
  const opacity = clamp(op.opacity, 5, 100) / 100;

  // Offset defined from first destination point to user's source crosshair
  const offsetX = op.sourceX - op.points[0];
  const offsetY = op.sourceY - op.points[1];

  const dab = document.createElement('canvas');
  dab.width = Math.ceil(diameter);
  dab.height = Math.ceil(diameter);
  const dctx = dab.getContext('2d')!;

  // Spacing proportional to brush radius for silky strokes
  const spacing = Math.max(2, radius * 0.22);

  const drawDabAt = (dx: number, dy: number) => {
    const sx = dx + offsetX - radius;
    const sy = dy + offsetY - radius;

    dctx.clearRect(0, 0, dab.width, dab.height);
    dctx.globalCompositeOperation = 'source-over';
    dctx.drawImage(
      sourceSnapshot,
      sx,
      sy,
      diameter,
      diameter,
      0,
      0,
      diameter,
      diameter
    );

    // Apply soft radial alpha mask
    dctx.globalCompositeOperation = 'destination-in';
    const grad = dctx.createRadialGradient(
      radius,
      radius,
      radius * hardness * 0.85,
      radius,
      radius,
      radius
    );
    grad.addColorStop(0, `rgba(255,255,255,${opacity})`);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    dctx.fillStyle = grad;
    dctx.fillRect(0, 0, dab.width, dab.height);

    ctx.drawImage(dab, dx - radius, dy - radius);
  };

  drawDabAt(op.points[0], op.points[1]);

  for (let i = 2; i < op.points.length; i += 2) {
    const x0 = op.points[i - 2];
    const y0 = op.points[i - 1];
    const x1 = op.points[i];
    const y1 = op.points[i + 1];
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.floor(dist / spacing));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      drawDabAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
    }
  }
}

/**
 * Optional AI Magic Erase slot using user-provided API key.
 * Falls back cleanly with descriptive Spanish errors if key is missing/invalid or CORS-blocked.
 */
export async function runOptionalAIInpaint(
  baseCanvas: HTMLCanvasElement,
  rect: { x: number; y: number; width: number; height: number },
  settings: AISettings,
  customPrompt?: string
): Promise<string> {
  if (!settings.apiKey.trim()) {
    throw new Error(
      'Configura tu API Key en el botón de Ajustes IA antes de usar el Borrado Mágico con IA.'
    );
  }

  const cw = baseCanvas.width;
  const ch = baseCanvas.height;
  const pad = 48;
  const bx = clamp(Math.floor(rect.x - pad), 0, cw - 1);
  const by = clamp(Math.floor(rect.y - pad), 0, ch - 1);
  const bw = clamp(Math.ceil(rect.width + pad * 2), 32, cw - bx);
  const bh = clamp(Math.ceil(rect.height + pad * 2), 32, ch - by);

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = bw;
  cropCanvas.height = bh;
  cropCanvas.getContext('2d')!.drawImage(baseCanvas, bx, by, bw, bh, 0, 0, bw, bh);

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = bw;
  maskCanvas.height = bh;
  const mctx = maskCanvas.getContext('2d')!;
  mctx.fillStyle = '#000000';
  mctx.fillRect(0, 0, bw, bh);
  mctx.fillStyle = '#FFFFFF';
  mctx.fillRect(rect.x - bx, rect.y - by, rect.width, rect.height);

  const prompt =
    customPrompt?.trim() ||
    settings.defaultPrompt.trim() ||
    'Remove all text inside the selected area and seamlessly reconstruct the clean background texture, colors, and lighting.';

  try {
    if (settings.provider === 'openai') {
      // OpenAI Images Edit requires transparent pixels inside masked region
      const editMask = document.createElement('canvas');
      editMask.width = bw;
      editMask.height = bh;
      const emctx = editMask.getContext('2d')!;
      emctx.fillStyle = 'rgba(0,0,0,1)';
      emctx.fillRect(0, 0, bw, bh);
      emctx.clearRect(rect.x - bx, rect.y - by, rect.width, rect.height);

      const imageBlob = await new Promise<Blob>((resolve) =>
        cropCanvas.toBlob((b) => resolve(b!), 'image/png')
      );
      const maskBlob = await new Promise<Blob>((resolve) =>
        editMask.toBlob((b) => resolve(b!), 'image/png')
      );

      const form = new FormData();
      form.append('image', imageBlob, 'slide.png');
      form.append('mask', maskBlob, 'mask.png');
      form.append('prompt', prompt);
      form.append('model', 'gpt-image-1');

      const res = await fetch('https://api.openai.com/v1/images/edits', {
        method: 'POST',
        headers: { Authorization: `Bearer ${settings.apiKey.trim()}` },
        body: form,
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`OpenAI respondió ${res.status}: ${errText.slice(0, 140)}`);
      }
      const json = await res.json();
      const b64 = json?.data?.[0]?.b64_json;
      if (!b64) throw new Error('OpenAI no devolvió imagen retocada.');
      return `data:image/png;base64,${b64}`;
    }

    if (settings.provider === 'stability') {
      const imageBlob = await new Promise<Blob>((resolve) =>
        cropCanvas.toBlob((b) => resolve(b!), 'image/png')
      );
      const maskBlob = await new Promise<Blob>((resolve) =>
        maskCanvas.toBlob((b) => resolve(b!), 'image/png')
      );

      const form = new FormData();
      form.append('image', imageBlob, 'slide.png');
      form.append('mask', maskBlob, 'mask.png');
      form.append('prompt', prompt);
      form.append('output_format', 'png');

      const res = await fetch('https://api.stability.ai/v2beta/stable-image/edit/inpaint', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${settings.apiKey.trim()}`,
          Accept: 'image/*',
        },
        body: form,
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Stability AI respondió ${res.status}: ${errText.slice(0, 140)}`);
      }
      const outBlob = await res.blob();
      return await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(outBlob);
      });
    }

    // Default: Google Gemini image edit REST API
    const base64Crop = cropCanvas.toDataURL('image/png').split(',')[1];
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-exp-image-generation:generateContent?key=${encodeURIComponent(
      settings.apiKey.trim()
    )}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: `${prompt} Keep everything outside the erased area identical.` },
              { inlineData: { mimeType: 'image/png', data: base64Crop } },
            ],
          },
        ],
        generationConfig: { responseModalities: ['IMAGE', 'TEXT'] },
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API respondió ${res.status}: ${errText.slice(0, 140)}`);
    }
    const json = await res.json();
    const parts = json?.candidates?.[0]?.content?.parts || [];
    const imgPart = parts.find((p: { inlineData?: { data?: string; mimeType?: string } }) => p.inlineData?.data);
    if (!imgPart) {
      throw new Error('La respuesta de Gemini no incluyó una imagen editada.');
    }
    return `data:${imgPart.inlineData.mimeType || 'image/png'};base64,${imgPart.inlineData.data}`;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error de conexión con el proveedor IA.';
    throw new Error(
      `${message} (Puedes seguir usando el Parche Inteligente Local o el Tampón Clonador sin conexión).`
    );
  }
}
