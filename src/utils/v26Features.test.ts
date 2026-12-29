import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDuckingTargetGain,
  computeNoiseGateGain,
  MUSIC_TRACKS,
  SOUND_EFFECTS,
} from '../services/liveAudioStudio';
import {
  SLIDE_TEMPLATES,
  SAMPLE_NOTES_OUTLINE,
  buildSlideFromTemplate,
  convertNotesToSlides,
  parseNotesToOutline,
} from '../services/slideTemplates';
import {
  buildPresentationHandoutHtml,
  computePollPercentages,
  createPollState,
} from '../services/audienceHub';
import {
  INITIAL_GESTURE_STATE,
  classifyZoneMotion,
  computeSlidePaceStatus,
} from '../services/handsFreeControl';
import { FONT_OPTIONS } from '../types/studio';

test('v2.6.0 Pillar 1: auto-ducking & noise-gate pure math helpers behave accurately', () => {
  assert.equal(MUSIC_TRACKS.length, 4);
  assert.equal(SOUND_EFFECTS.length, 6);

  assert.equal(computeDuckingTargetGain(0.5, 0.8, false, true), 0.5);
  assert.equal(computeDuckingTargetGain(0.5, 0.8, true, false), 0.5);
  assert.equal(computeDuckingTargetGain(1.5, 0, false, false), 1);

  const duckedSoft = computeDuckingTargetGain(0.5, 0.2, true, true);
  const duckedLoud = computeDuckingTargetGain(0.5, 0.6, true, true);
  assert.ok(duckedSoft < 0.2 && duckedSoft > duckedLoud);
  assert.ok(duckedLoud > 0 && duckedLoud < 0.15);

  assert.equal(computeNoiseGateGain(0.001, false), 1);
  assert.equal(computeNoiseGateGain(0.05, true), 1);
  assert.equal(computeNoiseGateGain(0, true), 0.18);
  const midGate = computeNoiseGateGain(0.011, true, 0.022);
  assert.ok(midGate > 0.5 && midGate < 0.7);
});

test('v2.6.0 Pillar 2: all 6 editorial slide templates build valid slides with bundled fonts and dark/light palettes', () => {
  assert.equal(SLIDE_TEMPLATES.length, 6);
  const knownFonts = new Set(FONT_OPTIONS.map((f) => f.value));

  for (const tpl of SLIDE_TEMPLATES) {
    const dark = buildSlideFromTemplate(tpl.id, 'obsidiana-oro');
    const light = buildSlideFromTemplate(tpl.id, 'marfil-revista');
    assert.equal(dark.naturalWidth, 1920);
    assert.equal(dark.naturalHeight, 1080);
    assert.ok(dark.layers.length >= 4, `${tpl.id} should contain layers`);
    assert.ok(dark.script.length >= 1, `${tpl.id} should include teleprompter script`);
    assert.notEqual(dark.backgroundColor, light.backgroundColor);

    for (const layer of dark.layers) {
      if (layer.type === 'text') {
        assert.ok(
          knownFonts.has(layer.fontFamily),
          `unknown font ${layer.fontFamily} in ${tpl.id}`
        );
      }
    }
  }
});

test('v2.6.0 Pillar 2: Notes-to-Slides converter detects all 6 editorial layouts and writes synced scripts', () => {
  const outline = parseNotesToOutline(SAMPLE_NOTES_OUTLINE, { density: 'equilibrada' });
  assert.equal(outline.length, 6);
  assert.deepEqual(
    outline.map((item) => item.layout),
    [
      'portada-impacto',
      'tarjetas-kpi',
      'comparativa',
      'linea-tiempo',
      'cita-editorial',
      'cierre-cta',
    ]
  );

  const slides = convertNotesToSlides(SAMPLE_NOTES_OUTLINE, {
    presetId: 'cine-nocturno',
    density: 'equilibrada',
  });
  assert.equal(slides.length, 6);
  for (const s of slides) {
    assert.equal(s.adjustments.presetId, 'cine-nocturno');
    assert.ok(s.layers.length >= 3);
    assert.ok(s.script.some((p) => p.text.trim().length > 0));
  }
});

test('v2.6.0 Pillar 3: Audience Hub poll percentages and HTML handout escaping prevent XSS', () => {
  assert.deepEqual(computePollPercentages([0, 0, 0]), {
    total: 0,
    percentages: [0, 0, 0],
  });
  assert.deepEqual(computePollPercentages([2, 1, 1]), {
    total: 4,
    percentages: [50, 25, 25],
  });

  const poll = createPollState('¿Te gusta?', ['Sí', 'No']);
  assert.equal(poll.options.length, 2);
  assert.equal(poll.open, true);

  const slide = buildSlideFromTemplate('portada-impacto', 'obsidiana-oro', {
    title: 'Demo <script>alert(1)</script>',
  });
  const html = buildPresentationHandoutHtml({
    id: 'proj_test',
    name: 'Test <b>Deck</b>',
    updatedAt: Date.now(),
    defaultTransition: 'crossfade',
    showThirdsGrid: false,
    snapToGuides: true,
    slides: [slide],
  });
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('window.print()'));
  assert.ok(html.includes('Test &lt;b&gt;Deck&lt;/b&gt;'));
});

test('v2.6.0 Pillar 5: classifyZoneMotion handles streaks, mirroring, cooldown, shake rejection & pace status', () => {
  // 3 consecutive left wave frames (mirrored => next)
  let state = { ...INITIAL_GESTURE_STATE };
  let out = classifyZoneMotion({ left: 0.2, right: 0.02, topCenter: 0.01, centerFace: 0.05 }, state, 2000, { mirrored: true });
  assert.equal(out.action, null);
  state = out.nextState;
  out = classifyZoneMotion({ left: 0.2, right: 0.02, topCenter: 0.01, centerFace: 0.05 }, state, 2120, { mirrored: true });
  assert.equal(out.action, null);
  state = out.nextState;
  out = classifyZoneMotion({ left: 0.2, right: 0.02, topCenter: 0.01, centerFace: 0.05 }, state, 2240, { mirrored: true });
  assert.equal(out.action, 'next');
  state = out.nextState;

  // Cooldown blocks immediate retrigger
  const cooled = classifyZoneMotion({ left: 0.3, right: 0, topCenter: 0, centerFace: 0 }, state, 2600, { mirrored: true });
  assert.equal(cooled.action, null);

  // Unmirrored right wave => next
  let uState = { ...INITIAL_GESTURE_STATE };
  for (let i = 0; i < 2; i++) {
    uState = classifyZoneMotion({ left: 0, right: 0.25, topCenter: 0, centerFace: 0.04 }, uState, 5000 + i * 100, { mirrored: false }).nextState;
  }
  assert.equal(
    classifyZoneMotion({ left: 0, right: 0.25, topCenter: 0, centerFace: 0.04 }, uState, 5200, { mirrored: false }).action,
    'next'
  );

  // Camera shake rejected
  const shaken = classifyZoneMotion({ left: 0.4, right: 0.05, topCenter: 0.3, centerFace: 0.5 }, { ...INITIAL_GESTURE_STATE }, 8000);
  assert.equal(shaken.action, null);
  assert.equal(shaken.nextState.leftStreak, 0);

  // 5-frame top hold => toggle-pause
  let topState = { ...INITIAL_GESTURE_STATE };
  for (let i = 0; i < 4; i++) {
    const r = classifyZoneMotion({ left: 0.02, right: 0.02, topCenter: 0.18, centerFace: 0.03 }, topState, 10000 + i * 120);
    assert.equal(r.action, null);
    topState = r.nextState;
  }
  assert.equal(
    classifyZoneMotion({ left: 0.02, right: 0.02, topCenter: 0.18, centerFace: 0.03 }, topState, 10500).action,
    'toggle-pause'
  );

  // Slide pace status
  assert.equal(computeSlidePaceStatus(15, 60, 15, 180).status, 'on-track');
  assert.equal(computeSlidePaceStatus(50, 60, 50, 180).status, 'warning');
  assert.equal(computeSlidePaceStatus(75, 60, 75, 180).status, 'overtime');
  assert.equal(computeSlidePaceStatus(75, 60, 75, 180).remainingSec, -15);
});
