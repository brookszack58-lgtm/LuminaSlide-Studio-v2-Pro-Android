import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const targetDir = path.join(root, 'android', 'app', 'src', 'main', 'assets', 'www');

if (!fs.existsSync(distDir)) {
  console.error('Error: dist/ not found. Run "bun run build" first.');
  process.exit(1);
}

fs.rmSync(targetDir, { recursive: true, force: true });
fs.mkdirSync(targetDir, { recursive: true });
fs.cpSync(distDir, targetDir, { recursive: true });
fs.rmSync(path.join(targetDir, 'assets', 'aistudio'), { recursive: true, force: true });

const indexHtml = path.join(targetDir, 'index.html');
const ocrDir = path.join(targetDir, 'ocr');
const mpWasm = path.join(targetDir, 'mediapipe/wasm/vision_wasm_internal.wasm');
const mpFace = path.join(targetDir, 'mediapipe/models/face_landmarker.task');
const mpSeg = path.join(targetDir, 'mediapipe/models/selfie_segmenter_landscape.tflite');
const mediapipeOk = fs.existsSync(mpWasm) && fs.existsSync(mpFace) && fs.existsSync(mpSeg);

if (!fs.existsSync(indexHtml)) {
  console.error('Error: index.html missing after copy.');
  process.exit(1);
}

if (!fs.existsSync(ocrDir)) {
  console.warn('Warning: ocr/ directory not found in dist/; offline OCR assets may be missing.');
}

if (!mediapipeOk) {
  console.warn('Warning: offline MediaPipe assets missing (wasm/face/seg).');
}

console.log(
  `Synced dist/ -> ${path.relative(root, targetDir)} (index.html + ocr=${fs.existsSync(ocrDir)} + mediapipe=${mediapipeOk})`
);
