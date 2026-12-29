import { del, get, set } from 'idb-keyval';
import type { Slide, SlideVoiceoverMeta } from '../types/studio';

const AUDIO_KEY_PREFIX = 'lumina-aud-';
const AUDIO_URI_SCHEME = 'idb-audio://';

const resolvedAudioUrls = new Map<string, string>();

export interface NarratedTimelineSegment {
  slideId: string;
  slideIndex: number;
  title: string;
  startSec: number;
  durationSec: number;
  hasVoiceover: boolean;
}

export interface NarratedTimeline {
  segments: NarratedTimelineSegment[];
  totalDurationSec: number;
  narratedCount: number;
  silentCount: number;
}

export function isAudioAssetKey(src: string): boolean {
  return typeof src === 'string' && src.startsWith(AUDIO_URI_SCHEME);
}

function assetKeyToStorageKey(assetKey: string): string {
  const id = assetKey.startsWith(AUDIO_URI_SCHEME)
    ? assetKey.slice(AUDIO_URI_SCHEME.length)
    : assetKey;
  return `${AUDIO_KEY_PREFIX}${id}`;
}

function generateAudioAssetId(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Computes sequential slide durations & start offsets for narrated video compilation.
 */
export function computeNarratedTimeline(
  slides: Slide[],
  silentSlideSec = 4,
  paddingSec = 0.35
): NarratedTimeline {
  const safeSilent = Math.max(1.5, Math.min(30, Number.isFinite(silentSlideSec) ? silentSlideSec : 4));
  const safePad = Math.max(0, Math.min(2, Number.isFinite(paddingSec) ? paddingSec : 0.35));

  const segments: NarratedTimelineSegment[] = [];
  let cursor = 0;
  let narratedCount = 0;
  let silentCount = 0;

  for (let i = 0; i < slides.length; i++) {
    const s = slides[i];
    const hasVo = Boolean(s.voiceover && isAudioAssetKey(s.voiceover.assetKey) && s.voiceover.durationSec > 0.2);
    const dur = hasVo
      ? Number((Math.max(0.8, s.voiceover!.durationSec) + safePad).toFixed(2))
      : Number(safeSilent.toFixed(2));
    if (hasVo) narratedCount++;
    else silentCount++;

    segments.push({
      slideId: s.id,
      slideIndex: i,
      title: s.title,
      startSec: Number(cursor.toFixed(2)),
      durationSec: dur,
      hasVoiceover: hasVo,
    });
    cursor += dur;
  }

  return {
    segments,
    totalDurationSec: Number(cursor.toFixed(2)),
    narratedCount,
    silentCount,
  };
}

export async function saveVoiceoverBlob(
  blob: Blob,
  durationSec: number
): Promise<SlideVoiceoverMeta> {
  const id = generateAudioAssetId();
  const assetKey = `${AUDIO_URI_SCHEME}${id}`;
  const storageKey = assetKeyToStorageKey(assetKey);
  await set(storageKey, blob);

  const objectUrl = URL.createObjectURL(blob);
  resolvedAudioUrls.set(assetKey, objectUrl);

  return {
    assetKey,
    durationSec: Number(Math.max(0.3, durationSec).toFixed(2)),
    recordedAt: Date.now(),
    mimeType: blob.type || 'audio/webm',
  };
}

export async function loadVoiceoverBlob(assetKey: string): Promise<Blob | null> {
  if (!isAudioAssetKey(assetKey)) return null;
  try {
    const blob = await get<Blob>(assetKeyToStorageKey(assetKey));
    return blob ?? null;
  } catch {
    return null;
  }
}

export async function resolveVoiceoverUrl(assetKey: string): Promise<string | null> {
  if (!assetKey) return null;
  if (!isAudioAssetKey(assetKey)) return assetKey;
  const cached = resolvedAudioUrls.get(assetKey);
  if (cached) return cached;

  const blob = await loadVoiceoverBlob(assetKey);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  resolvedAudioUrls.set(assetKey, url);
  return url;
}

export async function deleteVoiceoverAsset(assetKey: string): Promise<void> {
  if (!isAudioAssetKey(assetKey)) return;
  const cached = resolvedAudioUrls.get(assetKey);
  if (cached) {
    URL.revokeObjectURL(cached);
    resolvedAudioUrls.delete(assetKey);
  }
  try {
    await del(assetKeyToStorageKey(assetKey));
  } catch {
    // ignore
  }
}
