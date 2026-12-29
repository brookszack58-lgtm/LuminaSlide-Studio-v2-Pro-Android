import test from 'node:test';
import assert from 'node:assert/strict';
import { FONT_OPTIONS, type TextRole } from '../types/studio';
import { STYLE_PRESETS } from '../services/imagePipeline';
import {
  getShapePolygonPoints,
  isPolygonShape,
  POLYGON_SHAPE_KINDS,
} from './shapeGeometry';
import { createDefaultTextLayer } from '../data/demoProject';

test('FONT_OPTIONS includes 29 bundled editorial fonts with valid category groups', () => {
  assert.equal(FONT_OPTIONS.length, 29);
  const validGroups = new Set(['serif', 'display', 'sans', 'script']);
  const values = new Set(FONT_OPTIONS.map((f) => f.value));
  for (const f of FONT_OPTIONS) {
    assert.ok(validGroups.has(f.group), `invalid group for ${f.value}: ${f.group}`);
  }
  for (const name of [
    'Bebas Neue',
    'Oswald',
    'Abril Fatface',
    'DM Serif Display',
    'Lora',
    'Poppins',
    'Plus Jakarta Sans',
    'Caveat',
    'Bodoni Moda',
    'Fraunces',
    'Merriweather',
    'Libre Baskerville',
    'Prata',
    'Italiana',
    'Yeseva One',
    'Syne',
    'Anton',
    'Outfit',
    'Raleway',
    'Great Vibes',
    'Dancing Script',
  ]) {
    assert.ok(values.has(name), `missing font option: ${name}`);
  }
});

test('STYLE_PRESETS includes 16 visual presets preserving obsidiana-oro and adding 10 new styles', () => {
  assert.equal(STYLE_PRESETS.length, 16);
  const ids = new Set(STYLE_PRESETS.map((p) => p.id));
  assert.ok(ids.has('obsidiana-oro'));
  for (const id of [
    'esmeralda-ejecutivo',
    'marfil-revista',
    'zafiro-conferencia',
    'terracota-calida',
    'plata-monocromo',
    'atardecer-ambar',
    'grafito-tech',
    'bosque-sereno',
    'carmesi-escena',
    'luz-dia-nitida',
  ] as const) {
    assert.ok(ids.has(id), `missing preset: ${id}`);
  }
  for (const preset of STYLE_PRESETS) {
    assert.ok(preset.swatch.includes('gradient'), `invalid swatch for ${preset.id}`);
    assert.ok(preset.name.length > 0 && preset.subtitle.length > 0);
  }
});

test('getShapePolygonPoints returns valid coordinates strictly inside [0..w, 0..h] for all 7 polygon shapes', () => {
  assert.equal(POLYGON_SHAPE_KINDS.length, 7);
  assert.equal(isPolygonShape('rect'), false);
  assert.equal(isPolygonShape('circle'), false);

  for (const kind of POLYGON_SHAPE_KINDS) {
    assert.equal(isPolygonShape(kind), true);
    const pts = getShapePolygonPoints(kind, 240, 120);
    assert.ok(pts.length >= 6 && pts.length % 2 === 0, `invalid points for ${kind}`);
    for (let i = 0; i < pts.length; i += 2) {
      assert.ok(pts[i] >= 0 && pts[i] <= 240, `x out of bounds for ${kind}: ${pts[i]}`);
      assert.ok(pts[i + 1] >= 0 && pts[i + 1] <= 120, `y out of bounds for ${kind}: ${pts[i + 1]}`);
    }
  }
});

test('createDefaultTextLayer supports all 15 editorial text roles including v2.4.1 templates', () => {
  const roles: TextRole[] = [
    'title',
    'subtitle',
    'giant-anchor',
    'quote',
    'paragraph-num',
    'kicker',
    'kpi-stat',
    'callout',
    'lower-third',
    'signature',
    'chapter-tag',
    'minimal-quote',
    'bullet-list',
    'impact-banner',
    'body',
  ];
  for (const role of roles) {
    const layer = createDefaultTextLayer(role);
    assert.equal(layer.role, role);
    assert.ok(layer.text.length > 0);
    assert.ok(layer.fontSize >= 14);
  }
  assert.equal(createDefaultTextLayer('kpi-stat').fontFamily, 'Bebas Neue');
  assert.equal(createDefaultTextLayer('kicker').bgEnabled, true);
  assert.equal(createDefaultTextLayer('callout').bgEnabled, true);
  assert.equal(createDefaultTextLayer('signature').fontFamily, 'Great Vibes');
  assert.equal(createDefaultTextLayer('minimal-quote').fontFamily, 'Bodoni Moda');
  assert.equal(createDefaultTextLayer('impact-banner').fontFamily, 'Anton');
  assert.equal(createDefaultTextLayer('chapter-tag').fontFamily, 'Italiana');
});
