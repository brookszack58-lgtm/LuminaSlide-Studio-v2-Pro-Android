const MEDIAPIPE_INFO_PATTERNS: RegExp[] = [
  /(?:^|\s)INFO:\s*Created TensorFlow Lite XNNPACK delegate/i,
  /(?:^|\s)INFO:\s*Created TensorFlow Lite .*delegate/i,
  /(?:^|\s)INFO:\s*Initialized TensorFlow Lite/i,
  /(?:^|\s)INFO:\s*Replacing \d+ node\(s\) with delegate/i,
  /(?:^|\s)W\d{4}\s+\d{2}:\d{2}:\d{2}\.\d+.*gl_context/i,
  /(?:^|\s)I\d{4}\s+\d{2}:\d{2}:\d{2}\.\d+.*(gl_context|tflite|xnnpack|mediapipe)/i,
];

/**
 * MediaPipe / TensorFlow Lite WASM (Emscripten) routes C++ stderr messages—including
 * normal `INFO: Created TensorFlow Lite XNNPACK delegate for CPU.` notices—through
 * `console.error`. This predicate identifies those benign informational messages so
 * they can be logged via `console.info` instead of triggering runtime error overlays.
 */
export function isBenignMediaPipeInfoLog(args: unknown[]): boolean {
  if (!args || args.length === 0) return false;
  if (args.some((a) => a instanceof Error)) return false;
  return args.some(
    (a) => typeof a === 'string' && MEDIAPIPE_INFO_PATTERNS.some((pattern) => pattern.test(a))
  );
}

let routerInstalled = false;

export function installMediaPipeLogRouter(): void {
  if (routerInstalled || typeof console === 'undefined' || typeof console.error !== 'function') {
    return;
  }
  routerInstalled = true;
  const originalError = console.error.bind(console);
  const originalInfo =
    typeof console.info === 'function' ? console.info.bind(console) : console.log.bind(console);

  console.error = (...args: unknown[]) => {
    if (isBenignMediaPipeInfoLog(args)) {
      originalInfo(...args);
      return;
    }
    originalError(...args);
  };
}
