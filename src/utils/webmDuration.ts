/**
 * Patches EBML WebM `Segment -> Info -> Duration` metadata on MediaRecorder blobs.
 * Chromium's MediaRecorder frequently emits WebM files without a Duration header,
 * causing players to display 0:00 or break scrubbing. This utility safely injects
 * or updates the exact Float64 Duration element in-place (or updates parent Info/Segment
 * sizes) and falls back cleanly to the original bytes if the stream isn't standard EBML.
 */

const ID_SEGMENT = 0x18538067;
const ID_INFO = 0x1549a966;
const ID_TIMECODE_SCALE = 0x2ad7b1;
const ID_DURATION = 0x4489;

interface VintResult {
  value: number;
  length: number;
  isUnknown: boolean;
}

function readElementId(data: Uint8Array, offset: number): { id: number; length: number } | null {
  if (offset >= data.length) return null;
  const first = data[offset];
  if (first === 0) return null;
  let mask = 0x80;
  let length = 1;
  while (length <= 4 && (first & mask) === 0) {
    mask >>= 1;
    length++;
  }
  if (length > 4 || offset + length > data.length) return null;
  let id = 0;
  for (let i = 0; i < length; i++) {
    id = (id << 8) | data[offset + i];
  }
  return { id, length };
}

function readVintSize(data: Uint8Array, offset: number): VintResult | null {
  if (offset >= data.length) return null;
  const first = data[offset];
  if (first === 0) return null;
  let mask = 0x80;
  let length = 1;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length++;
  }
  if (length > 8 || offset + length > data.length) return null;

  const firstVal = first & (mask - 1);
  let value = firstVal;
  let allOnes = firstVal === mask - 1;
  for (let i = 1; i < length; i++) {
    const b = data[offset + i];
    if (b !== 0xff) allOnes = false;
    value = value * 256 + b;
  }
  return { value, length, isUnknown: allOnes };
}

function encodeVintSize(value: number, length: number): Uint8Array | null {
  const maxVal = Math.pow(2, 7 * length) - 2;
  if (value < 0 || value > maxVal) return null;
  const out = new Uint8Array(length);
  let rem = value;
  for (let i = length - 1; i >= 0; i--) {
    out[i] = rem & 0xff;
    rem = Math.floor(rem / 256);
  }
  out[0] |= 1 << (8 - length);
  return out;
}

function readUintBigEndian(data: Uint8Array, offset: number, length: number): number {
  let val = 0;
  for (let i = 0; i < length; i++) {
    val = val * 256 + data[offset + i];
  }
  return val;
}

function buildDurationElement(durationTicks: number): Uint8Array {
  // Element ID 0x4489 (2 bytes) + VINT size 0x88 (8 bytes, 1 byte) + Float64 BE (8 bytes) = 11 bytes
  const out = new Uint8Array(11);
  out[0] = 0x44;
  out[1] = 0x89;
  out[2] = 0x88;
  const view = new DataView(out.buffer);
  view.setFloat64(3, durationTicks, false);
  return out;
}

export function patchWebmBufferDuration(data: Uint8Array, durationMs: number): Uint8Array {
  if (!data || data.length < 24 || !Number.isFinite(durationMs) || durationMs <= 0) {
    return data;
  }

  // Scan top-level elements to locate Segment (0x18538067)
  let pos = 0;
  let segSizeOffset = -1;
  let segSizeInfo: VintResult | null = null;
  let segDataStart = -1;
  let segDataEnd = data.length;

  while (pos < data.length) {
    const idInfo = readElementId(data, pos);
    if (!idInfo) break;
    const sizeInfo = readVintSize(data, pos + idInfo.length);
    if (!sizeInfo) break;
    const contentStart = pos + idInfo.length + sizeInfo.length;

    if (idInfo.id === ID_SEGMENT) {
      segSizeOffset = pos + idInfo.length;
      segSizeInfo = sizeInfo;
      segDataStart = contentStart;
      segDataEnd = sizeInfo.isUnknown
        ? data.length
        : Math.min(data.length, contentStart + sizeInfo.value);
      break;
    }

    if (sizeInfo.isUnknown) break;
    pos = contentStart + sizeInfo.value;
  }

  if (segDataStart < 0 || !segSizeInfo) return data;

  // Scan inside Segment to locate Info (0x1549A966)
  let infoSizeOffset = -1;
  let infoSizeInfo: VintResult | null = null;
  let infoDataStart = -1;
  let infoDataEnd = -1;

  pos = segDataStart;
  const scanLimit = Math.min(segDataEnd, segDataStart + 65536);
  while (pos < scanLimit) {
    const idInfo = readElementId(data, pos);
    if (!idInfo) break;
    const sizeInfo = readVintSize(data, pos + idInfo.length);
    if (!sizeInfo) break;
    const contentStart = pos + idInfo.length + sizeInfo.length;

    if (idInfo.id === ID_INFO) {
      infoSizeOffset = pos + idInfo.length;
      infoSizeInfo = sizeInfo;
      infoDataStart = contentStart;
      infoDataEnd = sizeInfo.isUnknown
        ? segDataEnd
        : Math.min(segDataEnd, contentStart + sizeInfo.value);
      break;
    }

    if (sizeInfo.isUnknown) break;
    pos = contentStart + sizeInfo.value;
  }

  if (infoDataStart < 0 || !infoSizeInfo || infoSizeInfo.isUnknown) {
    return data;
  }

  // Parse Info children for TimecodeScale & existing Duration
  let timecodeScale = 1_000_000; // WebM default: 1ms per tick
  let existingDurationOffset = -1;
  let existingDurationSize = 0;

  pos = infoDataStart;
  while (pos < infoDataEnd) {
    const idInfo = readElementId(data, pos);
    if (!idInfo) break;
    const sizeInfo = readVintSize(data, pos + idInfo.length);
    if (!sizeInfo || sizeInfo.isUnknown) break;
    const contentStart = pos + idInfo.length + sizeInfo.length;
    if (contentStart + sizeInfo.value > infoDataEnd) break;

    if (idInfo.id === ID_TIMECODE_SCALE && sizeInfo.value <= 8) {
      const ts = readUintBigEndian(data, contentStart, sizeInfo.value);
      if (ts > 0) timecodeScale = ts;
    } else if (idInfo.id === ID_DURATION) {
      existingDurationOffset = contentStart;
      existingDurationSize = sizeInfo.value;
    }

    pos = contentStart + sizeInfo.value;
  }

  // Duration in ticks = durationMs * 1_000_000 / timecodeScale
  const durationTicks = (durationMs * 1_000_000) / timecodeScale;

  // Case A: Duration already exists -> overwrite in place (4-byte float32 or 8-byte float64)
  if (existingDurationOffset >= 0 && (existingDurationSize === 4 || existingDurationSize === 8)) {
    const copy = new Uint8Array(data);
    const view = new DataView(copy.buffer);
    if (existingDurationSize === 8) {
      view.setFloat64(existingDurationOffset, durationTicks, false);
    } else {
      view.setFloat32(existingDurationOffset, durationTicks, false);
    }
    return copy;
  }

  // Case B: Inject 11-byte Duration element at the end of Info and bump Info (+ Segment if known) size
  const durationEl = buildDurationElement(durationTicks);
  const newInfoValue = infoSizeInfo.value + durationEl.length;
  let newInfoSizeBytes = encodeVintSize(newInfoValue, infoSizeInfo.length);
  let infoSizeLenDelta = 0;

  if (!newInfoSizeBytes) {
    // Need a wider VINT for Info size
    for (let len = infoSizeInfo.length + 1; len <= 8; len++) {
      const candidate = encodeVintSize(newInfoValue, len);
      if (candidate) {
        newInfoSizeBytes = candidate;
        infoSizeLenDelta = len - infoSizeInfo.length;
        break;
      }
    }
  }
  if (!newInfoSizeBytes) return data;

  const totalDelta = durationEl.length + infoSizeLenDelta;
  let newSegSizeBytes: Uint8Array | null = null;
  if (!segSizeInfo.isUnknown) {
    newSegSizeBytes = encodeVintSize(segSizeInfo.value + totalDelta, segSizeInfo.length);
    if (!newSegSizeBytes) return data;
  }

  const out = new Uint8Array(data.length + totalDelta);
  // 1) Prefix up to Info size field
  out.set(data.subarray(0, infoSizeOffset), 0);
  if (newSegSizeBytes && segSizeOffset >= 0) {
    out.set(newSegSizeBytes, segSizeOffset);
  }
  // 2) Updated Info size field
  out.set(newInfoSizeBytes, infoSizeOffset);
  // 3) Existing Info children
  const afterInfoSize = infoSizeOffset + newInfoSizeBytes.length;
  out.set(data.subarray(infoDataStart, infoDataEnd), afterInfoSize);
  // 4) Injected Duration element
  const durInsertPos = afterInfoSize + (infoDataEnd - infoDataStart);
  out.set(durationEl, durInsertPos);
  // 5) Remaining Segment payload (Tracks, Clusters, etc.)
  out.set(data.subarray(infoDataEnd), durInsertPos + durationEl.length);

  return out;
}

export async function injectWebmDuration(blob: Blob, durationMs: number): Promise<Blob> {
  if (!blob.type.toLowerCase().includes('webm') || durationMs <= 0) {
    return blob;
  }
  try {
    const raw = new Uint8Array(await blob.arrayBuffer());
    const patched = patchWebmBufferDuration(raw, durationMs);
    if (patched === raw) return blob;
    const copy = new Uint8Array(patched.byteLength);
    copy.set(patched);
    return new Blob([copy.buffer], { type: blob.type });
  } catch {
    return blob;
  }
}
