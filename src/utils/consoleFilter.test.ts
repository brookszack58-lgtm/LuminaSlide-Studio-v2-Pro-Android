import test from 'node:test';
import assert from 'node:assert/strict';
import { isBenignMediaPipeInfoLog } from './consoleFilter';

test('isBenignMediaPipeInfoLog matches MediaPipe/TFLite XNNPACK INFO messages', () => {
  assert.equal(
    isBenignMediaPipeInfoLog(['INFO: Created TensorFlow Lite XNNPACK delegate for CPU.']),
    true
  );
  assert.equal(
    isBenignMediaPipeInfoLog(['  INFO: Created TensorFlow Lite WebGL delegate for GPU.']),
    true
  );
  assert.equal(
    isBenignMediaPipeInfoLog(['INFO: Replacing 42 node(s) with delegate (TfLiteXNNPackDelegate).']),
    true
  );
});

test('isBenignMediaPipeInfoLog never swallows real runtime errors', () => {
  assert.equal(isBenignMediaPipeInfoLog(['TypeError: Cannot read properties of undefined']), false);
  assert.equal(isBenignMediaPipeInfoLog([new Error('Failed to fetch')]), false);
  assert.equal(isBenignMediaPipeInfoLog(['ERROR: TensorFlow Lite model failed to load']), false);
  assert.equal(isBenignMediaPipeInfoLog([]), false);
});
