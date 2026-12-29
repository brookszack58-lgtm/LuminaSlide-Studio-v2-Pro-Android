export type RtmpPlatformId = 'youtube' | 'facebook' | 'twitch' | 'custom';
export type RtmpQualityPresetId = 'eco-1800' | 'hd-3500' | 'pro-5500';
export type RtmpAspectMode = '16:9' | '9:16';

export interface RtmpPlatformMeta {
  id: RtmpPlatformId;
  label: string;
  defaultUrl: string;
  secure: boolean;
  hint: string;
}

export const RTMP_PLATFORMS: Record<RtmpPlatformId, RtmpPlatformMeta> = {
  youtube: {
    id: 'youtube',
    label: 'YouTube Live',
    defaultUrl: 'rtmp://a.rtmp.youtube.com/live2',
    secure: false,
    hint: 'Copia la clave de transmisión desde YouTube Studio.',
  },
  facebook: {
    id: 'facebook',
    label: 'Facebook Live',
    defaultUrl: 'rtmps://live-api-s.facebook.com:443/rtmp/',
    secure: true,
    hint: 'Usa RTMPS cifrado desde Meta Live Producer.',
  },
  twitch: {
    id: 'twitch',
    label: 'Twitch',
    defaultUrl: 'rtmp://live.twitch.tv/app/',
    secure: false,
    hint: 'Usa tu Primary Stream Key del Panel del Creador.',
  },
  custom: {
    id: 'custom',
    label: 'Personalizado',
    defaultUrl: 'rtmp://',
    secure: false,
    hint: 'Compatible con cualquier servidor RTMP o RTMPS.',
  },
};

export const RTMP_QUALITY_PRESETS: Record<
  RtmpQualityPresetId,
  { id: RtmpQualityPresetId; label: string; bitrateKbps: number; fps: number }
> = {
  'eco-1800': { id: 'eco-1800', label: 'Ahorro 1.8 Mbps', bitrateKbps: 1800, fps: 24 },
  'hd-3500': { id: 'hd-3500', label: 'HD 3.5 Mbps', bitrateKbps: 3500, fps: 30 },
  'pro-5500': { id: 'pro-5500', label: 'Pro 5.5 Mbps', bitrateKbps: 5500, fps: 30 },
};

export interface RtmpStreamSettings {
  platformId: RtmpPlatformId;
  serverUrl: string;
  streamKey: string;
  rememberKey: boolean;
  qualityId: RtmpQualityPresetId;
  aspect: RtmpAspectMode;
  includeAudio: boolean;
}

export interface RtmpLiveStatus {
  status: 'idle' | 'connecting' | 'live' | 'error' | 'stopped';
  platform: string;
  width: number;
  height: number;
  targetFps: number;
  targetBitrateKbps: number;
  bitrateKbps: number;
  fps: number;
  droppedFrames: number;
  bytesSent: number;
  elapsedSec: number;
  error: string;
}

export const IDLE_RTMP_STATUS: RtmpLiveStatus = {
  status: 'idle',
  platform: '',
  width: 1280,
  height: 720,
  targetFps: 30,
  targetBitrateKbps: 3500,
  bitrateKbps: 0,
  fps: 0,
  droppedFrames: 0,
  bytesSent: 0,
  elapsedSec: 0,
  error: '',
};

const STORAGE_KEY = 'lumina-rtmp-settings-v1';

export function createDefaultRtmpSettings(): RtmpStreamSettings {
  return {
    platformId: 'youtube',
    serverUrl: RTMP_PLATFORMS.youtube.defaultUrl,
    streamKey: '',
    rememberKey: false,
    qualityId: 'hd-3500',
    aspect: '16:9',
    includeAudio: true,
  };
}

export function validateRtmpSettings(settings: RtmpStreamSettings): {
  ok: boolean;
  error?: string;
} {
  const url = (settings.serverUrl || '').trim();
  const key = (settings.streamKey || '').trim();
  if (!/^rtmps?:\/\/[^\s/]+/i.test(url)) {
    return { ok: false, error: 'La URL debe empezar con rtmp:// o rtmps:// seguido del servidor.' };
  }
  if (key.length < 4) {
    return { ok: false, error: 'Ingresa una clave de transmisión válida (Stream Key).' };
  }
  return { ok: true };
}

export function maskStreamKey(key: string): string {
  const clean = (key || '').trim();
  if (!clean) return 'Sin clave';
  if (clean.length <= 6) return '•'.repeat(clean.length);
  return `${'•'.repeat(Math.min(12, clean.length - 4))}${clean.slice(-4)}`;
}

export function resolveRtmpDimensions(aspect: RtmpAspectMode): { width: number; height: number } {
  return aspect === '9:16'
    ? { width: 720, height: 1280 }
    : { width: 1280, height: 720 };
}

/**
 * Converts mono Float32 PCM samples (-1..1) into little-endian Int16 Base64 for native AAC-LC encoding.
 */
export function float32ToInt16PcmBase64(samples: Float32Array): string {
  const len = samples.length;
  const bytes = new Uint8Array(len * 2);
  for (let i = 0; i < len; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] || 0));
    const v = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    bytes[i * 2] = v & 0xff;
    bytes[i * 2 + 1] = (v >> 8) & 0xff;
  }
  if (typeof btoa === 'function') {
    let binary = '';
    const slice = 4096;
    for (let i = 0; i < bytes.length; i += slice) {
      const end = Math.min(i + slice, bytes.length);
      let chunk = '';
      for (let j = i; j < end; j++) chunk += String.fromCharCode(bytes[j]);
      binary += chunk;
    }
    return btoa(binary);
  }
  // Node/Bun test fallback
  return Buffer.from(bytes).toString('base64');
}

export function loadRtmpSettings(): RtmpStreamSettings {
  const def = createDefaultRtmpSettings();
  if (typeof localStorage === 'undefined') return def;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return def;
    const p = JSON.parse(raw) as Partial<RtmpStreamSettings>;
    const platformId: RtmpPlatformId =
      p.platformId && p.platformId in RTMP_PLATFORMS ? p.platformId : 'youtube';
    const rememberKey = Boolean(p.rememberKey);
    return {
      platformId,
      serverUrl: typeof p.serverUrl === 'string' && p.serverUrl.trim() ? p.serverUrl : RTMP_PLATFORMS[platformId].defaultUrl,
      streamKey: rememberKey && typeof p.streamKey === 'string' ? p.streamKey : '',
      rememberKey,
      qualityId: p.qualityId && p.qualityId in RTMP_QUALITY_PRESETS ? p.qualityId : 'hd-3500',
      aspect: p.aspect === '9:16' ? '9:16' : '16:9',
      includeAudio: typeof p.includeAudio === 'boolean' ? p.includeAudio : true,
    };
  } catch {
    return def;
  }
}

export function saveRtmpSettings(settings: RtmpStreamSettings): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const toStore: RtmpStreamSettings = {
      ...settings,
      streamKey: settings.rememberKey ? settings.streamKey : '',
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toStore));
  } catch {
    // ignore storage quota errors
  }
}
