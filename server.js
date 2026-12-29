import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const distDir = path.join(__dirname, 'dist');
const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE || process.env.RENDER ? '0.0.0.0' : '127.0.0.1';

// Same-origin offline OCR assets (Tesseract.js v6 worker, WASM core & Spanish model)
app.use(
  '/ocr/worker',
  express.static(path.join(__dirname, 'node_modules/tesseract.js/dist'), { maxAge: '7d' })
);
app.use(
  '/ocr/core',
  express.static(path.join(__dirname, 'node_modules/tesseract.js-core'), { maxAge: '7d' })
);
app.use(
  '/ocr/lang',
  express.static(path.join(__dirname, 'node_modules/@tesseract.js-data/spa/4.0.0_best_int'), {
    maxAge: '7d',
  })
);

app.use(
  express.static(distDir, {
    maxAge: '1h',
    setHeaders(res, filePath) {
      if (filePath.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
    },
  })
);

app.get(/.*/, (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(path.join(distDir, 'index.html'));
});

app.listen(port, host, () => {
  console.log(`LuminaSlide Studio v2 listening on http://localhost:${port}`);
});
