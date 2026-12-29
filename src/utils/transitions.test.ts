import test from 'node:test';
import assert from 'node:assert/strict';
import { TRANSITION_OPTIONS } from '../types/studio';
import {
  getTransitionConfig,
  getTransitionLabel,
  normalizeTransition,
} from './transitions';

test('every declared transition option resolves to a valid config and label', () => {
  assert.equal(TRANSITION_OPTIONS.length, 21);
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
  assert.equal(normalizeTransition('cube-3d'), 'cube-3d');
});

test('directional transitions reverse smoothly when navigating backward', () => {
  const fwd = getTransitionConfig('slide-left', { direction: 'forward' });
  const back = getTransitionConfig('slide-left', { direction: 'backward' });
  assert.equal(fwd.enterClass, 'animate-slide-left');
  assert.equal(back.enterClass, 'animate-slide-right');
  assert.equal(back.exitClass, 'animate-slide-right-out');

  assert.equal(getTransitionConfig('push-left', { direction: 'backward' }).enterClass, 'animate-push-right');
  assert.equal(getTransitionConfig('cover-left', { direction: 'backward' }).enterClass, 'animate-cover-right');
  assert.equal(getTransitionConfig('cube-3d', { direction: 'backward' }).enterClass, 'animate-cube-3d-back');
  assert.equal(getTransitionConfig('curtain-wipe', { direction: 'backward' }).enterClass, 'animate-curtain-wipe-back');
  assert.equal(getTransitionConfig('diagonal-wipe', { direction: 'backward' }).enterClass, 'animate-diagonal-wipe-back');
});

test('ken-burns falls back to crossfade while 2.5D camera zoom is active', () => {
  const normal = getTransitionConfig('ken-burns', { isCameraZoomed: false });
  const zoomed = getTransitionConfig('ken-burns', { isCameraZoomed: true });
  assert.equal(normal.enterClass, 'animate-ken-burns-enter');
  assert.equal(zoomed.enterClass, 'animate-crossfade');
});
