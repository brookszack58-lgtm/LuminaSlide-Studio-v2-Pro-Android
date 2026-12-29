import { getColorFilterIndex, type FacecamConfig } from './cameraBeauty';
import type {
  AudienceHubConnectionInfo,
  AudienceHubSnapshot,
  AudiencePollState,
  ExternalDisplayStatus,
} from '../services/audienceHub';
import type { HandsFreeAction } from '../services/handsFreeControl';
import type { RtmpLiveStatus } from '../services/rtmpLiveService';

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
  token?: string;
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
  finishFileSaveWithMode?(transferId: string, destination: string, shareSheet: boolean): string;
  trimAndFinishTransferAsync?(
    reqId: string,
    transferId: string,
    startMs: number,
    endMs: number,
    destination: string,
    shareSheet: boolean
  ): void;
  jumpCutAndFinishTransferAsync?(
    reqId: string,
    transferId: string,
    segmentsJson: string,
    destination: string,
    shareSheet: boolean
  ): void;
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
  getExternalDisplayStatus?(): string;
  startExternalDisplay?(): string;
  stopExternalDisplay?(): void;
  startAudienceStageHub?(): string;
  stopAudienceStageHub?(): void;
  updateStageFrame?(
    base64Jpeg: string,
    blackout: boolean,
    slideTitle: string,
    slideNumber: number,
    totalSlides: number
  ): void;
  setAudienceHandoutHtml?(html: string): void;
  setAudiencePoll?(pollJson: string): void;
  getAudienceHubSnapshot?(): string;
  updateAudienceQuestion?(id: string, action: string): void;
  setHandsFreeKeysEnabled?(enabled: boolean): void;
  setBatterySaverMode?(enabled: boolean): void;
  startRtmpStream?(
    url: string,
    streamKey: string,
    width: number,
    height: number,
    fps: number,
    bitrateKbps: number,
    audioBitrateKbps: number,
    platform: string
  ): string;
  stopRtmpStream?(): void;
  pushRtmpVideoFrame?(base64Jpeg: string): void;
  pushRtmpAudioPcm?(base64Pcm16: string): void;
  getRtmpStreamStatus?(): string;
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
    __luminaTrimCallback?: (
      reqId: string,
      ok: boolean,
      message: string,
      bytes: number
    ) => void;
    __luminaRemoteKey?: (action: string) => void;
    __luminaRtmpEvent?: (status: RtmpLiveStatus) => void;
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

export type SaveDestination = 'gallery' | 'downloads' | 'share-only';

const pendingTrimRequests = new Map<
  string,
  (res: { ok: boolean; message: string; bytes: number }) => void
>();
let trimReqCounter = 0;

function ensureTrimCallbackInstalled() {
  if (typeof window === 'undefined') return;
  if (!window.__luminaTrimCallback) {
    window.__luminaTrimCallback = (reqId, ok, message, bytes) => {
      const cb = pendingTrimRequests.get(reqId);
      if (cb) {
        pendingTrimRequests.delete(reqId);
        cb({ ok: Boolean(ok), message: String(message || ''), bytes: Number(bytes) || 0 });
      }
    };
  }
}

async function uploadBlobToNativeTransfer(blob: Blob, filename: string): Promise<string | null> {
  const bridge = getBridge();
  if (!bridge || typeof bridge.beginFileSave !== 'function') return null;
  const mimeType = blob.type || 'application/octet-stream';
  const transferId = bridge.beginFileSave(filename, mimeType);
  if (!transferId) return null;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 384 * 1024;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length));
    const ok = bridge.appendFileChunk(transferId, uint8ToBase64(slice));
    if (!ok) {
      throw new Error('Error al guardar fragmento de archivo en Android.');
    }
  }
  return transferId;
}

function triggerWebDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function saveBlobCrossPlatform(
  blob: Blob,
  filename: string,
  shareSheet = false
): Promise<void> {
  const bridge = getBridge();
  const transferId = await uploadBlobToNativeTransfer(blob, filename);
  if (bridge && transferId) {
    bridge.finishFileSave(transferId, shareSheet);
    return;
  }
  triggerWebDownload(blob, filename);
}

export async function saveVideoToGalleryCrossPlatform(
  blob: Blob,
  filename: string
): Promise<void> {
  const bridge = getBridge();
  const transferId = await uploadBlobToNativeTransfer(blob, filename);
  if (bridge && transferId) {
    if (typeof bridge.finishFileSaveWithMode === 'function') {
      bridge.finishFileSaveWithMode(transferId, 'gallery', false);
    } else {
      bridge.finishFileSave(transferId, false);
    }
    return;
  }
  triggerWebDownload(blob, filename);
}

export async function shareVideoCrossPlatform(
  blob: Blob,
  filename: string
): Promise<void> {
  const bridge = getBridge();
  const transferId = await uploadBlobToNativeTransfer(blob, filename);
  if (bridge && transferId) {
    if (typeof bridge.finishFileSaveWithMode === 'function') {
      bridge.finishFileSaveWithMode(transferId, 'share-only', true);
    } else {
      bridge.finishFileSave(transferId, true);
    }
    return;
  }

  // Web Share API fallback (works on mobile browsers supporting file sharing)
  try {
    const cleanMime = (blob.type || 'video/mp4').split(';')[0].trim() || 'video/mp4';
    const file = new File([blob], filename, { type: cleanMime });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: filename });
      return;
    }
  } catch {
    // Fall back to direct download if user cancelled or API unsupported
  }
  triggerWebDownload(blob, filename);
}

export async function saveImageToGalleryCrossPlatform(
  blob: Blob,
  filename: string
): Promise<void> {
  const bridge = getBridge();
  const transferId = await uploadBlobToNativeTransfer(blob, filename);
  if (bridge && transferId) {
    if (typeof bridge.finishFileSaveWithMode === 'function') {
      bridge.finishFileSaveWithMode(transferId, 'gallery', false);
    } else {
      bridge.finishFileSave(transferId, false);
    }
    return;
  }
  triggerWebDownload(blob, filename);
}

export async function shareFileCrossPlatform(
  blob: Blob,
  filename: string
): Promise<void> {
  const bridge = getBridge();
  const transferId = await uploadBlobToNativeTransfer(blob, filename);
  if (bridge && transferId) {
    if (typeof bridge.finishFileSaveWithMode === 'function') {
      bridge.finishFileSaveWithMode(transferId, 'share-only', true);
    } else {
      bridge.finishFileSave(transferId, true);
    }
    return;
  }
  try {
    const cleanMime = (blob.type || 'image/png').split(';')[0].trim() || 'image/png';
    const file = new File([blob], filename, { type: cleanMime });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: filename });
      return;
    }
  } catch {
    // fallback to download
  }
  triggerWebDownload(blob, filename);
}

export async function trimAndExportVideoNative(
  blob: Blob,
  filename: string,
  startMs: number,
  endMs: number,
  destination: SaveDestination,
  shareSheet: boolean
): Promise<{ ok: boolean; message: string; bytes: number } | null> {
  const bridge = getBridge();
  if (!bridge || typeof bridge.trimAndFinishTransferAsync !== 'function') return null;
  const transferId = await uploadBlobToNativeTransfer(blob, filename);
  if (!transferId) return null;

  ensureTrimCallbackInstalled();
  return new Promise((resolve) => {
    const reqId = `trim_${Date.now()}_${++trimReqCounter}`;
    const timer = window.setTimeout(() => {
      if (pendingTrimRequests.delete(reqId)) {
        resolve({ ok: false, message: 'Tiempo de espera agotado al recortar el video.', bytes: 0 });
      }
    }, 60000);
    pendingTrimRequests.set(reqId, (res) => {
      window.clearTimeout(timer);
      resolve(res);
    });
    try {
      bridge.trimAndFinishTransferAsync!(
        reqId,
        transferId,
        Math.max(0, Math.round(startMs)),
        Math.max(500, Math.round(endMs)),
        destination,
        shareSheet
      );
    } catch {
      window.clearTimeout(timer);
      pendingTrimRequests.delete(reqId);
      resolve({ ok: false, message: 'Error al invocar el recortador nativo en Android.', bytes: 0 });
    }
  });
}

export async function jumpCutAndExportVideoNative(
  blob: Blob,
  filename: string,
  segments: Array<{ startSec: number; endSec: number }>,
  destination: SaveDestination,
  shareSheet: boolean
): Promise<{ ok: boolean; message: string; bytes: number } | null> {
  const bridge = getBridge();
  if (!bridge || typeof bridge.jumpCutAndFinishTransferAsync !== 'function') return null;
  const transferId = await uploadBlobToNativeTransfer(blob, filename);
  if (!transferId) return null;

  const payload = JSON.stringify(
    segments.map((s) => ({
      startMs: Math.max(0, Math.round(s.startSec * 1000)),
      endMs: Math.max(200, Math.round(s.endSec * 1000)),
    }))
  );

  ensureTrimCallbackInstalled();
  return new Promise((resolve) => {
    const reqId = `jc_${Date.now()}_${++trimReqCounter}`;
    const timer = window.setTimeout(() => {
      if (pendingTrimRequests.delete(reqId)) {
        resolve({ ok: false, message: 'Tiempo de espera agotado al aplicar Jump-Cut.', bytes: 0 });
      }
    }, 90000);
    pendingTrimRequests.set(reqId, (res) => {
      window.clearTimeout(timer);
      resolve(res);
    });
    try {
      bridge.jumpCutAndFinishTransferAsync!(
        reqId,
        transferId,
        payload,
        destination,
        shareSheet
      );
    } catch {
      window.clearTimeout(timer);
      pendingTrimRequests.delete(reqId);
      resolve({ ok: false, message: 'Error al invocar Jump-Cut nativo en Android.', bytes: 0 });
    }
  });
}

// ---------- External HDMI Stage, Audience QR Hub, Hands-Free & Battery Saver ----------

export function getExternalDisplayStatus(): ExternalDisplayStatus {
  const fallback: ExternalDisplayStatus = {
    available: false,
    active: false,
    displayCount: 0,
    displayName: '',
  };
  try {
    const raw = getBridge()?.getExternalDisplayStatus?.();
    if (!raw) return fallback;
    const p = JSON.parse(raw) as Partial<ExternalDisplayStatus>;
    return {
      available: Boolean(p.available),
      active: Boolean(p.active),
      displayCount: Number(p.displayCount) || 0,
      displayName: typeof p.displayName === 'string' ? p.displayName : '',
    };
  } catch {
    return fallback;
  }
}

export function startExternalDisplay(): { ok: boolean; displayName?: string; error?: string } {
  const bridge = getBridge();
  if (!bridge || typeof bridge.startExternalDisplay !== 'function') {
    return { ok: false, error: 'Salida HDMI nativa disponible en la app Android. Usa Ventana Público o Proyector Wi-Fi.' };
  }
  try {
    const raw = bridge.startExternalDisplay();
    return JSON.parse(raw) as { ok: boolean; displayName?: string; error?: string };
  } catch {
    return { ok: false, error: 'No se pudo iniciar la salida externa.' };
  }
}

export function stopExternalDisplay(): void {
  try {
    getBridge()?.stopExternalDisplay?.();
  } catch {
    // ignore
  }
}

export function startAudienceStageHub(): AudienceHubConnectionInfo | null {
  const bridge = getBridge();
  if (!bridge || typeof bridge.startAudienceStageHub !== 'function') return null;
  try {
    const raw = bridge.startAudienceStageHub();
    const parsed = JSON.parse(raw) as Partial<AudienceHubConnectionInfo>;
    return {
      ok: Boolean(parsed.ok),
      ip: typeof parsed.ip === 'string' ? parsed.ip : '',
      port: typeof parsed.port === 'number' ? parsed.port : 18765,
      token: typeof parsed.token === 'string' ? parsed.token : '',
      pin: typeof parsed.pin === 'string' ? parsed.pin : '',
      error: typeof parsed.error === 'string' ? parsed.error : undefined,
    };
  } catch {
    return null;
  }
}

export function stopAudienceStageHub(): void {
  try {
    getBridge()?.stopAudienceStageHub?.();
  } catch {
    // ignore
  }
}

export function pushNativeStageFrame(
  base64Jpeg: string,
  blackout: boolean,
  slideTitle: string,
  slideNumber: number,
  totalSlides: number
): void {
  try {
    getBridge()?.updateStageFrame?.(
      base64Jpeg,
      Boolean(blackout),
      slideTitle,
      slideNumber,
      totalSlides
    );
  } catch {
    // ignore
  }
}

export function setNativeAudienceHandoutHtml(html: string): void {
  try {
    getBridge()?.setAudienceHandoutHtml?.(html);
  } catch {
    // ignore
  }
}

export function setNativeAudiencePoll(poll: AudiencePollState | null): void {
  try {
    getBridge()?.setAudiencePoll?.(poll ? JSON.stringify(poll) : '');
  } catch {
    // ignore
  }
}

export function getNativeAudienceHubSnapshot(): AudienceHubSnapshot | null {
  const bridge = getBridge();
  if (!bridge || typeof bridge.getAudienceHubSnapshot !== 'function') return null;
  try {
    const raw = bridge.getAudienceHubSnapshot();
    if (!raw) return null;
    return JSON.parse(raw) as AudienceHubSnapshot;
  } catch {
    return null;
  }
}

export function updateNativeAudienceQuestion(
  id: string,
  action: 'pin' | 'unpin' | 'answered' | 'delete' | 'clear'
): void {
  try {
    getBridge()?.updateAudienceQuestion?.(id, action);
  } catch {
    // ignore
  }
}

export function setNativeHandsFreeKeysEnabled(enabled: boolean): void {
  try {
    getBridge()?.setHandsFreeKeysEnabled?.(Boolean(enabled));
  } catch {
    // ignore
  }
}

export function setNativeBatterySaverMode(enabled: boolean): void {
  try {
    getBridge()?.setBatterySaverMode?.(Boolean(enabled));
  } catch {
    // ignore
  }
}

export function subscribeNativeRemoteKey(cb: (action: HandsFreeAction) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (raw: string) => {
    if (raw === 'next' || raw === 'prev' || raw === 'toggle-pause') {
      cb(raw);
    }
  };
  window.__luminaRemoteKey = handler;
  return () => {
    if (window.__luminaRemoteKey === handler) {
      window.__luminaRemoteKey = undefined;
    }
  };
}

// ---------- Direct RTMP / RTMPS Live Streaming ----------

export function startNativeRtmpStream(params: {
  url: string;
  streamKey: string;
  width: number;
  height: number;
  fps: number;
  bitrateKbps: number;
  audioBitrateKbps?: number;
  platform: string;
}): RtmpLiveStatus | null {
  const bridge = getBridge();
  if (!bridge || typeof bridge.startRtmpStream !== 'function') return null;
  try {
    const raw = bridge.startRtmpStream(
      params.url,
      params.streamKey,
      params.width,
      params.height,
      params.fps,
      params.bitrateKbps,
      params.audioBitrateKbps ?? 128,
      params.platform
    );
    return JSON.parse(raw) as RtmpLiveStatus;
  } catch {
    return null;
  }
}

export function stopNativeRtmpStream(): void {
  try {
    getBridge()?.stopRtmpStream?.();
  } catch {
    // ignore
  }
}

export function pushNativeRtmpVideoFrame(base64Jpeg: string): void {
  try {
    getBridge()?.pushRtmpVideoFrame?.(base64Jpeg);
  } catch {
    // ignore
  }
}

export function pushNativeRtmpAudioPcm(base64Pcm16: string): void {
  try {
    getBridge()?.pushRtmpAudioPcm?.(base64Pcm16);
  } catch {
    // ignore
  }
}

export function getNativeRtmpStreamStatus(): RtmpLiveStatus | null {
  const bridge = getBridge();
  if (!bridge || typeof bridge.getRtmpStreamStatus !== 'function') return null;
  try {
    const raw = bridge.getRtmpStreamStatus();
    if (!raw) return null;
    return JSON.parse(raw) as RtmpLiveStatus;
  } catch {
    return null;
  }
}

export function subscribeNativeRtmpEvent(cb: (status: RtmpLiveStatus) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (ev: RtmpLiveStatus) => {
    if (ev && typeof ev === 'object') cb(ev);
  };
  window.__luminaRtmpEvent = handler;
  return () => {
    if (window.__luminaRtmpEvent === handler) {
      window.__luminaRtmpEvent = undefined;
    }
  };
}


