import test from 'node:test';
import assert from 'node:assert/strict';
import {
  JUMP_CUT_PRESETS,
  analyzeSilenceSegments,
  buildJumpCutFileName,
  createJumpCutConfig,
  dbToLinear,
  findNextJumpCutSeekTime,
  recomputeJumpCutAfterToggles,
} from '../services/jumpCutEngine';
import {
  computeAcousticWordAdvance,
  levenshteinWithinOne,
  matchSpokenTranscriptToWords,
  normalizeSpanishWord,
  tokenizeSlideScript,
} from '../services/voiceTeleprompter';
import {
  ANIMATED_BACKDROPS,
  normalizeAnimatedBackdrop,
} from '../services/animatedBackdrops';
import {
  RTMP_PLATFORMS,
  float32ToInt16PcmBase64,
  maskStreamKey,
  resolveRtmpDimensions,
  validateRtmpSettings,
} from '../services/rtmpLiveService';

test('v2.7.0 Option 3 AVANZADO: dbToLinear converts dB accurately', () => {
  assert.ok(Math.abs(dbToLinear(0) - 1) < 1e-4);
  assert.ok(Math.abs(dbToLinear(-20) - 0.1) < 1e-4);
  assert.ok(Math.abs(dbToLinear(-40) - 0.01) < 1e-4);
});

test('v2.7.0 Option 3 AVANZADO: analyzeSilenceSegments detects silences, 120 peaks, and saves time', () => {
  const sr = 10000;
  // Pattern: 1s speech (amp 0.5), 1.5s silence (amp 0.001), 1s speech (amp 0.5) => 3.5s
  const samples = new Float32Array(Math.round(sr * 3.5));
  for (let i = 0; i < sr * 1.0; i++) {
    samples[i] = Math.sin(i * 0.25) * 0.5;
  }
  for (let i = sr * 1.0; i < sr * 2.5; i++) {
    samples[i] = 0.001;
  }
  for (let i = sr * 2.5; i < samples.length; i++) {
    samples[i] = Math.sin(i * 0.25) * 0.5;
  }

  const analysis = analyzeSilenceSegments(samples, sr, createJumpCutConfig('natural'));
  assert.equal(analysis.hasAudio, true);
  assert.equal(analysis.waveformPeaks.length, 120);
  assert.equal(analysis.cutCount, 1);
  assert.ok(analysis.totalCutSec > 1.0);
  assert.ok(analysis.savedPct > 25);
  assert.equal(analysis.keepRanges.length, 2);

  // Restoring the dramatic pause should drop cutCount to 0 and merge range
  const silSeg = analysis.segments.find((s) => s.kind === 'silence')!;
  const toggled = recomputeJumpCutAfterToggles(analysis, silSeg.id);
  assert.equal(toggled.cutCount, 0);
  assert.equal(toggled.keptPauseCount, 1);
  assert.equal(toggled.totalCutSec, 0);
});

test('v2.7.0 Option 3 AVANZADO: findNextJumpCutSeekTime, presets, and filename builder', () => {
  const ranges = [
    { startSec: 0, endSec: 2.0 },
    { startSec: 4.0, endSec: 6.5 },
  ];
  assert.equal(findNextJumpCutSeekTime(1.0, ranges), null);
  assert.equal(findNextJumpCutSeekTime(2.5, ranges), 4.0);
  assert.equal(findNextJumpCutSeekTime(5.0, ranges), null);
  assert.equal(findNextJumpCutSeekTime(7.0, ranges), 6.5);
  assert.deepEqual(Object.keys(JUMP_CUT_PRESETS), ['dinamico', 'natural', 'pausas-largas']);
  assert.equal(buildJumpCutFileName('Demo_EnVivo.mp4'), 'Demo_EnVivo_JumpCut.mp4');
});

test('v2.7.0 Option 4 AVANZADO: Spanish normalization and edit-distance-1 fuzzy matching', () => {
  assert.equal(normalizeSpanishWord('¡Presentación!'), 'presentacion');
  assert.equal(normalizeSpanishWord('ñoño'), 'nono');
  assert.equal(levenshteinWithinOne('estrategia', 'estrategia'), true);
  assert.equal(levenshteinWithinOne('estrategia', 'estrategis'), true);
  assert.equal(levenshteinWithinOne('estrategia', 'mercado'), false);
});

test('v2.7.0 Option 4 AVANZADO: script tokenization, ASR alignment, ad-lib flag, and acoustic fallback', () => {
  const tokensCue = tokenizeSlideScript('Hola equipo [Pausa 2s]\nHoy presentamos resultados.');
  const cue = tokensCue.find((t) => t.isCue);
  assert.equal(cue?.raw, '[Pausa 2s]');
  assert.ok(tokensCue.length >= 6);

  const tokens = tokenizeSlideScript(
    'Hoy presentamos la estrategia de crecimiento para este nuevo año de resultados extraordinarios.'
  );
  const hit = matchSpokenTranscriptToWords(tokens, 0, 'presentamos la estrategis');
  assert.equal(hit.matched, true);
  assert.equal(hit.nextWordIndex, 3);
  assert.equal(hit.adLibbing, false);

  const adlib = matchSpokenTranscriptToWords(tokens, 3, 'como les contaba ayer afuera');
  assert.equal(adlib.matched, false);
  assert.equal(adlib.adLibbing, true);
  assert.equal(adlib.nextWordIndex, 3);

  const stopGuard = matchSpokenTranscriptToWords(tokens, 0, 'de');
  assert.equal(stopGuard.matched, false);

  const silent = computeAcousticWordAdvance(2, 20, 0.02, 0.25, 120);
  assert.equal(silent.speaking, false);
  assert.equal(silent.nextFloatIndex, 2);

  const active = computeAcousticWordAdvance(2, 20, 0.35, 0.5, 120);
  assert.equal(active.speaking, true);
  assert.ok(Math.abs(active.nextFloatIndex - 3) < 1e-4);
});

test('v2.7.0 Option 5 AVANZADO: 8 procedural animated backdrops plus none and config clamping', () => {
  assert.equal(ANIMATED_BACKDROPS.length, 9);
  const clamped = normalizeAnimatedBackdrop({ id: 'aurora-gold', speed: 99, intensity: -5 });
  assert.equal(clamped.id, 'aurora-gold');
  assert.equal(clamped.speed, 2.0);
  assert.equal(clamped.intensity, 0);
});

test('v2.7.0 Option 6: Direct RTMP/RTMPS presets, validation, masking, dimensions, and PCM16 base64', () => {
  assert.equal(RTMP_PLATFORMS.youtube.defaultUrl.startsWith('rtmp://'), true);
  assert.equal(RTMP_PLATFORMS.facebook.defaultUrl.startsWith('rtmps://'), true);
  assert.equal(RTMP_PLATFORMS.facebook.secure, true);
  assert.equal(RTMP_PLATFORMS.twitch.defaultUrl.startsWith('rtmp://'), true);
  assert.equal(RTMP_PLATFORMS.custom.label, 'Personalizado');

  assert.equal(
    validateRtmpSettings({
      platformId: 'youtube',
      serverUrl: 'https://invalid.example.com',
      streamKey: 'abcd-1234',
      rememberKey: false,
      qualityId: 'hd-3500',
      aspect: '16:9',
      includeAudio: true,
    }).ok,
    false
  );

  assert.equal(
    validateRtmpSettings({
      platformId: 'facebook',
      serverUrl: RTMP_PLATFORMS.facebook.defaultUrl,
      streamKey: 'FB-SECRET-9876',
      rememberKey: false,
      qualityId: 'pro-5500',
      aspect: '9:16',
      includeAudio: true,
    }).ok,
    true
  );

  const masked = maskStreamKey('FB-SECRET-9876');
  assert.ok(masked.endsWith('9876'));
  assert.ok(!masked.includes('SECRET'));
  assert.deepEqual(resolveRtmpDimensions('16:9'), { width: 1280, height: 720 });
  assert.deepEqual(resolveRtmpDimensions('9:16'), { width: 720, height: 1280 });

  const samples = new Float32Array([0, 0.5, -0.5, 1, -1]);
  const b64 = float32ToInt16PcmBase64(samples);
  const decoded = Buffer.from(b64, 'base64');
  assert.equal(decoded.length, samples.length * 2);
  assert.equal(decoded.readInt16LE(0), 0);
  assert.ok(decoded.readInt16LE(2) > 16000);
  assert.ok(decoded.readInt16LE(4) < -16000);
  assert.equal(decoded.readInt16LE(6), 32767);
  assert.equal(decoded.readInt16LE(8), -32768);
});
