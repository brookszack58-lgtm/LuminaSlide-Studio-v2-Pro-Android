import { del, get, set } from 'idb-keyval';

const VIDEO_KEY_PREFIX = 'lumina-vid-';
const VIDEO_URI_SCHEME = 'idb-video://';

const resolvedObjectUrls = new Map<string, string>();

export interface SavedVideoAsset {
  assetKey: string;
  name: string;
  posterSrc: string;
  durationSec: number;
  width: number;
  height: number;
  mimeType: string;
  sizeBytes: number;
}

export function isVideoAssetKey(src: string): boolean {
  return typeof src === 'string' && src.startsWith(VIDEO_URI_SCHEME);
}

function assetKeyToStorageKey(assetKey: string): string {
  const id = assetKey.startsWith(VIDEO_URI_SCHEME)
    ? assetKey.slice(VIDEO_URI_SCHEME.length)
    : assetKey;
  return `${VIDEO_KEY_PREFIX}${id}`;
}

function generateVideoAssetId(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

async function extractVideoMetadataAndPoster(file: File): Promise<{
  posterSrc: string;
  durationSec: number;
  width: number;
  height: number;
}> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Tiempo de espera leyendo video.')), 10000);
      video.onloadeddata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('No se pudo decodificar este formato de video (usa MP4 H.264 o WebM).'));
      };
    });

    const width = Math.max(160, video.videoWidth || 1280);
    const height = Math.max(90, video.videoHeight || 720);
    const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;

    // Seek briefly forward for a non-black thumbnail frame
    const seekTarget = Math.min(0.4, durationSec > 0.6 ? 0.4 : durationSec * 0.25);
    if (seekTarget > 0.05) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 1200);
        const onSeek = () => {
          window.clearTimeout(timer);
          video.removeEventListener('seeked', onSeek);
          resolve();
        };
        video.addEventListener('seeked', onSeek);
        try {
          video.currentTime = seekTarget;
        } catch {
          window.clearTimeout(timer);
          video.removeEventListener('seeked', onSeek);
          resolve();
        }
      });
    }

    const posterW = 640;
    const posterH = Math.max(180, Math.round((posterW * height) / width));
    const canvas = document.createElement('canvas');
    canvas.width = posterW;
    canvas.height = posterH;
    const ctx = canvas.getContext('2d');
    let posterSrc = '';
    if (ctx) {
      ctx.fillStyle = '#0B0F17';
      ctx.fillRect(0, 0, posterW, posterH);
      ctx.drawImage(video, 0, 0, posterW, posterH);
      posterSrc = canvas.toDataURL('image/jpeg', 0.82);
    }

    return { posterSrc, durationSec, width, height };
  } finally {
    video.src = '';
    URL.revokeObjectURL(url);
  }
}

export async function saveVideoFileToStore(file: File): Promise<SavedVideoAsset> {
  const id = generateVideoAssetId();
  const assetKey = `${VIDEO_URI_SCHEME}${id}`;
  const storageKey = assetKeyToStorageKey(assetKey);

  const meta = await extractVideoMetadataAndPoster(file);
  await set(storageKey, file);

  const objectUrl = URL.createObjectURL(file);
  resolvedObjectUrls.set(assetKey, objectUrl);

  return {
    assetKey,
    name: file.name.replace(/\.[^.]+$/, '') || 'Clip B-roll',
    posterSrc: meta.posterSrc,
    durationSec: Number(meta.durationSec.toFixed(2)),
    width: meta.width,
    height: meta.height,
    mimeType: file.type || 'video/mp4',
    sizeBytes: file.size,
  };
}

export async function resolveVideoAssetUrl(assetKey: string): Promise<string | null> {
  if (!assetKey) return null;
  if (!isVideoAssetKey(assetKey)) return assetKey;

  const cached = resolvedObjectUrls.get(assetKey);
  if (cached) return cached;

  try {
    const blob = await get<Blob>(assetKeyToStorageKey(assetKey));
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    resolvedObjectUrls.set(assetKey, url);
    return url;
  } catch {
    return null;
  }
}

export async function deleteVideoAssetFromStore(assetKey: string): Promise<void> {
  if (!isVideoAssetKey(assetKey)) return;
  const cached = resolvedObjectUrls.get(assetKey);
  if (cached) {
    URL.revokeObjectURL(cached);
    resolvedObjectUrls.delete(assetKey);
  }
  try {
    await del(assetKeyToStorageKey(assetKey));
  } catch {
    // ignore
  }
}
