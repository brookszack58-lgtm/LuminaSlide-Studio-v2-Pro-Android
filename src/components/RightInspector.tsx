import React, { useRef, useState } from 'react';
import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bold,
  Brush,
  CheckCheck,
  ClipboardPaste,
  Copy,
  Crop,
  Eraser,
  Eye,
  EyeOff,
  Italic,
  Lock,
  Paintbrush,
  Palette,
  Pipette,
  Play,
  RotateCcw,
  ScanText,
  Sliders,
  Sparkles,
  Stamp,
  SunMedium,
  Trash2,
  Unlock,
  Upload,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import type { LayerAlignment, StudioStore } from '../store/useStudioStore';
import {
  BLEND_MODE_OPTIONS,
  DEFAULT_ADJUSTMENTS,
  FONT_OPTIONS,
  TRANSITION_OPTIONS,
  createId,
  type BlendMode,
  type FontGroup,
  type ScrimDirection,
  type ShapeLayer,
  type SlideLayer,
  type TextLayer,
  type TextRole,
  type TransitionType,
  type VideoOverlayLayer,
} from '../types/studio';
import { STYLE_PRESETS, renderBaseAndRetouchCanvas } from '../services/imagePipeline';
import { ANIMATED_BACKDROPS } from '../services/animatedBackdrops';
import { runOptionalAIInpaint } from '../services/inpainting';
import { getTransitionConfig } from '../utils/transitions';

interface RightInspectorProps {
  store: StudioStore;
  onOpenAISettings: () => void;
  onOpenOcrSurgery: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onCloseMobile?: () => void;
}

const SliderRow: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (val: number) => void;
}> = ({ label, value, min, max, step = 1, unit = '', onChange }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[11px]">
      <span className="text-[#94A3B8]">{label}</span>
      <span className="text-[#E2E8F0] tabular-nums font-medium">
        {value}
        {unit}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="studio-slider"
    />
  </div>
);

export const RightInspector: React.FC<RightInspectorProps> = ({
  store,
  onOpenAISettings,
  onOpenOcrSurgery,
  onNotify,
  onCloseMobile,
}) => {
  const [aiBusy, setAiBusy] = useState(false);
  const [transitionPreviewTick, setTransitionPreviewTick] = useState(0);
  const [fontGroupFilter, setFontGroupFilter] = useState<'all' | FontGroup>('all');
  const bgUploadRef = useRef<HTMLInputElement>(null);

  const slide = store.activeSlide;
  const layer = store.selectedLayer;

  if (!slide) {
    return (
      <aside className="h-full w-[296px] lg:w-[280px] xl:w-[308px] shrink-0 bg-[#11141A] border-l border-white/[0.08] flex flex-col items-center justify-center p-6 text-center gap-2 relative">
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Cerrar inspector"
            title="Cerrar inspector"
            className="lg:hidden absolute top-2.5 right-2.5 h-8 w-8 rounded-md flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/[0.07] transition"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-[#64748B]">
          <Sliders className="w-4 h-4" />
        </div>
        <p className="text-[12px] font-medium text-[#CBD5E1]">Lienzo limpio</p>
        <p className="text-[11px] leading-relaxed text-[#64748B]">
          Importa diapositivas o documentación para comenzar.
        </p>
      </aside>
    );
  }

  const isRetouchToolActive =
    store.activeTool === 'smart-patch-rect' ||
    store.activeTool === 'smart-patch-brush' ||
    store.activeTool === 'clone-stamp';

  const handleReplaceBgImage = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const img = new Image();
      img.onload = () => {
        store.updateActiveSlide((s) => ({
          ...s,
          baseImageSrc: dataUrl,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          retouchOps: [],
        }));
        onNotify('Imagen de fondo actualizada', 'success');
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleRunAIInpaint = async () => {
    if (!store.aiSettings.apiKey.trim()) {
      onOpenAISettings();
      return;
    }
    const lastRect = [...slide.retouchOps]
      .reverse()
      .find((op) => op.kind === 'smart-patch-rect');
    const targetRect =
      lastRect && lastRect.kind === 'smart-patch-rect'
        ? { x: lastRect.x, y: lastRect.y, width: lastRect.width, height: lastRect.height }
        : { x: 1480, y: 920, width: 400, height: 120 };

    setAiBusy(true);
    try {
      const stageA = await renderBaseAndRetouchCanvas({
        ...slide,
        retouchOps: slide.retouchOps.filter((op) => op !== lastRect),
      });
      const patchDataUrl = await runOptionalAIInpaint(
        stageA,
        targetRect,
        store.aiSettings
      );
      store.addRetouchOp({
        id: createId('ai'),
        kind: 'ai-inpaint',
        x: Math.max(0, targetRect.x - 48),
        y: Math.max(0, targetRect.y - 48),
        width: Math.min(1920, targetRect.width + 96),
        height: Math.min(1080, targetRect.height + 96),
        patchDataUrl,
        prompt: store.aiSettings.defaultPrompt,
      });
      onNotify('Borrado Mágico con IA aplicado correctamente', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'No se pudo completar el borrado con IA.',
        'error'
      );
    } finally {
      setAiBusy(false);
    }
  };

  const renderAlignBar = (layerId: string) => {
    const items: Array<{ id: LayerAlignment; title: string; icon: React.ReactNode }> = [
      { id: 'left', title: 'Alinear izquierda', icon: <AlignStartVertical className="w-3.5 h-3.5" /> },
      { id: 'center-h', title: 'Centrar horizontal', icon: <AlignCenterVertical className="w-3.5 h-3.5" /> },
      { id: 'right', title: 'Alinear derecha', icon: <AlignEndVertical className="w-3.5 h-3.5" /> },
      { id: 'top', title: 'Alinear arriba', icon: <AlignStartHorizontal className="w-3.5 h-3.5" /> },
      { id: 'center-v', title: 'Centrar vertical', icon: <AlignCenterHorizontal className="w-3.5 h-3.5" /> },
      { id: 'bottom', title: 'Alinear abajo', icon: <AlignEndHorizontal className="w-3.5 h-3.5" /> },
    ];
    return (
      <div className="grid grid-cols-6 gap-1">
        {items.map((it) => (
          <button
            key={it.id}
            onClick={() => store.alignLayer(layerId, it.id)}
            title={it.title}
            className="h-7 rounded bg-[#181C24] hover:bg-[#202632] border border-white/[0.06] flex items-center justify-center text-[#94A3B8] hover:text-[#D4A853]"
          >
            {it.icon}
          </button>
        ))}
      </div>
    );
  };

  const renderBlendAndBuildControls = (l: SlideLayer) => (
    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/[0.07]">
      <div className="space-y-1">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
          Fusión
        </div>
        <select
          value={l.blendMode || 'source-over'}
          onChange={(e) =>
            store.updateLayer(l.id, { blendMode: e.target.value as BlendMode })
          }
          className="studio-select w-full h-7 rounded px-1.5 text-[11px] outline-none"
        >
          {BLEND_MODE_OPTIONS.map((bm) => (
            <option key={bm.value} value={bm.value}>
              {bm.label}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
          Aparición en vivo
        </div>
        <select
          value={l.buildStep || 0}
          onChange={(e) =>
            store.updateLayer(l.id, { buildStep: Number(e.target.value) })
          }
          className="studio-select w-full h-7 rounded px-1.5 text-[11px] outline-none"
        >
          <option value={0}>Al entrar</option>
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <option key={n} value={n}>
              En clic {n}
            </option>
          ))}
        </select>
      </div>
    </div>
  );

  const renderLayerHeader = (l: SlideLayer) => (
    <div className="border-b border-white/[0.08] bg-[#0E1117]/70">
      <div className="p-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-wider text-[#D4A853] font-semibold">
            {l.type === 'text'
              ? 'Capa de Texto'
              : l.type === 'shape'
                ? 'Elemento Gráfico'
                : l.type === 'video'
                  ? 'Video B-roll'
                  : 'Imagen Superpuesta'}
          </div>
          <div className="text-[12px] font-medium text-[#F1F5F9] truncate">{l.name}</div>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            onClick={() => store.moveLayerOrder(l.id, 'up')}
            title="Traer adelante"
            className="p-1.5 rounded hover:bg-white/[0.07] text-[#94A3B8] hover:text-white"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => store.moveLayerOrder(l.id, 'down')}
            title="Enviar atrás"
            className="p-1.5 rounded hover:bg-white/[0.07] text-[#94A3B8] hover:text-white"
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => store.updateLayer(l.id, { visible: !l.visible })}
            title={l.visible ? 'Ocultar' : 'Mostrar'}
            className="p-1.5 rounded hover:bg-white/[0.07] text-[#94A3B8] hover:text-white"
          >
            {l.visible ? (
              <Eye className="w-3.5 h-3.5" />
            ) : (
              <EyeOff className="w-3.5 h-3.5 text-[#D4A853]" />
            )}
          </button>
          <button
            onClick={() => store.updateLayer(l.id, { locked: !l.locked })}
            title={l.locked ? 'Desbloquear' : 'Bloquear'}
            className="p-1.5 rounded hover:bg-white/[0.07] text-[#94A3B8] hover:text-white"
          >
            {l.locked ? (
              <Lock className="w-3.5 h-3.5 text-[#D4A853]" />
            ) : (
              <Unlock className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            onClick={() => store.duplicateLayer(l.id)}
            title="Duplicar capa"
            className="p-1.5 rounded hover:bg-white/[0.07] text-[#94A3B8] hover:text-white"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => store.deleteLayer(l.id)}
            title="Eliminar capa"
            className="p-1.5 rounded hover:bg-red-500/20 text-[#94A3B8] hover:text-red-400"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Cerrar inspector"
              title="Cerrar inspector"
              className="lg:hidden p-1.5 rounded hover:bg-white/[0.07] text-[#94A3B8] hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {(l.type === 'text' || l.type === 'shape') && (
        <div className="px-3 pb-2.5 flex items-center gap-1.5">
          <button
            id="btn-copy-layer-style"
            type="button"
            onClick={() => {
              if (store.copySelectedLayerStyle()) {
                onNotify('Estilo copiado (Ctrl+Alt+V para pegar)', 'info');
              }
            }}
            className="flex-1 h-7 rounded-md bg-[#181C24] hover:bg-[#222834] border border-white/[0.08] text-[10.5px] font-medium text-[#CBD5E1] hover:text-white inline-flex items-center justify-center gap-1 transition"
          >
            <Paintbrush className="w-3 h-3 text-[#D4A853]" />
            <span>Copiar estilo</span>
          </button>
          <button
            id="btn-paste-layer-style"
            type="button"
            disabled={!store.copiedLayerStyle || store.copiedLayerStyle.kind !== l.type}
            onClick={() => {
              const applied = store.pasteStyleToSelectedLayers();
              if (applied > 0) {
                onNotify('Estilo aplicado a la capa', 'success');
              } else {
                onNotify('Estilo no compatible con esta capa', 'info');
              }
            }}
            className="flex-1 h-7 rounded-md bg-[#181C24] hover:bg-[#222834] border border-white/[0.08] text-[10.5px] font-medium text-[#7DD3FC] inline-flex items-center justify-center gap-1 transition disabled:opacity-35 disabled:pointer-events-none"
          >
            <ClipboardPaste className="w-3 h-3" />
            <span>Pegar estilo</span>
          </button>
        </div>
      )}
    </div>
  );

  // --- MULTI-LAYER BATCH INSPECTOR (Option 8) ---
  if (store.selectedLayerIds.length > 1) {
    const alignItems: Array<{ id: LayerAlignment; title: string; icon: React.ReactNode }> = [
      { id: 'left', title: 'Alinear izquierda (conjunto)', icon: <AlignStartVertical className="w-3.5 h-3.5" /> },
      { id: 'center-h', title: 'Centrar horizontal', icon: <AlignCenterVertical className="w-3.5 h-3.5" /> },
      { id: 'right', title: 'Alinear derecha', icon: <AlignEndVertical className="w-3.5 h-3.5" /> },
      { id: 'top', title: 'Alinear arriba', icon: <AlignStartHorizontal className="w-3.5 h-3.5" /> },
      { id: 'center-v', title: 'Centrar vertical', icon: <AlignCenterHorizontal className="w-3.5 h-3.5" /> },
      { id: 'bottom', title: 'Alinear abajo', icon: <AlignEndHorizontal className="w-3.5 h-3.5" /> },
    ];
    return (
      <aside className="h-full w-[296px] lg:w-[280px] xl:w-[308px] shrink-0 bg-[#11141A] border-l border-white/[0.08] flex flex-col min-h-0">
        <div className="p-3 border-b border-white/[0.08] bg-[#0E1117]/70 flex items-center justify-between gap-2">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#D4A853] font-semibold">
              Edición en lote
            </div>
            <div className="text-[12.5px] font-semibold text-white">
              Selección múltiple ({store.selectedLayerIds.length} capas)
            </div>
          </div>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="lg:hidden p-1.5 rounded hover:bg-white/[0.07] text-[#94A3B8] hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Alineación del grupo
            </div>
            <div className="grid grid-cols-6 gap-1">
              {alignItems.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => store.alignSelectedLayers(it.id)}
                  title={it.title}
                  className="h-8 rounded bg-[#181C24] hover:bg-[#202632] border border-white/[0.06] flex items-center justify-center text-[#94A3B8] hover:text-[#D4A853]"
                >
                  {it.icon}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Desplazar grupo (±10 px)
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() => store.moveSelectedLayersBy(-10, 0)}
                className="h-8 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] text-[#E2E8F0] flex items-center justify-center"
                title="Izquierda 10px"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => store.moveSelectedLayersBy(0, -10)}
                className="h-8 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] text-[#E2E8F0] flex items-center justify-center"
                title="Arriba 10px"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => store.moveSelectedLayersBy(0, 10)}
                className="h-8 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] text-[#E2E8F0] flex items-center justify-center"
                title="Abajo 10px"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => store.moveSelectedLayersBy(10, 0)}
                className="h-8 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] text-[#E2E8F0] flex items-center justify-center"
                title="Derecha 10px"
              >
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {store.copiedLayerStyle && (
            <button
              type="button"
              onClick={() => {
                const n = store.pasteStyleToSelectedLayers();
                onNotify(
                  n > 0
                    ? `Estilo aplicado a ${n} ${n === 1 ? 'capa' : 'capas'}`
                    : 'Ninguna capa compatible con el estilo copiado',
                  n > 0 ? 'success' : 'info'
                );
              }}
              className="w-full h-9 rounded-lg bg-[#38BDF8]/15 hover:bg-[#38BDF8]/25 border border-[#38BDF8]/40 text-[11.5px] font-semibold text-[#7DD3FC] inline-flex items-center justify-center gap-1.5 transition"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>Pegar estilo copiado ({store.copiedLayerStyle.kind})</span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={store.duplicateSelectedLayers}
              className="h-9 rounded-lg bg-[#181C24] hover:bg-[#202632] border border-white/[0.09] text-[11.5px] font-medium text-[#E2E8F0] inline-flex items-center justify-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5 text-[#D4A853]" />
              <span>Duplicar</span>
            </button>
            <button
              type="button"
              onClick={store.deleteSelectedLayers}
              className="h-9 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-[11.5px] font-medium text-red-300 inline-flex items-center justify-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Eliminar</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => store.setSelectedLayerId(null)}
            className="w-full h-8 rounded-lg bg-transparent hover:bg-white/[0.05] border border-white/[0.08] text-[11px] text-[#94A3B8] hover:text-white"
          >
            Deseleccionar
          </button>
        </div>
      </aside>
    );
  }

  // --- TEXT LAYER INSPECTOR ---
  if (layer && layer.type === 'text') {
    const t: TextLayer = layer;
    const upd = (patch: Partial<TextLayer>, key?: string) =>
      store.updateLayer(t.id, patch, key);

    const roleButtons: Array<{ id: TextRole; label: string }> = [
      { id: 'title', label: 'Título' },
      { id: 'subtitle', label: 'Subtítulo' },
      { id: 'giant-anchor', label: 'Ancla' },
      { id: 'quote', label: 'Cita' },
      { id: 'minimal-quote', label: 'Cita pura' },
      { id: 'paragraph-num', label: 'Nº' },
      { id: 'kicker', label: 'Etiqueta' },
      { id: 'kpi-stat', label: 'KPI' },
      { id: 'callout', label: 'Nota' },
      { id: 'lower-third', label: 'Cintillo' },
      { id: 'signature', label: 'Firma' },
      { id: 'chapter-tag', label: 'Capítulo' },
      { id: 'bullet-list', label: 'Lista' },
      { id: 'impact-banner', label: 'Banner' },
    ];

    const filteredFonts =
      fontGroupFilter === 'all'
        ? FONT_OPTIONS
        : FONT_OPTIONS.filter((f) => f.group === fontGroupFilter);

    return (
      <aside className="h-full w-[296px] lg:w-[280px] xl:w-[308px] shrink-0 bg-[#11141A] border-l border-white/[0.08] flex flex-col min-h-0">
        {renderLayerHeader(t)}
        <div className="flex-1 overflow-y-auto p-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4">
          {renderAlignBar(t.id)}

          <div className="space-y-1.5">
            <label className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Rol tipográfico
            </label>
            <div className="grid grid-cols-4 gap-1">
              {roleButtons.map((rb) => (
                <button
                  key={rb.id}
                  onClick={() => upd({ role: rb.id })}
                  className={`h-7 rounded text-[10px] font-medium border transition truncate px-1 ${
                    t.role === rb.id
                      ? 'bg-[#D4A853]/20 border-[#D4A853] text-[#E3BA68]'
                      : 'bg-[#181C24] border-white/[0.06] text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {rb.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Texto editable
            </label>
            <textarea
              value={t.text}
              onChange={(e) => upd({ text: e.target.value }, 'text')}
              rows={3}
              className="w-full bg-[#181C24] border border-white/[0.08] focus:border-[#D4A853]/60 rounded-lg p-2 text-[12px] text-[#F1F5F9] outline-none resize-y select-text"
            />
          </div>

          <div className="space-y-2.5 pt-2 border-t border-white/[0.07]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                Fuente y jerarquía
              </span>
              <span className="text-[9.5px] font-mono text-[#D4A853] bg-[#D4A853]/12 border border-[#D4A853]/30 px-1.5 py-0.5 rounded-full">
                {FONT_OPTIONS.length} offline
              </span>
            </div>
            <select
              value={t.fontFamily}
              onChange={(e) => upd({ fontFamily: e.target.value })}
              className="studio-select w-full h-8 rounded-md px-2 text-[12px] outline-none"
              style={{ fontFamily: t.fontFamily }}
            >
              {FONT_OPTIONS.map((f) => (
                <option key={f.value} value={f.value} style={{ fontFamily: f.value }}>
                  {f.label} — {f.category}
                </option>
              ))}
            </select>

            <div className="space-y-1.5">
              <div className="grid grid-cols-5 gap-1 bg-[#090B0E] p-0.5 rounded-lg border border-white/[0.08]">
                {(
                  [
                    { id: 'all', label: 'Todas' },
                    { id: 'serif', label: 'Serif' },
                    { id: 'display', label: 'Display' },
                    { id: 'sans', label: 'Sans' },
                    { id: 'script', label: 'Firma' },
                  ] as Array<{ id: 'all' | FontGroup; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFontGroupFilter(tab.id)}
                    className={`h-6 rounded text-[9.5px] font-semibold transition ${
                      fontGroupFilter === tab.id
                        ? 'bg-[#D4A853]/22 text-[#F3CF86]'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="max-h-40 overflow-y-auto grid grid-cols-2 gap-1 pr-0.5">
                {filteredFonts.map((f) => {
                  const selected = t.fontFamily === f.value;
                  return (
                    <button
                      key={f.value}
                      type="button"
                      onClick={() => upd({ fontFamily: f.value })}
                      className={`px-2 py-1.5 rounded-lg border text-left transition ${
                        selected
                          ? 'bg-[#D4A853]/18 border-[#D4A853]/70 text-white'
                          : 'bg-[#181C24] border-white/[0.06] text-[#CBD5E1] hover:border-white/20'
                      }`}
                    >
                      <div
                        className="text-[12.5px] leading-tight truncate"
                        style={{ fontFamily: f.value }}
                      >
                        {f.label}
                      </div>
                      <div className="text-[8.5px] text-[#94A3B8] truncate mt-0.5">
                        {f.category}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <SliderRow
                label="Tamaño"
                value={Math.round(t.fontSize)}
                min={14}
                max={240}
                unit="px"
                onChange={(v) => upd({ fontSize: v }, 'fs')}
              />
              <div className="space-y-1">
                <div className="text-[11px] text-[#94A3B8]">Peso</div>
                <select
                  value={t.fontWeight}
                  onChange={(e) => upd({ fontWeight: Number(e.target.value) })}
                  className="studio-select w-full h-7 rounded px-2 text-[11px] outline-none"
                >
                  <option value={400}>Regular (400)</option>
                  <option value={500}>Medium (500)</option>
                  <option value={600}>SemiBold (600)</option>
                  <option value={700}>Bold (700)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center bg-[#090B0E] p-0.5 rounded-md border border-white/[0.08]">
                {(['left', 'center', 'right'] as const).map((a) => (
                  <button
                    key={a}
                    onClick={() => upd({ align: a })}
                    className={`w-7 h-6 rounded flex items-center justify-center ${
                      t.align === a
                        ? 'bg-[#202632] text-[#D4A853]'
                        : 'text-[#64748B] hover:text-white'
                    }`}
                  >
                    {a === 'left' ? (
                      <AlignLeft className="w-3.5 h-3.5" />
                    ) : a === 'center' ? (
                      <AlignCenter className="w-3.5 h-3.5" />
                    ) : (
                      <AlignRight className="w-3.5 h-3.5" />
                    )}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => upd({ fontWeight: t.fontWeight >= 600 ? 400 : 700 })}
                  className={`w-7 h-7 rounded border flex items-center justify-center ${
                    t.fontWeight >= 600
                      ? 'bg-[#D4A853]/20 border-[#D4A853]/60 text-[#E3BA68]'
                      : 'bg-[#181C24] border-white/[0.08] text-[#94A3B8]'
                  }`}
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() =>
                    upd({ fontStyle: t.fontStyle === 'italic' ? 'normal' : 'italic' })
                  }
                  className={`w-7 h-7 rounded border flex items-center justify-center ${
                    t.fontStyle === 'italic'
                      ? 'bg-[#D4A853]/20 border-[#D4A853]/60 text-[#E3BA68]'
                      : 'bg-[#181C24] border-white/[0.08] text-[#94A3B8]'
                  }`}
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => upd({ uppercase: !t.uppercase })}
                  className={`px-2 h-7 rounded border text-[11px] font-semibold ${
                    t.uppercase
                      ? 'bg-[#D4A853]/20 border-[#D4A853]/60 text-[#E3BA68]'
                      : 'bg-[#181C24] border-white/[0.08] text-[#94A3B8]'
                  }`}
                >
                  AA
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <SliderRow
                label="Interlineado"
                value={Number(t.lineHeight.toFixed(2))}
                min={0.85}
                max={2.4}
                step={0.05}
                onChange={(v) => upd({ lineHeight: v }, 'lh')}
              />
              <SliderRow
                label="Espaciado"
                value={t.letterSpacing}
                min={-4}
                max={24}
                step={0.5}
                unit="px"
                onChange={(v) => upd({ letterSpacing: v }, 'ls')}
              />
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] text-[#94A3B8]">Color y paleta de la escena</div>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={t.color}
                  onChange={(e) => upd({ color: e.target.value }, 'col')}
                  className="w-8 h-8 rounded bg-transparent border border-white/[0.12] cursor-pointer"
                />
                <input
                  type="text"
                  value={t.color.toUpperCase()}
                  onChange={(e) => upd({ color: e.target.value })}
                  className="flex-1 h-8 bg-[#181C24] border border-white/[0.08] rounded px-2 text-[11px] font-mono text-[#E2E8F0] outline-none"
                />
                <button
                  onClick={() => {
                    store.startEyedropper((hex) => upd({ color: hex }));
                    onNotify('Haz clic sobre cualquier punto del lienzo');
                  }}
                  title="Cuentagotas"
                  className="studio-btn h-8 px-2 rounded bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] text-[#38BDF8]"
                >
                  <Pipette className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex gap-1.5 pt-0.5 flex-wrap">
                {store.scenePalette.map((c) => (
                  <button
                    key={c}
                    onClick={() => upd({ color: c })}
                    style={{ backgroundColor: c }}
                    title={`Color de la escena: ${c}`}
                    className="w-5 h-5 rounded-full border border-white/25 hover:scale-110 transition"
                  />
                ))}
              </div>
            </div>
          </div>

          {renderBlendAndBuildControls(t)}

          <div className="space-y-2 pt-2 border-t border-white/[0.07]">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Sombra paralela
              </span>
              <input
                type="checkbox"
                checked={t.shadowEnabled}
                onChange={(e) => upd({ shadowEnabled: e.target.checked })}
                className="accent-[#D4A853]"
              />
            </label>
            {t.shadowEnabled && (
              <div className="space-y-2">
                <SliderRow
                  label="Desenfoque"
                  value={t.shadowBlur}
                  min={0}
                  max={60}
                  unit="px"
                  onChange={(v) => upd({ shadowBlur: v }, 'shb')}
                />
                <div className="grid grid-cols-2 gap-2">
                  <SliderRow
                    label="Offset Y"
                    value={t.shadowOffsetY}
                    min={-30}
                    max={30}
                    onChange={(v) => upd({ shadowOffsetY: v }, 'shoy')}
                  />
                  <div className="flex items-end gap-1.5">
                    <span className="text-[11px] text-[#94A3B8] mb-1">Color</span>
                    <input
                      type="color"
                      value={t.shadowColor}
                      onChange={(e) => upd({ shadowColor: e.target.value })}
                      className="w-7 h-7 rounded bg-transparent border border-white/[0.12]"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2 pt-2 border-t border-white/[0.07]">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Contorno
              </span>
              <input
                type="checkbox"
                checked={t.outlineEnabled}
                onChange={(e) => upd({ outlineEnabled: e.target.checked })}
                className="accent-[#D4A853]"
              />
            </label>
            {t.outlineEnabled && (
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  value={t.outlineColor}
                  onChange={(e) => upd({ outlineColor: e.target.value })}
                  className="w-7 h-7 rounded bg-transparent border border-white/[0.12]"
                />
                <div className="flex-1">
                  <SliderRow
                    label="Grosor"
                    value={t.outlineWidth}
                    min={1}
                    max={10}
                    step={0.5}
                    unit="px"
                    onChange={(v) => upd({ outlineWidth: v }, 'outw')}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2 pt-2 border-t border-white/[0.07]">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Fondo Glass / Pill
              </span>
              <input
                type="checkbox"
                checked={t.bgEnabled}
                onChange={(e) => upd({ bgEnabled: e.target.checked })}
                className="accent-[#D4A853]"
              />
            </label>
            {t.bgEnabled && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={t.bgColor}
                    onChange={(e) => upd({ bgColor: e.target.value })}
                    className="w-7 h-7 rounded bg-transparent border border-white/[0.12]"
                  />
                  <div className="flex-1">
                    <SliderRow
                      label="Opacidad fondo"
                      value={Math.round(t.bgOpacity * 100)}
                      min={0}
                      max={100}
                      unit="%"
                      onChange={(v) => upd({ bgOpacity: v / 100 }, 'bgo')}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <SliderRow
                    label="Radio"
                    value={t.bgRadius}
                    min={0}
                    max={999}
                    unit="px"
                    onChange={(v) => upd({ bgRadius: v }, 'bgr')}
                  />
                  <SliderRow
                    label="Relleno"
                    value={t.bgPadding}
                    min={0}
                    max={80}
                    unit="px"
                    onChange={(v) => upd({ bgPadding: v }, 'bgp')}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2 pt-2 border-t border-white/[0.07]">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Transformación
            </div>
            <SliderRow
              label="Opacidad"
              value={Math.round(t.opacity * 100)}
              min={5}
              max={100}
              unit="%"
              onChange={(v) => upd({ opacity: v / 100 }, 'op')}
            />
            <SliderRow
              label="Rotación"
              value={Math.round(t.rotation)}
              min={-180}
              max={180}
              unit="°"
              onChange={(v) => upd({ rotation: v }, 'rot')}
            />
          </div>
        </div>
      </aside>
    );
  }

  // --- SHAPE / IMAGE OVERLAY INSPECTOR ---
  if (layer && (layer.type === 'shape' || layer.type === 'image')) {
    return (
      <aside className="h-full w-[296px] lg:w-[280px] xl:w-[308px] shrink-0 bg-[#11141A] border-l border-white/[0.08] flex flex-col min-h-0">
        {renderLayerHeader(layer)}
        <div className="flex-1 overflow-y-auto p-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4">
          {renderAlignBar(layer.id)}

          {layer.type === 'shape' && (
            <>
              <div className="space-y-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Relleno
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={(layer as ShapeLayer).fill}
                    onChange={(e) => store.updateLayer(layer.id, { fill: e.target.value })}
                    className="w-8 h-8 rounded bg-transparent border border-white/[0.12]"
                  />
                  <div className="flex-1">
                    <SliderRow
                      label="Opacidad relleno"
                      value={Math.round((layer as ShapeLayer).fillOpacity * 100)}
                      min={0}
                      max={100}
                      unit="%"
                      onChange={(v) =>
                        store.updateLayer(layer.id, { fillOpacity: v / 100 }, 'fo')
                      }
                    />
                  </div>
                  <button
                    onClick={() =>
                      store.startEyedropper((hex) => store.updateLayer(layer.id, { fill: hex }))
                    }
                    className="studio-btn h-8 px-2 rounded bg-[#181C24] border border-white/[0.08] text-[#38BDF8]"
                    title="Cuentagotas"
                  >
                    <Pipette className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex gap-1.5 flex-wrap">
                  {store.scenePalette.map((c) => (
                    <button
                      key={c}
                      onClick={() => store.updateLayer(layer.id, { fill: c })}
                      style={{ backgroundColor: c }}
                      className="w-5 h-5 rounded-full border border-white/25 hover:scale-110 transition"
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-white/[0.07]">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Borde y radio
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={
                      (layer as ShapeLayer).stroke.startsWith('#')
                        ? (layer as ShapeLayer).stroke
                        : '#D4A853'
                    }
                    onChange={(e) => store.updateLayer(layer.id, { stroke: e.target.value })}
                    className="w-7 h-7 rounded bg-transparent border border-white/[0.12]"
                  />
                  <div className="flex-1">
                    <SliderRow
                      label="Grosor borde"
                      value={(layer as ShapeLayer).strokeWidth}
                      min={0}
                      max={16}
                      step={0.5}
                      unit="px"
                      onChange={(v) => store.updateLayer(layer.id, { strokeWidth: v }, 'sw')}
                    />
                  </div>
                </div>
                <SliderRow
                  label="Redondeo"
                  value={(layer as ShapeLayer).cornerRadius}
                  min={0}
                  max={200}
                  unit="px"
                  onChange={(v) => store.updateLayer(layer.id, { cornerRadius: v }, 'cr')}
                />
              </div>
            </>
          )}

          {layer.type === 'image' && (
            <label className="flex items-center justify-between cursor-pointer text-[12px] text-[#E2E8F0]">
              <span>Sombra suave</span>
              <input
                type="checkbox"
                checked={layer.shadowEnabled}
                onChange={(e) =>
                  store.updateLayer(layer.id, { shadowEnabled: e.target.checked })
                }
                className="accent-[#D4A853]"
              />
            </label>
          )}

          {renderBlendAndBuildControls(layer)}

          <div className="space-y-2.5 pt-2 border-t border-white/[0.07]">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Dimensiones y rotación
            </div>
            <SliderRow
              label="Ancho"
              value={Math.round(layer.width)}
              min={16}
              max={1920}
              unit="px"
              onChange={(v) => store.updateLayer(layer.id, { width: v }, 'w')}
            />
            <SliderRow
              label="Alto"
              value={Math.round(layer.height)}
              min={2}
              max={1080}
              unit="px"
              onChange={(v) => store.updateLayer(layer.id, { height: v }, 'h')}
            />
            <SliderRow
              label="Opacidad"
              value={Math.round(layer.opacity * 100)}
              min={5}
              max={100}
              unit="%"
              onChange={(v) => store.updateLayer(layer.id, { opacity: v / 100 }, 'op')}
            />
            <SliderRow
              label="Rotación"
              value={Math.round(layer.rotation)}
              min={-180}
              max={180}
              unit="°"
              onChange={(v) => store.updateLayer(layer.id, { rotation: v }, 'rot')}
            />
          </div>
        </div>
      </aside>
    );
  }

  // --- BASE IMAGE, RETOUCH, OCR, PALETTE, ESTILOS WOW, CAMERA 2.5D & SCRIMS ---
  const scrimButtons: Array<{ id: ScrimDirection; label: string }> = [
    { id: 'none', label: 'Ninguno' },
    { id: 'left', label: 'Izq.' },
    { id: 'bottom', label: 'Abajo' },
    { id: 'top', label: 'Arriba' },
    { id: 'radial', label: 'Radial' },
    { id: 'full', label: 'Todo' },
  ];

  const waypoints = slide.cameraWaypoints || [];

  return (
    <aside className="h-full w-[296px] lg:w-[280px] xl:w-[308px] shrink-0 bg-[#11141A] border-l border-white/[0.08] flex flex-col min-h-0">
      <input
        ref={bgUploadRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleReplaceBgImage(f);
          e.target.value = '';
        }}
      />

      <div className="p-3 border-b border-white/[0.08] bg-[#0E1117]/70 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#D4A853]">
            Imagen y Escena 16:9
          </div>
          <div className="text-[12px] font-medium text-[#F1F5F9] truncate max-w-[180px]">
            {slide.title}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => bgUploadRef.current?.click()}
            title="Cambiar imagen de fondo"
            className="studio-btn h-7 px-2 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] text-[11px] text-[#E2E8F0] inline-flex items-center gap-1"
          >
            <Upload className="w-3 h-3 text-[#D4A853]" />
            Fondo
          </button>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Cerrar inspector"
              title="Cerrar inspector"
              className="lg:hidden h-7 w-7 rounded-md flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/[0.07] transition"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4">
        {/* Retouch & OCR Surgery */}
        <section
          className={`rounded-xl p-2.5 border space-y-2.5 ${
            isRetouchToolActive
              ? 'bg-[#171C26] border-[#38BDF8]/40'
              : 'bg-[#151921] border-white/[0.07]'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#F1F5F9]">
              <Eraser className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span>Limpiar Texto de la Imagen</span>
            </div>
            {slide.retouchOps.length > 0 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#38BDF8]/15 text-[#38BDF8] tabular-nums">
                {slide.retouchOps.length}
              </span>
            )}
          </div>

          <button
            onClick={onOpenOcrSurgery}
            className="studio-btn w-full h-8 rounded-md bg-[#D4A853]/18 hover:bg-[#D4A853]/28 border border-[#D4A853]/45 text-[11px] font-semibold text-[#E3BA68] flex items-center justify-center gap-1.5"
          >
            <ScanText className="w-3.5 h-3.5" />
            <span>Cirugía NotebookLM (OCR 1 Clic)</span>
          </button>

          <div className="grid grid-cols-3 gap-1">
            <button
              onClick={() => {
                store.setActiveTool('smart-patch-rect');
                store.setSelectedLayerId(null);
              }}
              className={`h-8 rounded-md text-[10px] font-medium flex items-center justify-center gap-1 border transition ${
                store.activeTool === 'smart-patch-rect'
                  ? 'bg-[#D4A853] text-[#090B0E] border-[#D4A853]'
                  : 'bg-[#0E1117] text-[#CBD5E1] border-white/[0.07] hover:border-white/[0.2]'
              }`}
            >
              <Eraser className="w-3 h-3" />
              Parche
            </button>
            <button
              onClick={() => {
                store.setActiveTool('smart-patch-brush');
                store.setSelectedLayerId(null);
              }}
              className={`h-8 rounded-md text-[10px] font-medium flex items-center justify-center gap-1 border transition ${
                store.activeTool === 'smart-patch-brush'
                  ? 'bg-[#D4A853] text-[#090B0E] border-[#D4A853]'
                  : 'bg-[#0E1117] text-[#CBD5E1] border-white/[0.07] hover:border-white/[0.2]'
              }`}
            >
              <Brush className="w-3 h-3" />
              Pincel
            </button>
            <button
              onClick={() => {
                store.setActiveTool('clone-stamp');
                store.setSelectedLayerId(null);
              }}
              className={`h-8 rounded-md text-[10px] font-medium flex items-center justify-center gap-1 border transition ${
                store.activeTool === 'clone-stamp'
                  ? 'bg-[#D4A853] text-[#090B0E] border-[#D4A853]'
                  : 'bg-[#0E1117] text-[#CBD5E1] border-white/[0.07] hover:border-white/[0.2]'
              }`}
            >
              <Stamp className="w-3 h-3" />
              Clonar
            </button>
          </div>

          <div className="space-y-1">
            <div className="text-[9.5px] font-semibold uppercase tracking-wider text-[#64748B]">
              Limpieza rápida (1 clic)
            </div>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                disabled={!slide.baseImageSrc}
                onClick={() => {
                  store.applyCornerWatermarkPatch('bottom-right', false);
                  onNotify('Marca inferior derecha limpiada', 'success');
                }}
                className="h-7 px-2 rounded bg-[#0E1117] hover:bg-white/[0.07] border border-white/[0.08] text-[10px] text-[#CBD5E1] disabled:opacity-40 truncate"
              >
                Marca Inf. Der.
              </button>
              <button
                type="button"
                disabled={!slide.baseImageSrc}
                onClick={() => {
                  store.applyCornerWatermarkPatch('bottom-right', true);
                  onNotify('Marca inferior derecha limpiada en todas', 'success');
                }}
                className="h-7 px-2 rounded bg-[#0E1117] hover:bg-[#38BDF8]/15 border border-[#38BDF8]/30 text-[10px] text-[#7DD3FC] disabled:opacity-40 truncate"
              >
                En todas
              </button>
              <button
                type="button"
                disabled={!slide.baseImageSrc}
                onClick={() => {
                  store.applyCornerWatermarkPatch('bottom-left', false);
                  onNotify('Marca inferior izquierda limpiada', 'success');
                }}
                className="h-7 px-2 rounded bg-[#0E1117] hover:bg-white/[0.07] border border-white/[0.08] text-[10px] text-[#CBD5E1] disabled:opacity-40 truncate"
              >
                Marca Inf. Izq.
              </button>
              <button
                type="button"
                disabled={!slide.baseImageSrc}
                onClick={() => {
                  store.optimizeImageReadability();
                  onNotify('Nitidez y contraste de texto optimizados', 'success');
                }}
                className="h-7 px-2 rounded bg-[#0E1117] hover:bg-[#10B981]/15 border border-[#10B981]/30 text-[10px] text-[#6EE7B7] disabled:opacity-40 truncate"
              >
                Nitidez texto
              </button>
            </div>
          </div>

          {store.activeTool === 'smart-patch-rect' && (
            <SliderRow
              label="Suavizado borde"
              value={store.brushSettings.feather ?? 6}
              min={0}
              max={24}
              unit="px"
              onChange={(v) => store.setBrushSettings((p) => ({ ...p, feather: v }))}
            />
          )}

          {store.activeTool === 'smart-patch-brush' && (
            <SliderRow
              label="Tamaño pincel"
              value={store.brushSettings.radius}
              min={10}
              max={160}
              unit="px"
              onChange={(v) => store.setBrushSettings((p) => ({ ...p, radius: v }))}
            />
          )}

          {store.activeTool === 'clone-stamp' && (
            <div className="space-y-2">
              <p className="text-[10px] leading-snug text-[#38BDF8]">
                {store.cloneSource
                  ? `Origen (${Math.round(store.cloneSource.x)}, ${Math.round(
                      store.cloneSource.y
                    )}). Pinta sobre el área a limpiar o cambia el punto.`
                  : 'Toca sobre una zona limpia para fijar el punto de clonado y luego arrastra.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  store.setCloneSource(null);
                  onNotify('Toca la imagen para fijar el nuevo punto de clonado', 'info');
                }}
                className="w-full h-7 rounded bg-[#0E1117] hover:bg-[#38BDF8]/15 border border-[#38BDF8]/35 text-[10px] font-medium text-[#7DD3FC]"
              >
                Fijar nuevo origen (tocar imagen)
              </button>
              <SliderRow
                label="Radio"
                value={store.brushSettings.radius}
                min={10}
                max={180}
                unit="px"
                onChange={(v) => store.setBrushSettings((p) => ({ ...p, radius: v }))}
              />
              <SliderRow
                label="Dureza"
                value={store.brushSettings.hardness}
                min={0}
                max={100}
                unit="%"
                onChange={(v) => store.setBrushSettings((p) => ({ ...p, hardness: v }))}
              />
              <SliderRow
                label="Opacidad"
                value={store.brushSettings.opacity}
                min={10}
                max={100}
                unit="%"
                onChange={(v) => store.setBrushSettings((p) => ({ ...p, opacity: v }))}
              />
            </div>
          )}

          {slide.retouchOps.length > 0 && (
            <div className="flex items-center gap-1.5">
              <button
                onClick={store.undoLastRetouchOp}
                className="flex-1 h-7 rounded bg-[#0E1117] hover:bg-white/[0.06] border border-white/[0.07] text-[10px] text-[#CBD5E1]"
              >
                Deshacer retoque
              </button>
              <button
                onClick={store.clearRetouchOps}
                className="h-7 px-2 rounded bg-[#0E1117] hover:bg-red-500/20 border border-white/[0.07] text-[10px] text-[#94A3B8] hover:text-red-400"
              >
                Limpiar
              </button>
            </div>
          )}

          <button
            onClick={handleRunAIInpaint}
            disabled={aiBusy}
            className="studio-btn w-full h-7 rounded-md bg-[#1D2430] hover:bg-[#252E3D] border border-white/[0.1] text-[10px] font-medium text-[#CBD5E1] flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Wand2 className="w-3 h-3 text-[#D4A853]" />
            <span>
              {aiBusy
                ? 'Procesando IA...'
                : store.aiSettings.apiKey
                  ? 'Borrado Mágico con IA'
                  : 'Configurar Borrado IA (opcional)'}
            </span>
          </button>
        </section>

        {/* Automatic Scene Palette */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              <Palette className="w-3 h-3 text-[#D4A853]" />
              <span>Paleta de la Escena</span>
            </span>
            <button
              onClick={() => {
                store.harmonizeLayersWithPalette(store.scenePalette);
                onNotify('Acentos armonizados con la escena', 'success');
              }}
              className="text-[10px] text-[#D4A853] hover:text-[#E3BA68]"
            >
              Armonizar
            </button>
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {store.scenePalette.map((hex) => (
              <button
                key={hex}
                onClick={() => {
                  navigator.clipboard?.writeText(hex).catch(() => {});
                  onNotify(`Color copiado: ${hex}`);
                }}
                style={{ backgroundColor: hex }}
                title={`Copiar ${hex}`}
                className="h-7 rounded-md border border-white/20 hover:scale-105 transition"
              />
            ))}
          </div>
        </section>

        {/* Estilos Wow Presets + Apply to All */}
        <section className="space-y-2 pt-2 border-t border-white/[0.07]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              <Sparkles className="w-3 h-3 text-[#D4A853]" />
              <span>Estilos Wow</span>
            </div>
            <span className="text-[9.5px] font-mono text-[#D4A853] bg-[#D4A853]/12 border border-[#D4A853]/30 px-1.5 py-0.5 rounded-full">
              {STYLE_PRESETS.length}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {STYLE_PRESETS.map((preset) => {
              const active = slide.adjustments.presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  onClick={() => {
                    store.updateActiveAdjustments({
                      ...preset.adjustments,
                      presetId: preset.id,
                    });
                    if (preset.scrim) {
                      store.updateActiveScrim(preset.scrim);
                    }
                  }}
                  className={`p-2 rounded-lg text-left border transition ${
                    active
                      ? 'bg-[#1D222B] border-[#D4A853] ring-1 ring-[#D4A853]/30'
                      : 'bg-[#181C24] border-white/[0.06] hover:border-white/[0.18]'
                  }`}
                >
                  <div
                    className="h-3.5 w-full rounded mb-1.5"
                    style={{ background: preset.swatch }}
                  />
                  <div className="text-[11px] font-medium text-[#F1F5F9] leading-tight">
                    {preset.name}
                  </div>
                  <div className="text-[9.5px] text-[#64748B]">{preset.subtitle}</div>
                </button>
              );
            })}
          </div>
          <button
            id="btn-apply-style-all"
            onClick={() => {
              store.applyStyleToAllSlides();
              onNotify(
                `Estilo y scrim aplicados a las ${store.project.slides.length} láminas`,
                'success'
              );
            }}
            className="studio-btn w-full h-8 rounded-lg bg-[#181C24] hover:bg-[#202632] border border-white/[0.1] text-[11px] font-medium text-[#E2E8F0] flex items-center justify-center gap-1.5"
          >
            <CheckCheck className="w-3.5 h-3.5 text-[#10B981]" />
            <span>Aplicar estilo a toda la presentación</span>
          </button>
        </section>

        {/* Animated Looping Backdrops (8 procedural themes) */}
        <section className="space-y-2 pt-2 border-t border-white/[0.07]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              <Video className="w-3 h-3 text-[#F472B6]" />
              <span>Fondos Animados en Bucle</span>
            </div>
            <span className="text-[9.5px] font-mono text-[#F472B6] bg-[#F472B6]/12 border border-[#F472B6]/30 px-1.5 py-0.5 rounded-full">
              {ANIMATED_BACKDROPS.length - 1}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {ANIMATED_BACKDROPS.map((bg) => {
              const active = (slide.animatedBackdrop?.id || 'none') === bg.id;
              return (
                <button
                  key={bg.id}
                  onClick={() => store.updateActiveAnimatedBackdrop({ id: bg.id })}
                  className={`p-1.5 rounded-lg text-left border transition ${
                    active
                      ? 'bg-[#1D222B] border-[#F472B6] ring-1 ring-[#F472B6]/30'
                      : 'bg-[#181C24] border-white/[0.06] hover:border-white/[0.18]'
                  }`}
                >
                  <div
                    className="h-3.5 w-full rounded mb-1"
                    style={{ background: bg.swatch }}
                  />
                  <div className="text-[10px] font-medium text-[#F1F5F9] leading-tight truncate">
                    {bg.name}
                  </div>
                </button>
              );
            })}
          </div>
          {slide.animatedBackdrop && slide.animatedBackdrop.id !== 'none' && (
            <div className="space-y-2 pt-1">
              <SliderRow
                label="Velocidad"
                value={slide.animatedBackdrop.speed}
                min={0.3}
                max={2}
                step={0.1}
                unit="x"
                onChange={(v) => store.updateActiveAnimatedBackdrop({ speed: v })}
              />
              <SliderRow
                label="Intensidad"
                value={slide.animatedBackdrop.intensity}
                min={10}
                max={100}
                unit="%"
                onChange={(v) => store.updateActiveAnimatedBackdrop({ intensity: v })}
              />
              <button
                onClick={() => {
                  store.applyAnimatedBackdropToAllSlides(slide.animatedBackdrop);
                  onNotify(
                    `Fondo animado aplicado a las ${store.project.slides.length} láminas`,
                    'success'
                  );
                }}
                className="studio-btn w-full h-7 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.1] text-[10.5px] font-medium text-[#E2E8F0]"
              >
                Aplicar fondo animado a todas
              </button>
            </div>
          )}
        </section>

        {/* 2.5D Virtual Camera Waypoints */}
        <section className="space-y-2 pt-2 border-t border-white/[0.07]">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              <Video className="w-3 h-3 text-[#D4A853]" />
              <span>Cámara 2.5D ({waypoints.length})</span>
            </span>
            <button
              onClick={() => {
                store.setActiveTool('camera-waypoint');
                onNotify('Arrastra sobre el lienzo para definir un encuadre de Cámara 2.5D');
              }}
              className="text-[10px] text-[#D4A853] hover:text-[#E3BA68]"
            >
              + Marcar zona
            </button>
          </div>
          {waypoints.length === 0 ? (
            <p className="text-[10px] text-[#64748B] leading-snug">
              Marca detalles de infografías para hacer zoom cinematográfico en vivo con la tecla C.
            </p>
          ) : (
            <div className="space-y-1">
              {waypoints.map((wp) => (
                <div
                  key={wp.id}
                  className="flex items-center justify-between px-2 py-1.5 rounded bg-[#181C24] border border-white/[0.06] text-[11px]"
                >
                  <span className="text-[#E2E8F0] truncate">{wp.label}</span>
                  <button
                    onClick={() => store.removeCameraWaypoint(wp.id)}
                    className="p-0.5 text-[#64748B] hover:text-red-400"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Reading Scrims */}
        <section className="space-y-2 pt-2 border-t border-white/[0.07]">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              <SunMedium className="w-3 h-3 text-[#D4A853]" />
              <span>Scrim de Lectura</span>
            </span>
            <div className="flex bg-[#090B0E] p-0.5 rounded border border-white/[0.08]">
              <button
                onClick={() => store.updateActiveScrim({ tone: 'dark' })}
                className={`px-2 py-0.5 text-[10px] rounded ${
                  slide.scrim.tone === 'dark' ? 'bg-[#202632] text-white' : 'text-[#64748B]'
                }`}
              >
                Oscuro
              </button>
              <button
                onClick={() => store.updateActiveScrim({ tone: 'light' })}
                className={`px-2 py-0.5 text-[10px] rounded ${
                  slide.scrim.tone === 'light'
                    ? 'bg-[#E2E8F0] text-[#090B0E] font-medium'
                    : 'text-[#64748B]'
                }`}
              >
                Claro
              </button>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {scrimButtons.map((b) => (
              <button
                key={b.id}
                onClick={() => store.updateActiveScrim({ direction: b.id })}
                className={`h-7 rounded text-[10px] font-medium border transition ${
                  slide.scrim.direction === b.id
                    ? 'bg-[#D4A853]/20 border-[#D4A853] text-[#E3BA68]'
                    : 'bg-[#181C24] border-white/[0.06] text-[#94A3B8] hover:text-white'
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>
          {slide.scrim.direction !== 'none' && (
            <SliderRow
              label="Intensidad"
              value={slide.scrim.intensity}
              min={10}
              max={100}
              unit="%"
              onChange={(v) => store.updateActiveScrim({ intensity: v }, 'int')}
            />
          )}
        </section>

        {/* Cinematic Grading */}
        <section className="space-y-2.5 pt-2 border-t border-white/[0.07]">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              <Sliders className="w-3 h-3 text-[#D4A853]" />
              <span>Ajustes Cinematográficos</span>
            </span>
            <button
              onClick={() =>
                store.updateActiveAdjustments({
                  brightness: 0,
                  contrast: 0,
                  saturation: 0,
                  temperature: 0,
                  sharpness: 0,
                  vignette: 0,
                  grain: 0,
                  presetId: 'none',
                })
              }
              className="text-[10px] text-[#64748B] hover:text-[#E2E8F0] inline-flex items-center gap-1"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              Reset
            </button>
          </div>
          <SliderRow
            label="Brillo"
            value={slide.adjustments.brightness}
            min={-60}
            max={60}
            onChange={(v) => store.updateActiveAdjustments({ brightness: v }, 'bri')}
          />
          <SliderRow
            label="Contraste"
            value={slide.adjustments.contrast}
            min={-60}
            max={60}
            onChange={(v) => store.updateActiveAdjustments({ contrast: v }, 'con')}
          />
          <SliderRow
            label="Saturación"
            value={slide.adjustments.saturation}
            min={-100}
            max={80}
            onChange={(v) => store.updateActiveAdjustments({ saturation: v }, 'sat')}
          />
          <SliderRow
            label="Temperatura (Cálido / Frío)"
            value={slide.adjustments.temperature}
            min={-80}
            max={80}
            onChange={(v) => store.updateActiveAdjustments({ temperature: v }, 'tmp')}
          />
          <SliderRow
            label="Nitidez"
            value={slide.adjustments.sharpness}
            min={0}
            max={100}
            onChange={(v) => store.updateActiveAdjustments({ sharpness: v }, 'shp')}
          />
          <SliderRow
            label="Viñeta cinematográfica"
            value={slide.adjustments.vignette}
            min={0}
            max={100}
            onChange={(v) => store.updateActiveAdjustments({ vignette: v }, 'vig')}
          />
          <SliderRow
            label="Grano de cine"
            value={slide.adjustments.grain}
            min={0}
            max={100}
            onChange={(v) => store.updateActiveAdjustments({ grain: v }, 'grn')}
          />
        </section>

        {/* 16:9 Reframe */}
        <section className="space-y-2.5 pt-2 border-t border-white/[0.07]">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              <Crop className="w-3 h-3 text-[#D4A853]" />
              <span>Reencuadre 16:9</span>
            </span>
            <button
              onClick={() =>
                store.updateActiveAdjustments({
                  zoom: DEFAULT_ADJUSTMENTS.zoom,
                  panX: 0,
                  panY: 0,
                  fitMode: 'cover',
                })
              }
              className="text-[10px] text-[#64748B] hover:text-[#E2E8F0]"
            >
              Centrar
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1">
            {(['cover', 'contain'] as const).map((m) => (
              <button
                key={m}
                onClick={() => store.updateActiveAdjustments({ fitMode: m })}
                className={`h-7 rounded text-[10px] font-medium border ${
                  slide.adjustments.fitMode === m
                    ? 'bg-[#D4A853]/20 border-[#D4A853] text-[#E3BA68]'
                    : 'bg-[#181C24] border-white/[0.06] text-[#94A3B8]'
                }`}
              >
                {m === 'cover' ? 'Cubrir 16:9' : 'Ajustar completo'}
              </button>
            ))}
          </div>
          <SliderRow
            label="Zoom imagen"
            value={Math.round(slide.adjustments.zoom * 100)}
            min={50}
            max={260}
            unit="%"
            onChange={(v) => store.updateActiveAdjustments({ zoom: v / 100 }, 'zm')}
          />
          <SliderRow
            label="Desplazar X"
            value={Math.round(slide.adjustments.panX)}
            min={-600}
            max={600}
            unit="px"
            onChange={(v) => store.updateActiveAdjustments({ panX: v }, 'px')}
          />
          <SliderRow
            label="Desplazar Y"
            value={Math.round(slide.adjustments.panY)}
            min={-400}
            max={400}
            unit="px"
            onChange={(v) => store.updateActiveAdjustments({ panY: v }, 'py')}
          />
        </section>

        <section className="space-y-2 pt-2 border-t border-white/[0.07]">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Transición en vivo (esta lámina)
            </div>
            <span className="text-[9.5px] font-mono text-[#38BDF8] bg-[#38BDF8]/12 border border-[#38BDF8]/30 px-1.5 py-0.5 rounded-full shrink-0">
              {TRANSITION_OPTIONS.length} efectos
            </span>
          </div>
          <select
            value={slide.transitionOverride || ''}
            onChange={(e) => {
              store.updateSlideTransition(
                (e.target.value || undefined) as TransitionType | undefined
              );
              setTransitionPreviewTick((n) => n + 1);
            }}
            className="studio-select w-full h-8 rounded-md px-2 text-[11px] outline-none"
          >
            <option value="">Usar transición global</option>
            {TRANSITION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {(() => {
            const effectiveTr: TransitionType =
              slide.transitionOverride || store.project.defaultTransition || 'crossfade';
            const trCfg = getTransitionConfig(effectiveTr, { direction: 'forward' });
            return (
              <div className="space-y-1.5">
                <div
                  className="relative w-full aspect-video rounded-lg overflow-hidden border border-white/[0.1] bg-[#090B0E]"
                  style={trCfg.needsPerspective ? { perspective: '420px' } : undefined}
                >
                  {trCfg.keepPreviousUnderneath && (
                    <div
                      key={`prev-${transitionPreviewTick}`}
                      className={`absolute inset-0 bg-gradient-to-br from-[#1E293B] via-[#0F172A] to-[#020617] flex items-center justify-center ${trCfg.exitClass}`}
                    >
                      <span className="text-[10px] font-mono text-white/45 tracking-wider">
                        LÁMINA A
                      </span>
                    </div>
                  )}
                  <div
                    key={`curr-${transitionPreviewTick}-${effectiveTr}`}
                    className={`absolute inset-0 bg-gradient-to-br from-[#3B2A12] via-[#1B1610] to-[#0B0D12] border border-[#D4A853]/35 flex flex-col items-center justify-center ${trCfg.enterClass}`}
                  >
                    <span className="text-[11px] font-semibold text-[#F3CF86] tracking-wide">
                      LÁMINA B
                    </span>
                    <span className="text-[9px] text-[#CBD5E1]/80 mt-0.5">
                      {TRANSITION_OPTIONS.find((o) => o.value === effectiveTr)?.shortLabel || 'Fundido'}
                      {trCfg.durationMs > 0 ? ` · ${trCfg.durationMs}ms` : ' · instantáneo'}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTransitionPreviewTick((n) => n + 1)}
                    className="studio-btn h-7 rounded-md bg-[#181C24] hover:bg-[#202632] border border-[#38BDF8]/35 text-[10.5px] font-medium text-[#7DD3FC] inline-flex items-center justify-center gap-1"
                  >
                    <Play className="w-3 h-3" />
                    Probar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const chosen =
                        slide.transitionOverride || store.project.defaultTransition || 'crossfade';
                      store.updateProjectMeta({ defaultTransition: chosen });
                      onNotify(
                        `Transición «${
                          TRANSITION_OPTIONS.find((o) => o.value === chosen)?.shortLabel || chosen
                        }» aplicada como global`,
                        'success'
                      );
                    }}
                    className="studio-btn h-7 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.1] text-[10.5px] font-medium text-[#E2E8F0] inline-flex items-center justify-center gap-1"
                  >
                    <CheckCheck className="w-3 h-3 text-[#10B981]" />
                    Aplicar global
                  </button>
                </div>
              </div>
            );
          })()}
        </section>

        <section className="flex items-center justify-between pt-2 border-t border-white/[0.07] pb-2">
          <span className="text-[11px] text-[#94A3B8]">Color base del lienzo</span>
          <input
            type="color"
            value={slide.backgroundColor}
            onChange={(e) =>
              store.updateActiveSlide(
                (s) => ({ ...s, backgroundColor: e.target.value }),
                `bgcol-${slide.id}`
              )
            }
            className="w-8 h-6 rounded bg-transparent border border-white/[0.12] cursor-pointer"
          />
        </section>
      </div>
    </aside>
  );
};
