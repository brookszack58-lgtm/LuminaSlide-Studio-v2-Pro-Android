import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BEAUTY_PRESETS,
  buildBaseColorFilter,
  computeAutoFrameTarget,
  computeFacecamRect,
  DEFAULT_AUTO_FRAME_STATE,
  DEFAULT_FACECAM_CONFIG,
  resolveCameraPerformanceProfile,
  smoothLandmarksEMA,
  stepAutoFrameState,
} from './cameraBeauty';
import { patchWebmBufferDuration } from './webmDuration';
import {
  buildWifiPairingUri,
  generateQrSvg,
  parseRemoteCameraPairingPayload,
} from './qrCode';
import {
  DEFAULT_RECORDING_RESOLUTION,
  RECORDING_RESOLUTION_OPTIONS,
  buildTrimmedFileName,
  clampTrimRange,
  computeVerticalLayoutRects,
  pickSupportedMime,
  resolveRecordingBitrate,
  resolveRecordingDimensions,
  resolveRecordingResolutionSpec,
} from '../services/videoRecorder';

test('computeFacecamRect places circle, card, and wide overlays inside 16:9 canvas bounds', () => {
  const rCircle = computeFacecamRect(1280, 720, {
    shape: 'circle',
    position: 'bottom-right',
    sizePct: 20,
  });
  assert.equal(rCircle.w, rCircle.h);
  assert.equal(rCircle.radius, rCircle.w / 2);
  assert.ok(rCircle.x + rCircle.w < 1280);
  assert.ok(rCircle.y + rCircle.h < 720);

  const rTopLeft = computeFacecamRect(1280, 720, {
    shape: 'wide',
    position: 'top-left',
    sizePct: 22,
  });
  assert.ok(rTopLeft.w > rTopLeft.h);
  assert.ok(rTopLeft.x > 0 && rTopLeft.y > 0);
});

test('editorial-pro and natural-hombre presets build valid filter strings and include virtualBg defaults', () => {
  assert.equal(BEAUTY_PRESETS[0].id, 'editorial-pro');
  assert.ok(BEAUTY_PRESETS.some((p) => p.id === 'natural-hombre'));
  assert.ok(DEFAULT_FACECAM_CONFIG.beauty.underEyeLift > 0);
  assert.equal(DEFAULT_FACECAM_CONFIG.virtualBg.mode, 'none');
  const filter = buildBaseColorFilter(DEFAULT_FACECAM_CONFIG.beauty);
  assert.match(filter, /^brightness\(\d+\.\d+\) contrast\(\d+\.\d+\) saturate\(\d+\.\d+\) sepia\(\d+\.\d+\)$/);
});

test('BEAUTY_PRESETS define valid matteControl, eyeBrighten, skinTextureKeep, and performanceMode defaults', () => {
  assert.equal(DEFAULT_FACECAM_CONFIG.performanceMode, 'auto');
  assert.equal(DEFAULT_FACECAM_CONFIG.cameraEnginePreference, 'native');
  assert.ok(BEAUTY_PRESETS.some((p) => p.id === 'tiktok-b612'));
  for (const preset of BEAUTY_PRESETS) {
    const { matteControl, eyeBrighten, skinTextureKeep } = preset.settings;
    assert.ok(matteControl >= 0 && matteControl <= 100);
    assert.ok(eyeBrighten >= 0 && eyeBrighten <= 100);
    assert.ok(skinTextureKeep >= 0 && skinTextureKeep <= 100);
  }
  const original = BEAUTY_PRESETS.find((p) => p.id === 'original');
  assert.ok(original);
  assert.equal(original.settings.smoothness, 0);
  assert.equal(original.settings.blemishReduce, 0);
  assert.equal(original.settings.underEyeLift, 0);
  assert.equal(original.settings.studioGlow, 0);
  assert.equal(original.settings.matteControl, 0);
  assert.equal(original.settings.eyeBrighten, 0);
  assert.equal(original.settings.skinTextureKeep, 100);

  const naturalHombre = BEAUTY_PRESETS.find((p) => p.id === 'natural-hombre');
  const pielUniforme = BEAUTY_PRESETS.find((p) => p.id === 'piel-uniforme');
  assert.ok(naturalHombre && pielUniforme);
  assert.ok(naturalHombre.settings.matteControl > pielUniforme.settings.matteControl);
  assert.ok(naturalHombre.settings.skinTextureKeep > pielUniforme.settings.skinTextureKeep);
});

test('resolveCameraPerformanceProfile picks fluid or ultra profiles correctly', () => {
  const fluid = resolveCameraPerformanceProfile('fluid');
  assert.equal(fluid.effectiveMode, 'fluid');
  assert.equal(fluid.maxWidth, 480);
  assert.equal(fluid.shaderQuality, 0);

  const ultra = resolveCameraPerformanceProfile('ultra');
  assert.equal(ultra.effectiveMode, 'ultra');
  assert.equal(ultra.maxWidth, 720);
  assert.equal(ultra.shaderQuality, 1);

  const autoConstrained = resolveCameraPerformanceProfile('auto', true);
  assert.equal(autoConstrained.effectiveMode, 'fluid');
  assert.equal(autoConstrained.maxWidth, 480);

  const autoDesktop = resolveCameraPerformanceProfile('auto', false);
  assert.equal(autoDesktop.effectiveMode, 'ultra');
  assert.equal(autoDesktop.maxWidth, 720);
});

test('smoothLandmarksEMA clones initial input, damps small jitter, and tracks large movement quickly', () => {
  const initial = [
    { x: 0.5, y: 0.5 },
    { x: 0.4, y: 0.6 },
  ];
  const cloned = smoothLandmarksEMA(null, initial);
  assert.deepEqual(cloned, initial);
  assert.notEqual(cloned, initial);
  assert.notEqual(cloned[0], initial[0]);

  const jittered = [
    { x: 0.504, y: 0.502 },
    { x: 0.402, y: 0.601 },
  ];
  const smoothedJitter = smoothLandmarksEMA(initial, jittered);
  const jitterRatio = (smoothedJitter[0].x - initial[0].x) / (jittered[0].x - initial[0].x);
  assert.ok(jitterRatio < 0.5, `expected jitter ratio < 0.5, got ${jitterRatio}`);

  const moved = [
    { x: 0.62, y: 0.5 },
    { x: 0.52, y: 0.6 },
  ];
  const smoothedMove = smoothLandmarksEMA(initial, moved);
  const moveRatio = (smoothedMove[0].x - initial[0].x) / (moved[0].x - initial[0].x);
  assert.ok(moveRatio > 0.7, `expected move ratio > 0.7, got ${moveRatio}`);
});

test('patchWebmBufferDuration injects Duration float64 into WebM Info without existing Duration', () => {
  // Minimal EBML header (0x1A45DFA3, size 0x81, 1 byte payload)
  // + Segment (0x18538067, unknown size 0x01FFFFFFFFFFFFFF)
  // + Info (0x1549A966, size 0x87 = 7 bytes: TimecodeScale 0x2AD7B1 size 0x83 val 0x0F4240 = 1,000,000)
  // + Fake Cluster marker (0x1F43B675)
  const raw = new Uint8Array([
    0x1a, 0x45, 0xdf, 0xa3, 0x81, 0x00,
    0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0x15, 0x49, 0xa9, 0x66, 0x87,
    0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40,
    0x1f, 0x43, 0xb6, 0x75,
  ]);

  const patched = patchWebmBufferDuration(raw, 15250);
  // Added 11 bytes (0x44, 0x89, 0x88 + 8-byte float64)
  assert.equal(patched.length, raw.length + 11);
  // Info size bumped from 7 (0x87) to 18 (0x92)
  assert.equal(patched[22], 0x80 | 18);
  // Duration element ID 0x4489 + size 0x88 at offset 30
  assert.equal(patched[30], 0x44);
  assert.equal(patched[31], 0x89);
  assert.equal(patched[32], 0x88);
  const view = new DataView(patched.buffer, patched.byteOffset);
  assert.equal(view.getFloat64(33, false), 15250);
  // Cluster marker preserved right after injected Duration
  assert.equal(patched[41], 0x1f);
  assert.equal(patched[42], 0x43);
});

test('patchWebmBufferDuration updates existing 8-byte Duration in place', () => {
  const raw = new Uint8Array([
    0x1a, 0x45, 0xdf, 0xa3, 0x81, 0x00,
    0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0x15, 0x49, 0xa9, 0x66, 0x8b,
    0x44, 0x89, 0x88, 0, 0, 0, 0, 0, 0, 0, 0,
  ]);

  const patched = patchWebmBufferDuration(raw, 42000);
  assert.equal(patched.length, raw.length);
  const view = new DataView(patched.buffer, patched.byteOffset);
  assert.equal(view.getFloat64(26, false), 42000);
});

test('parseRemoteCameraPairingPayload parses Wi-Fi URI, web room URL, shorthand IP/PIN, and rejects invalid inputs', () => {
  const uri = buildWifiPairingUri('192.168.1.42', 18765, '4829');
  assert.deepEqual(parseRemoteCameraPairingPayload(uri), {
    kind: 'wifi-lan',
    ip: '192.168.1.42',
    port: 18765,
    pin: '4829',
  });

  assert.deepEqual(
    parseRemoteCameraPairingPayload('https://luminaslide.example.com/?remotecam=abc123'),
    {
      kind: 'web-room',
      origin: 'https://luminaslide.example.com',
      room: 'ABC123',
    }
  );

  assert.deepEqual(parseRemoteCameraPairingPayload('192.168.1.42 4829'), {
    kind: 'wifi-lan',
    ip: '192.168.1.42',
    port: 18765,
    pin: '4829',
  });

  assert.deepEqual(parseRemoteCameraPairingPayload('192.168.1.42:19000:7391'), {
    kind: 'wifi-lan',
    ip: '192.168.1.42',
    port: 19000,
    pin: '7391',
  });

  assert.equal(parseRemoteCameraPairingPayload('not-a-valid-code'), null);
  assert.equal(parseRemoteCameraPairingPayload('999.999.1.1 1234'), null);
  assert.equal(parseRemoteCameraPairingPayload('lumina://cam?ip=192.168.1.2&pin=12'), null);
});

test('generateQrSvg produces valid crisp SVG markup for Wi-Fi pairing payload', () => {
  const payload = buildWifiPairingUri('192.168.1.42', 18765, '4829');
  const svg = generateQrSvg(payload);
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '));
  assert.ok(svg.includes('fill="#FFFFFF"'));
  assert.ok(svg.includes('fill="#090B0E" d="M'));
  assert.ok(svg.endsWith('</svg>'));
});

import { CAMERA_COLOR_FILTERS, getColorFilterIndex } from './cameraBeauty';
import { resolveBitrateBps, selectPreferredVideoCodecs } from '../services/remoteCameraRtc';

test('v2.2.0 B612 warm preset, modern color filters, and remote HD profile stay valid and exclude Cyberpunk/Retro', () => {
  const b612Warm = BEAUTY_PRESETS.find((p) => p.id === 'b612-warm');
  assert.ok(b612Warm);
  assert.ok(b612Warm.settings.rosyBlush > 0);
  assert.ok(b612Warm.settings.lowLightDenoise > 0);

  assert.equal(CAMERA_COLOR_FILTERS.length, 8);
  assert.equal(getColorFilterIndex('none'), 0);
  assert.equal(getColorFilterIndex('b612-peach'), 1);
  assert.equal(getColorFilterIndex('mono-editorial'), 7);
  for (const f of CAMERA_COLOR_FILTERS) {
    assert.ok(!/cyberpunk|retro/i.test(f.name), `unexpected filter name: ${f.name}`);
  }

  for (const preset of BEAUTY_PRESETS) {
    assert.ok(preset.settings.rosyBlush >= 0 && preset.settings.rosyBlush <= 100);
    assert.ok(preset.settings.lowLightDenoise >= 0 && preset.settings.lowLightDenoise <= 100);
    assert.ok(preset.settings.filterIntensity >= 0 && preset.settings.filterIntensity <= 100);
  }

  const remoteFluid = resolveCameraPerformanceProfile('fluid', undefined, true);
  assert.equal(remoteFluid.maxWidth, 640);
  const remoteUltra = resolveCameraPerformanceProfile('ultra', undefined, true);
  assert.equal(remoteUltra.maxWidth, 960);
});

test('v2.2.0 WebRTC Pro bitrate ladder reaches 7.5 Mbps and prioritizes H.264/VP9 while preserving RTX/VP8', () => {
  assert.equal(resolveBitrateBps(true, 'fluid'), 3_500_000);
  assert.equal(resolveBitrateBps(true, 'hd'), 5_500_000);
  assert.equal(resolveBitrateBps(true, 'ultra'), 7_500_000);
  assert.equal(resolveBitrateBps(false, 'ultra'), 4_800_000);

  const input = [
    { mimeType: 'video/VP8' },
    { mimeType: 'video/rtx' },
    { mimeType: 'video/VP9' },
    { mimeType: 'video/H264' },
    { mimeType: 'video/red' },
  ];
  const ordered = selectPreferredVideoCodecs(input);
  assert.deepEqual(
    ordered.map((c) => c.mimeType),
    ['video/H264', 'video/VP9', 'video/VP8', 'video/rtx', 'video/red']
  );
});

test('v2.3.0 Center Stage auto-framing defaults off, clamps extreme faces, and smooths with deadzone', () => {
  assert.equal(DEFAULT_FACECAM_CONFIG.autoFrame, false);
  assert.deepEqual(DEFAULT_AUTO_FRAME_STATE, { cx: 0.5, cy: 0.5, zoom: 1 });
  assert.deepEqual(computeAutoFrameTarget(null, true), { cx: 0.5, cy: 0.5, zoom: 1 });

  const makeLandmarks = (x: number, y: number, h: number) => {
    const arr = Array.from({ length: 468 }, () => ({ x, y }));
    arr[1] = { x, y };
    arr[10] = { x, y: y - h / 2 };
    arr[152] = { x, y: y + h / 2 };
    arr[234] = { x: x - h * 0.35, y };
    arr[454] = { x: x + h * 0.35, y };
    return arr;
  };

  const disabled = computeAutoFrameTarget(makeLandmarks(0.1, 0.1, 0.2), false);
  assert.deepEqual(disabled, { cx: 0.5, cy: 0.5, zoom: 1 });

  const corner = computeAutoFrameTarget(makeLandmarks(0.02, 0.02, 0.2), true);
  assert.ok(corner.zoom >= 1.08 && corner.zoom <= 1.58);
  const halfSpan = 0.5 / corner.zoom;
  assert.ok(corner.cx >= halfSpan - 1e-9 && corner.cx <= 1 - halfSpan + 1e-9);
  assert.ok(corner.cy >= halfSpan - 1e-9 && corner.cy <= 1 - halfSpan + 1e-9);

  // Deadzone preserves previous state for tiny deltas
  const prev = { cx: 0.5, cy: 0.5, zoom: 1.2 };
  const tiny = stepAutoFrameState(prev, { cx: 0.502, cy: 0.499, zoom: 1.201 }, 0.1);
  assert.deepEqual(tiny, prev);

  // Larger delta eases smoothly between prev and target
  const eased = stepAutoFrameState(prev, { cx: 0.6, cy: 0.5, zoom: 1.4 }, 0.25);
  assert.ok(eased.cx > prev.cx && eased.cx < 0.6);
  assert.ok(eased.zoom > prev.zoom && eased.zoom < 1.4);
});

test('v2.3.0 pickSupportedMime prefers MP4 H.264/AAC and falls back cleanly to WebM', () => {
  const mp4Mime = pickSupportedMime(
    true,
    true,
    (m) => m === 'video/mp4;codecs=avc1.42E01E,mp4a.40.2' || m === 'video/webm;codecs=vp9,opus'
  );
  assert.equal(mp4Mime, 'video/mp4;codecs=avc1.42E01E,mp4a.40.2');

  const webmFallback = pickSupportedMime(
    true,
    true,
    (m) => m === 'video/webm;codecs=vp9,opus'
  );
  assert.equal(webmFallback, 'video/webm;codecs=vp9,opus');

  const noAudioMp4 = pickSupportedMime(
    false,
    true,
    (m) => m === 'video/mp4;codecs=avc1.42E01E'
  );
  assert.equal(noAudioMp4, 'video/mp4;codecs=avc1.42E01E');
});

test('v2.5.0 resolveRecordingDimensions returns 1280x720 for 16:9 and 720x1280 for 9:16', () => {
  assert.deepEqual(resolveRecordingDimensions('16:9'), { width: 1280, height: 720 });
  assert.deepEqual(resolveRecordingDimensions('9:16'), { width: 720, height: 1280 });
});

test('v2.5.0 computeVerticalLayoutRects keeps all 3 layouts inside 720x1280 with 16:9 slide ratio', () => {
  const { width, height } = resolveRecordingDimensions('9:16');

  // Without camera
  const noCam = computeVerticalLayoutRects(width, height, 'split', false);
  assert.equal(noCam.cameraRect, null);
  assert.equal(noCam.isCameraUnderSlide, false);
  assert.equal(noCam.dividerY, null);
  assert.ok(noCam.slideRect.x >= 0 && noCam.slideRect.x + noCam.slideRect.w <= width);
  assert.ok(noCam.slideRect.y >= 0 && noCam.slideRect.y + noCam.slideRect.h <= height);
  assert.ok(Math.abs(noCam.slideRect.w / noCam.slideRect.h - 16 / 9) < 0.02);

  // split
  const split = computeVerticalLayoutRects(width, height, 'split', true);
  assert.ok(split.cameraRect && split.dividerY !== null);
  assert.equal(split.isCameraUnderSlide, false);
  assert.equal(split.cameraRect.w, width);
  assert.equal(split.cameraRect.h, split.dividerY);
  assert.ok(split.slideRect.y > split.dividerY);
  assert.ok(split.slideRect.y + split.slideRect.h <= height);
  assert.ok(Math.abs(split.slideRect.w / split.slideRect.h - 16 / 9) < 0.02);

  // camera-card
  const card = computeVerticalLayoutRects(width, height, 'camera-card', true);
  assert.ok(card.cameraRect);
  assert.equal(card.isCameraUnderSlide, true);
  assert.equal(card.dividerY, null);
  assert.equal(card.cameraRect.w, width);
  assert.equal(card.cameraRect.h, height);
  assert.ok(card.slideRect.x >= 0 && card.slideRect.x + card.slideRect.w <= width);
  assert.ok(card.slideRect.y + card.slideRect.h < height);
  assert.ok(Math.abs(card.slideRect.w / card.slideRect.h - 16 / 9) < 0.02);

  // slide-focus
  const focus = computeVerticalLayoutRects(width, height, 'slide-focus', true);
  assert.ok(focus.cameraRect);
  assert.equal(focus.isCameraUnderSlide, false);
  assert.equal(focus.dividerY, null);
  assert.ok(focus.slideRect.y + focus.slideRect.h < focus.cameraRect.y);
  assert.ok(focus.cameraRect.x >= 0 && focus.cameraRect.x + focus.cameraRect.w <= width);
  assert.ok(focus.cameraRect.y + focus.cameraRect.h <= height);
  assert.ok(Math.abs(focus.slideRect.w / focus.slideRect.h - 16 / 9) < 0.02);
});

test('v2.5.0 clampTrimRange clamps bounds, enforces min window, and detects trimmed state', () => {
  assert.deepEqual(clampTrimRange(0, 10, 10), {
    startSec: 0,
    endSec: 10,
    isTrimmed: false,
  });
  assert.deepEqual(clampTrimRange(0.05, 9.95, 10), {
    startSec: 0.05,
    endSec: 9.95,
    isTrimmed: false,
  });
  assert.deepEqual(clampTrimRange(-3, 25, 12), {
    startSec: 0,
    endSec: 12,
    isTrimmed: false,
  });
  assert.deepEqual(clampTrimRange(2, 8.5, 12), {
    startSec: 2,
    endSec: 8.5,
    isTrimmed: true,
  });
  // Overlapping start/end preserves minimum 0.5s window
  const minWin = clampTrimRange(9.9, 9.8, 10);
  assert.equal(minWin.startSec, 9.5);
  assert.equal(minWin.endSec, 10);
  assert.equal(minWin.isTrimmed, true);

  // Short clip <= minLenSec returns full range untrimmed
  assert.deepEqual(clampTrimRange(0.1, 0.3, 0.4), {
    startSec: 0,
    endSec: 0.4,
    isTrimmed: false,
  });
});

test('v2.5.0 buildTrimmedFileName appends _Recorte before extension cleanly', () => {
  assert.equal(
    buildTrimmedFileName('LuminaSlide_Demo_Vertical9x16.mp4'),
    'LuminaSlide_Demo_Vertical9x16_Recorte.mp4'
  );
  assert.equal(buildTrimmedFileName('clip.final.webm'), 'clip.final_Recorte.webm');
  assert.equal(buildTrimmedFileName('sin_extension'), 'sin_extension_Recorte');
});

test('v3.0.3 RECORDING_RESOLUTION_OPTIONS is ordered 480p to 4K with strictly increasing even dims and bitrates', () => {
  assert.deepEqual(
    RECORDING_RESOLUTION_OPTIONS.map((o) => o.id),
    ['480p', '720p', '1080p', '1440p', '2160p']
  );
  assert.equal(DEFAULT_RECORDING_RESOLUTION, '1080p');

  for (let i = 0; i < RECORDING_RESOLUTION_OPTIONS.length; i++) {
    const opt = RECORDING_RESOLUTION_OPTIONS[i];
    assert.equal(opt.longEdge % 2, 0);
    assert.equal(opt.shortEdge % 2, 0);
    assert.ok(opt.videoBitsPerSecond > 0);
    assert.equal(resolveRecordingBitrate(opt.id), opt.videoBitsPerSecond);
    if (i > 0) {
      const prev = RECORDING_RESOLUTION_OPTIONS[i - 1];
      assert.ok(opt.longEdge > prev.longEdge);
      assert.ok(opt.shortEdge > prev.shortEdge);
      assert.ok(opt.videoBitsPerSecond > prev.videoBitsPerSecond);
    }
  }
  assert.equal(resolveRecordingResolutionSpec('unknown' as never).id, '720p');
});

test('v3.0.3 resolveRecordingDimensions returns exact 16:9 and 9:16 dimensions for 480p through 4K', () => {
  const expected: Array<[typeof DEFAULT_RECORDING_RESOLUTION, number, number]> = [
    ['480p', 854, 480],
    ['720p', 1280, 720],
    ['1080p', 1920, 1080],
    ['1440p', 2560, 1440],
    ['2160p', 3840, 2160],
  ];
  for (const [res, longEdge, shortEdge] of expected) {
    assert.deepEqual(resolveRecordingDimensions('16:9', res), {
      width: longEdge,
      height: shortEdge,
    });
    assert.deepEqual(resolveRecordingDimensions('9:16', res), {
      width: shortEdge,
      height: longEdge,
    });
  }
});

test('v3.0.3 computeVerticalLayoutRects stays inside bounds at 480p and 4K for all 3 layouts', () => {
  for (const res of ['480p', '2160p'] as const) {
    const { width, height } = resolveRecordingDimensions('9:16', res);
    for (const layout of ['split', 'camera-card', 'slide-focus'] as const) {
      const r = computeVerticalLayoutRects(width, height, layout, true);
      assert.ok(r.cameraRect);
      assert.ok(r.slideRect.x >= 0 && r.slideRect.x + r.slideRect.w <= width);
      assert.ok(r.slideRect.y >= 0 && r.slideRect.y + r.slideRect.h <= height);
      assert.ok(r.cameraRect.x >= 0 && r.cameraRect.x + r.cameraRect.w <= width);
      assert.ok(r.cameraRect.y >= 0 && r.cameraRect.y + r.cameraRect.h <= height);
      assert.ok(Math.abs(r.slideRect.w / r.slideRect.h - 16 / 9) < 0.02);
    }
  }
});

test('v3.0.3 pickSupportedMime prefers High Profile H.264 for high-res MP4 and falls back cleanly', () => {
  const highResMime = pickSupportedMime(
    true,
    true,
    (m) =>
      m === 'video/mp4;codecs=avc1.640033,mp4a.40.2' ||
      m === 'video/mp4;codecs=avc1.42E01E,mp4a.40.2'
  );
  assert.equal(highResMime, 'video/mp4;codecs=avc1.640033,mp4a.40.2');

  const fhdMime = pickSupportedMime(
    true,
    true,
    (m) =>
      m === 'video/mp4;codecs=avc1.640028,mp4a.40.2' ||
      m === 'video/mp4;codecs=avc1.42E01E,mp4a.40.2'
  );
  assert.equal(fhdMime, 'video/mp4;codecs=avc1.640028,mp4a.40.2');

  const legacyMime = pickSupportedMime(
    true,
    true,
    (m) => m === 'video/mp4;codecs=avc1.42E01E,mp4a.40.2' || m === 'video/webm;codecs=vp9,opus'
  );
  assert.equal(legacyMime, 'video/mp4;codecs=avc1.42E01E,mp4a.40.2');
});


