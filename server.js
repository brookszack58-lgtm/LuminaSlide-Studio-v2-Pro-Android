import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const distDir = path.join(__dirname, 'dist');
const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE || process.env.RENDER ? '0.0.0.0' : '127.0.0.1';

app.use(express.json({ limit: '256kb' }));

// Lightweight in-memory WebRTC signaling rooms (10-min TTL) for Remote Camera QR pairing on web
const rtcRooms = new Map();
const RTC_ROOM_TTL_MS = 10 * 60 * 1000;

function cleanupRtcRooms() {
  const cutoff = Date.now() - RTC_ROOM_TTL_MS;
  for (const [id, room] of rtcRooms.entries()) {
    if (room.updatedAt < cutoff) rtcRooms.delete(id);
  }
}

function sanitizeRoom(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

app.post('/api/rtc-signal/:room/offer', (req, res) => {
  cleanupRtcRooms();
  const room = sanitizeRoom(req.params.room);
  const sdp = typeof req.body?.sdp === 'string' ? req.body.sdp : '';
  if (!room || !sdp) return res.status(400).json({ error: 'invalid_offer' });
  rtcRooms.set(room, { offer: sdp, answer: null, updatedAt: Date.now() });
  return res.json({ ok: true });
});

app.get('/api/rtc-signal/:room/offer', (req, res) => {
  cleanupRtcRooms();
  const room = sanitizeRoom(req.params.room);
  const entry = rtcRooms.get(room);
  if (!entry?.offer) return res.status(404).json({ error: 'offer_not_ready' });
  entry.updatedAt = Date.now();
  return res.json({ sdp: entry.offer });
});

app.post('/api/rtc-signal/:room/answer', (req, res) => {
  cleanupRtcRooms();
  const room = sanitizeRoom(req.params.room);
  const sdp = typeof req.body?.sdp === 'string' ? req.body.sdp : '';
  const entry = rtcRooms.get(room);
  if (!room || !sdp || !entry) return res.status(404).json({ error: 'room_not_found' });
  entry.answer = sdp;
  entry.updatedAt = Date.now();
  return res.json({ ok: true });
});

app.get('/api/rtc-signal/:room/answer', (req, res) => {
  cleanupRtcRooms();
  const room = sanitizeRoom(req.params.room);
  const entry = rtcRooms.get(room);
  if (!entry?.answer) return res.status(404).json({ error: 'answer_not_ready' });
  entry.updatedAt = Date.now();
  return res.json({ sdp: entry.answer });
});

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
