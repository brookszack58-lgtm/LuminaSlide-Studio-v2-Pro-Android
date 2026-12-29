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

const indexHtml = path.join(targetDir, 'index.html');
const ocrDir = path.join(targetDir, 'ocr');

if (!fs.existsSync(indexHtml)) {
  console.error('Error: index.html missing after copy.');
  process.exit(1);
}

if (!fs.existsSync(ocrDir)) {
  console.warn('Warning: ocr/ directory not found in dist/; offline OCR assets may be missing.');
}

console.log(`Synced dist/ -> ${path.relative(root, targetDir)} (index.html + ocr=${fs.existsSync(ocrDir)})`);
