import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Eraser,
  FileText,
  Loader2,
  RotateCcw,
  ScanText,
  ShieldCheck,
  Sparkles,
  Type,
  X,
} from 'lucide-react';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  createId,
  type DetectedOcrBlock,
  type OcrBlockAction,
  type Slide,
} from '../types/studio';
import { renderBaseAndRetouchCanvas } from '../services/imagePipeline';
import {
  classifyBlocksTedMode,
  detectSlideTextBlocks,
} from '../services/ocrSurgery';

interface OcrSurgeryModalProps {
  slide: Slide;
  onApply: (blocks: DetectedOcrBlock[], paddingPx?: number) => void;
  onClearRetouches: () => void;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const ACTION_META: Record<
  OcrBlockAction,
  { label: string; color: string; bg: string }
> = {
  'to-layer': {
    label: 'Editar texto',
    color: '#D4A853',
    bg: 'rgba(212, 168, 83, 0.24)',
  },
  'to-script': {
    label: 'Al guion + borrar',
    color: '#10B981',
    bg: 'rgba(16, 185, 129, 0.22)',
  },
  'erase-only': {
    label: 'Solo borrar',
    color: '#38BDF8',
    bg: 'rgba(56, 189, 248, 0.22)',
  },
  ignore: {
    label: 'Intacto',
    color: '#94A3B8',
    bg: 'rgba(148, 163, 184, 0.08)',
  },
};

export const OcrSurgeryModal: React.FC<OcrSurgeryModalProps> = ({
  slide,
  onApply,
  onClearRetouches,
  onClose,
  onNotify,
}) => {
  const [previewSrc, setPreviewSrc] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [statusLabel, setStatusLabel] = useState('Preparando imagen base...');
  const [progress, setProgress] = useState(0.05);
  const [error, setError] = useState<string | null>(null);
  const [blocks, setBlocks] = useState<DetectedOcrBlock[]>([]);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [scanNonce, setScanNonce] = useState(0);
  const [patchPadding, setPatchPadding] = useState(4);

  const previewRef = useRef<HTMLDivElement>(null);
  const [dragBox, setDragBox] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let alive = true;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const targetSlide =
          scanNonce > 0 ? { ...slide, retouchOps: [] } : slide;
        const stageA = await renderBaseAndRetouchCanvas(targetSlide);
        if (!alive) return;
        setPreviewSrc(stageA.toDataURL('image/jpeg', 0.92));

        const detected = await detectSlideTextBlocks(stageA, (lbl, p) => {
          if (!alive) return;
          setStatusLabel(lbl);
          setProgress(p);
        });
        if (!alive) return;
        setBlocks(detected);
        setLoading(false);
      } catch (err) {
        if (!alive) return;
        setError(
          err instanceof Error
            ? err.message
            : 'No se pudo inicializar el motor de lectura local.'
        );
        setLoading(false);
      }
    };
    run();
    return () => {
      alive = false;
    };
  }, [slide.id, scanNonce]);

  const setAllAction = (action: OcrBlockAction) => {
    setBlocks((prev) => prev.map((b) => ({ ...b, action })));
  };

  const resetToEditedOnly = () => {
    setBlocks((prev) =>
      prev.map((b) => {
        const changed =
          b.originalText !== undefined && b.text.trim() !== b.originalText.trim();
        return { ...b, action: changed ? 'to-layer' : 'ignore' };
      })
    );
  };

  const applyTedPreset = () => {
    setBlocks((prev) => classifyBlocksTedMode(prev));
  };

  const applyFootersOnly = () => {
    setBlocks((prev) =>
      prev.map((b) => {
        const isBottomBar = b.y + b.height >= CANVAS_HEIGHT * 0.84;
        const isSmallCorner =
          b.y + b.height >= CANVAS_HEIGHT * 0.72 &&
          (b.x >= CANVAS_WIDTH * 0.68 || b.x + b.width <= CANVAS_WIDTH * 0.32);
        return { ...b, action: isBottomBar || isSmallCorner ? 'erase-only' : 'ignore' };
      })
    );
  };

  const handleTextChange = (id: string, newText: string) => {
    setBlocks((prev) =>
      prev.map((b) => {
        if (b.id !== id) return b;
        const modified =
          b.originalText !== undefined
            ? newText.trim() !== b.originalText.trim()
            : true;
        // Auto-promote ONLY the block the user actually edits
        const nextAction: OcrBlockAction =
          b.action === 'ignore' && modified
            ? 'to-layer'
            : !modified && b.action === 'to-layer' && b.originalText !== undefined
              ? 'ignore'
              : b.action;
        return { ...b, text: newText, action: nextAction };
      })
    );
  };

  const updateBlock = (id: string, patch: Partial<DetectedOcrBlock>) => {
    setBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const removeBlock = (id: string) => {
    setBlocks((prev) => prev.filter((b) => b.id !== id));
    if (selectedBlockId === id) setSelectedBlockId(null);
  };

  const toCanonical = (clientX: number, clientY: number) => {
    const el = previewRef.current;
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(CANVAS_WIDTH, ((clientX - r.left) / r.width) * CANVAS_WIDTH)),
      y: Math.max(0, Math.min(CANVAS_HEIGHT, ((clientY - r.top) / r.height) * CANVAS_HEIGHT)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (loading) return;
    if ((e.target as HTMLElement).dataset?.blockId) {
      setSelectedBlockId((e.target as HTMLElement).dataset.blockId || null);
      return;
    }
    const pt = toCanonical(e.clientX, e.clientY);
    dragStartRef.current = pt;
    setDragBox({ x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragStartRef.current) return;
    const pt = toCanonical(e.clientX, e.clientY);
    const s = dragStartRef.current;
    setDragBox({
      x: Math.min(s.x, pt.x),
      y: Math.min(s.y, pt.y),
      w: Math.abs(pt.x - s.x),
      h: Math.abs(pt.y - s.y),
    });
  };

  const handlePointerUp = () => {
    if (!dragStartRef.current || !dragBox) {
      dragStartRef.current = null;
      setDragBox(null);
      return;
    }
    dragStartRef.current = null;
    if (dragBox.w >= 28 && dragBox.h >= 18) {
      const rect = {
        x: Math.round(dragBox.x),
        y: Math.round(dragBox.y),
        width: Math.round(dragBox.w),
        height: Math.round(dragBox.h),
      };
      setBlocks((prev) => [
        ...prev,
        {
          id: createId('ocr-man'),
          text: 'Texto manual',
          originalText: 'Texto manual',
          confidence: 100,
          ...rect,
          estimatedFontSize: Math.max(24, Math.min(84, Math.round(dragBox.h * 0.65))),
          sampledColor: '#181C24',
          action: 'erase-only',
          lineBoxes: [rect],
        },
      ]);
    }
    setDragBox(null);
  };

  const activeCount = blocks.filter((b) => b.action !== 'ignore').length;
  const layerCount = blocks.filter((b) => b.action === 'to-layer').length;
  const scriptCount = blocks.filter((b) => b.action === 'to-script').length;

  const handleApply = () => {
    onApply(blocks, patchPadding);
    onNotify(
      activeCount === 0
        ? 'No se realizaron cambios'
        : `Edición precisa aplicada: ${layerCount} texto(s) · ${scriptCount} al guion · ${activeCount} bloque(s)`,
      'success'
    );
    onClose();
  };

  const handleRestoreOriginal = () => {
    onClearRetouches();
    setScanNonce((n) => n + 1);
    onNotify('Imagen original restaurada antes de analizar', 'info');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-6xl max-h-[90vh] bg-[#11141A] border border-white/[0.12] rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3 border-b border-white/[0.08] flex items-center justify-between gap-2 bg-[#0E1117]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#D4A853]/15 border border-[#D4A853]/40 flex items-center justify-center text-[#D4A853] shrink-0">
              <ScanText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[14px] font-semibold text-[#F1F5F9] truncate">
                Edición Quirúrgica de Texto (OCR Local)
              </h2>
              <p className="text-[11px] text-[#94A3B8] truncate">
                Solo se cambia el texto que edites o selecciones. Las imágenes y el resto de textos no se tocan.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {slide.retouchOps.length > 0 && (
              <button
                onClick={handleRestoreOriginal}
                className="studio-btn h-8 px-2.5 rounded-lg bg-[#181C24] hover:bg-[#202632] border border-white/[0.1] text-[11px] text-[#E2E8F0] inline-flex items-center gap-1.5"
                title="Quitar parches anteriores y ver imagen original"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span className="hidden sm:inline">Restaurar imagen original</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-white/[0.08] text-[#94A3B8] hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] overflow-hidden">
          {/* Left: Preview with surgical dashed boxes */}
          <div className="p-4 bg-[#090B0E] flex flex-col gap-3 min-h-0 overflow-hidden">
            <div className="rounded-lg bg-[#10B981]/10 border border-[#10B981]/25 px-3 py-1.5 flex items-center gap-2 text-[11px] text-[#A7F3D0]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
              <span>
                Todos los bloques empiezan <strong>Intactos</strong>. Al modificar un texto a la derecha, solo ese bloque se reemplaza sin borrar ni desenfocar el resto.
              </span>
            </div>

            <div
              ref={previewRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              className="relative w-full aspect-video rounded-xl overflow-hidden border border-white/[0.12] bg-[#0B0E14] select-none cursor-crosshair touch-none"
            >
              {previewSrc && (
                <img
                  src={previewSrc}
                  alt={slide.title}
                  className="w-full h-full object-contain pointer-events-none"
                  draggable={false}
                />
              )}

              {!loading &&
                blocks.map((b, idx) => {
                  const meta = ACTION_META[b.action];
                  const isLarge = b.width * b.height > CANVAS_WIDTH * CANVAS_HEIGHT * 0.35;
                  const isSelected = selectedBlockId === b.id;
                  const isIntact = b.action === 'ignore';
                  return (
                    <div
                      key={b.id}
                      data-block-id={b.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedBlockId(b.id);
                      }}
                      style={{
                        left: `${(b.x / CANVAS_WIDTH) * 100}%`,
                        top: `${(b.y / CANVAS_HEIGHT) * 100}%`,
                        width: `${(b.width / CANVAS_WIDTH) * 100}%`,
                        height: `${(b.height / CANVAS_HEIGHT) * 100}%`,
                        borderColor: isSelected ? '#FFFFFF' : meta.color,
                        backgroundColor: meta.bg,
                        borderStyle: isIntact ? 'dashed' : 'solid',
                      }}
                      className={`absolute border-2 rounded cursor-pointer transition ${
                        isSelected ? 'ring-2 ring-white/70 z-20' : isIntact ? 'opacity-70 z-10' : 'z-15'
                      }`}
                    >
                      <span
                        style={{ backgroundColor: isIntact ? '#334155' : meta.color, color: isIntact ? '#E2E8F0' : '#090B0E' }}
                        className="absolute -top-4 left-0 text-[9px] font-bold px-1 rounded-t whitespace-nowrap pointer-events-none"
                      >
                        #{idx + 1} · {meta.label}
                        {isLarge ? ' ⚠ Área grande' : ''}
                      </span>
                    </div>
                  );
                })}

              {dragBox && (
                <div
                  style={{
                    left: `${(dragBox.x / CANVAS_WIDTH) * 100}%`,
                    top: `${(dragBox.y / CANVAS_HEIGHT) * 100}%`,
                    width: `${(dragBox.w / CANVAS_WIDTH) * 100}%`,
                    height: `${(dragBox.h / CANVAS_HEIGHT) * 100}%`,
                  }}
                  className="absolute border-2 border-dashed border-[#38BDF8] bg-[#38BDF8]/15 pointer-events-none"
                />
              )}

              {loading && (
                <div className="absolute inset-0 bg-[#090B0E]/82 backdrop-blur-sm flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <Loader2 className="w-9 h-9 text-[#D4A853] animate-spin" />
                  <div className="text-[13px] font-medium text-[#F1F5F9]">{statusLabel}</div>
                  <div className="w-64 h-1.5 rounded-full bg-white/[0.1] overflow-hidden">
                    <div
                      className="h-full bg-[#D4A853] transition-all duration-200"
                      style={{ width: `${Math.max(5, Math.round(progress * 100))}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
              <span>
                Arrastra sobre la imagen para marcar una zona manual adicional.
              </span>
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#64748B]" /> Intacto
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#D4A853]" /> Editar
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#10B981]" /> Guion
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#38BDF8]" /> Borrar
                </span>
              </div>
            </div>
          </div>

          {/* Right: Preset Actions & Block Editor */}
          <div className="border-l border-white/[0.08] flex flex-col min-h-0">
            <div className="p-3 border-b border-white/[0.08] space-y-2 bg-[#141821]">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                Opciones rápidas
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  onClick={resetToEditedOnly}
                  disabled={loading || blocks.length === 0}
                  className="studio-btn h-7 px-2.5 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.12] text-[11px] font-medium text-[#E2E8F0] inline-flex items-center gap-1 disabled:opacity-40"
                >
                  <ShieldCheck className="w-3 h-3 text-[#10B981]" />
                  Solo editados (Intacto)
                </button>
                <button
                  onClick={() => setAllAction('to-layer')}
                  disabled={loading || blocks.length === 0}
                  className="studio-btn h-7 px-2.5 rounded-md bg-[#181C24] hover:bg-[#202632] border border-[#D4A853]/40 text-[11px] text-[#E3BA68] inline-flex items-center gap-1 disabled:opacity-40"
                >
                  <Type className="w-3 h-3" />
                  Editar todos los textos
                </button>
                <button
                  onClick={applyTedPreset}
                  disabled={loading || blocks.length === 0}
                  className="studio-btn h-7 px-2.5 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.1] text-[11px] text-[#CBD5E1] inline-flex items-center gap-1 disabled:opacity-40"
                >
                  <Sparkles className="w-3 h-3 text-[#D4A853]" />
                  Modo TED (al guion)
                </button>
                <button
                  onClick={() => setAllAction('erase-only')}
                  disabled={loading || blocks.length === 0}
                  className="studio-btn h-7 px-2.5 rounded-md bg-[#181C24] hover:bg-[#202632] border border-[#38BDF8]/40 text-[11px] text-[#7DD3FC] inline-flex items-center gap-1 disabled:opacity-40"
                >
                  <Eraser className="w-3 h-3" />
                  Borrar todo el texto
                </button>
                <button
                  onClick={applyFootersOnly}
                  disabled={loading || blocks.length === 0}
                  className="studio-btn h-7 px-2.5 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.12] text-[11px] text-[#CBD5E1] inline-flex items-center gap-1 disabled:opacity-40"
                >
                  Solo marcas / pies
                </button>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <span className="text-[10px] text-[#94A3B8] shrink-0">
                  Margen de borrado
                </span>
                <input
                  type="range"
                  min={0}
                  max={14}
                  value={patchPadding}
                  onChange={(e) => setPatchPadding(Number(e.target.value))}
                  className="studio-slider flex-1"
                />
                <span className="text-[10px] font-mono text-[#E2E8F0] tabular-nums w-8 text-right">
                  {patchPadding}px
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
              {error && (
                <div className="rounded-lg bg-red-500/15 border border-red-500/30 p-3 text-[12px] text-red-300">
                  {error}
                </div>
              )}

              {!loading && !error && blocks.length === 0 && (
                <div className="text-center py-10 text-[#94A3B8] space-y-2">
                  <ScanText className="w-8 h-8 mx-auto text-[#475569]" />
                  <p className="text-[13px] font-medium text-[#E2E8F0]">
                    No se detectó texto incrustado en esta lámina.
                  </p>
                  <p className="text-[11px] text-[#64748B]">
                    Arrastra sobre la vista previa para marcar una zona manual si deseas limpiarla.
                  </p>
                </div>
              )}

              {blocks.map((b, idx) => {
                const meta = ACTION_META[b.action];
                const isSelected = selectedBlockId === b.id;
                const isModified =
                  b.originalText !== undefined && b.text.trim() !== b.originalText.trim();
                return (
                  <div
                    key={b.id}
                    onClick={() => setSelectedBlockId(b.id)}
                    className={`rounded-xl border p-2.5 space-y-2 transition ${
                      isSelected
                        ? 'bg-[#1D2330] border-white/35'
                        : b.action !== 'ignore'
                          ? 'bg-[#1A202B] border-[#D4A853]/35'
                          : 'bg-[#181C24] border-white/[0.08]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          style={{
                            backgroundColor: b.action === 'ignore' ? '#334155' : meta.color,
                            color: b.action === 'ignore' ? '#F1F5F9' : '#090B0E',
                          }}
                          className="w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0"
                        >
                          {idx + 1}
                        </span>
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-white/25 shrink-0"
                          style={{ backgroundColor: b.sampledColor }}
                          title={`Color muestreado: ${b.sampledColor}`}
                        />
                        <span className="text-[10px] text-[#94A3B8] tabular-nums truncate">
                          {b.confidence}% · ~{b.estimatedFontSize}px
                        </span>
                        {isModified && (
                          <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-[#D4A853]/20 text-[#E3BA68] shrink-0">
                            Editado
                          </span>
                        )}
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          removeBlock(b.id);
                        }}
                        className="p-1 rounded hover:bg-red-500/20 text-[#64748B] hover:text-red-400"
                        title="Descartar caja"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>

                    <textarea
                      data-ocr-block-input={idx + 1}
                      value={b.text}
                      onChange={(e) => handleTextChange(b.id, e.target.value)}
                      rows={2}
                      className="w-full bg-[#0E1117] border border-white/[0.06] focus:border-[#D4A853]/60 rounded-md p-1.5 text-[11px] text-[#F1F5F9] outline-none select-text resize-y"
                    />

                    <div className="grid grid-cols-4 gap-1">
                      {(['ignore', 'to-layer', 'to-script', 'erase-only'] as OcrBlockAction[]).map(
                        (act) => (
                          <button
                            key={act}
                            data-ocr-block-action={`${idx + 1}-${act}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              updateBlock(b.id, { action: act });
                            }}
                            style={
                              b.action === act
                                ? {
                                    borderColor: ACTION_META[act].color,
                                    color: ACTION_META[act].color,
                                    backgroundColor: ACTION_META[act].bg,
                                  }
                                : undefined
                            }
                            className={`h-6 rounded text-[9.5px] font-medium border transition ${
                              b.action === act
                                ? ''
                                : 'bg-[#0E1117] border-white/[0.06] text-[#94A3B8] hover:text-white'
                            }`}
                          >
                            {act === 'ignore'
                              ? 'Intacto'
                              : act === 'to-layer'
                                ? 'Editar'
                                : act === 'to-script'
                                  ? 'Guion'
                                  : 'Borrar'}
                          </button>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer */}
            <div className="p-3.5 border-t border-white/[0.08] bg-[#0E1117] flex items-center justify-between gap-2">
              <div className="text-[11px] text-[#94A3B8] tabular-nums">
                <span className="text-[#D4A853] font-semibold">{layerCount}</span> capas ·{' '}
                <span className="text-[#10B981] font-semibold">{scriptCount}</span> guion ·{' '}
                <span className="text-[#38BDF8] font-semibold">{activeCount}</span> bloques
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={onClose}
                  className="h-9 px-3 rounded-lg bg-[#181C24] hover:bg-[#202632] text-[12px] text-[#CBD5E1]"
                >
                  Cancelar
                </button>
                <button
                  id="btn-apply-ocr-surgery"
                  disabled={loading || activeCount === 0}
                  onClick={handleApply}
                  className="studio-btn h-9 px-4 rounded-lg bg-[#D4A853] hover:bg-[#E3BA68] text-[12px] font-semibold text-[#090B0E] inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Check className="w-4 h-4" />
                  Aplicar Cambios
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
