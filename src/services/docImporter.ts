import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  DEFAULT_ADJUSTMENTS,
  DEFAULT_SCRIM,
  createId,
  type Slide,
  type SlideLayer,
} from '../types/studio';
import { createDefaultTextLayer } from '../data/demoProject';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface DocSection {
  heading: string;
  bullets: string[];
  fullParagraphs: string[];
}

/**
 * Extracts readable text from .txt, .md, .csv, .json, .docx, or .pdf files completely locally.
 */
export async function extractDocumentText(
  file: File
): Promise<{ title: string; rawText: string }> {
  const name = file.name;
  const lower = name.toLowerCase();
  const title = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Documentación';

  if (lower.endsWith('.docx')) {
    const buf = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(buf);
    const docXml = zip.file('word/document.xml');
    if (!docXml) {
      throw new Error('No se encontró contenido legible dentro del archivo .docx.');
    }
    const xmlStr = await docXml.async('text');
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlStr, 'application/xml');
    const paragraphs = Array.from(xmlDoc.getElementsByTagName('w:p'));
    const lines: string[] = [];

    for (const p of paragraphs) {
      const text = Array.from(p.getElementsByTagName('w:t'))
        .map((t) => t.textContent || '')
        .join('')
        .trim();
      if (!text) continue;

      const styleEl = p.getElementsByTagName('w:pStyle')[0];
      const styleVal = (styleEl?.getAttribute('w:val') || '').toLowerCase();
      const isHeading =
        styleVal.includes('heading') ||
        styleVal.includes('titulo') ||
        styleVal.includes('title');

      if (isHeading) {
        lines.push(`# ${text}`);
      } else {
        lines.push(text);
      }
    }

    return { title, rawText: lines.join('\n\n') };
  }

  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    const pagesText: string[] = [];

    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      let pageStr = '';
      for (const item of tc.items) {
        if ('str' in item) {
          pageStr += item.str;
          pageStr += item.hasEOL ? '\n' : ' ';
        }
      }
      const clean = pageStr.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      if (clean) {
        pagesText.push(clean);
      }
    }

    return { title, rawText: pagesText.join('\n\n') };
  }

  const rawText = await file.text();
  return { title, rawText };
}

function isLikelyHeading(line: string): boolean {
  const t = line.trim();
  if (!t || t.length > 90) return false;
  if (/^#{1,3}\s+/.test(t)) return true;
  // Short ALL-CAPS heading line (with at least 3 letters)
  const letters = (t.match(/[a-záéíóúüñA-ZÁÉÍÓÚÜÑ]/g) || []).length;
  if (letters >= 4 && t.length <= 68 && t === t.toUpperCase() && !/[.;,]$/.test(t)) {
    return true;
  }
  // Ends with colon and is short
  if (t.length <= 54 && /:$/.test(t) && t.split(/\s+/).length <= 8) {
    return true;
  }
  return false;
}

function cleanHeading(line: string): string {
  return line
    .trim()
    .replace(/^#{1,3}\s+/, '')
    .replace(/:$/, '')
    .trim();
}

function stripBulletPrefix(line: string): string {
  return line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim();
}

/**
 * Splits raw documentation text into structured slide sections.
 */
export function parseTextIntoSections(
  rawText: string,
  fallbackTitle = 'Nueva Presentación'
): DocSection[] {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const rawLines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const hasExplicitHeadings = rawLines.some((l) => isLikelyHeading(l));
  const sections: DocSection[] = [];

  if (hasExplicitHeadings) {
    let current: DocSection | null = null;
    for (const line of rawLines) {
      if (isLikelyHeading(line)) {
        if (current && (current.heading || current.fullParagraphs.length > 0)) {
          sections.push(current);
        }
        current = {
          heading: cleanHeading(line),
          bullets: [],
          fullParagraphs: [],
        };
      } else {
        if (!current) {
          current = { heading: fallbackTitle, bullets: [], fullParagraphs: [] };
        }
        const cleaned = stripBulletPrefix(line);
        if (cleaned) {
          current.fullParagraphs.push(cleaned);
          if (current.bullets.length < 3) {
            current.bullets.push(
              cleaned.length > 140 ? `${cleaned.slice(0, 137).trim()}…` : cleaned
            );
          }
        }
      }
    }
    if (current && (current.heading || current.fullParagraphs.length > 0)) {
      sections.push(current);
    }
  } else {
    // Group by blank-line paragraphs (2–3 paragraphs per slide section)
    const paragraphs = normalized
      .split(/\n{2,}/)
      .flatMap((chunk) =>
        chunk.length > 360 ? chunk.split('\n') : [chunk.replace(/\n+/g, ' ')]
      )
      .map((p) => stripBulletPrefix(p))
      .filter(Boolean);

    const chunkSize = 2;
    for (let i = 0; i < paragraphs.length; i += chunkSize) {
      const slice = paragraphs.slice(i, i + chunkSize);
      const firstSentence = slice[0].split(/[.!?]/)[0].trim();
      const heading =
        firstSentence.length > 4 && firstSentence.length <= 62
          ? firstSentence
          : `${fallbackTitle} · ${Math.floor(i / chunkSize) + 1}`;
      sections.push({
        heading,
        bullets: slice.map((p) =>
          p.length > 140 ? `${p.slice(0, 137).trim()}…` : p
        ),
        fullParagraphs: slice,
      });
    }
  }

  return sections.filter(
    (s) => s.heading.trim().length > 0 || s.fullParagraphs.length > 0
  );
}

/**
 * Turns structured DocSections into clean, ready-to-present 1920x1080 editorial slides
 * with title, gold divider, concise key points, and full prose in the presenter script.
 */
export function buildSlidesFromDocSections(sections: DocSection[]): Slide[] {
  return sections.map((sec, idx) => {
    const layers: SlideLayer[] = [
      {
        id: createId('shp'),
        type: 'shape',
        shapeKind: 'divider',
        name: 'Acento dorado',
        x: 150,
        y: 196,
        width: 112,
        height: 4,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        blendMode: 'source-over',
        buildStep: 0,
        fill: '#D4A853',
        fillOpacity: 1,
        stroke: '#D4A853',
        strokeWidth: 0,
        cornerRadius: 2,
      },
      createDefaultTextLayer('title', {
        name: 'Título de sección',
        text: sec.heading || `Sección ${idx + 1}`,
        x: 150,
        y: 230,
        width: 1580,
        fontFamily: 'Playfair Display',
        fontSize: sec.heading.length > 46 ? 68 : 82,
        fontWeight: 700,
        color: '#F8FAFC',
        lineHeight: 1.1,
        shadowEnabled: false,
      }),
    ];

    const startY = sec.heading.length > 34 ? 460 : 410;
    const bullets = sec.bullets.slice(0, 3);
    bullets.forEach((b, bIdx) => {
      const y = startY + bIdx * 145;
      layers.push(
        createDefaultTextLayer('paragraph-num', {
          badgeNumber: bIdx + 1,
          x: 150,
          y: y + 4,
          width: 68,
          fontSize: 32,
          bgPadding: 12,
          bgColor: '#D4A853',
          color: '#090B0E',
          buildStep: 0,
        }),
        createDefaultTextLayer('subtitle', {
          name: `Punto ${bIdx + 1}`,
          text: b,
          x: 244,
          y,
          width: 1460,
          fontFamily: 'Inter',
          fontSize: 34,
          fontWeight: 400,
          color: '#CBD5E1',
          lineHeight: 1.32,
          shadowEnabled: false,
          buildStep: 0,
        })
      );
    });

    const script =
      sec.fullParagraphs.length > 0
        ? sec.fullParagraphs.map((text) => ({ id: createId('p'), text }))
        : [{ id: createId('p'), text: sec.heading }];

    return {
      id: createId('slide'),
      title: sec.heading.slice(0, 42) || `Lámina ${idx + 1}`,
      backgroundColor: '#0D1118',
      baseImageSrc: null,
      naturalWidth: 1920,
      naturalHeight: 1080,
      adjustments: { ...DEFAULT_ADJUSTMENTS },
      scrim: { ...DEFAULT_SCRIM },
      retouchOps: [],
      layers,
      script,
    };
  });
}
