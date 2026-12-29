import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ADJUSTMENTS,
  DEFAULT_SCRIM,
  type ShapeLayer,
  type Slide,
} from '../types/studio';
import { createDefaultTextLayer } from '../data/demoProject';
import { computeNarratedTimeline, isAudioAssetKey } from '../services/voiceoverStore';
import {
  BROADCAST_THEMES,
  computeLowerThirdSlideProgress,
  computeTickerOffsetPx,
  createDefaultBroadcastState,
  formatCountdownClock,
} from '../services/broadcastOverlay';
import {
  THUMBNAIL_PRESETS,
  getThumbnailSafeZoneRects,
  resolveThumbnailDimensions,
} from '../services/thumbnailStudio';
import {
  EXTENDED_FILLER_WORDS,
  analyzeOratoryTranscript,
  computeSlideOratoryScorecard,
  computeVocalDynamics,
  evaluateEyeContactFromLandmarks,
} from '../services/oratoryCoach';
import {
  buildStylePatchForLayer,
  computeMultiAlignPatches,
  computeMultiNudgePatches,
  extractLayerStyle,
} from './editorProUtils';

function makeSlide(id: string, title: string, voSec?: number): Slide {
  return {
    id,
    title,
    backgroundColor: '#090B0E',
    baseImageSrc: null,
    naturalWidth: 1920,
    naturalHeight: 1080,
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    scrim: { ...DEFAULT_SCRIM },
    retouchOps: [],
    layers: [],
    script: [],
    voiceover:
      voSec !== undefined
        ? {
            assetKey: `idb-audio://${id}_vo`,
            durationSec: voSec,
            recordedAt: Date.now(),
            mimeType: 'audio/webm',
          }
        : undefined,
  };
}

// --- Option 2: Slide Voiceover & Narrated Timeline ---
test('voiceoverStore: isAudioAssetKey and computeNarratedTimeline handle voiced + silent slides', () => {
  assert.equal(isAudioAssetKey('idb-audio://abc123'), true);
  assert.equal(isAudioAssetKey('https://example.com/a.mp3'), false);
  assert.equal(isAudioAssetKey(''), false);

  const slides = [makeSlide('s1', 'Intro', 5.2), makeSlide('s2', 'Silenciosa'), makeSlide('s3', 'Cierre', 3.0)];
  const tl = computeNarratedTimeline(slides, 4, 0.5);

  assert.equal(tl.narratedCount, 2);
  assert.equal(tl.silentCount, 1);
  assert.equal(tl.segments.length, 3);
  assert.equal(tl.segments[0].startSec, 0);
  assert.equal(tl.segments[0].durationSec, 5.7);
  assert.equal(tl.segments[0].hasVoiceover, true);
  assert.equal(tl.segments[1].startSec, 5.7);
  assert.equal(tl.segments[1].durationSec, 4);
  assert.equal(tl.segments[1].hasVoiceover, false);
  assert.equal(tl.segments[2].startSec, 9.7);
  assert.equal(tl.segments[2].durationSec, 3.5);
  assert.equal(tl.totalDurationSec, 13.2);

  const clamped = computeNarratedTimeline([makeSlide('s1', 'Short')], 0.2, 5);
  assert.equal(clamped.segments[0].durationSec, 1.5);
});

// --- Option 3: Broadcast Live Overlays ---
test('broadcastOverlay: 4 themes, default state, countdown clock, lower-third easing, ticker wrap', () => {
  assert.equal(Object.keys(BROADCAST_THEMES).length, 4);
  const st = createDefaultBroadcastState('Keynote 2027');
  assert.equal(st.themeId, 'gold-obsidian');
  assert.equal(st.countdown.totalSec, 180);
  assert.equal(st.lowerThirds.length, 3);
  assert.equal(st.ticker.enabled, false);
  assert.equal(st.cornerLogo.enabled, false);

  assert.equal(formatCountdownClock(0), '00:00');
  assert.equal(formatCountdownClock(75.8), '01:15');
  assert.equal(formatCountdownClock(-5), '00:00');

  const p0 = computeLowerThirdSlideProgress(1000, 1000, 400);
  const pMid = computeLowerThirdSlideProgress(1000, 1200, 400);
  const pEnd = computeLowerThirdSlideProgress(1000, 1500, 400);
  assert.equal(p0, 0);
  assert.ok(pMid > 0.5 && pMid < 1);
  assert.equal(pEnd, 1);

  assert.equal(computeTickerOffsetPx(0, 100, 500), 0);
  assert.equal(computeTickerOffsetPx(6, 100, 500), 100);
});

// --- Option 5: Thumbnail & Cover Studio ---
test('thumbnailStudio: 6 presets, 16:9/9:16 dimensions, and safe-zone overlays', () => {
  assert.equal(THUMBNAIL_PRESETS.length, 6);
  assert.deepEqual(resolveThumbnailDimensions('16:9'), { width: 1280, height: 720 });
  assert.deepEqual(resolveThumbnailDimensions('9:16'), { width: 1080, height: 1920 });

  assert.equal(getThumbnailSafeZoneRects('16:9', 'none').length, 0);
  const ytZones = getThumbnailSafeZoneRects('16:9', 'youtube');
  assert.equal(ytZones.length, 2);
  assert.equal(ytZones[0].kind, 'safe');
  assert.equal(ytZones[1].kind, 'danger');

  const reelsZones = getThumbnailSafeZoneRects('9:16', 'tiktok-reels');
  assert.equal(reelsZones.length, 4);
  assert.ok(reelsZones.some((z) => z.kind === 'safe'));
  assert.ok(reelsZones.filter((z) => z.kind === 'danger').length === 3);
});

// --- Option 6: Advanced AI Oratory Coach ---
test('oratoryCoach: 12 Spanish fillers (accent-insensitive + multi-word), vocal dynamics, eye contact & scorecard', () => {
  assert.equal(EXTENDED_FILLER_WORDS.length, 12);

  const tr = analyzeOratoryTranscript(
    'Bueno, o sea, básicamente hoy vamos a ver, o sea, resultados increíbles entonces gracias pues.',
    10
  );
  assert.ok(tr.wordCount > 10);
  assert.ok(tr.wpm > 0);
  assert.ok(tr.totalFillers >= 5);
  assert.equal(tr.fillerCounts.find((f) => f.word === 'o sea')?.count, 2);
  assert.equal(tr.fillerCounts.find((f) => f.word === 'basicamente')?.count, 1);

  assert.equal(computeVocalDynamics([0.1, 0.1]).verdict, 'sin-datos');
  const monotone = computeVocalDynamics(new Array(24).fill(0.25));
  assert.equal(monotone.verdict, 'monotono');
  const expressive = computeVocalDynamics([0.06, 0.55, 0.08, 0.62, 0.1, 0.5, 0.07, 0.58, 0.12, 0.6, 0.09, 0.54]);
  assert.equal(expressive.verdict, 'expresivo');

  const centeredLandmarks = new Array(270).fill({ x: 0.5, y: 0.5 });
  centeredLandmarks[33] = { x: 0.35, y: 0.42 };
  centeredLandmarks[263] = { x: 0.65, y: 0.42 };
  centeredLandmarks[1] = { x: 0.5, y: 0.54 };
  centeredLandmarks[10] = { x: 0.5, y: 0.2 };
  centeredLandmarks[152] = { x: 0.5, y: 0.8 };
  const centeredEye = evaluateEyeContactFromLandmarks(centeredLandmarks);
  assert.equal(centeredEye.lookingAtCamera, true);

  const offLandmarks = [...centeredLandmarks];
  offLandmarks[1] = { x: 0.68, y: 0.54 };
  const offEye = evaluateEyeContactFromLandmarks(offLandmarks);
  assert.equal(offEye.lookingAtCamera, false);

  const card = computeSlideOratoryScorecard({
    slideId: 's1',
    slideIndex: 0,
    slideTitle: 'Apertura',
    wpm: 140,
    wordCount: 80,
    totalFillers: 1,
    fillerRatePer100: 1.3,
    vocalVerdict: 'expresivo',
    eyeContactPct: 86,
  });
  assert.ok(card.score >= 85 && card.score <= 100);
  assert.ok(card.tips.length >= 1);
});

// --- Option 8: Editor Pro Multi-Select & Copy/Paste Style ---
test('editorProUtils: copy/paste style rejects cross-type, align & nudge skip locked layers', () => {
  const t1 = createDefaultTextLayer('title', { id: 't1', x: 100, y: 120, width: 400, color: '#D4A853' });
  const t2 = createDefaultTextLayer('body', { id: 't2', x: 260, y: 300, width: 300, color: '#FFFFFF' });
  const tLocked = createDefaultTextLayer('body', { id: 'tL', x: 50, y: 50, width: 200, locked: true });
  const s1: ShapeLayer = {
    id: 's1',
    type: 'shape',
    name: 'Pill',
    shapeKind: 'pill',
    x: 400,
    y: 200,
    width: 220,
    height: 80,
    rotation: 0,
    opacity: 1,
    locked: false,
    visible: true,
    fill: '#D4A853',
    fillOpacity: 1,
    stroke: '#F6E0A8',
    strokeWidth: 2,
    cornerRadius: 40,
  };

  const textStyle = extractLayerStyle(t1);
  assert.ok(textStyle && textStyle.kind === 'text');
  const patchForText = buildStylePatchForLayer(t2, textStyle);
  assert.ok(patchForText && (patchForText as { color?: string }).color === '#D4A853');
  assert.equal(buildStylePatchForLayer(s1, textStyle), null);

  const shapeStyle = extractLayerStyle(s1);
  assert.ok(shapeStyle && shapeStyle.kind === 'shape');
  assert.equal(buildStylePatchForLayer(t2, shapeStyle), null);

  const alignLeft = computeMultiAlignPatches([t1, t2, tLocked], ['t1', 't2', 'tL'], 'left');
  assert.equal(alignLeft.t1?.x, 100);
  assert.equal(alignLeft.t2?.x, 100);
  assert.equal(alignLeft.tL, undefined);

  const nudged = computeMultiNudgePatches([t1, t2, tLocked], ['t1', 't2', 'tL'], 10, -5);
  assert.deepEqual(nudged.t1, { x: 110, y: 115 });
  assert.deepEqual(nudged.t2, { x: 270, y: 295 });
  assert.equal(nudged.tL, undefined);
});
