import PptxGenJS from 'pptxgenjs';
import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  estimateSlideSeconds,
  formatDuration,
  type ProjectData,
  type ShapeLayer,
  type Slide,
  type TextLayer,
} from '../types/studio';
import { loadImageCached, renderBackgroundPlateCanvas } from './imagePipeline';
import { drawAnimatedBackdrop } from './animatedBackdrops';
import { saveBlobCrossPlatform } from '../utils/nativeBridge';
import { getShapePolygonPoints, isPolygonShape } from '../utils/shapeGeometry';

function stripHash(hex: string): string {
  return (hex || 'FFFFFF').replace(/^#/, '').slice(0, 6).toUpperCase();
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = stripHash(hex);
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const rawParagraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of rawParagraphs) {
    if (para === '') {
      lines.push('');
      continue;
    }
    const words = para.split(' ');
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function drawTextLayerToCtx(ctx: CanvasRenderingContext2D, layer: TextLayer) {
  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.globalCompositeOperation = (layer.blendMode || 'source-over') as GlobalCompositeOperation;
  ctx.translate(layer.x, layer.y);
  ctx.rotate((layer.rotation * Math.PI) / 180);

  const fontSpec = `${layer.fontStyle} ${layer.fontWeight} ${layer.fontSize}px "${layer.fontFamily}", sans-serif`;
  ctx.font = fontSpec;
  ctx.textBaseline = 'top';

  const pad = layer.bgEnabled ? layer.bgPadding : 0;
  const contentWidth = Math.max(24, layer.width - pad * 2);
  const displayText = layer.uppercase ? layer.text.toUpperCase() : layer.text;

  if ('letterSpacing' in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${layer.letterSpacing}px`;
  }

  const lines = wrapTextLines(ctx, displayText, contentWidth);
  const lineH = layer.fontSize * (layer.lineHeight || 1.2);
  const totalHeight = lines.length * lineH + pad * 2;

  if (layer.bgEnabled) {
    drawRoundedRectPath(ctx, 0, 0, layer.width, totalHeight, layer.bgRadius);
    ctx.fillStyle = hexToRgba(layer.bgColor, layer.bgOpacity);
    ctx.fill();
    if (layer.bgBorderWidth > 0) {
      ctx.strokeStyle = layer.bgBorderColor;
      ctx.lineWidth = layer.bgBorderWidth;
      ctx.stroke();
    }
  }

  if (layer.shadowEnabled) {
    ctx.shadowColor = layer.shadowColor;
    ctx.shadowBlur = layer.shadowBlur;
    ctx.shadowOffsetX = layer.shadowOffsetX;
    ctx.shadowOffsetY = layer.shadowOffsetY;
  }

  ctx.textAlign = layer.align;
  const anchorX =
    layer.align === 'center'
      ? layer.width / 2
      : layer.align === 'right'
        ? layer.width - pad
        : pad;

  lines.forEach((line, idx) => {
    const ty = pad + idx * lineH;
    if (layer.outlineEnabled && layer.outlineWidth > 0) {
      ctx.strokeStyle = layer.outlineColor;
      ctx.lineWidth = layer.outlineWidth * 2;
      ctx.lineJoin = 'round';
      ctx.strokeText(line, anchorX, ty);
    }
    ctx.fillStyle = layer.color;
    ctx.fillText(line, anchorX, ty);
  });

  ctx.restore();
}

function drawShapeLayerToCtx(ctx: CanvasRenderingContext2D, layer: ShapeLayer) {
  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.globalCompositeOperation = (layer.blendMode || 'source-over') as GlobalCompositeOperation;
  ctx.translate(layer.x, layer.y);
  ctx.rotate((layer.rotation * Math.PI) / 180);

  if (layer.shapeKind === 'circle') {
    ctx.beginPath();
    ctx.ellipse(
      layer.width / 2,
      layer.height / 2,
      layer.width / 2,
      layer.height / 2,
      0,
      0,
      Math.PI * 2
    );
  } else if (isPolygonShape(layer.shapeKind)) {
    const pts = getShapePolygonPoints(layer.shapeKind, layer.width, layer.height);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 2) {
      if (i === 0) ctx.moveTo(pts[i], pts[i + 1]);
      else ctx.lineTo(pts[i], pts[i + 1]);
    }
    ctx.closePath();
  } else {
    drawRoundedRectPath(
      ctx,
      0,
      0,
      layer.width,
      layer.height,
      layer.cornerRadius || (layer.shapeKind === 'highlighter' ? 6 : 0)
    );
  }

  if (layer.fillOpacity > 0) {
    ctx.fillStyle = hexToRgba(layer.fill, layer.fillOpacity);
    ctx.fill();
  }
  if (layer.strokeWidth > 0) {
    ctx.strokeStyle = layer.stroke;
    ctx.lineWidth = layer.strokeWidth;
    ctx.stroke();
  }
  ctx.restore();
}

function drawCoverContainImage(
  ctx: CanvasRenderingContext2D,
  src: HTMLImageElement | HTMLVideoElement,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  fitMode: 'cover' | 'contain'
) {
  if (srcW <= 0 || srcH <= 0) return;
  if (fitMode === 'contain') {
    const scale = Math.min(dstW / srcW, dstH / srcH);
    const dw = srcW * scale;
    const dh = srcH * scale;
    ctx.drawImage(src, (dstW - dw) / 2, (dstH - dh) / 2, dw, dh);
    return;
  }
  const scale = Math.max(dstW / srcW, dstH / srcH);
  const sw = dstW / scale;
  const sh = dstH / scale;
  const sx = (srcW - sw) / 2;
  const sy = (srcH - sh) / 2;
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, dstW, dstH);
}

/**
 * Full 1920x1080 composite supporting blend modes, progressive buildStep filtering,
 * animated backdrops, and B-roll video overlay layers (poster fallback for static exports).
 */
export async function renderFullSlideToCanvas(
  slide: Slide,
  preRenderedPlate?: HTMLCanvasElement,
  scale = 1,
  maxBuildStep?: number,
  options?: {
    liveVideoElements?: Map<string, HTMLVideoElement>;
    backdropTimeSec?: number;
  }
): Promise<HTMLCanvasElement> {
  const renderScale = scale > 1 ? Math.min(2, scale) : 1;
  const plate = preRenderedPlate || (await renderBackgroundPlateCanvas(slide));
  const full = document.createElement('canvas');
  full.width = Math.round(CANVAS_WIDTH * renderScale);
  full.height = Math.round(CANVAS_HEIGHT * renderScale);
  const ctx = full.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (renderScale !== 1) {
    ctx.scale(renderScale, renderScale);
  }

  if (
    options?.backdropTimeSec !== undefined &&
    slide.animatedBackdrop &&
    slide.animatedBackdrop.id !== 'none'
  ) {
    drawAnimatedBackdrop(ctx, CANVAS_WIDTH, CANVAS_HEIGHT, slide.animatedBackdrop, options.backdropTimeSec, true);
    if (slide.baseImageSrc) {
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.drawImage(plate, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.restore();
    }
  } else {
    ctx.drawImage(plate, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  }

  for (const layer of slide.layers) {
    if (!layer.visible) continue;
    if (maxBuildStep !== undefined && (layer.buildStep || 0) > maxBuildStep) continue;

    if (layer.type === 'shape') {
      drawShapeLayerToCtx(ctx, layer);
    } else if (layer.type === 'image') {
      try {
        const img = await loadImageCached(layer.src);
        ctx.save();
        ctx.globalAlpha = layer.opacity;
        ctx.globalCompositeOperation = (layer.blendMode || 'source-over') as GlobalCompositeOperation;
        ctx.translate(layer.x, layer.y);
        ctx.rotate((layer.rotation * Math.PI) / 180);
        if (layer.shadowEnabled) {
          ctx.shadowColor = 'rgba(0,0,0,0.55)';
          ctx.shadowBlur = 24;
          ctx.shadowOffsetY = 10;
        }
        ctx.drawImage(img, 0, 0, layer.width, layer.height);
        ctx.restore();
      } catch {
        // Skip broken overlay image
      }
    } else if (layer.type === 'video') {
      const liveVid = options?.liveVideoElements?.get(layer.id);
      ctx.save();
      ctx.globalAlpha = layer.opacity;
      ctx.globalCompositeOperation = (layer.blendMode || 'source-over') as GlobalCompositeOperation;
      ctx.translate(layer.x, layer.y);
      ctx.rotate((layer.rotation * Math.PI) / 180);
      if (layer.shadowEnabled) {
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 10;
      }
      const radius = Math.max(0, layer.cornerRadius || 0);
      if (radius > 0) {
        drawRoundedRectPath(ctx, 0, 0, layer.width, layer.height, radius);
        ctx.fillStyle = '#090D16';
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.clip();
      } else {
        ctx.fillStyle = '#090D16';
        ctx.fillRect(0, 0, layer.width, layer.height);
        ctx.shadowColor = 'transparent';
      }
      if (liveVid && liveVid.readyState >= 2) {
        drawCoverContainImage(
          ctx,
          liveVid,
          liveVid.videoWidth || layer.width,
          liveVid.videoHeight || layer.height,
          layer.width,
          layer.height,
          layer.fitMode || 'cover'
        );
      } else if (layer.posterSrc) {
        try {
          const posterImg = await loadImageCached(layer.posterSrc);
          drawCoverContainImage(
            ctx,
            posterImg,
            posterImg.naturalWidth || layer.width,
            posterImg.naturalHeight || layer.height,
            layer.width,
            layer.height,
            layer.fitMode || 'cover'
          );
        } catch {
          // keep dark frame
        }
      }
      ctx.restore();
    } else if (layer.type === 'text') {
      drawTextLayerToCtx(ctx, layer);
    }
  }

  if (scale < 1) {
    const scaled = document.createElement('canvas');
    scaled.width = Math.round(CANVAS_WIDTH * scale);
    scaled.height = Math.round(CANVAS_HEIGHT * scale);
    const sctx = scaled.getContext('2d')!;
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(full, 0, 0, scaled.width, scaled.height);
    return scaled;
  }

  return full;
}

function triggerDownloadBlob(blob: Blob, filename: string) {
  void saveBlobCrossPlatform(blob, filename, false);
}

function estimateTextBoxHeightPx(layer: TextLayer): number {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = `${layer.fontStyle} ${layer.fontWeight} ${layer.fontSize}px "${layer.fontFamily}", sans-serif`;
  const pad = layer.bgEnabled ? layer.bgPadding : 0;
  const contentWidth = Math.max(24, layer.width - pad * 2);
  const text = layer.uppercase ? layer.text.toUpperCase() : layer.text;
  const lines = wrapTextLines(ctx, text, contentWidth);
  return Math.max(
    layer.fontSize * 1.4,
    lines.length * layer.fontSize * (layer.lineHeight || 1.2) + pad * 2 + 8
  );
}

function sanitizeFileName(name: string): string {
  return (
    (name || 'LuminaSlide')
      .trim()
      .replace(/[^\p{L}\p{N}\-_\s]/gu, '')
      .replace(/\s+/g, '_')
      .slice(0, 64) || 'LuminaSlide'
  );
}

export async function exportToEditablePptx(
  project: ProjectData,
  onProgress?: (label: string, pct: number) => void
): Promise<string> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  pptx.title = project.name;
  pptx.author = 'LuminaSlide Studio';

  const pxToIn = (px: number) => Math.round((px / 192) * 1000) / 1000;
  const pxToPt = (px: number) => Math.max(8, Math.round(px * 0.375 * 10) / 10);

  for (let i = 0; i < project.slides.length; i++) {
    const slideData = project.slides[i];
    onProgress?.(
      `Generando diapositiva editable ${i + 1} de ${project.slides.length}...`,
      Math.round(((i + 0.5) / project.slides.length) * 90)
    );

    const plateCanvas = await renderBackgroundPlateCanvas(slideData);
    const bgDataUrl = plateCanvas.toDataURL('image/jpeg', 0.94);

    const pptSlide = pptx.addSlide();
    pptSlide.background = { data: bgDataUrl };

    for (const layer of slideData.layers) {
      if (!layer.visible) continue;

      if (layer.type === 'shape') {
        const isRoundRect =
          !isPolygonShape(layer.shapeKind) &&
          layer.shapeKind !== 'circle' &&
          layer.cornerRadius > 0;
        const shapeType =
          layer.shapeKind === 'circle'
            ? pptx.ShapeType.ellipse
            : layer.shapeKind === 'arrow-right'
              ? pptx.ShapeType.rightArrow
              : layer.shapeKind === 'arrow-up'
                ? pptx.ShapeType.upArrow
                : layer.shapeKind === 'triangle'
                  ? pptx.ShapeType.triangle
                  : layer.shapeKind === 'diamond'
                    ? pptx.ShapeType.diamond
                    : layer.shapeKind === 'hexagon'
                      ? pptx.ShapeType.hexagon
                      : layer.shapeKind === 'star'
                        ? pptx.ShapeType.star5
                        : layer.shapeKind === 'callout-bubble'
                          ? pptx.ShapeType.wedgeRoundRectCallout
                          : isRoundRect
                            ? pptx.ShapeType.roundRect
                            : pptx.ShapeType.rect;

        pptSlide.addShape(shapeType, {
          x: pxToIn(layer.x),
          y: pxToIn(layer.y),
          w: Math.max(0.05, pxToIn(layer.width)),
          h: Math.max(0.02, pxToIn(layer.height)),
          rotate: layer.rotation || 0,
          fill:
            layer.fillOpacity > 0
              ? {
                  color: stripHash(layer.fill),
                  transparency: Math.round((1 - layer.fillOpacity * layer.opacity) * 100),
                }
              : { type: 'none' },
          line:
            layer.strokeWidth > 0
              ? {
                  color: stripHash(layer.stroke),
                  width: Math.max(0.5, pxToPt(layer.strokeWidth)),
                }
              : { type: 'none' },
          rectRadius: isRoundRect
            ? Math.min(0.5, layer.cornerRadius / Math.max(1, Math.min(layer.width, layer.height)))
            : undefined,
        });
      } else if (layer.type === 'image') {
        pptSlide.addImage({
          data: layer.src,
          x: pxToIn(layer.x),
          y: pxToIn(layer.y),
          w: Math.max(0.1, pxToIn(layer.width)),
          h: Math.max(0.1, pxToIn(layer.height)),
          rotate: layer.rotation || 0,
          transparency: Math.round((1 - layer.opacity) * 100),
        });
      } else if (layer.type === 'video' && layer.posterSrc) {
        pptSlide.addImage({
          data: layer.posterSrc,
          x: pxToIn(layer.x),
          y: pxToIn(layer.y),
          w: Math.max(0.1, pxToIn(layer.width)),
          h: Math.max(0.1, pxToIn(layer.height)),
          rotate: layer.rotation || 0,
          transparency: Math.round((1 - layer.opacity) * 100),
        });
      } else if (layer.type === 'text') {
        const textContent = layer.uppercase ? layer.text.toUpperCase() : layer.text;
        const estHeightPx = estimateTextBoxHeightPx(layer);
        const padPt = layer.bgEnabled ? pxToPt(layer.bgPadding) : 2;

        const textOpts: PptxGenJS.TextPropsOptions = {
          x: pxToIn(layer.x),
          y: pxToIn(layer.y),
          w: Math.max(0.4, pxToIn(layer.width)),
          h: Math.max(0.3, pxToIn(estHeightPx)),
          fontFace: layer.fontFamily || 'Inter',
          fontSize: pxToPt(layer.fontSize),
          bold: layer.fontWeight >= 600,
          italic: layer.fontStyle === 'italic',
          color: stripHash(layer.color),
          align: layer.align,
          valign: 'top',
          rotate: layer.rotation || 0,
          lineSpacingMultiple: layer.lineHeight || 1.15,
          charSpacing: layer.letterSpacing ? Math.round(layer.letterSpacing * 0.375) : undefined,
          transparency: Math.round((1 - layer.opacity) * 100),
          margin: padPt,
          wrap: true,
        };

        if (layer.bgEnabled) {
          textOpts.shape = layer.bgRadius > 0 ? pptx.ShapeType.roundRect : pptx.ShapeType.rect;
          textOpts.fill = {
            color: stripHash(layer.bgColor),
            transparency: Math.round((1 - layer.bgOpacity) * 100),
          };
          if (layer.bgBorderWidth > 0) {
            textOpts.line = {
              color: stripHash(layer.bgBorderColor),
              width: Math.max(0.5, pxToPt(layer.bgBorderWidth)),
            };
          }
          if (layer.bgRadius > 0) {
            textOpts.rectRadius = Math.min(
              0.45,
              layer.bgRadius / Math.max(1, Math.min(layer.width, estHeightPx))
            );
          }
        }

        if (layer.shadowEnabled) {
          textOpts.shadow = {
            type: 'outer',
            color: stripHash(layer.shadowColor || '#000000'),
            blur: Math.max(2, Math.round(layer.shadowBlur * 0.375)),
            offset: Math.max(
              1,
              Math.round(Math.hypot(layer.shadowOffsetX, layer.shadowOffsetY) * 0.375)
            ),
            angle: 90,
            opacity: 0.45,
          };
        }

        pptSlide.addText(textContent, textOpts);
      }
    }

    if (slideData.script.length > 0) {
      const notes = slideData.script
        .map((p, idx) => `Párrafo ${idx + 1}: ${p.text}`)
        .join('\n\n');
      pptSlide.addNotes(notes);
    }
  }

  onProgress?.('Empaquetando archivo PowerPoint (.pptx)...', 95);
  const fileName = `${sanitizeFileName(project.name)}_Editable.pptx`;
  await pptx.writeFile({ fileName });
  onProgress?.('Exportación completada', 100);
  return fileName;
}

export async function exportToPdf(
  project: ProjectData,
  onProgress?: (label: string, pct: number) => void
): Promise<string> {
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'px',
    format: [CANVAS_WIDTH, CANVAS_HEIGHT],
    hotfixes: ['px_scaling'],
    compress: true,
  });

  for (let i = 0; i < project.slides.length; i++) {
    onProgress?.(
      `Renderizando página ${i + 1} de ${project.slides.length} en HD...`,
      Math.round(((i + 0.5) / project.slides.length) * 92)
    );
    const canvas = await renderFullSlideToCanvas(project.slides[i]);
    const imgData = canvas.toDataURL('image/jpeg', 0.94);
    if (i > 0) {
      pdf.addPage([CANVAS_WIDTH, CANVAS_HEIGHT], 'landscape');
    }
    pdf.addImage(imgData, 'JPEG', 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  }

  const fileName = `${sanitizeFileName(project.name)}.pdf`;
  pdf.save(fileName);
  onProgress?.('PDF exportado correctamente', 100);
  return fileName;
}

/**
 * Exports an A4 Portrait Speaker Handout PDF containing each slide preview,
 * timing metadata, 2.5D camera / build step info, and the full numbered presenter script.
 */
export async function exportToHandoutPdf(
  project: ProjectData,
  onProgress?: (label: string, pct: number) => void
): Promise<string> {
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
    compress: true,
  });

  const pageW = 595.28;
  const pageH = 841.89;
  const marginX = 40;
  const contentW = pageW - marginX * 2;
  let cumulativeSec = 0;

  for (let i = 0; i < project.slides.length; i++) {
    const slide = project.slides[i];
    const secs = estimateSlideSeconds(slide.script);
    const startSec = cumulativeSec;
    cumulativeSec += secs;

    onProgress?.(
      `Generando hoja de guion ${i + 1} de ${project.slides.length}...`,
      Math.round(((i + 0.5) / project.slides.length) * 94)
    );

    if (i > 0) pdf.addPage('a4', 'portrait');

    // Header band
    pdf.setFillColor(17, 20, 26);
    pdf.rect(0, 0, pageW, 66, 'F');
    pdf.setFillColor(212, 168, 83);
    pdf.rect(0, 64, pageW, 2, 'F');

    pdf.setTextColor(212, 168, 83);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.text(`LUMINASLIDE STUDIO · ${project.name.toUpperCase()}`, marginX, 26);

    pdf.setTextColor(241, 245, 249);
    pdf.setFontSize(14);
    pdf.text(
      `Lámina ${String(i + 1).padStart(2, '0')} / ${String(project.slides.length).padStart(2, '0')} — ${slide.title}`,
      marginX,
      46
    );

    pdf.setTextColor(148, 163, 184);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.text(
      `Duración: ${formatDuration(secs)}  (Acum: ${formatDuration(startSec)} → ${formatDuration(cumulativeSec)})`,
      pageW - marginX,
      26,
      { align: 'right' }
    );

    // 16:9 Slide image
    const slideCanvas = await renderFullSlideToCanvas(slide);
    const imgW = contentW;
    const imgH = (imgW * 9) / 16;
    pdf.setDrawColor(203, 213, 225);
    pdf.setLineWidth(0.75);
    pdf.rect(marginX - 1, 86 - 1, imgW + 2, imgH + 2);
    pdf.addImage(slideCanvas.toDataURL('image/jpeg', 0.9), 'JPEG', marginX, 86, imgW, imgH);

    let cursorY = 86 + imgH + 22;

    // Optional Camera & Progressive Build summary badges
    const maxBuild = Math.max(0, ...slide.layers.map((l) => l.buildStep || 0));
    const camCount = slide.cameraWaypoints?.length || 0;
    if (maxBuild > 0 || camCount > 0) {
      pdf.setFillColor(241, 245, 249);
      pdf.roundedRect(marginX, cursorY - 12, contentW, 20, 4, 4, 'F');
      pdf.setTextColor(51, 65, 85);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.5);
      const parts: string[] = [];
      if (maxBuild > 0) parts.push(`Apariciones por clic: ${maxBuild} pasos`);
      if (camCount > 0) parts.push(`Cámaras 2.5D: ${camCount} encuadres (${slide.cameraWaypoints!.map((w) => w.label).join(', ')})`);
      pdf.text(parts.join('   ·   '), marginX + 10, cursorY + 1);
      cursorY += 26;
    }

    // Script section heading
    pdf.setTextColor(17, 20, 26);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    pdf.text('GUION DEL PRESENTADOR', marginX, cursorY);
    pdf.setDrawColor(212, 168, 83);
    pdf.setLineWidth(1.5);
    pdf.line(marginX, cursorY + 5, marginX + 150, cursorY + 5);
    cursorY += 24;

    if (!slide.script.length || slide.script.every((p) => !p.text.trim())) {
      pdf.setTextColor(100, 116, 139);
      pdf.setFont('helvetica', 'italic');
      pdf.setFontSize(10.5);
      pdf.text('Sin notas registradas para esta lámina.', marginX, cursorY);
    } else {
      for (let pIdx = 0; pIdx < slide.script.length; pIdx++) {
        const para = slide.script[pIdx];
        const lines = pdf.splitTextToSize(para.text || '—', contentW - 36);
        const blockH = Math.max(28, lines.length * 15 + 22);

        if (cursorY + blockH > pageH - 44) {
          pdf.addPage('a4', 'portrait');
          cursorY = 52;
        }

        // Paragraph card
        pdf.setFillColor(248, 250, 252);
        pdf.setDrawColor(226, 232, 240);
        pdf.setLineWidth(0.6);
        pdf.roundedRect(marginX, cursorY - 12, contentW, blockH, 5, 5, 'FD');

        // Gold number badge
        pdf.setFillColor(212, 168, 83);
        pdf.circle(marginX + 16, cursorY + 2, 9, 'F');
        pdf.setTextColor(17, 20, 26);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(9);
        pdf.text(String(pIdx + 1), marginX + 16, cursorY + 5, { align: 'center' });

        pdf.setTextColor(30, 41, 59);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(10.5);
        pdf.text(lines, marginX + 32, cursorY + 4, { lineHeightFactor: 1.35 });

        cursorY += blockH + 10;
      }
    }

    // Footer
    pdf.setTextColor(148, 163, 184);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.text('Generado con LuminaSlide Studio v2', marginX, pageH - 22);
    pdf.text(`Página ${i + 1}`, pageW - marginX, pageH - 22, { align: 'right' });
  }

  const fileName = `${sanitizeFileName(project.name)}_Guion_Presentador.pdf`;
  pdf.save(fileName);
  onProgress?.('PDF Guion del Orador exportado', 100);
  return fileName;
}

export async function exportSingleSlideImage(
  slide: Slide,
  format: 'png' | 'jpeg',
  projectName: string,
  slideIndex: number
): Promise<string> {
  const canvas = await renderFullSlideToCanvas(slide);
  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const ext = format === 'png' ? 'png' : 'jpg';
  const blob = await new Promise<Blob>((resolve) =>
    canvas.toBlob((b) => resolve(b!), mime, 0.95)
  );
  const fileName = `${sanitizeFileName(projectName)}_Lamina_${String(slideIndex + 1).padStart(2, '0')}.${ext}`;
  triggerDownloadBlob(blob, fileName);
  return fileName;
}

export async function exportAllSlidesZip(
  project: ProjectData,
  format: 'png' | 'jpeg',
  onProgress?: (label: string, pct: number) => void
): Promise<string> {
  const zip = new JSZip();
  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const ext = format === 'png' ? 'png' : 'jpg';

  for (let i = 0; i < project.slides.length; i++) {
    onProgress?.(
      `Renderizando imagen ${i + 1} de ${project.slides.length} (1920×1080)...`,
      Math.round(((i + 0.5) / project.slides.length) * 90)
    );
    const canvas = await renderFullSlideToCanvas(project.slides[i]);
    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b!), mime, 0.94)
    );
    zip.file(
      `Lamina_${String(i + 1).padStart(2, '0')}_${sanitizeFileName(project.slides[i].title)}.${ext}`,
      blob
    );
  }

  onProgress?.('Comprimiendo archivo ZIP...', 95);
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const fileName = `${sanitizeFileName(project.name)}_Imagenes_HD.zip`;
  triggerDownloadBlob(zipBlob, fileName);
  onProgress?.('ZIP descargado', 100);
  return fileName;
}
