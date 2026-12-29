import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ADJUSTMENTS,
  DEFAULT_SCRIM,
  type Slide,
} from '../types/studio';
import { createDefaultTextLayer } from '../data/demoProject';
import {
  buildSlideThumbSignature,
  createLruCache,
  resolveCanvasPadding,
  resolveOptimalCanvasDpr,
} from './performanceUtils';

function makeSlide(): Slide {
  return {
    id: 'slide-opt-1',
    title: 'Portada Optimizada',
    backgroundColor: '#090B0E',
    baseImageSrc: null,
    naturalWidth: 1920,
    naturalHeight: 1080,
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    scrim: { ...DEFAULT_SCRIM },
    retouchOps: [],
    layers: [createDefaultTextLayer('body', { id: 'txt-1', text: 'Hola mundo', x: 100, y: 120 })],
    script: [],
  };
}

test('resolveOptimalCanvasDpr clamps excessive mobile DPR and handles invalid values', () => {
  assert.equal(resolveOptimalCanvasDpr(3.5, true), 1.5);
  assert.equal(resolveOptimalCanvasDpr(3.5, false), 2.0);
  assert.equal(resolveOptimalCanvasDpr(1.0, true), 1.0);
  assert.equal(resolveOptimalCanvasDpr(1.0, false), 1.0);
  assert.equal(resolveOptimalCanvasDpr(1.75, false), 1.75);
  assert.equal(resolveOptimalCanvasDpr(1.75, true), 1.5);
  assert.equal(resolveOptimalCanvasDpr(0, false), 1);
  assert.equal(resolveOptimalCanvasDpr(-2, true), 1);
  assert.equal(resolveOptimalCanvasDpr(Number.NaN, true), 1);
});

test('resolveCanvasPadding adapts cleanly from small phones to desktop', () => {
  assert.equal(resolveCanvasPadding(360), 10);
  assert.equal(resolveCanvasPadding(479), 10);
  assert.equal(resolveCanvasPadding(480), 14);
  assert.equal(resolveCanvasPadding(767), 14);
  assert.equal(resolveCanvasPadding(768), 24);
  assert.equal(resolveCanvasPadding(1023), 24);
  assert.equal(resolveCanvasPadding(1024), 36);
  assert.equal(resolveCanvasPadding(1440), 36);
  assert.equal(resolveCanvasPadding(Number.NaN), 36);
});

test('createLruCache refreshes recency on get and evicts oldest entry past limit', () => {
  const cache = createLruCache<string, number>(3);
  cache.set('a', 1);
  cache.set('b', 2);
  cache.set('c', 3);
  assert.equal(cache.size(), 3);

  // Accessing 'a' makes it most-recently-used so 'b' should be evicted next.
  assert.equal(cache.get('a'), 1);
  cache.set('d', 4);
  assert.equal(cache.size(), 3);
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);
  assert.equal(cache.get('d'), 4);

  // Updating existing key keeps size bounded.
  cache.set('c', 30);
  assert.equal(cache.size(), 3);
  assert.equal(cache.get('c'), 30);

  assert.equal(cache.delete('a'), true);
  assert.equal(cache.delete('missing'), false);
  assert.equal(cache.size(), 2);

  cache.clear();
  assert.equal(cache.size(), 0);
  assert.equal(cache.get('c'), undefined);
});

test('buildSlideThumbSignature is deterministic and invalidates on visual edits', () => {
  const base = makeSlide();
  const baseSig = buildSlideThumbSignature(base);
  assert.equal(buildSlideThumbSignature(makeSlide()), baseSig);

  const movedLayer = makeSlide();
  movedLayer.layers[0] = { ...movedLayer.layers[0], x: 180 };
  assert.notEqual(buildSlideThumbSignature(movedLayer), baseSig);

  const movedY = makeSlide();
  movedY.layers[0] = { ...movedY.layers[0], y: 240 };
  assert.notEqual(buildSlideThumbSignature(movedY), baseSig);

  const editedText = makeSlide();
  if (editedText.layers[0].type === 'text') {
    editedText.layers[0] = { ...editedText.layers[0], text: 'Texto nuevo' };
  }
  assert.notEqual(buildSlideThumbSignature(editedText), baseSig);

  const editedScrim = makeSlide();
  editedScrim.scrim = { ...editedScrim.scrim, intensity: 75 };
  assert.notEqual(buildSlideThumbSignature(editedScrim), baseSig);

  const withBackdrop = makeSlide();
  withBackdrop.animatedBackdrop = { id: 'aurora-gold', speed: 1, intensity: 60 };
  assert.notEqual(buildSlideThumbSignature(withBackdrop), baseSig);
});
