import { generateNativeQrSvg } from './nativeBridge';

export type RemotePairingTarget =
  | { kind: 'wifi-lan'; ip: string; port: number; pin: string }
  | { kind: 'web-room'; origin: string; room: string };

export function buildWifiPairingUri(ip: string, port: number, pin: string): string {
  return `lumina://cam?ip=${encodeURIComponent(ip)}&port=${encodeURIComponent(String(port))}&pin=${encodeURIComponent(pin)}`;
}

function isValidIpv4(ip: string): boolean {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    if (!/^\d{1,3}$/.test(p)) return false;
    const n = Number(p);
    return n >= 0 && n <= 255;
  });
}

export function parseRemoteCameraPairingPayload(raw: string): RemotePairingTarget | null {
  const text = (raw || '').trim();
  if (!text) return null;

  // 1) lumina://cam?ip=192.168.1.42&port=18765&pin=4829
  if (/^lumina:\/\/cam\b/i.test(text)) {
    try {
      const normalized = text.replace(/^lumina:\/\//i, 'http://');
      const u = new URL(normalized);
      const ip = (u.searchParams.get('ip') || '').trim();
      const port = Number(u.searchParams.get('port') || '18765');
      const pin = (u.searchParams.get('pin') || '').trim();
      if (isValidIpv4(ip) && port > 0 && port <= 65535 && /^\d{4,6}$/.test(pin)) {
        return { kind: 'wifi-lan', ip, port, pin };
      }
    } catch {
      return null;
    }
    return null;
  }

  // 2) https://host/path?remotecam=ABCDEF
  if (/^https?:\/\//i.test(text)) {
    try {
      const u = new URL(text);
      const room = (u.searchParams.get('remotecam') || '').trim().toUpperCase();
      if (/^[A-Z0-9]{4,12}$/.test(room)) {
        return { kind: 'web-room', origin: u.origin, room };
      }
    } catch {
      return null;
    }
    return null;
  }

  // 3) Shorthand: "192.168.1.42 4829", "192.168.1.42:18765 4829", "192.168.1.42:18765:4829"
  const mFull = text.match(/^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})[:\s]+(\d{4,6})$/);
  if (mFull) {
    const [, ip, portStr, pin] = mFull;
    const port = Number(portStr);
    if (isValidIpv4(ip) && port > 0 && port <= 65535) {
      return { kind: 'wifi-lan', ip, port, pin };
    }
    return null;
  }

  const mShort = text.match(/^(\d{1,3}(?:\.\d{1,3}){3})\s+(\d{4,6})$/);
  if (mShort) {
    const [, ip, pin] = mShort;
    if (isValidIpv4(ip)) {
      return { kind: 'wifi-lan', ip, port: 18765, pin };
    }
  }

  return null;
}

// ---------- Pure TypeScript ISO-18004 Byte-mode QR Code Generator (V1-V8, ECC-L) ----------

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data: Uint8Array, eccLen: number): Uint8Array {
  const gen = rsGeneratorPoly(eccLen);
  const res = new Uint8Array(eccLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[eccLen - 1] = 0;
    for (let j = 0; j < eccLen; j++) {
      res[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return res;
}

interface QrVersionSpec {
  version: number;
  dataCodewords: number;
  eccPerBlock: number;
  blocks: number[]; // data codewords per block
  align: number[];
}

// ISO-18004 ECC Level L specs (Versions 1..8)
const QR_SPECS_L: QrVersionSpec[] = [
  { version: 1, dataCodewords: 19, eccPerBlock: 7, blocks: [19], align: [] },
  { version: 2, dataCodewords: 34, eccPerBlock: 10, blocks: [34], align: [6, 18] },
  { version: 3, dataCodewords: 55, eccPerBlock: 15, blocks: [55], align: [6, 22] },
  { version: 4, dataCodewords: 80, eccPerBlock: 20, blocks: [80], align: [6, 26] },
  { version: 5, dataCodewords: 108, eccPerBlock: 26, blocks: [108], align: [6, 30] },
  { version: 6, dataCodewords: 136, eccPerBlock: 18, blocks: [68, 68], align: [6, 34] },
  { version: 7, dataCodewords: 156, eccPerBlock: 20, blocks: [78, 78], align: [6, 22, 38] },
  { version: 8, dataCodewords: 194, eccPerBlock: 24, blocks: [97, 97], align: [6, 24, 42] },
];

function selectVersion(byteLen: number): QrVersionSpec {
  for (const spec of QR_SPECS_L) {
    // 4-bit mode + 8-bit length (V1..V9) + data bytes + terminator
    const capacity = spec.dataCodewords - 2;
    if (byteLen <= capacity) return spec;
  }
  return QR_SPECS_L[QR_SPECS_L.length - 1];
}

function encodeDataCodewords(bytes: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };
  // Byte mode indicator (0100) + 8-bit byte count (all V1..V8 use 8-bit count)
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }
  const totalDataBits = spec.dataCodewords * 8;
  const term = Math.min(4, totalDataBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const out = new Uint8Array(spec.dataCodewords);
  const byteCount = bits.length / 8;
  for (let i = 0; i < byteCount; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
    out[i] = v;
  }
  let padToggle = true;
  for (let i = byteCount; i < spec.dataCodewords; i++) {
    out[i] = padToggle ? 0xec : 0x11;
    padToggle = !padToggle;
  }
  return out;
}

function interleaveWithEcc(data: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const eccBlocks: Uint8Array[] = [];
  let offset = 0;
  for (const len of spec.blocks) {
    const blk = data.subarray(offset, offset + len);
    dataBlocks.push(blk);
    eccBlocks.push(rsComputeEcc(blk, spec.eccPerBlock));
    offset += len;
  }
  const total = spec.dataCodewords + spec.blocks.length * spec.eccPerBlock;
  const out = new Uint8Array(total);
  let pos = 0;
  const maxData = Math.max(...spec.blocks);
  for (let i = 0; i < maxData; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) out[pos++] = blk[i];
    }
  }
  for (let i = 0; i < spec.eccPerBlock; i++) {
    for (const ecc of eccBlocks) {
      out[pos++] = ecc[i];
    }
  }
  return out;
}

function formatBitsBch(eccLevelBits: number, mask: number): number {
  const data = (eccLevelBits << 3) | mask;
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) {
      rem ^= poly << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function versionBitsBch(version: number): number {
  let rem = version << 12;
  const poly = 0b1111100100101;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) {
      rem ^= poly << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function buildQrMatrix(text: string): boolean[][] {
  const encoder = new TextEncoder();
  const rawBytes = encoder.encode(text);
  const spec = selectVersion(rawBytes.length);
  const maxBytes = spec.dataCodewords - 2;
  const payload = rawBytes.length > maxBytes ? rawBytes.subarray(0, maxBytes) : rawBytes;
  const codewords = interleaveWithEcc(encodeDataCodewords(payload, spec), spec);
  const size = 17 + spec.version * 4;

  const base: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const setFn = (x: number, y: number, dark: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    base[y][x] = dark;
    reserved[y][x] = true;
  };

  // Finder patterns + separators
  const drawFinder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        setFn(x, y, d !== 2 && d !== 4);
      }
    }
  };
  drawFinder(3, 3);
  drawFinder(size - 4, 3);
  drawFinder(3, size - 4);

  // Alignment patterns
  const align = spec.align;
  for (let i = 0; i < align.length; i++) {
    for (let j = 0; j < align.length; j++) {
      if (
        (i === 0 && j === 0) ||
        (i === 0 && j === align.length - 1) ||
        (i === align.length - 1 && j === 0)
      ) {
        continue;
      }
      const cx = align[i];
      const cy = align[j];
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const d = Math.max(Math.abs(dx), Math.abs(dy));
          setFn(cx + dx, cy + dy, d !== 1);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    if (!reserved[6][i]) setFn(i, 6, i % 2 === 0);
    if (!reserved[i][6]) setFn(6, i, i % 2 === 0);
  }

  // Dark module
  setFn(8, size - 8, true);

  // Reserve format info cells
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8][i] = true;
      reserved[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][size - 1 - i] = true;
    reserved[size - 1 - i][8] = true;
  }

  // Version info for V7+
  if (spec.version >= 7) {
    const vBits = versionBitsBch(spec.version);
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFn(a, b, bit);
      setFn(b, a, bit);
    }
  }

  // Place data bits in zig-zag columns
  const bitStream: boolean[] = [];
  for (let i = 0; i < codewords.length; i++) {
    for (let b = 7; b >= 0; b--) {
      bitStream.push(((codewords[i] >>> b) & 1) === 1);
    }
  }
  let bitIdx = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const y = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        if (!reserved[y][x]) {
          base[y][x] = bitIdx < bitStream.length ? bitStream[bitIdx++] : false;
        }
      }
    }
  }

  const writeFormat = (m: boolean[][], mask: number) => {
    const fmt = formatBitsBch(0b01, mask); // ECC-L = 01
    for (let i = 0; i <= 5; i++) m[8][i] = ((fmt >>> i) & 1) === 1;
    m[8][7] = ((fmt >>> 6) & 1) === 1;
    m[8][8] = ((fmt >>> 7) & 1) === 1;
    m[7][8] = ((fmt >>> 8) & 1) === 1;
    for (let i = 9; i < 15; i++) m[14 - i][8] = ((fmt >>> i) & 1) === 1;

    for (let i = 0; i < 8; i++) m[size - 1 - i][8] = ((fmt >>> i) & 1) === 1;
    for (let i = 8; i < 15; i++) m[8][size - 15 + i] = ((fmt >>> i) & 1) === 1;
    m[size - 8][8] = true;
  };

  const maskFn = (mask: number, x: number, y: number): boolean => {
    switch (mask) {
      case 0: return (x + y) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (x + y) % 3 === 0;
      case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
      case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
      case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
      default: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
    }
  };

  const scoreMatrix = (m: boolean[][]): number => {
    let score = 0;
    // Rule 1: horizontal & vertical runs
    for (let y = 0; y < size; y++) {
      let runColor = m[y][0];
      let runLen = 1;
      for (let x = 1; x < size; x++) {
        if (m[y][x] === runColor) {
          runLen++;
        } else {
          if (runLen >= 5) score += 3 + (runLen - 5);
          runColor = m[y][x];
          runLen = 1;
        }
      }
      if (runLen >= 5) score += 3 + (runLen - 5);
    }
    for (let x = 0; x < size; x++) {
      let runColor = m[0][x];
      let runLen = 1;
      for (let y = 1; y < size; y++) {
        if (m[y][x] === runColor) {
          runLen++;
        } else {
          if (runLen >= 5) score += 3 + (runLen - 5);
          runColor = m[y][x];
          runLen = 1;
        }
      }
      if (runLen >= 5) score += 3 + (runLen - 5);
    }
    // Rule 2: 2x2 blocks
    for (let y = 0; y < size - 1; y++) {
      for (let x = 0; x < size - 1; x++) {
        const c = m[y][x];
        if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) {
          score += 3;
        }
      }
    }
    // Rule 4: dark ratio balance
    let darkCount = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (m[y][x]) darkCount++;
      }
    }
    const pct = (darkCount * 100) / (size * size);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return score;
  };

  let bestMask = 0;
  let bestScore = Number.MAX_SAFE_INTEGER;
  let bestMatrix: boolean[][] = base;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = base.map((row, y) =>
      row.map((val, x) => (!reserved[y][x] && maskFn(mask, x, y) ? !val : val))
    );
    writeFormat(candidate, mask);
    const sc = scoreMatrix(candidate);
    if (sc < bestScore) {
      bestScore = sc;
      bestMask = mask;
      bestMatrix = candidate;
    }
  }
  void bestMask;
  return bestMatrix;
}

export function generateQrSvg(text: string): string {
  const clean = (text || '').trim();
  if (!clean) return '';

  const nativeSvg = generateNativeQrSvg(clean);
  if (nativeSvg && nativeSvg.startsWith('<svg')) {
    return nativeSvg;
  }

  const matrix = buildQrMatrix(clean);
  const quiet = 2;
  const total = matrix.length + quiet * 2;
  let path = '';
  for (let y = 0; y < matrix.length; y++) {
    for (let x = 0; x < matrix.length; x++) {
      if (matrix[y][x]) {
        path += `M${x + quiet},${y + quiet}h1v1h-1z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#FFFFFF"/><path fill="#090B0E" d="${path}"/></svg>`;
}
