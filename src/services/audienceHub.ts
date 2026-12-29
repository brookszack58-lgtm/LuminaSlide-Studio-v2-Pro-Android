import { formatDuration, estimateSlideSeconds, type ProjectData } from '../types/studio';

export interface AudiencePollState {
  id: string;
  question: string;
  options: string[];
  counts: number[];
  open: boolean;
  showOnStage: boolean;
}

export interface AudienceQuestion {
  id: string;
  author: string;
  text: string;
  ts: number;
  answered: boolean;
  pinned: boolean;
}

export interface AudienceHubSnapshot {
  ok: boolean;
  ip: string;
  port: number;
  token: string;
  stageUrl: string;
  audienceUrl: string;
  handoutUrl: string;
  poll: AudiencePollState | null;
  questions: AudienceQuestion[];
}

export interface AudienceHubConnectionInfo {
  ok: boolean;
  ip: string;
  port: number;
  token: string;
  pin?: string;
  error?: string;
}

export interface ExternalDisplayStatus {
  available: boolean;
  active: boolean;
  displayCount: number;
  displayName: string;
}

export const POLL_PRESETS: Array<{ label: string; question: string; options: string[] }> = [
  {
    label: 'Opinión rápida',
    question: '¿Qué te parece esta propuesta?',
    options: ['Excelente, adelante', 'Me gusta con ajustes', 'Tengo dudas'],
  },
  {
    label: 'Elegir tema',
    question: '¿Qué tema profundizamos ahora?',
    options: ['Casos prácticos', 'Números y costos', 'Plan de acción'],
  },
  {
    label: 'Chequeo de claridad',
    question: '¿Todo claro hasta aquí?',
    options: ['Sí, todo claro', 'Repasar un punto', 'Tengo una pregunta'],
  },
];

export function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function createPollState(question: string, options: string[]): AudiencePollState {
  const cleanQ = question.trim() || '¿Cuál es tu opinión?';
  const cleanOpts = options.map((o) => o.trim()).filter(Boolean).slice(0, 6);
  const finalOpts = cleanOpts.length >= 2 ? cleanOpts : ['Sí', 'No'];
  return {
    id: `poll_${Date.now().toString(36)}`,
    question: cleanQ,
    options: finalOpts,
    counts: finalOpts.map(() => 0),
    open: true,
    showOnStage: true,
  };
}

export function computePollPercentages(counts: number[]): {
  total: number;
  percentages: number[];
} {
  const safe = counts.map((c) => (Number.isFinite(c) && c > 0 ? Math.round(c) : 0));
  const total = safe.reduce((acc, v) => acc + v, 0);
  if (total === 0) {
    return { total: 0, percentages: safe.map(() => 0) };
  }
  return {
    total,
    percentages: safe.map((c) => Math.round((c / total) * 100)),
  };
}

/**
 * Generates a self-contained, print-to-PDF-ready HTML handout for the audience QR hub.
 */
export function buildPresentationHandoutHtml(project: ProjectData): string {
  const totalSec = project.slides.reduce((sum, s) => sum + estimateSlideSeconds(s.script), 0);
  const safeProjectName = escapeHtml(project.name || 'Presentación');
  const slidesHtml = project.slides
    .map((slide, idx) => {
      const textItems = slide.layers
        .filter((l) => l.type === 'text' && l.visible && l.text.trim())
        .sort((a, b) => a.y - b.y)
        .map((l) => {
          if (l.type !== 'text') return '';
          const cleaned = l.text.trim();
          if (l.role === 'kicker' || l.role === 'chapter-tag') {
            return `<div class="kicker">${escapeHtml(cleaned)}</div>`;
          }
          if (l.role === 'title') {
            return `<h3>${escapeHtml(cleaned)}</h3>`;
          }
          if (l.role === 'kpi-stat') {
            return `<span class="kpi">${escapeHtml(cleaned)}</span>`;
          }
          if (l.role === 'quote' || l.role === 'minimal-quote') {
            return `<blockquote>${escapeHtml(cleaned)}</blockquote>`;
          }
          return `<p>${escapeHtml(cleaned).replace(/\n/g, '<br/>')}</p>`;
        })
        .join('\n');

      const scriptSummary = slide.script
        .map((p) => p.text.replace(/\[[^\]]+\]/g, '').trim())
        .filter(Boolean)
        .join(' ');

      return `
      <section class="slide-card">
        <div class="slide-head">
          <span class="num">${String(idx + 1).padStart(2, '0')}</span>
          <h2>${escapeHtml(slide.title || `Lámina ${idx + 1}`)}</h2>
        </div>
        <div class="slide-body">
          ${textItems || '<p class="muted">Contenido visual de la diapositiva.</p>'}
          ${
            scriptSummary
              ? `<div class="note"><strong>Resumen:</strong> ${escapeHtml(scriptSummary)}</div>`
              : ''
          }
        </div>
      </section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Resumen · ${safeProjectName}</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px 16px 48px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      background: #f4f6f9;
      color: #111827;
      line-height: 1.5;
    }
    .wrap { max-width: 780px; margin: 0 auto; }
    header {
      background: #0b0d12;
      color: #f8fafc;
      padding: 24px;
      border-radius: 16px;
      border-bottom: 4px solid #d4a853;
      margin-bottom: 20px;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }
    header h1 { margin: 0; font-size: 22px; letter-spacing: -0.02em; }
    header .meta { font-size: 13px; color: #cbd5e1; margin-top: 4px; }
    .print-btn {
      background: #d4a853;
      color: #0b0d12;
      border: 0;
      border-radius: 10px;
      padding: 10px 16px;
      font-weight: 700;
      font-size: 13px;
      cursor: pointer;
    }
    .slide-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 18px 20px;
      margin-bottom: 14px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .slide-head { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
    .num {
      display: inline-flex; align-items: center; justify-content: center;
      width: 28px; height: 28px; border-radius: 8px;
      background: #0b0d12; color: #d4a853; font-weight: 700; font-size: 12px;
    }
    .slide-head h2 { margin: 0; font-size: 17px; color: #0f172a; }
    .slide-body h3 { margin: 6px 0; font-size: 16px; color: #1e293b; }
    .slide-body p { margin: 6px 0; font-size: 14px; color: #334155; }
    .kicker { font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: #9a7026; font-weight: 700; }
    .kpi { display: inline-block; font-size: 18px; font-weight: 800; color: #0f172a; background: #fef3c7; padding: 2px 8px; border-radius: 6px; margin-right: 6px; }
    blockquote { margin: 8px 0; padding: 8px 12px; border-left: 3px solid #d4a853; background: #faf7f0; font-style: italic; color: #1f2937; }
    .note { margin-top: 10px; padding: 10px 12px; background: #f8fafc; border-radius: 8px; font-size: 13px; color: #475569; border: 1px solid #e2e8f0; }
    .muted { color: #94a3b8; font-style: italic; }
    footer { text-align: center; font-size: 12px; color: #64748b; margin-top: 24px; }
    @media print {
      body { background: #fff; padding: 0; }
      .print-btn { display: none; }
      header { background: #111827; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>${safeProjectName}</h1>
        <div class="meta">${project.slides.length} láminas · Duración estimada ${formatDuration(totalSec)}</div>
      </div>
      <button class="print-btn" onclick="window.print()">Guardar / Imprimir PDF</button>
    </header>
    ${slidesHtml}
    <footer>Generado con LuminaSlide Studio v2 Pro</footer>
  </div>
</body>
</html>`;
}
