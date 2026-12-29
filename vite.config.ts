import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const MIME_MAP: Record<string, string> = {
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.gz': 'application/octet-stream',
  '.task': 'application/octet-stream',
  '.tflite': 'application/octet-stream',
};

function ocrStaticPlugin(): Plugin {
  const root = process.cwd();
  const routes: Array<{ prefix: string; dir: string }> = [
    { prefix: '/ocr/worker/', dir: path.join(root, 'node_modules/tesseract.js/dist') },
    { prefix: '/ocr/core/', dir: path.join(root, 'node_modules/tesseract.js-core') },
    {
      prefix: '/ocr/lang/',
      dir: path.join(root, 'node_modules/@tesseract.js-data/spa/4.0.0_best_int'),
    },
    {
      prefix: '/mediapipe/wasm/',
      dir: path.join(root, 'node_modules/@mediapipe/tasks-vision/wasm'),
    },
  ];

  return {
    name: 'luminaslide-ocr-static',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = (req.url || '').split('?')[0];
        const match = routes.find((r) => rawUrl.startsWith(r.prefix));
        if (!match) return next();
        const rel = rawUrl.slice(match.prefix.length);
        const target = path.resolve(match.dir, rel);
        if (!target.startsWith(path.resolve(match.dir)) || !fs.existsSync(target)) {
          return next();
        }
        const ext = path.extname(target).toLowerCase();
        res.setHeader('Content-Type', MIME_MAP[ext] || 'application/octet-stream');
        fs.createReadStream(target).pipe(res);
      });
    },
    closeBundle() {
      const distDir = path.join(root, 'dist');
      const copySafe = (src: string, dest: string) => {
        if (!fs.existsSync(src)) return;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(src, dest);
      };
      copySafe(
        path.join(root, 'node_modules/tesseract.js/dist/worker.min.js'),
        path.join(distDir, 'ocr/worker/worker.min.js')
      );
      for (const f of [
        'tesseract-core-simd-lstm.wasm.js',
        'tesseract-core-simd-lstm.wasm',
        'tesseract-core-lstm.wasm.js',
        'tesseract-core-lstm.wasm',
      ]) {
        copySafe(
          path.join(root, 'node_modules/tesseract.js-core', f),
          path.join(distDir, 'ocr/core', f)
        );
      }
      copySafe(
        path.join(root, 'node_modules/@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz'),
        path.join(distDir, 'ocr/lang/spa.traineddata.gz')
      );
      // Copy ONLY the minimal MediaPipe vision WASM runtime (skip ~50MB mask_tracker/module variants)
      for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
        copySafe(
          path.join(root, 'node_modules/@mediapipe/tasks-vision/wasm', f),
          path.join(distDir, 'mediapipe/wasm', f)
        );
      }
    },
  };
}

const emptyShimPath = path.resolve(process.cwd(), 'src/shims/empty.ts');

export default defineConfig({
  plugins: [react(), tailwindcss(), ocrStaticPlugin()],
  resolve: {
    alias: {
      fs: emptyShimPath,
      'node:fs': emptyShimPath,
      path: emptyShimPath,
      'node:path': emptyShimPath,
      os: emptyShimPath,
      'node:os': emptyShimPath,
      https: emptyShimPath,
      'node:https': emptyShimPath,
    },
  },
  optimizeDeps: {
    include: ['konva', 'react-konva', 'pptxgenjs', 'jszip', 'jspdf', 'tesseract.js'],
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('/react/') || id.includes('/react-dom/')) return 'vendor-react';
          if (id.includes('/konva/') || id.includes('/react-konva/')) return 'vendor-konva';
          if (id.includes('/pdfjs-dist/') || id.includes('/jspdf/') || id.includes('/html2canvas/')) {
            return 'vendor-pdf';
          }
          if (id.includes('/pptxgenjs/') || id.includes('/jszip/') || id.includes('/mammoth/')) {
            return 'vendor-pptx';
          }
          if (id.includes('/@mediapipe/') || id.includes('/tesseract.js')) return 'vendor-ai';
          if (id.includes('/lucide-react/')) return 'vendor-icons';
          return undefined;
        },
      },
    },
  },
});
