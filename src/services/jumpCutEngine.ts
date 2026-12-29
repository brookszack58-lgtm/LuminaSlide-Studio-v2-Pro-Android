export type JumpCutPresetId = 'dinamico' | 'natural' | 'pausas-largas';

export interface JumpCutConfig {
  presetId: JumpCutPresetId;
  thresholdDb: number;
  minSilenceSec: number;
  paddingSec: number;
}

export interface JumpCutSegment {
  id: string;
  startSec: number;
  endSec: number;
  kind: 'speech' | 'silence';
  /** When kind === 'silence', true keeps the pause (e.g., dramatic pause). */
  kept: boolean;
  peakDb: number;
}

export interface JumpCutAnalysis {
  durationSec: number;
  sampleRate: number;
  waveformPeaks: number[];
  segments: JumpCutSegment[];
  keepRanges: Array<{ startSec: number; endSec: number }>;
  totalCutSec: number;
  savedPct: number;
  cutCount: number;
  keptPauseCount: number;
  hasAudio: boolean;
  warning?: string;
}

export interface JumpCutPresetMeta {
  id: JumpCutPresetId;
  label: string;
  description: string;
  config: Omit<JumpCutConfig, 'presetId'>;
}

export const JUMP_CUT_PRESETS: Record<JumpCutPresetId, JumpCutPresetMeta> = {
  dinamico: {
    id: 'dinamico',
    label: 'Dinámico',
    description: 'Estilo Reels/TikTok: cortes ágiles y ritmo alto',
    config: { thresholdDb: -32, minSilenceSec: 0.35, paddingSec: 0.08 },
  },
  natural: {
    id: 'natural',
    label: 'Natural',
    description: 'Elimina pausas muertas manteniendo respiración',
    config: { thresholdDb: -36, minSilenceSec: 0.55, paddingSec: 0.14 },
  },
  'pausas-largas': {
    id: 'pausas-largas',
    label: 'Pausas largas',
    description: 'Solo recorta silencios largos de más de 0.9 s',
    config: { thresholdDb: -40, minSilenceSec: 0.9, paddingSec: 0.18 },
  },
};

export function createJumpCutConfig(presetId: JumpCutPresetId): JumpCutConfig {
  const meta = JUMP_CUT_PRESETS[presetId] ?? JUMP_CUT_PRESETS.natural;
  return { presetId: meta.id, ...meta.config };
}

export function dbToLinear(db: number): number {
  const safe = Number.isFinite(db) ? db : -36;
  return Math.pow(10, safe / 20);
}

export function linearToDb(amp: number): number {
  const clamped = Math.max(1e-6, Math.abs(amp));
  return 20 * Math.log10(clamped);
}

/**
 * Merges kept speech + user-retained pause segments into clean monotonic ranges.
 */
function buildKeepRanges(
  segments: JumpCutSegment[],
  durationSec: number
): Array<{ startSec: number; endSec: number }> {
  const active = segments
    .filter((seg) => seg.kind === 'speech' || seg.kept)
    .map((seg) => ({
      startSec: Math.max(0, Math.min(durationSec, seg.startSec)),
      endSec: Math.max(0, Math.min(durationSec, seg.endSec)),
    }))
    .filter((r) => r.endSec - r.startSec > 0.05)
    .sort((a, b) => a.startSec - b.startSec);

  const merged: Array<{ startSec: number; endSec: number }> = [];
  for (const r of active) {
    const prev = merged[merged.length - 1];
    if (prev && r.startSec <= prev.endSec + 0.04) {
      prev.endSec = Math.max(prev.endSec, r.endSec);
    } else {
      merged.push({ startSec: r.startSec, endSec: r.endSec });
    }
  }

  // Drop micro slivers (< 0.15s) unless it's the only segment
  const filtered =
    merged.length > 1 ? merged.filter((r) => r.endSec - r.startSec >= 0.15) : merged;

  return filtered.map((r) => ({
    startSec: Number(r.startSec.toFixed(3)),
    endSec: Number(r.endSec.toFixed(3)),
  }));
}

function summarizeSegments(
  segments: JumpCutSegment[],
  durationSec: number
): Pick<JumpCutAnalysis, 'keepRanges' | 'totalCutSec' | 'savedPct' | 'cutCount' | 'keptPauseCount'> {
  const keepRanges = buildKeepRanges(segments, durationSec);
  const keptTotal = keepRanges.reduce((acc, r) => acc + (r.endSec - r.startSec), 0);
  const totalCutSec = Math.max(0, Number((durationSec - keptTotal).toFixed(2)));
  const savedPct =
    durationSec > 0 ? Math.max(0, Math.min(99, Math.round((totalCutSec / durationSec) * 100))) : 0;
  let cutCount = 0;
  let keptPauseCount = 0;
  for (const seg of segments) {
    if (seg.kind === 'silence') {
      if (seg.kept) keptPauseCount++;
      else cutCount++;
    }
  }
  return { keepRanges, totalCutSec, savedPct, cutCount, keptPauseCount };
}

/**
 * Pure silence detector over mono float PCM samples.
 * Produces 120 normalized waveform peaks plus speech/silence segments respecting padding.
 */
export function analyzeSilenceSegments(
  samples: ArrayLike<number>,
  sampleRate: number,
  config: JumpCutConfig,
  overrideDurationSec?: number
): JumpCutAnalysis {
  const sr = Math.max(1000, Math.round(sampleRate || 44100));
  const length = samples?.length ?? 0;
  const durationSec =
    typeof overrideDurationSec === 'number' && Number.isFinite(overrideDurationSec) && overrideDurationSec > 0
      ? overrideDurationSec
      : length / sr;

  const peakCount = 120;
  if (length <= 0 || durationSec <= 0.1) {
    return {
      durationSec: Math.max(0, durationSec),
      sampleRate: sr,
      waveformPeaks: new Array(peakCount).fill(0),
      segments: [],
      keepRanges: durationSec > 0 ? [{ startSec: 0, endSec: Number(durationSec.toFixed(3)) }] : [],
      totalCutSec: 0,
      savedPct: 0,
      cutCount: 0,
      keptPauseCount: 0,
      hasAudio: false,
      warning: 'No se encontró pista de audio para analizar silencios.',
    };
  }

  // 1) Compute 120 normalized waveform peaks for the visual timeline bar
  const waveformPeaks: number[] = [];
  const stepPerPeak = Math.max(1, Math.floor(length / peakCount));
  let maxPeak = 0;
  for (let i = 0; i < peakCount; i++) {
    const start = Math.floor((i * length) / peakCount);
    const end = Math.min(length, Math.max(start + 1, start + stepPerPeak));
    let localPeak = 0;
    const stride = Math.max(1, Math.floor((end - start) / 256));
    for (let j = start; j < end; j += stride) {
      const a = Math.abs(samples[j] || 0);
      if (a > localPeak) localPeak = a;
    }
    waveformPeaks.push(localPeak);
    if (localPeak > maxPeak) maxPeak = localPeak;
  }
  const normBase = Math.max(0.05, maxPeak);
  for (let i = 0; i < waveformPeaks.length; i++) {
    waveformPeaks[i] = Number(Math.min(1, waveformPeaks[i] / normBase).toFixed(3));
  }

  // 2) Analyze energy in 20ms windows
  const windowSec = 0.02;
  const winSize = Math.max(64, Math.round(sr * windowSec));
  const winCount = Math.max(1, Math.ceil(length / winSize));
  const thresholdLin = dbToLinear(config.thresholdDb);
  const minSilenceSec = Math.max(0.2, config.minSilenceSec);
  const paddingSec = Math.max(0, Math.min(0.45, config.paddingSec));

  const isSilentWin = new Array<boolean>(winCount);
  const winPeakDb = new Array<number>(winCount);
  let anySpeech = false;

  for (let w = 0; w < winCount; w++) {
    const start = w * winSize;
    const end = Math.min(length, start + winSize);
    let sumSq = 0;
    let peak = 0;
    const n = Math.max(1, end - start);
    for (let i = start; i < end; i++) {
      const v = samples[i] || 0;
      sumSq += v * v;
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
    const rms = Math.sqrt(sumSq / n);
    const silent = rms < thresholdLin;
    isSilentWin[w] = silent;
    winPeakDb[w] = Number(linearToDb(peak).toFixed(1));
    if (!silent) anySpeech = true;
  }

  if (!anySpeech) {
    const seg: JumpCutSegment = {
      id: 'seg_0',
      startSec: 0,
      endSec: Number(durationSec.toFixed(3)),
      kind: 'speech',
      kept: true,
      peakDb: Number(linearToDb(maxPeak).toFixed(1)),
    };
    return {
      durationSec: Number(durationSec.toFixed(3)),
      sampleRate: sr,
      waveformPeaks,
      segments: [seg],
      keepRanges: [{ startSec: 0, endSec: Number(durationSec.toFixed(3)) }],
      totalCutSec: 0,
      savedPct: 0,
      cutCount: 0,
      keptPauseCount: 0,
      hasAudio: maxPeak > 1e-4,
      warning:
        maxPeak > 1e-4
          ? 'El volumen está por debajo del umbral. Sube la sensibilidad (más dB negativos).'
          : 'El video no contiene señal de audio detectable.',
    };
  }

  // 3) Collect raw silence runs that meet minSilenceSec, then shrink by paddingSec
  const silenceRanges: Array<{ startSec: number; endSec: number; peakDb: number }> = [];
  let runStart = -1;
  let runPeakDb = -100;

  for (let w = 0; w <= winCount; w++) {
    const silent = w < winCount ? isSilentWin[w] : false;
    if (silent) {
      if (runStart === -1) {
        runStart = w;
        runPeakDb = winPeakDb[w];
      } else if (winPeakDb[w] > runPeakDb) {
        runPeakDb = winPeakDb[w];
      }
    } else if (runStart !== -1) {
      const rawStart = (runStart * winSize) / sr;
      const rawEnd = Math.min(durationSec, (w * winSize) / sr);
      const rawLen = rawEnd - rawStart;
      if (rawLen >= minSilenceSec) {
        const padLeft = runStart === 0 ? Math.min(paddingSec * 0.5, rawLen * 0.25) : paddingSec;
        const padRight = w >= winCount ? Math.min(paddingSec * 0.5, rawLen * 0.25) : paddingSec;
        const cutStart = Math.max(0, rawStart + padLeft);
        const cutEnd = Math.min(durationSec, rawEnd - padRight);
        if (cutEnd - cutStart >= 0.16) {
          silenceRanges.push({
            startSec: Number(cutStart.toFixed(3)),
            endSec: Number(cutEnd.toFixed(3)),
            peakDb: Number(runPeakDb.toFixed(1)),
          });
        }
      }
      runStart = -1;
      runPeakDb = -100;
    }
  }

  // 4) Build contiguous alternating speech / silence segments
  const segments: JumpCutSegment[] = [];
  let cursor = 0;
  let segIdx = 0;

  for (const sil of silenceRanges) {
    if (sil.startSec > cursor + 0.02) {
      const sStart = cursor;
      const sEnd = sil.startSec;
      if (sEnd - sStart >= 0.15) {
        segments.push({
          id: `seg_${segIdx++}`,
          startSec: Number(sStart.toFixed(3)),
          endSec: Number(sEnd.toFixed(3)),
          kind: 'speech',
          kept: true,
          peakDb: -6,
        });
      }
    }
    segments.push({
      id: `sil_${segIdx++}`,
      startSec: sil.startSec,
      endSec: sil.endSec,
      kind: 'silence',
      kept: false,
      peakDb: sil.peakDb,
    });
    cursor = sil.endSec;
  }

  if (durationSec - cursor >= 0.15) {
    segments.push({
      id: `seg_${segIdx++}`,
      startSec: Number(cursor.toFixed(3)),
      endSec: Number(durationSec.toFixed(3)),
      kind: 'speech',
      kept: true,
      peakDb: -6,
    });
  }

  // Guard: never cut 100% of the video
  if (!segments.some((s) => s.kind === 'speech')) {
    const fallbackSeg: JumpCutSegment = {
      id: 'seg_0',
      startSec: 0,
      endSec: Number(durationSec.toFixed(3)),
      kind: 'speech',
      kept: true,
      peakDb: Number(linearToDb(maxPeak).toFixed(1)),
    };
    return {
      durationSec: Number(durationSec.toFixed(3)),
      sampleRate: sr,
      waveformPeaks,
      segments: [fallbackSeg],
      keepRanges: [{ startSec: 0, endSec: Number(durationSec.toFixed(3)) }],
      totalCutSec: 0,
      savedPct: 0,
      cutCount: 0,
      keptPauseCount: 0,
      hasAudio: true,
      warning: 'Ajusta el umbral para conservar al menos un tramo de voz.',
    };
  }

  const summary = summarizeSegments(segments, durationSec);
  return {
    durationSec: Number(durationSec.toFixed(3)),
    sampleRate: sr,
    waveformPeaks,
    segments,
    ...summary,
    hasAudio: true,
  };
}

/**
 * Recomputes keepRanges and time-saved stats after toggling one or more dramatic pauses.
 */
export function recomputeJumpCutAfterToggles(
  analysis: JumpCutAnalysis,
  toggledSegmentId?: string
): JumpCutAnalysis {
  const nextSegments = toggledSegmentId
    ? analysis.segments.map((seg) =>
        seg.id === toggledSegmentId && seg.kind === 'silence'
          ? { ...seg, kept: !seg.kept }
          : seg
      )
    : analysis.segments.slice();

  const summary = summarizeSegments(nextSegments, analysis.durationSec);
  return {
    ...analysis,
    segments: nextSegments,
    ...summary,
  };
}

/**
 * During live preview ("Probar sin silencios"), returns the next timestamp to jump to
 * if [currentTimeSec] falls inside a removed silence range, or null otherwise.
 */
export function findNextJumpCutSeekTime(
  currentTimeSec: number,
  keepRanges: Array<{ startSec: number; endSec: number }>
): number | null {
  if (!keepRanges.length) return null;
  for (const r of keepRanges) {
    if (currentTimeSec >= r.startSec - 0.02 && currentTimeSec < r.endSec) {
      return null;
    }
    if (r.startSec > currentTimeSec + 0.02) {
      return r.startSec;
    }
  }
  const last = keepRanges[keepRanges.length - 1];
  if (currentTimeSec >= last.endSec - 0.02) {
    return last.endSec;
  }
  return null;
}

export function buildJumpCutFileName(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot > 0) {
    return `${fileName.slice(0, dot)}_JumpCut${fileName.slice(dot)}`;
  }
  return `${fileName}_JumpCut`;
}

/**
 * Mixes decoded AudioBuffer channels into a single mono Float32Array (capped memory).
 */
function mixBufferToMono(audioBuffer: AudioBuffer): Float32Array {
  const chCount = audioBuffer.numberOfChannels;
  const len = audioBuffer.length;
  const mono = new Float32Array(len);
  for (let c = 0; c < chCount; c++) {
    const ch = audioBuffer.getChannelData(c);
    for (let i = 0; i < len; i++) {
      mono[i] += ch[i] / chCount;
    }
  }
  return mono;
}

/**
 * Decodes a recorded video Blob's audio track in the browser/WebView and analyzes silences.
 */
export async function analyzeVideoBlobForJumpCut(
  blob: Blob,
  config: JumpCutConfig,
  fallbackDurationSec?: number
): Promise<JumpCutAnalysis> {
  if (typeof AudioContext === 'undefined' && typeof (globalThis as { webkitAudioContext?: unknown }).webkitAudioContext === 'undefined') {
    return analyzeSilenceSegments([], 44100, config, fallbackDurationSec);
  }
  const Ctor = (typeof AudioContext !== 'undefined'
    ? AudioContext
    : (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as typeof AudioContext;

  const ctx = new Ctor();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const mono = mixBufferToMono(audioBuffer);
    return analyzeSilenceSegments(
      mono,
      audioBuffer.sampleRate,
      config,
      fallbackDurationSec && fallbackDurationSec > 0 ? Math.max(audioBuffer.duration, fallbackDurationSec) : audioBuffer.duration
    );
  } catch {
    return {
      durationSec: Math.max(0, fallbackDurationSec ?? 0),
      sampleRate: 44100,
      waveformPeaks: new Array(120).fill(0),
      segments: [],
      keepRanges:
        fallbackDurationSec && fallbackDurationSec > 0
          ? [{ startSec: 0, endSec: Number(fallbackDurationSec.toFixed(3)) }]
          : [],
      totalCutSec: 0,
      savedPct: 0,
      cutCount: 0,
      keptPauseCount: 0,
      hasAudio: false,
      warning: 'No se pudo decodificar la pista de audio de este archivo para detectar silencios.',
    };
  } finally {
    ctx.close().catch(() => {});
  }
}
