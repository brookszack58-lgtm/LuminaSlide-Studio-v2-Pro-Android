import {
  CANVAS_WIDTH,
  type ProjectData,
  type TransitionType,
} from '../types/studio';
import { renderFullSlideToCanvas } from './exporters';
import {
  DEFAULT_RECORDING_RESOLUTION,
  createSafeMediaRecorder,
  drawTransitionFrame,
  pickSupportedMime,
  resolveRecordingBitrate,
  resolveRecordingDimensions,
  resolveRecordingResolutionSpec,
  type RecordingAspect,
  type RecordingResolution,
} from './videoRecorder';
import {
  computeNarratedTimeline,
  loadVoiceoverBlob,
} from './voiceoverStore';
import { injectWebmDuration } from '../utils/webmDuration';
import { saveVideoToGalleryCrossPlatform } from '../utils/nativeBridge';

function sanitizeBase(name: string): string {
  return (
    (name || 'LuminaSlide')
      .trim()
      .replace(/[^\p{L}\p{N}\-_\s]/gu, '')
      .replace(/\s+/g, '_')
      .slice(0, 64) || 'LuminaSlide'
  );
}

export interface ExportNarratedVideoOptions {
  aspect?: RecordingAspect;
  resolution?: RecordingResolution;
  silentSlideSec?: number;
  paddingSec?: number;
  onProgress?: (label: string, pct: number) => void;
}

/**
 * Compiles the entire deck into a single narrated video (480p up to 4K, MP4 H.264/AAC preferred,
 * WebM fallback) synchronized automatically to each slide's recorded voiceover duration.
 */
export async function exportNarratedPresentationVideo(
  project: ProjectData,
  options: ExportNarratedVideoOptions = {}
): Promise<string> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Tu navegador no admite grabación de video (MediaRecorder).');
  }
  if (!project.slides.length) {
    throw new Error('Agrega al menos una lámina antes de generar el video narrado.');
  }

  const aspect: RecordingAspect = options.aspect ?? '16:9';
  const resolution: RecordingResolution = options.resolution ?? DEFAULT_RECORDING_RESOLUTION;
  const spec = resolveRecordingResolutionSpec(resolution);
  const { width, height } = resolveRecordingDimensions(aspect, resolution);
  const renderScale = Math.min(2, Math.max(1, Math.max(width, height) / CANVAS_WIDTH));
  const timeline = computeNarratedTimeline(
    project.slides,
    options.silentSlideSec ?? 4,
    options.paddingSec ?? 0.35
  );
  const onProgress = options.onProgress;

  // 1) Pre-render slide canvases
  onProgress?.(`Renderizando láminas en ${spec.label}...`, 6);
  const renderedSlides: HTMLCanvasElement[] = [];
  for (let i = 0; i < project.slides.length; i++) {
    const c = await renderFullSlideToCanvas(project.slides[i], undefined, renderScale);
    renderedSlides.push(c);
    onProgress?.(
      `Preparando lámina ${i + 1} de ${project.slides.length}...`,
      Math.round(8 + ((i + 1) / project.slides.length) * 24)
    );
  }

  // 2) Decode recorded voiceover blobs into AudioBuffers
  const hasAnyVoiceover = timeline.narratedCount > 0;
  let audioCtx: AudioContext | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  const decodedBuffers: Array<AudioBuffer | null> = new Array(project.slides.length).fill(null);

  if (hasAnyVoiceover && typeof AudioContext !== 'undefined') {
    onProgress?.('Decodificando audios de voz en off...', 36);
    const Ctor =
      AudioContext ||
      (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctor) {
      audioCtx = new Ctor();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
      audioDest = audioCtx.createMediaStreamDestination();

      for (let i = 0; i < project.slides.length; i++) {
        const vo = project.slides[i].voiceover;
        if (!vo?.assetKey) continue;
        try {
          const blob = await loadVoiceoverBlob(vo.assetKey);
          if (!blob) continue;
          const arr = await blob.arrayBuffer();
          const buf = await audioCtx.decodeAudioData(arr.slice(0));
          decodedBuffers[i] = buf;
          // Refine timeline segment duration with actual decoded duration if larger
          const realDur = Number((buf.duration + (options.paddingSec ?? 0.35)).toFixed(2));
          if (realDur > timeline.segments[i].durationSec) {
            timeline.segments[i].durationSec = realDur;
          }
        } catch {
          decodedBuffers[i] = null;
        }
      }
    }
  }

  // Recompute exact segment start times
  let totalSec = 0;
  for (const seg of timeline.segments) {
    seg.startSec = Number(totalSec.toFixed(3));
    totalSec += seg.durationSec;
  }
  const totalMs = Math.max(1000, Math.round(totalSec * 1000));

  // 3) Set up output canvas and combined media stream
  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;
  const ctx = outCanvas.getContext('2d', { alpha: false });
  if (!ctx) {
    audioCtx?.close().catch(() => {});
    throw new Error('No se pudo inicializar el lienzo de video narrado.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const drawSlideLetterboxed = (
    target: HTMLCanvasElement,
    slideCanvas: HTMLCanvasElement
  ) => {
    const tctx = target.getContext('2d');
    if (!tctx) return;
    tctx.imageSmoothingEnabled = true;
    tctx.imageSmoothingQuality = 'high';
    tctx.fillStyle = '#07090D';
    tctx.fillRect(0, 0, target.width, target.height);
    const scale = Math.min(target.width / slideCanvas.width, target.height / slideCanvas.height);
    const dw = slideCanvas.width * scale;
    const dh = slideCanvas.height * scale;
    tctx.drawImage(
      slideCanvas,
      (target.width - dw) / 2,
      (target.height - dh) / 2,
      dw,
      dh
    );
  };

  // Pre-fit slides into output dimensions for smooth 30fps transitions
  const fittedSlides: HTMLCanvasElement[] = renderedSlides.map((src) => {
    const f = document.createElement('canvas');
    f.width = width;
    f.height = height;
    drawSlideLetterboxed(f, src);
    return f;
  });

  if (fittedSlides[0]) {
    ctx.drawImage(fittedSlides[0], 0, 0, width, height);
  }

  const stream = outCanvas.captureStream(30);
  if (audioDest && audioDest.stream.getAudioTracks().length > 0) {
    audioDest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
  }

  const hasAudioTrack = stream.getAudioTracks().length > 0;
  const preferredMime = pickSupportedMime(hasAudioTrack, true);
  const recorder = createSafeMediaRecorder(
    stream,
    preferredMime,
    resolveRecordingBitrate(resolution),
    hasAudioTrack
  );

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopPromise = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      const finalMime = recorder.mimeType || preferredMime || 'video/webm';
      resolve(new Blob(chunks, { type: finalMime }));
    };
  });

  // 4) Start compressor + schedule all voiceover buffers sequentially
  const startedAtMs = performance.now();
  recorder.start(250);

  if (audioCtx && audioDest) {
    const comp = audioCtx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.ratio.value = 3.5;
    comp.attack.value = 0.005;
    comp.release.value = 0.16;
    comp.connect(audioDest);

    const audioBaseTime = audioCtx.currentTime + 0.05;
    for (let i = 0; i < timeline.segments.length; i++) {
      const buf = decodedBuffers[i];
      if (!buf) continue;
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(comp);
      src.start(audioBaseTime + timeline.segments[i].startSec);
    }
  }

  // 5) Drive real-time compositor loop synchronized to wall-clock elapsed
  const transitionMs = 550;
  await new Promise<void>((resolve) => {
    const timer = window.setInterval(() => {
      const elapsedMs = performance.now() - startedAtMs;
      if (elapsedMs >= totalMs) {
        window.clearInterval(timer);
        resolve();
        return;
      }

      const elapsedSec = elapsedMs / 1000;
      let segIdx = 0;
      for (let i = 0; i < timeline.segments.length; i++) {
        if (elapsedSec >= timeline.segments[i].startSec) segIdx = i;
      }
      const seg = timeline.segments[segIdx];
      const localMs = Math.max(0, (elapsedSec - seg.startSec) * 1000);
      const curr = fittedSlides[segIdx];
      const prev = segIdx > 0 ? fittedSlides[segIdx - 1] : null;
      const tr: TransitionType =
        project.slides[segIdx]?.transitionOverride ||
        project.defaultTransition ||
        'crossfade';

      ctx.fillStyle = '#07090D';
      ctx.fillRect(0, 0, width, height);
      if (prev && tr !== 'cut' && localMs < transitionMs) {
        drawTransitionFrame(ctx, prev, curr, width, height, tr, localMs / transitionMs, 'forward');
      } else if (curr) {
        ctx.drawImage(curr, 0, 0, width, height);
      }

      const pct = Math.min(96, Math.round(40 + (elapsedMs / totalMs) * 56));
      onProgress?.(
        `Grabando narración · Lámina ${segIdx + 1}/${project.slides.length}...`,
        pct
      );
    }, 33);
  });

  if (recorder.state !== 'inactive') {
    recorder.stop();
  }
  const rawBlob = await stopPromise;
  stream.getTracks().forEach((t) => t.stop());
  if (audioCtx && audioCtx.state !== 'closed') {
    await audioCtx.close().catch(() => {});
  }

  const finalMime = rawBlob.type || preferredMime || 'video/webm';
  const isMp4 = finalMime.toLowerCase().includes('mp4');
  const finalBlob = isMp4 ? rawBlob : await injectWebmDuration(rawBlob, totalMs);
  const ext = isMp4 ? 'mp4' : 'webm';
  const aspectTag = aspect === '9:16' ? '_Vertical9x16' : '';
  const fileName = `${sanitizeBase(project.name)}_Narrado${aspectTag}_${spec.shortLabel}.${ext}`;

  await saveVideoToGalleryCrossPlatform(finalBlob, fileName);
  onProgress?.(`Video narrado ${spec.shortLabel} guardado en Galería`, 100);
  return fileName;
}
