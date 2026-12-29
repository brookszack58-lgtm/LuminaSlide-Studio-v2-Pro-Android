import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import JSZip from 'jszip';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_SCRIM,
  createId,
  type Slide,
} from '../types/studio';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ImportProgress {
  current: number;
  total: number;
  label: string;
}

function createSlideFromImage(
  title: string,
  dataUrl: string,
  naturalWidth: number,
  naturalHeight: number,
  scriptText?: string
): Slide {
  return {
    id: createId('slide'),
    title,
    backgroundColor: '#0B0E14',
    baseImageSrc: dataUrl,
    naturalWidth,
    naturalHeight,
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    scrim: { ...DEFAULT_SCRIM },
    retouchOps: [],
    layers: [],
    script: scriptText
      ? scriptText
          .split(/\n+/)
          .map((t) => t.trim())
          .filter(Boolean)
          .map((text) => ({ id: createId('p'), text }))
      : [
          {
            id: createId('p'),
            text: 'Presenta la idea central de esta lámina de forma directa. [Pausa 2s]',
          },
        ],
  };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function getImageDimensions(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = reject;
    img.src = dataUrl;
  });
}

/**
 * Import PDF pages (e.g., exported from NotebookLM) into 1920x1080 high-resolution slides.
 */
export async function importPdfFile(
  file: File,
  onProgress?: (p: ImportProgress) => void
): Promise<Slide[]> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const total = pdf.numPages;
  const slides: Slide[] = [];

  const baseName = file.name.replace(/\.pdf$/i, '');

  for (let i = 1; i <= total; i++) {
    onProgress?.({
      current: i,
      total,
      label: `Convirtiendo página ${i} de ${total} del PDF...`,
    });

    const page = await pdf.getPage(i);
    const viewportBase = page.getViewport({ scale: 1 });
    const scale = Math.min(
      3.5,
      Math.max(CANVAS_WIDTH / viewportBase.width, CANVAS_HEIGHT / viewportBase.height)
    );
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport }).promise;

    // Fit sharply into 1920x1080 JPEG to keep IndexedDB nimble & exports HD
    const outCanvas = document.createElement('canvas');
    outCanvas.width = CANVAS_WIDTH;
    outCanvas.height = CANVAS_HEIGHT;
    const octx = outCanvas.getContext('2d')!;
    octx.fillStyle = '#0B0E14';
    octx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    const fitScale = Math.min(CANVAS_WIDTH / canvas.width, CANVAS_HEIGHT / canvas.height);
    const dw = canvas.width * fitScale;
    const dh = canvas.height * fitScale;
    octx.drawImage(canvas, (CANVAS_WIDTH - dw) / 2, (CANVAS_HEIGHT - dh) / 2, dw, dh);

    const dataUrl = outCanvas.toDataURL('image/jpeg', 0.92);
    slides.push(
      createSlideFromImage(
        `${baseName} · Lámina ${i}`,
        dataUrl,
        CANVAS_WIDTH,
        CANVAS_HEIGHT
      )
    );
  }

  return slides;
}

/**
 * Import multiple PNG, JPG, or WEBP images in natural numeric order.
 */
export async function importImageFiles(
  files: File[],
  onProgress?: (p: ImportProgress) => void
): Promise<Slide[]> {
  const sorted = [...files].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  );
  const slides: Slide[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const file = sorted[i];
    onProgress?.({
      current: i + 1,
      total: sorted.length,
      label: `Cargando imagen ${i + 1} de ${sorted.length}: ${file.name}`,
    });

    const dataUrl = await readFileAsDataUrl(file);
    const dims = await getImageDimensions(dataUrl);
    const cleanTitle = file.name.replace(/\.[^.]+$/, '');
    slides.push(createSlideFromImage(cleanTitle, dataUrl, dims.width, dims.height));
  }

  return slides;
}

function getMimeFromExt(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'bmp') return 'image/bmp';
  return 'image/jpeg';
}

function extractTextFromNotesXml(xmlText: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const paragraphs = Array.from(doc.getElementsByTagName('a:p'));
  const lines = paragraphs
    .map((p) =>
      Array.from(p.getElementsByTagName('a:t'))
        .map((t) => t.textContent || '')
        .join('')
        .trim()
    )
    .filter((line) => line.length > 0 && !/^\d+$/.test(line));
  return lines.join('\n');
}

/**
 * Import a .pptx archive using JSZip. Reads slide order from presentation.xml + rels,
 * picks the primary embedded slide image (plus speaker notes when present),
 * and falls back gracefully to natural-sorted ppt/media/* images.
 */
export async function importPptxFile(
  file: File,
  onProgress?: (p: ImportProgress) => void
): Promise<Slide[]> {
  onProgress?.({ current: 1, total: 100, label: 'Abriendo archivo PowerPoint (.pptx)...' });
  const buf = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buf);
  const baseName = file.name.replace(/\.pptx$/i, '');

  const imageExtRe = /\.(png|jpe?g|webp|gif|bmp)$/i;
  const parser = new DOMParser();

  // Attempt ordered slide extraction via presentation.xml
  const orderedSlidePaths: string[] = [];
  const presXmlFile = zip.file('ppt/presentation.xml');
  const presRelsFile = zip.file('ppt/_rels/presentation.xml.rels');

  if (presXmlFile && presRelsFile) {
    try {
      const presXml = await presXmlFile.async('text');
      const presRels = await presRelsFile.async('text');
      const presDoc = parser.parseFromString(presXml, 'application/xml');
      const relsDoc = parser.parseFromString(presRels, 'application/xml');

      const relMap = new Map<string, string>();
      Array.from(relsDoc.getElementsByTagName('Relationship')).forEach((el) => {
        const id = el.getAttribute('Id');
        const target = el.getAttribute('Target');
        if (id && target) {
          relMap.set(id, target.replace(/^\//, '').replace(/^ppt\//, ''));
        }
      });

      const sldIds = Array.from(presDoc.getElementsByTagName('p:sldId'));
      for (const sld of sldIds) {
        const rId = sld.getAttribute('r:id') || sld.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
        if (rId && relMap.has(rId)) {
          orderedSlidePaths.push(`ppt/${relMap.get(rId)!}`);
        }
      }
    } catch {
      // Fallback below
    }
  }

  // Fallback list of slide XML files if presentation.xml parsing yielded nothing
  if (orderedSlidePaths.length === 0) {
    Object.keys(zip.files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .forEach((k) => orderedSlidePaths.push(k));
  }

  const slides: Slide[] = [];
  const usedMedia = new Set<string>();

  for (let i = 0; i < orderedSlidePaths.length; i++) {
    const slidePath = orderedSlidePaths[i];
    const relPath = slidePath.replace('ppt/slides/', 'ppt/slides/_rels/') + '.rels';
    onProgress?.({
      current: i + 1,
      total: orderedSlidePaths.length,
      label: `Extrayendo diapositiva ${i + 1} de ${orderedSlidePaths.length}...`,
    });

    const relFile = zip.file(relPath);
    if (!relFile) continue;

    const relXml = await relFile.async('text');
    const relDoc = parser.parseFromString(relXml, 'application/xml');
    const relationships = Array.from(relDoc.getElementsByTagName('Relationship'));

    // Find speaker notes if available
    let notesText = '';
    const notesRel = relationships.find((r) => (r.getAttribute('Type') || '').includes('notesSlide'));
    if (notesRel) {
      const target = notesRel.getAttribute('Target') || '';
      const resolved = target.replace(/^\.\.\//, 'ppt/').replace(/^\//, '');
      const notesFile = zip.file(resolved);
      if (notesFile) {
        notesText = extractTextFromNotesXml(await notesFile.async('text'));
      }
    }

    // Collect image targets referenced by this slide and pick the largest (likely full-slide image)
    const imageTargets = relationships
      .filter((r) => {
        const target = r.getAttribute('Target') || '';
        return (r.getAttribute('Type') || '').includes('/image') && imageExtRe.test(target);
      })
      .map((r) => {
        const raw = r.getAttribute('Target') || '';
        return raw.replace(/^\.\.\//, 'ppt/').replace(/^\//, '');
      })
      .filter((p) => Boolean(zip.file(p)));

    if (imageTargets.length === 0) continue;

    let bestTarget = imageTargets[0];
    let bestSize = 0;
    for (const t of imageTargets) {
      const u8 = await zip.file(t)!.async('uint8array');
      if (u8.byteLength > bestSize) {
        bestSize = u8.byteLength;
        bestTarget = t;
      }
    }

    usedMedia.add(bestTarget);
    const b64 = await zip.file(bestTarget)!.async('base64');
    const dataUrl = `data:${getMimeFromExt(bestTarget)};base64,${b64}`;
    const dims = await getImageDimensions(dataUrl);

    slides.push(
      createSlideFromImage(
        `${baseName} · Lámina ${i + 1}`,
        dataUrl,
        dims.width,
        dims.height,
        notesText || undefined
      )
    );
  }

  // Fallback if slides referenced no images (or unusual PPTX structure): grab ppt/media/*
  if (slides.length === 0) {
    const mediaPaths = Object.keys(zip.files)
      .filter((k) => /^ppt\/media\//i.test(k) && imageExtRe.test(k))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    for (let i = 0; i < mediaPaths.length; i++) {
      const mp = mediaPaths[i];
      onProgress?.({
        current: i + 1,
        total: mediaPaths.length,
        label: `Extrayendo recurso ${i + 1} de ${mediaPaths.length}...`,
      });
      const b64 = await zip.file(mp)!.async('base64');
      const dataUrl = `data:${getMimeFromExt(mp)};base64,${b64}`;
      const dims = await getImageDimensions(dataUrl);
      slides.push(
        createSlideFromImage(`${baseName} · Imagen ${i + 1}`, dataUrl, dims.width, dims.height)
      );
    }
  }

  if (slides.length === 0) {
    throw new Error('No se encontraron imágenes dentro de este archivo .pptx.');
  }

  return slides;
}

export async function importAnyFiles(
  fileList: FileList | File[],
  onProgress?: (p: ImportProgress) => void
): Promise<Slide[]> {
  const files = Array.from(fileList);
  const results: Slide[] = [];
  const images: File[] = [];

  for (const file of files) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.pdf') || file.type === 'application/pdf') {
      results.push(...(await importPdfFile(file, onProgress)));
    } else if (name.endsWith('.pptx')) {
      results.push(...(await importPptxFile(file, onProgress)));
    } else if (file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(name)) {
      images.push(file);
    }
  }

  if (images.length > 0) {
    results.push(...(await importImageFiles(images, onProgress)));
  }

  return results;
}
