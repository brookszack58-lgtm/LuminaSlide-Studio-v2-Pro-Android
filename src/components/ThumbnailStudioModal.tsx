import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  ImagePlus,
  Loader2,
  Share2,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  FONT_OPTIONS,
  createId,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_SCRIM,
  type Slide,
} from '../types/studio';
import { renderFullSlideToCanvas } from '../services/exporters';
import { ANIMATED_BACKDROPS } from '../services/animatedBackdrops';
import { aiCameraEngine } from '../services/aiCameraEngine';
import {
  THUMBNAIL_PRESETS,
  createDefaultThumbnailConfig,
  renderThumbnailToCanvas,
  resolveThumbnailDimensions,
  type ThumbnailAspect,
  type ThumbnailConfig,
  type ThumbnailSafeZonePreset,
} from '../services/thumbnailStudio';
import {
  saveImageToGalleryCrossPlatform,
  shareFileCrossPlatform,
} from '../utils/nativeBridge';

interface ThumbnailStudioModalProps {
  slide: Slide;
  projectName: string;
  onAddSlideFromCover?: (slide: Slide) => void;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

function sanitizeBase(name: string): string {
  return (
    (name || 'LuminaSlide')
      .trim()
      .replace(/[^\p{L}\p{N}\-_\s]/gu, '')
      .replace(/\s+/g, '_')
      .slice(0, 48) || 'LuminaSlide'
  );
}

export const ThumbnailStudioModal: React.FC<ThumbnailStudioModalProps> = ({
  slide,
  projectName,
  onAddSlideFromCover,
  onClose,
  onNotify,
}) => {
  const [config, setConfig] = useState<ThumbnailConfig>(() =>
    createDefaultThumbnailConfig(slide.title)
  );
  const [slideCanvas, setSlideCanvas] = useState<HTMLCanvasElement | null>(null);
  const [customBgImg, setCustomBgImg] = useState<HTMLImageElement | null>(null);
  const [subjectImg, setSubjectImg] = useState<HTMLImageElement | null>(null);
  const [cutoutBusy, setCutoutBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState<'save' | 'share' | 'slide' | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const customBgInputRef = useRef<HTMLInputElement>(null);
  const subjectInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    renderFullSlideToCanvas(slide)
      .then((c) => {
        if (alive) setSlideCanvas(c);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [slide]);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    renderThumbnailToCanvas(canvas, config, {
      slideCanvas,
      customBgImage: customBgImg,
      subjectImage: subjectImg,
      includeSafeZones: true,
    });
  }, [config, slideCanvas, customBgImg, subjectImg]);

  const loadImageFromFile = (
    file: File,
    onLoaded: (img: HTMLImageElement) => void
  ) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => onLoaded(img);
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleCutoutSubject = async () => {
    if (!subjectImg || cutoutBusy) return;
    setCutoutBusy(true);
    try {
      const cutoutUrl = await aiCameraEngine.segmentStillImageToCutout(subjectImg);
      if (!cutoutUrl) {
        onNotify('No se pudo recortar el fondo automáticamente en este dispositivo.', 'error');
        return;
      }
      const nextImg = new Image();
      nextImg.onload = () => {
        setSubjectImg(nextImg);
        onNotify('Persona recortada offline con MediaPipe', 'success');
      };
      nextImg.src = cutoutUrl;
    } catch {
      onNotify('Error ejecutando el recorte IA offline.', 'error');
    } finally {
      setCutoutBusy(false);
    }
  };

  const renderCleanBlob = async (): Promise<Blob> => {
    const out = document.createElement('canvas');
    renderThumbnailToCanvas(out, config, {
      slideCanvas,
      customBgImage: customBgImg,
      subjectImage: subjectImg,
      includeSafeZones: false,
    });
    return new Promise<Blob>((resolve, reject) => {
      out.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error('No se pudo generar la imagen PNG.'));
      }, 'image/png', 0.96);
    });
  };

  const handleSaveGallery = async () => {
    setExportBusy('save');
    try {
      const blob = await renderCleanBlob();
      const tag = config.aspect === '9:16' ? 'Portada_9x16' : 'Miniatura_16x9';
      const name = `${sanitizeBase(projectName)}_${tag}.png`;
      await saveImageToGalleryCrossPlatform(blob, name);
      onNotify(`Portada guardada: ${name}`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error guardando portada.', 'error');
    } finally {
      setExportBusy(null);
    }
  };

  const handleShare = async () => {
    setExportBusy('share');
    try {
      const blob = await renderCleanBlob();
      const tag = config.aspect === '9:16' ? 'Portada_9x16' : 'Miniatura_16x9';
      const name = `${sanitizeBase(projectName)}_${tag}.png`;
      await shareFileCrossPlatform(blob, name);
      onNotify('Menú de compartir abierto', 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error compartiendo portada.', 'error');
    } finally {
      setExportBusy(null);
    }
  };

  const handleInsertAsSlide = async () => {
    if (!onAddSlideFromCover) return;
    setExportBusy('slide');
    try {
      const out = document.createElement('canvas');
      renderThumbnailToCanvas(out, config, {
        slideCanvas,
        customBgImage: customBgImg,
        subjectImage: subjectImg,
        includeSafeZones: false,
      });
      const dataUrl = out.toDataURL('image/jpeg', 0.94);
      const dims = resolveThumbnailDimensions(config.aspect);
      const newSlide: Slide = {
        id: createId('sld'),
        title: config.title || 'Portada',
        backgroundColor: '#090B0E',
        baseImageSrc: dataUrl,
        naturalWidth: dims.width,
        naturalHeight: dims.height,
        adjustments: { ...DEFAULT_ADJUSTMENTS, fitMode: config.aspect === '9:16' ? 'contain' : 'cover' },
        scrim: { ...DEFAULT_SCRIM },
        retouchOps: [],
        layers: [],
        script: [{ id: createId('p'), text: '' }],
      };
      onAddSlideFromCover(newSlide);
      onNotify('Portada añadida como nueva lámina', 'success');
      onClose();
    } catch {
      onNotify('No se pudo agregar como lámina.', 'error');
    } finally {
      setExportBusy(null);
    }
  };

  const dims = resolveThumbnailDimensions(config.aspect);

  return (
    <div
      id="modal-thumbnail-studio"
      className="fixed inset-0 z-[75] bg-black/82 backdrop-blur-md flex items-center justify-center p-3 sm:p-5"
    >
      <input
        ref={customBgInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            loadImageFromFile(f, (img) => {
              setCustomBgImg(img);
              setConfig((prev) => ({ ...prev, bgSource: 'custom' }));
            });
          }
          e.target.value = '';
        }}
      />
      <input
        ref={subjectInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            loadImageFromFile(f, (img) => {
              setSubjectImg(img);
              setConfig((prev) => ({ ...prev, subjectEnabled: true }));
            });
          }
          e.target.value = '';
        }}
      />

      <div className="w-full max-w-6xl h-[92dvh] rounded-2xl bg-[#11141A] border border-white/[0.12] shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-4 py-3 border-b border-white/[0.08] bg-[#0E1117] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[#D4A853]/18 border border-[#D4A853]/40 flex items-center justify-center text-[#F3CF86]">
              <Sparkles className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[14px] font-semibold text-white truncate">
                Estudio de Miniaturas y Portadas
              </h2>
              <p className="text-[10.5px] text-[#94A3B8] truncate">
                YouTube 16:9 ({dims.width}×{dims.height}) y Reels/TikTok 9:16 con recorte IA offline
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-lg bg-[#181C24] hover:bg-[#222834] text-[#94A3B8] hover:text-white flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_340px] overflow-hidden">
          {/* Preview Canvas Area */}
          <div className="flex flex-col min-h-0 bg-[#07090D] p-4 gap-3 overflow-auto">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg bg-[#11141A] border border-white/[0.08] p-0.5">
                {(['16:9', '9:16'] as ThumbnailAspect[]).map((asp) => (
                  <button
                    key={asp}
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        aspect: asp,
                        safeZone: asp === '9:16' ? 'tiktok-reels' : 'youtube',
                        subjectX: asp === '9:16' ? 0.5 : 0.76,
                        subjectY: asp === '9:16' ? 0.74 : 0.58,
                      }))
                    }
                    className={`h-7 px-3 rounded-md text-[11px] font-semibold transition ${
                      config.aspect === asp
                        ? 'bg-[#D4A853] text-[#090B0E]'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {asp === '16:9' ? 'YouTube 16:9' : 'Reels / TikTok 9:16'}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center gap-1 bg-[#11141A] border border-white/[0.08] rounded-lg px-2 py-1 text-[10.5px]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]" />
                {(['none', 'youtube', 'tiktok-reels'] as ThumbnailSafeZonePreset[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, safeZone: sz }))}
                    className={`px-2 py-0.5 rounded font-medium ${
                      config.safeZone === sz
                        ? 'bg-[#10B981]/20 text-[#6EE7B7]'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {sz === 'none' ? 'Sin guías' : sz === 'youtube' ? 'YT' : 'TikTok/Reels'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 flex items-center justify-center min-h-[260px]">
              <canvas
                ref={previewCanvasRef}
                className="max-w-full max-h-[64dvh] rounded-xl border border-white/[0.12] shadow-2xl bg-black"
                style={{
                  aspectRatio: config.aspect === '9:16' ? '9 / 16' : '16 / 9',
                }}
              />
            </div>
            <p className="text-center text-[10px] text-[#64748B]">
              Las guías rojas/verdes solo se muestran en la vista previa y NO se exportan en la imagen final.
            </p>
          </div>

          {/* Right Controls Panel */}
          <div className="border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#11141A] overflow-y-auto p-3.5 space-y-4">
            {/* Presets */}
            <section className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                Estilos de Portada (6)
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {THUMBNAIL_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        presetId: p.id,
                        backdropId: p.backdropId,
                        kickerColor: p.kickerColor,
                        titleColor: p.titleColor,
                        subtitleColor: p.subtitleColor,
                        stickerColor: p.outlineColor,
                        fontFamily: p.fontFamily,
                      }))
                    }
                    className={`p-2 rounded-lg border text-left transition ${
                      config.presetId === p.id
                        ? 'bg-[#1D222B] border-[#D4A853]'
                        : 'bg-[#181C24] border-white/[0.06] hover:border-white/[0.18]'
                    }`}
                  >
                    <div className="h-3 w-full rounded mb-1" style={{ background: p.swatch }} />
                    <div className="text-[10.5px] font-medium text-white truncate">{p.label}</div>
                  </button>
                ))}
              </div>
            </section>

            {/* Background source */}
            <section className="space-y-2 pt-2 border-t border-white/[0.07]">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                Fondo de la portada
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(['slide', 'backdrop', 'custom'] as const).map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => {
                      if (src === 'custom' && !customBgImg) {
                        customBgInputRef.current?.click();
                        return;
                      }
                      setConfig((prev) => ({ ...prev, bgSource: src }));
                    }}
                    className={`h-7 rounded text-[10px] font-semibold border ${
                      config.bgSource === src
                        ? 'bg-[#D4A853]/20 border-[#D4A853] text-[#F3CF86]'
                        : 'bg-[#181C24] border-white/[0.08] text-[#94A3B8]'
                    }`}
                  >
                    {src === 'slide' ? 'Lámina' : src === 'backdrop' ? 'Animado' : 'Foto'}
                  </button>
                ))}
              </div>
              {config.bgSource === 'backdrop' && (
                <select
                  value={config.backdropId}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      backdropId: e.target.value as ThumbnailConfig['backdropId'],
                    }))
                  }
                  className="studio-select w-full h-8 rounded-lg px-2 text-[11px] outline-none"
                >
                  {ANIMATED_BACKDROPS.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} — {b.subtitle}
                    </option>
                  ))}
                </select>
              )}
              {config.bgSource === 'custom' && (
                <button
                  type="button"
                  onClick={() => customBgInputRef.current?.click()}
                  className="w-full h-7 rounded-lg bg-[#181C24] border border-white/[0.1] text-[10.5px] text-[#CBD5E1] inline-flex items-center justify-center gap-1.5"
                >
                  <Upload className="w-3 h-3" />
                  Cambiar foto de fondo
                </button>
              )}
            </section>

            {/* Subject Photo & Offline AI Cutout */}
            <section className="space-y-2 pt-2 border-t border-white/[0.07]">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                Foto del sujeto + Recorte IA offline
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => subjectInputRef.current?.click()}
                  className="flex-1 h-8 rounded-lg bg-[#181C24] hover:bg-[#222834] border border-white/[0.1] text-[11px] font-medium text-[#E2E8F0] inline-flex items-center justify-center gap-1.5"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-[#38BDF8]" />
                  {subjectImg ? 'Cambiar foto' : 'Subir foto'}
                </button>
                {subjectImg && (
                  <button
                    id="btn-thumbnail-ai-cutout"
                    type="button"
                    disabled={cutoutBusy}
                    onClick={() => void handleCutoutSubject()}
                    className="h-8 px-2.5 rounded-lg bg-[#10B981]/20 hover:bg-[#10B981]/30 border border-[#10B981]/45 text-[10.5px] font-semibold text-[#6EE7B7] inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    {cutoutBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                    Quitar fondo
                  </button>
                )}
              </div>
              {subjectImg && (
                <div className="space-y-2 text-[10px] text-[#94A3B8]">
                  <label className="flex items-center justify-between text-[11px] text-[#E2E8F0]">
                    <span>Borde / Brillo sticker</span>
                    <input
                      type="checkbox"
                      checked={config.stickerGlow}
                      onChange={(e) =>
                        setConfig((prev) => ({ ...prev, stickerGlow: e.target.checked }))
                      }
                      className="accent-[#D4A853]"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-0.5">
                      <span>Escala ({config.subjectScale.toFixed(2)}x)</span>
                      <input
                        type="range"
                        min={0.4}
                        max={1.6}
                        step={0.05}
                        value={config.subjectScale}
                        onChange={(e) =>
                          setConfig((prev) => ({ ...prev, subjectScale: Number(e.target.value) }))
                        }
                        className="studio-slider"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span>Pos. X ({Math.round(config.subjectX * 100)}%)</span>
                      <input
                        type="range"
                        min={0.1}
                        max={0.95}
                        step={0.02}
                        value={config.subjectX}
                        onChange={(e) =>
                          setConfig((prev) => ({ ...prev, subjectX: Number(e.target.value) }))
                        }
                        className="studio-slider"
                      />
                    </label>
                  </div>
                  <label className="block space-y-0.5">
                    <span>Pos. Y ({Math.round(config.subjectY * 100)}%)</span>
                    <input
                      type="range"
                      min={0.15}
                      max={0.95}
                      step={0.02}
                      value={config.subjectY}
                      onChange={(e) =>
                        setConfig((prev) => ({ ...prev, subjectY: Number(e.target.value) }))
                      }
                      className="studio-slider"
                    />
                  </label>
                </div>
              )}
            </section>

            {/* Text controls */}
            <section className="space-y-2 pt-2 border-t border-white/[0.07]">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                Titular y tipografía
              </div>
              <input
                type="text"
                value={config.kicker}
                onChange={(e) => setConfig((prev) => ({ ...prev, kicker: e.target.value }))}
                placeholder="Etiqueta superior (Ej: NUEVO VIDEO)"
                className="w-full h-7 px-2 rounded-lg bg-[#090B0E] border border-white/[0.1] text-[11px] text-[#E2E8F0] outline-none"
              />
              <textarea
                rows={2}
                value={config.title}
                onChange={(e) => setConfig((prev) => ({ ...prev, title: e.target.value }))}
                placeholder="Titular principal de alto impacto"
                className="w-full p-2 rounded-lg bg-[#090B0E] border border-white/[0.1] text-[12px] text-white outline-none resize-none"
              />
              <input
                type="text"
                value={config.subtitle}
                onChange={(e) => setConfig((prev) => ({ ...prev, subtitle: e.target.value }))}
                placeholder="Subtítulo corto"
                className="w-full h-7 px-2 rounded-lg bg-[#090B0E] border border-white/[0.1] text-[11px] text-[#E2E8F0] outline-none"
              />
              <div className="grid grid-cols-[1fr_auto] gap-1.5 items-center">
                <select
                  value={config.fontFamily}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, fontFamily: e.target.value }))
                  }
                  className="studio-select h-7 rounded px-2 text-[11px] outline-none"
                >
                  {FONT_OPTIONS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
                <input
                  type="color"
                  value={config.titleColor}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, titleColor: e.target.value }))
                  }
                  className="w-7 h-7 rounded bg-transparent border border-white/[0.15]"
                />
              </div>
              <label className="block space-y-0.5 text-[10px] text-[#94A3B8]">
                <span>Tamaño texto ({Math.round(config.titleScale * 100)}%)</span>
                <input
                  type="range"
                  min={0.65}
                  max={1.45}
                  step={0.05}
                  value={config.titleScale}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, titleScale: Number(e.target.value) }))
                  }
                  className="studio-slider"
                />
              </label>
            </section>
          </div>
        </div>

        {/* Footer actions */}
        <div className="px-4 py-3 border-t border-white/[0.08] bg-[#0E1117] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            {onAddSlideFromCover && (
              <button
                type="button"
                disabled={exportBusy !== null}
                onClick={() => void handleInsertAsSlide()}
                className="h-9 px-3 rounded-lg bg-[#181C24] hover:bg-[#222834] border border-white/[0.1] text-[11.5px] font-medium text-[#E2E8F0] inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <ImagePlus className="w-3.5 h-3.5 text-[#D4A853]" />
                Añadir como lámina
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              id="btn-thumbnail-share"
              type="button"
              disabled={exportBusy !== null}
              onClick={() => void handleShare()}
              className="h-9 px-3.5 rounded-lg bg-[#181C24] hover:bg-[#222834] border border-[#38BDF8]/45 text-[#7DD3FC] text-[12px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {exportBusy === 'share' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
              Compartir
            </button>
            <button
              id="btn-thumbnail-save"
              type="button"
              disabled={exportBusy !== null}
              onClick={() => void handleSaveGallery()}
              className="h-9 px-4 rounded-lg bg-[#D4A853] hover:bg-[#E3BA68] text-[#090B0E] text-[12px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {exportBusy === 'save' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Guardar PNG en Galería
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
