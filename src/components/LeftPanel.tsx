import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckSquare,
  Clock,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Film,
  GripVertical,
  Hash,
  Image as ImageIcon,
  Images,
  Layers,
  LayoutTemplate,
  Lock,
  Mic,
  Pause,
  Play,
  Plus,
  Shapes,
  Sparkles,
  Square,
  Trash2,
  Type,
  Unlock,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import type { StudioStore } from '../store/useStudioStore';
import {
  BLEND_MODE_OPTIONS,
  SCRIPT_CUES,
  createId,
  estimateSlideSeconds,
  formatDuration,
  type BlendMode,
  type Slide,
} from '../types/studio';
import { renderFullSlideToCanvas } from '../services/exporters';
import {
  deleteVoiceoverAsset,
  resolveVoiceoverUrl,
  saveVoiceoverBlob,
} from '../services/voiceoverStore';

interface LeftPanelProps {
  store: StudioStore;
  onOpenDocsImport: () => void;
  onOpenSlideCreator?: (tab: 'templates' | 'notes') => void;
  onOpenExportModal?: () => void;
  onNotify?: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onCloseMobile?: () => void;
}

const SlideThumbnail: React.FC<{
  slide: Slide;
  isActive: boolean;
}> = ({ slide, isActive }) => {
  const [src, setSrc] = useState<string>('');
  const renderKey = `${slide.id}-${slide.baseImageSrc?.length || 0}-${slide.retouchOps.length}-${JSON.stringify(
    slide.adjustments
  )}-${JSON.stringify(slide.scrim)}-${JSON.stringify(slide.layers)}-${slide.backgroundColor}`;

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      renderFullSlideToCanvas(slide, undefined, 0.16)
        .then((canvas) => {
          if (active) setSrc(canvas.toDataURL('image/jpeg', 0.72));
        })
        .catch(() => {});
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [renderKey]);

  return (
    <div
      className={`relative w-full aspect-video rounded-md overflow-hidden border transition ${
        isActive
          ? 'border-[#D4A853] ring-1 ring-[#D4A853]/30'
          : 'border-white/[0.08] group-hover:border-white/[0.2]'
      } bg-[#090B0E]`}
    >
      {src ? (
        <img src={src} alt={slide.title} className="w-full h-full object-cover" draggable={false} />
      ) : (
        <div
          className="w-full h-full flex items-center justify-center text-[10px] text-[#64748B]"
          style={{ backgroundColor: slide.backgroundColor }}
        >
          16:9
        </div>
      )}
    </div>
  );
};

export const LeftPanel: React.FC<LeftPanelProps> = ({
  store,
  onOpenDocsImport,
  onOpenSlideCreator,
  onOpenExportModal,
  onNotify,
  onCloseMobile,
}) => {
  const [activeTab, setActiveTab] = useState<'slides' | 'layers' | 'script'>('slides');
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [focusedParaId, setFocusedParaId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [multiSelectMode, setMultiSelectMode] = useState(false);

  // Per-slide voiceover recording & preview state (Option 2)
  const [voRecording, setVoRecording] = useState(false);
  const [voRecordingSec, setVoRecordingSec] = useState(0);
  const [voPlaying, setVoPlaying] = useState(false);
  const [voError, setVoError] = useState<string | null>(null);
  const voRecorderRef = useRef<MediaRecorder | null>(null);
  const voStreamRef = useRef<MediaStream | null>(null);
  const voChunksRef = useRef<Blob[]>([]);
  const voStartedAtRef = useRef<number>(0);
  const voTimerRef = useRef<number | null>(null);
  const voAudioRef = useRef<HTMLAudioElement | null>(null);
  const voTargetSlideIdRef = useRef<string>('');
  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  const stopVoPlayback = () => {
    if (voAudioRef.current) {
      voAudioRef.current.pause();
      voAudioRef.current.src = '';
      voAudioRef.current = null;
    }
    setVoPlaying(false);
  };

  const cleanupVoRecorder = () => {
    if (voTimerRef.current !== null) {
      window.clearInterval(voTimerRef.current);
      voTimerRef.current = null;
    }
    voStreamRef.current?.getTracks().forEach((t) => t.stop());
    voStreamRef.current = null;
    voRecorderRef.current = null;
    voChunksRef.current = [];
  };

  useEffect(() => {
    return () => {
      stopVoPlayback();
      const rec = voRecorderRef.current;
      if (rec && rec.state !== 'inactive') {
        try {
          rec.onstop = null;
          rec.stop();
        } catch {
          // ignore
        }
      }
      cleanupVoRecorder();
    };
  }, []);

  useEffect(() => {
    stopVoPlayback();
    setVoError(null);
  }, [store.activeSlide?.id]);

  const activeSlide = store.activeSlide;
  const voicedSlidesCount = store.project.slides.filter((s) => Boolean(s.voiceover)).length;

  const handleToggleVoRecord = async () => {
    if (!activeSlide) return;
    setVoError(null);

    if (voRecording && voRecorderRef.current) {
      try {
        voRecorderRef.current.stop();
      } catch {
        cleanupVoRecorder();
        setVoRecording(false);
      }
      return;
    }

    stopVoPlayback();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoError('Este dispositivo no permite grabar audio desde el micrófono.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
      ];
      const mimeType = preferredTypes.find((t) =>
        typeof MediaRecorder.isTypeSupported === 'function' ? MediaRecorder.isTypeSupported(t) : false
      );
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      const targetSlideId = activeSlide.id;
      const oldAssetKey = activeSlide.voiceover?.assetKey;
      voTargetSlideIdRef.current = targetSlideId;
      voStreamRef.current = stream;
      voRecorderRef.current = recorder;
      voChunksRef.current = [];
      voStartedAtRef.current = Date.now();
      setVoRecordingSec(0);
      setVoRecording(true);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          voChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const elapsedSec = Math.max(0.4, (Date.now() - voStartedAtRef.current) / 1000);
        const type = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(voChunksRef.current, { type });
        cleanupVoRecorder();
        setVoRecording(false);

        if (blob.size < 128) {
          setVoError('Audio demasiado corto; vuelve a intentarlo.');
          return;
        }
        try {
          const meta = await saveVoiceoverBlob(blob, elapsedSec);
          if (oldAssetKey) {
            void deleteVoiceoverAsset(oldAssetKey);
          }
          store.setSlideVoiceover(voTargetSlideIdRef.current, meta);
          onNotify?.(
            `Voz en off guardada (${formatDuration(Math.round(meta.durationSec))})`,
            'success'
          );
        } catch {
          setVoError('No se pudo guardar el audio en la memoria local.');
        }
      };

      recorder.start(200);
      voTimerRef.current = window.setInterval(() => {
        setVoRecordingSec(Math.floor((Date.now() - voStartedAtRef.current) / 1000));
      }, 250);
    } catch {
      cleanupVoRecorder();
      setVoRecording(false);
      setVoError('Permiso de micrófono denegado o no disponible.');
    }
  };

  const handleToggleVoPlay = async () => {
    if (!activeSlide?.voiceover) return;
    if (voPlaying) {
      stopVoPlayback();
      return;
    }
    setVoError(null);
    const url = await resolveVoiceoverUrl(activeSlide.voiceover.assetKey);
    if (!url) {
      setVoError('No se encontró el archivo de audio guardado.');
      return;
    }
    const audio = new Audio(url);
    voAudioRef.current = audio;
    audio.onended = () => setVoPlaying(false);
    audio.onerror = () => {
      setVoPlaying(false);
      setVoError('Error al reproducir la voz en off.');
    };
    setVoPlaying(true);
    await audio.play().catch(() => {
      setVoPlaying(false);
      setVoError('No se pudo iniciar la reproducción.');
    });
  };

  const handleDeleteVo = async () => {
    if (!activeSlide?.voiceover) return;
    stopVoPlayback();
    const key = activeSlide.voiceover.assetKey;
    store.setSlideVoiceover(activeSlide.id, undefined);
    await deleteVoiceoverAsset(key);
    onNotify?.('Voz en off eliminada de esta lámina', 'info');
  };
  const totalSeconds = store.project.slides.reduce(
    (sum, s) => sum + estimateSlideSeconds(s.script),
    0
  );
  const activeSlideSeconds = activeSlide ? estimateSlideSeconds(activeSlide.script) : 0;

  const insertCue = (tag: string) => {
    if (!activeSlide || activeSlide.script.length === 0) return;
    const targetId =
      focusedParaId && activeSlide.script.some((p) => p.id === focusedParaId)
        ? focusedParaId
        : activeSlide.script[activeSlide.script.length - 1].id;

    const el = textareaRefs.current[targetId];
    store.updateActiveSlide((s) => ({
      ...s,
      script: s.script.map((p) => {
        if (p.id !== targetId) return p;
        if (el && typeof el.selectionStart === 'number') {
          const start = el.selectionStart;
          const end = el.selectionEnd;
          const before = p.text.slice(0, start);
          const after = p.text.slice(end);
          const padBefore = before && !before.endsWith(' ') ? ' ' : '';
          const padAfter = after && !after.startsWith(' ') ? ' ' : '';
          return { ...p, text: `${before}${padBefore}${tag}${padAfter}${after}` };
        }
        return { ...p, text: `${p.text}${p.text.endsWith(' ') || !p.text ? '' : ' '}${tag}` };
      }),
    }));
  };

  const addParagraph = () => {
    const newId = createId('p');
    store.updateActiveSlide((s) => ({
      ...s,
      script: [...s.script, { id: newId, text: '' }],
    }));
    setFocusedParaId(newId);
    setTimeout(() => textareaRefs.current[newId]?.focus(), 40);
  };

  const updateParagraph = (id: string, text: string) => {
    store.updateActiveSlide(
      (s) => ({
        ...s,
        script: s.script.map((p) => (p.id === id ? { ...p, text } : p)),
      }),
      `script-${activeSlide?.id}-${id}`
    );
  };

  const deleteParagraph = (id: string) => {
    store.updateActiveSlide((s) => ({
      ...s,
      script: s.script.length > 1 ? s.script.filter((p) => p.id !== id) : [{ id, text: '' }],
    }));
  };

  const addBadgeToCanvas = (num: number) => {
    store.addTextLayer('paragraph-num', {
      badgeNumber: num,
      x: 150 + ((num - 1) % 4) * 120,
      y: 220 + Math.floor((num - 1) / 4) * 110,
    });
  };

  const layersReversed = activeSlide ? [...activeSlide.layers].reverse() : [];
  const hasBuilds = activeSlide?.layers.some((l) => (l.buildStep || 0) > 0) ?? false;

  return (
    <aside className="h-full w-[274px] lg:w-[252px] xl:w-[274px] shrink-0 bg-[#11141A] border-r border-white/[0.08] flex flex-col min-h-0">
      {/* 3-Tab Header: Láminas | Capas | Guion */}
      <div className="p-2 border-b border-white/[0.08] flex items-center gap-1 bg-[#0E1117] shrink-0">
        <div className="flex-1 grid grid-cols-3 gap-1">
          <button
            id="tab-slides"
            onClick={() => setActiveTab('slides')}
            className={`h-8 rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition ${
              activeTab === 'slides'
                ? 'bg-[#181C24] text-[#F1F5F9] border border-white/[0.08]'
                : 'text-[#64748B] hover:text-[#CBD5E1]'
            }`}
          >
            <Images className="w-3 h-3" />
            <span>({store.project.slides.length})</span>
          </button>
          <button
            id="tab-layers"
            onClick={() => setActiveTab('layers')}
            className={`h-8 rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition ${
              activeTab === 'layers'
                ? 'bg-[#181C24] text-[#F1F5F9] border border-white/[0.08]'
                : 'text-[#64748B] hover:text-[#CBD5E1]'
            }`}
          >
            <Layers className="w-3 h-3" />
            <span>Capas</span>
          </button>
          <button
            id="tab-script"
            onClick={() => setActiveTab('script')}
            className={`h-8 rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition ${
              activeTab === 'script'
                ? 'bg-[#181C24] text-[#F1F5F9] border border-white/[0.08]'
                : 'text-[#64748B] hover:text-[#CBD5E1]'
            }`}
          >
            <FileText className="w-3 h-3" />
            <span>Guion</span>
          </button>
        </div>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Cerrar panel izquierdo"
            title="Cerrar panel"
            className="lg:hidden h-8 w-7 shrink-0 rounded-md flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/[0.07] transition"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Slides List Tab */}
      {activeTab === 'slides' && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Always-visible top action toolbar so Nueva lámina & Limpiar todo never clip off-screen */}
          <div className="p-2 border-b border-white/[0.07] bg-[#0E1117]/60 shrink-0 space-y-1.5">
            <div className="flex items-center gap-1.5">
              <button
                id="btn-add-blank-slide"
                onClick={store.addBlankSlide}
                title="Nueva lámina vacía"
                aria-label="Nueva lámina vacía"
                className="studio-btn flex-1 h-8 px-2.5 rounded-lg bg-[#181C24] hover:bg-[#202632] border border-white/[0.09] text-[11.5px] font-medium text-[#E2E8F0] flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[#D4A853] shrink-0" />
                <span>Nueva lámina</span>
              </button>
              {store.project.slides.length > 0 && !confirmClear && (
                <button
                  id="btn-clear-workspace"
                  onClick={() => setConfirmClear(true)}
                  title="Limpiar todo"
                  aria-label="Limpiar todo"
                  className="studio-btn h-8 px-2.5 rounded-lg bg-transparent hover:bg-red-500/10 border border-white/[0.07] hover:border-red-500/35 text-[11px] font-medium text-[#94A3B8] hover:text-red-300 flex items-center justify-center gap-1 shrink-0 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Limpiar</span>
                </button>
              )}
            </div>
            {onOpenSlideCreator && (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  id="btn-left-templates"
                  type="button"
                  onClick={() => onOpenSlideCreator('templates')}
                  className="studio-btn h-7 px-2 rounded-lg bg-[#D4A853]/12 hover:bg-[#D4A853]/22 border border-[#D4A853]/35 text-[10.5px] font-semibold text-[#F3CF86] flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <LayoutTemplate className="w-3 h-3 shrink-0" />
                  <span>Plantillas</span>
                </button>
                <button
                  id="btn-left-notes-to-slides"
                  type="button"
                  onClick={() => onOpenSlideCreator('notes')}
                  className="studio-btn h-7 px-2 rounded-lg bg-[#38BDF8]/12 hover:bg-[#38BDF8]/22 border border-[#38BDF8]/35 text-[10.5px] font-semibold text-[#7DD3FC] flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <Wand2 className="w-3 h-3 shrink-0" />
                  <span>Notas → Láminas</span>
                </button>
              </div>
            )}
            {store.project.slides.length > 0 && confirmClear && (
              <div className="rounded-lg bg-red-500/10 border border-red-500/35 p-2 space-y-1.5">
                <p className="text-[11px] font-medium text-red-200 text-center">
                  ¿Vaciar todas las láminas?
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => {
                      store.clearWorkspace();
                      setConfirmClear(false);
                    }}
                    className="h-7 rounded-md bg-red-500 hover:bg-red-400 text-[11px] font-semibold text-white transition"
                  >
                    Sí, limpiar
                  </button>
                  <button
                    onClick={() => setConfirmClear(false)}
                    className="h-7 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] text-[11px] text-[#CBD5E1] transition"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-2.5">
            {store.project.slides.length === 0 && (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 py-10 gap-2 text-[#64748B]">
                <Images className="w-6 h-6 opacity-40" />
                <p className="text-[11px] font-medium text-[#94A3B8]">Sin láminas activas</p>
                <p className="text-[10px] leading-relaxed">
                  Importa diapositivas o documentación para ver solo tu contenido nuevo.
                </p>
              </div>
            )}
            {store.project.slides.map((slide, idx) => {
              const isActive = slide.id === store.activeSlide?.id;
              const secs = estimateSlideSeconds(slide.script);
              const isDragTarget = dragOverIdx === idx && dragIdx !== idx;
              const camCount = slide.cameraWaypoints?.length || 0;

              return (
                <div
                  key={slide.id}
                  draggable
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverIdx(idx);
                  }}
                  onDragLeave={() => setDragOverIdx(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIdx !== null && dragIdx !== idx) {
                      store.reorderSlides(dragIdx, idx);
                    }
                    setDragIdx(null);
                    setDragOverIdx(null);
                  }}
                  onDragEnd={() => {
                    setDragIdx(null);
                    setDragOverIdx(null);
                  }}
                  onClick={() => store.setActiveSlideId(slide.id)}
                  className={`group rounded-lg p-1.5 cursor-pointer transition border ${
                    isActive
                      ? 'bg-[#181C24] border-[#D4A853]/40'
                      : 'bg-transparent border-transparent hover:bg-white/[0.03]'
                  } ${isDragTarget ? 'border-t-2 border-t-[#38BDF8]' : ''}`}
                >
                  <div className="flex items-center justify-between mb-1 px-0.5">
                    <div className="flex items-center gap-1 min-w-0">
                      <GripVertical className="w-3 h-3 text-[#475569] opacity-60 group-hover:opacity-100 shrink-0 cursor-grab" />
                      <span
                        className={`text-[10px] font-semibold tabular-nums ${
                          isActive ? 'text-[#D4A853]' : 'text-[#64748B]'
                        }`}
                      >
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="text-[11px] text-[#CBD5E1] truncate">
                        {slide.title}
                      </span>
                    </div>
                    <div
                      className={`flex items-center gap-0.5 transition shrink-0 ${
                        isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          store.duplicateSlide(slide.id);
                        }}
                        title="Duplicar lámina"
                        className="p-1 rounded hover:bg-white/[0.1] text-[#94A3B8] hover:text-white"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          store.deleteSlide(slide.id);
                        }}
                        title="Eliminar lámina"
                        className="p-1 rounded hover:bg-red-500/20 text-[#94A3B8] hover:text-red-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <SlideThumbnail slide={slide} isActive={isActive} />

                  <div className="mt-1 px-0.5 flex items-center justify-between text-[10px] text-[#64748B]">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="w-2.5 h-2.5" />
                      {formatDuration(secs)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {slide.voiceover && (
                        <span
                          className="inline-flex items-center gap-0.5 text-[#34D399] font-medium tabular-nums"
                          title="Voz en off grabada para video narrado"
                        >
                          <Mic className="w-2.5 h-2.5" />
                          {formatDuration(Math.round(slide.voiceover.durationSec))}
                        </span>
                      )}
                      {camCount > 0 && (
                        <span className="text-[#D4A853]" title="Recorridos de cámara 2.5D">
                          {camCount} cam
                        </span>
                      )}
                      {slide.retouchOps.length > 0 && (
                        <span className="text-[#38BDF8]" title="Parches aplicados">
                          {slide.retouchOps.length} retoq.
                        </span>
                      )}
                      {slide.layers.length > 0 && <span>{slide.layers.length} capas</span>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Layer Tree Tab (Blend Modes + Progressive Click Reveal Builds) */}
      {activeTab === 'layers' && !activeSlide && (
        <div className="flex-1 flex flex-col items-center justify-center text-center px-5 py-10 gap-2 text-[#64748B]">
          <Layers className="w-6 h-6 opacity-40" />
          <p className="text-[11px] font-medium text-[#94A3B8]">Sin lámina seleccionada</p>
          <p className="text-[10px] leading-relaxed">
            Crea una lámina vacía o importa diapositivas para gestionar capas.
          </p>
        </div>
      )}
      {activeTab === 'layers' && activeSlide && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-2.5 border-b border-white/[0.06] bg-[#0E1117]/60 space-y-2">
            <div className="flex items-center justify-between gap-1.5 text-[11px]">
              <span className="font-semibold text-[#E2E8F0] truncate">
                Capas ({activeSlide.layers.length})
                {store.selectedLayerIds.length > 1 && (
                  <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#D4A853]/20 text-[#F3CF86] text-[9.5px] font-mono">
                    {store.selectedLayerIds.length} sel.
                  </span>
                )}
              </span>
              <button
                id="btn-layers-multiselect"
                type="button"
                onClick={() => setMultiSelectMode((v) => !v)}
                title="Activar selección múltiple táctil (o Shift+clic en el lienzo)"
                className={`h-6 px-2 rounded border text-[10px] font-medium inline-flex items-center gap-1 transition shrink-0 ${
                  multiSelectMode
                    ? 'bg-[#D4A853] text-[#090B0E] border-[#D4A853]'
                    : 'bg-[#181C24] text-[#94A3B8] border-white/[0.08] hover:text-white'
                }`}
              >
                <CheckSquare className="w-3 h-3" />
                <span>Multi-sel.</span>
              </button>
            </div>
            <button
              id="btn-auto-builds"
              onClick={store.autoAssignBuildSteps}
              disabled={activeSlide.layers.length === 0}
              className="studio-btn w-full h-7 rounded-md bg-[#181C24] hover:bg-[#202632] border border-[#D4A853]/35 text-[11px] font-medium text-[#E3BA68] flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <Sparkles className="w-3 h-3" />
              <span>
                {hasBuilds ? 'Quitar secuencia por clic' : 'Auto-animar 1..N por clic'}
              </span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-2 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-1.5">
            {layersReversed.length === 0 ? (
              <div className="text-center py-8 px-3 text-[11px] text-[#64748B]">
                No hay capas superpuestas en esta lámina. Usa «Añadir» o «Cirugía OCR» para crear texto editable.
              </div>
            ) : (
              layersReversed.map((l) => {
                const isSel = store.selectedLayerIds.includes(l.id);
                return (
                  <div
                    key={l.id}
                    onClick={(e) => {
                      store.selectLayer(l.id, multiSelectMode || e.shiftKey);
                      store.setActiveTool('select');
                    }}
                    className={`rounded-lg p-2 border cursor-pointer transition space-y-1.5 ${
                      isSel
                        ? 'bg-[#1C222D] border-[#D4A853]/60 ring-1 ring-[#D4A853]/25'
                        : 'bg-[#161A22] border-white/[0.06] hover:border-white/[0.16]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {l.type === 'text' ? (
                          <Type className="w-3 h-3 text-[#D4A853] shrink-0" />
                        ) : l.type === 'image' ? (
                          <ImageIcon className="w-3 h-3 text-[#38BDF8] shrink-0" />
                        ) : l.type === 'video' ? (
                          <Video className="w-3 h-3 text-[#F472B6] shrink-0" />
                        ) : (
                          <Shapes className="w-3 h-3 text-[#10B981] shrink-0" />
                        )}
                        <span className="text-[11px] font-medium text-[#E2E8F0] truncate">
                          {l.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            store.moveLayerOrder(l.id, 'up');
                          }}
                          title="Subir capa"
                          className="p-0.5 rounded hover:bg-white/[0.1] text-[#94A3B8]"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            store.moveLayerOrder(l.id, 'down');
                          }}
                          title="Bajar capa"
                          className="p-0.5 rounded hover:bg-white/[0.1] text-[#94A3B8]"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            store.updateLayer(l.id, { visible: !l.visible });
                          }}
                          className="p-0.5 rounded hover:bg-white/[0.1] text-[#94A3B8]"
                        >
                          {l.visible ? (
                            <Eye className="w-3 h-3" />
                          ) : (
                            <EyeOff className="w-3 h-3 text-[#D4A853]" />
                          )}
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            store.updateLayer(l.id, { locked: !l.locked });
                          }}
                          className="p-0.5 rounded hover:bg-white/[0.1] text-[#94A3B8]"
                        >
                          {l.locked ? (
                            <Lock className="w-3 h-3 text-[#D4A853]" />
                          ) : (
                            <Unlock className="w-3 h-3" />
                          )}
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            store.deleteLayer(l.id);
                          }}
                          className="p-0.5 rounded hover:bg-red-500/20 text-[#94A3B8] hover:text-red-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    <div
                      className="grid grid-cols-2 gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <select
                        value={l.blendMode || 'source-over'}
                        onChange={(e) =>
                          store.updateLayer(l.id, { blendMode: e.target.value as BlendMode })
                        }
                        title="Modo de fusión"
                        className="studio-select h-6 rounded px-1 text-[9.5px] outline-none"
                      >
                        {BLEND_MODE_OPTIONS.map((bm) => (
                          <option key={bm.value} value={bm.value}>
                            {bm.label}
                          </option>
                        ))}
                      </select>
                      <select
                        value={l.buildStep || 0}
                        onChange={(e) =>
                          store.updateLayer(l.id, { buildStep: Number(e.target.value) })
                        }
                        title="Paso de aparición en vivo"
                        className="studio-select h-6 rounded px-1 text-[9.5px] outline-none"
                      >
                        <option value={0}>Al entrar</option>
                        {[1, 2, 3, 4, 5, 6].map((n) => (
                          <option key={n} value={n}>
                            Clic {n}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })
            )}

            {/* Locked Base Plate Indicator */}
            <div className="rounded-lg p-2 bg-[#0E1117] border border-white/[0.05] flex items-center justify-between text-[11px] text-[#64748B]">
              <span className="inline-flex items-center gap-1.5">
                <ImageIcon className="w-3 h-3" />
                Fondo Base 16:9 (Etapa B)
              </span>
              <Lock className="w-3 h-3 opacity-60" />
            </div>
          </div>
        </div>
      )}

      {/* Presenter Script Tab */}
      {activeTab === 'script' && !activeSlide && (
        <div className="flex-1 flex flex-col items-center justify-center text-center px-5 py-10 gap-3 text-[#64748B]">
          <FileText className="w-6 h-6 opacity-40" />
          <p className="text-[11px] font-medium text-[#94A3B8]">Sin guion activo</p>
          <p className="text-[10px] leading-relaxed">
            Importa un documento o crea una lámina para redactar tu guion numerado.
          </p>
          <button
            id="btn-script-import-docs"
            onClick={onOpenDocsImport}
            className="studio-btn mt-1 h-8 px-3 rounded-lg bg-[#181C24] hover:bg-[#202632] border border-[#D4A853]/35 text-[11px] font-medium text-[#E3BA68] flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Importar documentación</span>
          </button>
        </div>
      )}
      {activeTab === 'script' && activeSlide && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="px-2.5 py-2 border-b border-white/[0.06] bg-[#0E1117]/60 shrink-0 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[#E2E8F0] truncate">
                Lámina {store.activeSlideIndex + 1} · {activeSlide.title}
              </span>
              <span
                className="inline-flex items-center gap-1 text-[#10B981] font-medium tabular-nums shrink-0 ml-2"
                title={`Tiempo total estimado: ${formatDuration(totalSeconds)}`}
              >
                <Clock className="w-3 h-3" />
                {formatDuration(activeSlideSeconds)}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={addParagraph}
                className="studio-btn flex-1 h-8 px-2 rounded-lg bg-[#181C24] hover:bg-[#202632] border border-white/[0.09] text-[11px] font-medium text-[#E2E8F0] flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[#D4A853] shrink-0" />
                <span>Párrafo {activeSlide.script.length + 1}</span>
              </button>
              <button
                id="btn-script-import-docs"
                onClick={onOpenDocsImport}
                title="Importar documentación (.docx / .txt / .md)"
                className="studio-btn h-8 px-2.5 rounded-lg bg-transparent hover:bg-[#D4A853]/10 border border-white/[0.07] hover:border-[#D4A853]/35 text-[11px] font-medium text-[#CBD5E1] hover:text-[#E3BA68] flex items-center justify-center gap-1 shrink-0 whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5 text-[#D4A853] shrink-0" />
                <span>Doc.</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-1">
              {SCRIPT_CUES.map((cue) => (
                <button
                  key={cue.tag}
                  onClick={() => insertCue(cue.tag)}
                  style={{ color: cue.color, backgroundColor: cue.bg }}
                  className="text-[10px] font-medium px-2 py-0.5 rounded-full hover:brightness-125 transition border border-white/[0.06]"
                >
                  + {cue.tag}
                </button>
              ))}
            </div>

            {/* Option 2: Per-slide Voiceover Recorder -> Narrated Video */}
            <div className="rounded-lg bg-[#141821] border border-white/[0.08] p-2 space-y-1.5">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8] inline-flex items-center gap-1">
                  <Mic className={`w-3 h-3 ${voRecording ? 'text-red-400 animate-pulse' : 'text-[#34D399]'}`} />
                  <span>Voz en Off</span>
                </span>
                {activeSlide.voiceover && !voRecording && (
                  <span className="text-[9.5px] font-mono text-[#34D399] tabular-nums">
                    {formatDuration(Math.round(activeSlide.voiceover.durationSec))}
                  </span>
                )}
                {voRecording && (
                  <span className="text-[9.5px] font-mono text-red-300 tabular-nums animate-pulse">
                    REC {formatDuration(voRecordingSec)}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1">
                <button
                  id="btn-slide-vo-record"
                  type="button"
                  onClick={() => void handleToggleVoRecord()}
                  className={`flex-1 h-7 px-2 rounded-md text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 transition ${
                    voRecording
                      ? 'bg-red-600 hover:bg-red-500 text-white'
                      : 'bg-[#181C24] hover:bg-[#222834] border border-white/[0.09] text-[#E2E8F0]'
                  }`}
                >
                  {voRecording ? (
                    <>
                      <Square className="w-3 h-3 fill-current" />
                      <span>Detener</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-3 h-3 text-[#34D399]" />
                      <span>{activeSlide.voiceover ? 'Regrabar' : 'Grabar voz'}</span>
                    </>
                  )}
                </button>
                {activeSlide.voiceover && !voRecording && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleToggleVoPlay()}
                      title={voPlaying ? 'Pausar audio' : 'Escuchar voz en off'}
                      className="h-7 w-7 rounded-md bg-[#181C24] hover:bg-[#222834] border border-white/[0.09] text-[#7DD3FC] flex items-center justify-center shrink-0"
                    >
                      {voPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteVo()}
                      title="Eliminar voz en off"
                      className="h-7 w-7 rounded-md bg-[#181C24] hover:bg-red-500/20 border border-white/[0.09] text-[#94A3B8] hover:text-red-300 flex items-center justify-center shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </>
                )}
              </div>

              {voError && (
                <div className="text-[9.5px] text-amber-200 leading-snug">{voError}</div>
              )}

              {voicedSlidesCount > 0 && onOpenExportModal && (
                <button
                  type="button"
                  onClick={onOpenExportModal}
                  className="w-full h-7 rounded-md bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[#10B981]/35 text-[10px] font-semibold text-[#6EE7B7] inline-flex items-center justify-center gap-1 transition"
                >
                  <Film className="w-3 h-3" />
                  <span>Compilar Video Narrado ({voicedSlidesCount}/{store.project.slides.length})</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-2.5">
            {activeSlide.script.map((para, idx) => {
              const num = idx + 1;
              return (
                <div
                  key={para.id}
                  className="rounded-lg bg-[#181C24] border border-white/[0.08] p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-[#D4A853] inline-flex items-center gap-1">
                      Párrafo {num}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => addBadgeToCanvas(num)}
                        title={`Insertar número "${num}." en el lienzo`}
                        className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-white/[0.05] hover:bg-[#D4A853]/20 text-[#94A3B8] hover:text-[#D4A853] transition"
                      >
                        <Hash className="w-2.5 h-2.5" />
                        <span>Al lienzo</span>
                      </button>
                      {activeSlide.script.length > 1 && (
                        <button
                          onClick={() => deleteParagraph(para.id)}
                          title="Eliminar párrafo"
                          className="p-0.5 rounded hover:bg-red-500/20 text-[#64748B] hover:text-red-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <textarea
                    ref={(el) => {
                      textareaRefs.current[para.id] = el;
                    }}
                    value={para.text}
                    onFocus={() => setFocusedParaId(para.id)}
                    onChange={(e) => updateParagraph(para.id, e.target.value)}
                    rows={4}
                    placeholder="Escribe lo que dirás en este bloque..."
                    className="w-full bg-[#0E1117] border border-white/[0.06] focus:border-[#D4A853]/50 rounded-md p-2 text-[12px] leading-relaxed text-[#E2E8F0] placeholder-[#475569] outline-none resize-y select-text"
                  />
                </div>
              );
            })}
          </div>

          <div className="px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] border-t border-white/[0.08] bg-[#0E1117]/70 shrink-0">
            <div className="flex items-center justify-between text-[10.5px] text-[#64748B]">
              <span>Tiempo total estimado</span>
              <span className="tabular-nums font-medium text-[#94A3B8]">
                {formatDuration(totalSeconds)}
              </span>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
