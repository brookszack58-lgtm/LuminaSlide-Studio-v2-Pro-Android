import test from 'node:test';
import assert from 'node:assert/strict';
import { TRANSITION_OPTIONS } from '../types/studio';
import {
  getTransitionConfig,
  getTransitionLabel,
  normalizeTransition,
} from './transitions';

test('every declared transition option resolves to a valid config and label', () => {
  assert.ok(TRANSITION_OPTIONS.length >= 10);
  for (const opt of TRANSITION_OPTIONS) {
    const cfg = getTransitionConfig(opt.value);
    assert.equal(cfg.id, opt.value);
    assert.equal(getTransitionLabel(opt.value), opt.label);
    if (opt.value === 'cut') {
      assert.equal(cfg.durationMs, 0);
      assert.equal(cfg.enterClass, '');
    } else {
      assert.ok(cfg.durationMs >= 500, `Expected duration >= 500ms for ${opt.value}`);
      assert.ok(cfg.enterClass.startsWith('animate-'), `Expected animate-* class for ${opt.value}`);
    }
  }
});

test('normalizeTransition falls back safely to crossfade for unknown values', () => {
  assert.equal(normalizeTransition('invalid-mode'), 'crossfade');
  assert.equal(normalizeTransition(undefined), 'crossfade');
  assert.equal(normalizeTransition('flip-3d'), 'flip-3d');
});

test('slide-left reverses direction smoothly when navigating backward', () => {
  const fwd = getTransitionConfig('slide-left', { direction: 'forward' });
  const back = getTransitionConfig('slide-left', { direction: 'backward' });
  assert.equal(fwd.enterClass, 'animate-slide-left');
  assert.equal(back.enterClass, 'animate-slide-right');
  assert.equal(back.exitClass, 'animate-slide-right-out');
});

test('ken-burns falls back to crossfade while 2.5D camera zoom is active', () => {
  const normal = getTransitionConfig('ken-burns', { isCameraZoomed: false });
  const zoomed = getTransitionConfig('ken-burns', { isCameraZoomed: true });
  assert.equal(normal.enterClass, 'animate-ken-burns-enter');
  assert.equal(zoomed.enterClass, 'animate-crossfade');
});
