import type { FacecamConfig } from './cameraBeauty';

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

export interface LuminaNativeBridgeApi {
  isAndroidApp(): boolean;
  isNativeCameraSupported(): boolean;
  getEngineInfo(): string;
  startNativeCamera(fluid: boolean): void;
  stopNativeCamera(): void;
  updateBeautyConfig(configJson: string): void;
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
}

declare global {
  interface Window {
    LuminaNativeBridge?: LuminaNativeBridgeApi;
    __luminaNativeCameraEvent?: (ev: NativeCameraEvent) => void;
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
    brightness: Math.max(-20, Math.min(30, b.brightness)),
    warmth: Math.max(-15, Math.min(25, b.warmth)),
    definition: Math.max(0, Math.min(100, b.definition)),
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
