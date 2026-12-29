import { getColorFilterIndex, type FacecamConfig } from './cameraBeauty';

export interface NativeCameraEvent {
  active: boolean;
  error?: string;
}

export interface NativeCameraRect {
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
  visible: boolean;
  drawBorder: boolean;
}

export interface NativeCameraHardwareCapabilities {
  lens: 'front' | 'back';
  exposureSupported: boolean;
  exposureMinEv: number;
  exposureMaxEv: number;
  exposureStepEv: number;
  exposureEv: number;
  zoomSupported: boolean;
  zoomMin: number;
  zoomMax: number;
  zoomRatio: number;
  manualFocusSupported: boolean;
  focusMode: 'continuous' | 'manual';
  focusDistance01: number;
}

export interface WifiSignalingHostInfo {
  ok: boolean;
  ip: string;
  port: number;
  pin: string;
  error?: string;
}

export interface LuminaNativeBridgeApi {
  isAndroidApp(): boolean;
  isNativeCameraSupported(): boolean;
  getEngineInfo(): string;
  startNativeCamera(fluid: boolean): void;
  stopNativeCamera(): void;
  updateBeautyConfig(configJson: string): void;
  getNativeCameraCapabilities(): string;
  setNativeCameraExposure(ev: number): boolean;
  setNativeCameraFocus(manual: boolean, distance01: number): boolean;
  setNativeCameraZoom(ratio: number): boolean;
  switchNativeCameraLens(front: boolean): void;
  setCameraOverlayRect(
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    visible: boolean,
    drawBorder: boolean
  ): void;
  setKeepScreenOn(enabled: boolean): void;
  beginFileSave(fileName: string, mimeType: string): string;
  appendFileChunk(transferId: string, base64Chunk: string): boolean;
  finishFileSave(transferId: string, shareSheet: boolean): string;
  startWifiSignalingHost(): string;
  stopWifiSignalingHost(): void;
  setWifiSignalingOffer(sdp: string): void;
  pollWifiSignalingAnswer(): string;
  lanSignalRequestAsync(
    reqId: string,
    method: string,
    ip: string,
    port: number,
    path: string,
    body: string
  ): void;
  generateQrSvg(text: string): string;
  decodeQrFromJpegBase64(b64: string): string;
}

declare global {
  interface Window {
    LuminaNativeBridge?: LuminaNativeBridgeApi;
    __luminaNativeCameraEvent?: (ev: NativeCameraEvent) => void;
    __luminaLanHttpCallback?: (
      reqId: string,
      ok: boolean,
      status: number,
      body: string
    ) => void;
  }
}

function getBridge(): LuminaNativeBridgeApi | null {
  if (typeof window === 'undefined') return null;
  return window.LuminaNativeBridge ?? null;
}

export function isAndroidNativeApp(): boolean {
  try {
    return Boolean(getBridge()?.isAndroidApp());
  } catch {
    return false;
  }
}

export function isNativeCameraAvailable(): boolean {
  try {
    const bridge = getBridge();
    return Boolean(bridge?.isAndroidApp() && bridge?.isNativeCameraSupported());
  } catch {
    return false;
  }
}

export function getNativeEngineInfo(): string {
  try {
    return getBridge()?.getEngineInfo() || '';
  } catch {
    return '';
  }
}

export function startNativeCamera(fluid: boolean): Promise<{ ok: boolean; error?: string }> {
  const bridge = getBridge();
  if (!bridge || !isNativeCameraAvailable()) {
    return Promise.resolve({ ok: false, error: 'Cámara nativa no disponible en este entorno.' });
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: { ok: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (window.__luminaNativeCameraEvent === onEvent) {
        window.__luminaNativeCameraEvent = undefined;
      }
      resolve(result);
    };

    const onEvent = (ev: NativeCameraEvent) => {
      if (ev?.active) {
        finish({ ok: true });
      } else {
        finish({ ok: false, error: ev?.error || 'No se pudo iniciar CameraX GPU.' });
      }
    };

    const timer = window.setTimeout(() => {
      finish({ ok: false, error: 'Tiempo de espera agotado al iniciar CameraX.' });
    }, 12000);

    window.__luminaNativeCameraEvent = onEvent;
    try {
      bridge.startNativeCamera(Boolean(fluid));
    } catch {
      finish({ ok: false, error: 'Error al invocar CameraX en Android.' });
    }
  });
}

export function stopNativeCamera(): void {
  try {
    getBridge()?.stopNativeCamera();
  } catch {
    // ignore when running outside Android container
  }
}

export function syncNativeBeautyConfig(config: FacecamConfig, compareSplit: boolean): void {
  const bridge = getBridge();
  if (!bridge) return;
  const b = config.beauty;
  const payload = {
    smoothness: Math.max(0, Math.min(100, b.smoothness)),
    blemishReduce: Math.max(0, Math.min(100, b.blemishReduce)),
    underEyeLift: Math.max(0, Math.min(100, b.underEyeLift)),
    studioGlow: Math.max(0, Math.min(100, b.studioGlow)),
    matteControl: Math.max(0, Math.min(100, b.matteControl)),
    eyeBrighten: Math.max(0, Math.min(100, b.eyeBrighten)),
    skinTextureKeep: Math.max(0, Math.min(100, b.skinTextureKeep)),
    rosyBlush: Math.max(0, Math.min(100, b.rosyBlush)),
    lowLightDenoise: Math.max(0, Math.min(100, b.lowLightDenoise)),
    brightness: Math.max(-20, Math.min(30, b.brightness)),
    warmth: Math.max(-15, Math.min(25, b.warmth)),
    definition: Math.max(0, Math.min(100, b.definition)),
    colorFilterIndex: getColorFilterIndex(b.colorFilter),
    filterIntensity: Math.max(0, Math.min(100, b.filterIntensity)),
    mirror: Boolean(config.mirror),
    compareSplit: Boolean(compareSplit),
    fluidQuality: config.performanceMode === 'fluid',
  };
  try {
    bridge.updateBeautyConfig(JSON.stringify(payload));
  } catch {
    // ignore bridge serialization errors
  }
}

export function getNativeCameraCapabilities(): NativeCameraHardwareCapabilities | null {
  const bridge = getBridge();
  if (!bridge || typeof bridge.getNativeCameraCapabilities !== 'function') return null;
  try {
    const raw = bridge.getNativeCameraCapabilities();
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<NativeCameraHardwareCapabilities>;
    return {
      lens: p.lens === 'back' ? 'back' : 'front',
      exposureSupported: Boolean(p.exposureSupported),
      exposureMinEv: typeof p.exposureMinEv === 'number' ? p.exposureMinEv : -2,
      exposureMaxEv: typeof p.exposureMaxEv === 'number' ? p.exposureMaxEv : 2,
      exposureStepEv: typeof p.exposureStepEv === 'number' && p.exposureStepEv > 0 ? p.exposureStepEv : 0.25,
      exposureEv: typeof p.exposureEv === 'number' ? p.exposureEv : 0,
      zoomSupported: Boolean(p.zoomSupported),
      zoomMin: typeof p.zoomMin === 'number' ? p.zoomMin : 1,
      zoomMax: typeof p.zoomMax === 'number' ? p.zoomMax : 1,
      zoomRatio: typeof p.zoomRatio === 'number' ? p.zoomRatio : 1,
      manualFocusSupported: Boolean(p.manualFocusSupported),
      focusMode: p.focusMode === 'manual' ? 'manual' : 'continuous',
      focusDistance01: typeof p.focusDistance01 === 'number' ? p.focusDistance01 : 0.5,
    };
  } catch {
    return null;
  }
}

export function setNativeCameraExposure(ev: number): boolean {
  try {
    return Boolean(getBridge()?.setNativeCameraExposure?.(ev));
  } catch {
    return false;
  }
}

export function setNativeCameraFocus(manual: boolean, distance01: number): boolean {
  try {
    return Boolean(getBridge()?.setNativeCameraFocus?.(Boolean(manual), distance01));
  } catch {
    return false;
  }
}

export function setNativeCameraZoom(ratio: number): boolean {
  try {
    return Boolean(getBridge()?.setNativeCameraZoom?.(ratio));
  } catch {
    return false;
  }
}

export function switchNativeCameraLens(front: boolean): Promise<{ ok: boolean; error?: string }> {
  const bridge = getBridge();
  if (!bridge || typeof bridge.switchNativeCameraLens !== 'function') {
    return Promise.resolve({ ok: false, error: 'Cambio de lente nativo no disponible.' });
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: { ok: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (window.__luminaNativeCameraEvent === onEvent) {
        window.__luminaNativeCameraEvent = undefined;
      }
      resolve(result);
    };
    const onEvent = (ev: NativeCameraEvent) => {
      finish(ev?.active ? { ok: true } : { ok: false, error: ev?.error || 'Error al cambiar lente.' });
    };
    const timer = window.setTimeout(() => {
      finish({ ok: false, error: 'Tiempo de espera agotado al cambiar lente.' });
    }, 8000);
    window.__luminaNativeCameraEvent = onEvent;
    try {
      bridge.switchNativeCameraLens(Boolean(front));
    } catch {
      finish({ ok: false, error: 'Error al invocar cambio de lente en Android.' });
    }
  });
}

export function syncNativeCameraRect(rect: NativeCameraRect): void {
  const bridge = getBridge();
  if (!bridge) return;
  try {
    bridge.setCameraOverlayRect(
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      rect.radius,
      rect.visible,
      rect.drawBorder
    );
  } catch {
    // ignore
  }
}

export function hideNativeCameraRect(): void {
  const bridge = getBridge();
  if (!bridge) return;
  try {
    bridge.setCameraOverlayRect(0, 0, 0, 0, 0, false, false);
  } catch {
    // ignore
  }
}

export function setNativeKeepScreenOn(enabled: boolean): void {
  try {
    getBridge()?.setKeepScreenOn(Boolean(enabled));
  } catch {
    // ignore
  }
}

// ---------- Local Wi-Fi Signaling & Native ZXing QR Bridge ----------

export function startWifiSignalingHost(): WifiSignalingHostInfo | null {
  const bridge = getBridge();
  if (!bridge || typeof bridge.startWifiSignalingHost !== 'function') return null;
  try {
    const raw = bridge.startWifiSignalingHost();
    const parsed = JSON.parse(raw) as Partial<WifiSignalingHostInfo>;
    return {
      ok: Boolean(parsed.ok),
      ip: typeof parsed.ip === 'string' ? parsed.ip : '',
      port: typeof parsed.port === 'number' ? parsed.port : 18765,
      pin: typeof parsed.pin === 'string' ? parsed.pin : '',
      error: typeof parsed.error === 'string' ? parsed.error : undefined,
    };
  } catch {
    return null;
  }
}

export function stopWifiSignalingHost(): void {
  try {
    getBridge()?.stopWifiSignalingHost?.();
  } catch {
    // ignore
  }
}

export function setWifiSignalingOffer(sdp: string): void {
  try {
    getBridge()?.setWifiSignalingOffer?.(sdp);
  } catch {
    // ignore
  }
}

export function pollWifiSignalingAnswer(): string {
  try {
    return getBridge()?.pollWifiSignalingAnswer?.() || '';
  } catch {
    return '';
  }
}

const pendingLanRequests = new Map<
  string,
  (res: { ok: boolean; status: number; body: string }) => void
>();
let lanReqCounter = 0;

function ensureLanCallbackInstalled() {
  if (typeof window === 'undefined') return;
  if (!window.__luminaLanHttpCallback) {
    window.__luminaLanHttpCallback = (reqId, ok, status, body) => {
      const cb = pendingLanRequests.get(reqId);
      if (cb) {
        pendingLanRequests.delete(reqId);
        cb({ ok: Boolean(ok), status: Number(status) || 0, body: String(body || '') });
      }
    };
  }
}

export function lanSignalRequest(
  method: 'GET' | 'POST',
  ip: string,
  port: number,
  path: string,
  body = ''
): Promise<{ ok: boolean; status: number; body: string }> {
  const bridge = getBridge();
  if (bridge && typeof bridge.lanSignalRequestAsync === 'function') {
    ensureLanCallbackInstalled();
    return new Promise((resolve) => {
      const reqId = `lan_${Date.now()}_${++lanReqCounter}`;
      const timer = window.setTimeout(() => {
        if (pendingLanRequests.delete(reqId)) {
          resolve({ ok: false, status: 0, body: 'Tiempo de espera agotado en la red Wi-Fi.' });
        }
      }, 8000);
      pendingLanRequests.set(reqId, (res) => {
        window.clearTimeout(timer);
        resolve(res);
      });
      try {
        bridge.lanSignalRequestAsync(reqId, method, ip, port, path, body);
      } catch {
        window.clearTimeout(timer);
        pendingLanRequests.delete(reqId);
        resolve({ ok: false, status: 0, body: 'Error al invocar red local en Android.' });
      }
    });
  }

  // Fallback for standard browsers on same LAN when served locally
  return fetch(`http://${ip}:${port}${path}`, {
    method,
    headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
    body: method === 'POST' ? body : undefined,
  })
    .then(async (res) => ({
      ok: res.ok,
      status: res.status,
      body: await res.text(),
    }))
    .catch((err) => ({
      ok: false,
      status: 0,
      body: err instanceof Error ? err.message : 'No se pudo conectar por Wi-Fi.',
    }));
}

export function generateNativeQrSvg(text: string): string | null {
  try {
    const svg = getBridge()?.generateQrSvg?.(text);
    return svg && svg.startsWith('<svg') ? svg : null;
  } catch {
    return null;
  }
}

export function decodeNativeQrFromJpegBase64(b64: string): string {
  try {
    return getBridge()?.decodeQrFromJpegBase64?.(b64) || '';
  } catch {
    return '';
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  const sliceSize = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += sliceSize) {
    const end = Math.min(i + sliceSize, bytes.length);
    let chunk = '';
    for (let j = i; j < end; j++) {
      chunk += String.fromCharCode(bytes[j]);
    }
    binary += chunk;
  }
  return btoa(binary);
}

export async function saveBlobCrossPlatform(
  blob: Blob,
  filename: string,
  shareSheet = false
): Promise<void> {
  const bridge = getBridge();
  if (bridge && typeof bridge.beginFileSave === 'function') {
    const mimeType = blob.type || 'application/octet-stream';
    const transferId = bridge.beginFileSave(filename, mimeType);
    if (transferId) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const chunkSize = 384 * 1024;
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        const slice = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length));
        const ok = bridge.appendFileChunk(transferId, uint8ToBase64(slice));
        if (!ok) {
          throw new Error('Error al guardar fragmento de archivo en Android.');
        }
      }
      bridge.finishFileSave(transferId, shareSheet);
      return;
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
