import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Copy,
  Mic,
  Plus,
  Trash2,
  Video,
} from 'lucide-react';
import type { StudioStore } from '../store/useStudioStore';
import {
  estimateSlideSeconds,
  formatDuration,
  type Slide,
} from '../types/studio';
import { renderFullSlideToCanvas } from '../services/exporters';
import { buildSlideThumbSignature } from '../utils/performanceUtils';

interface StoryboardViewProps {
  store: StudioStore;
}

const StoryboardCardThumb: React.FC<{ slide: Slide; isActive: boolean }> = React.memo(
  ({ slide, isActive }) => {
    const [src, setSrc] = useState(slide.thumbnailCache || '');
    const renderKey = buildSlideThumbSignature(slide);

    useEffect(() => {
      let alive = true;
      const timer = window.setTimeout(() => {
        renderFullSlideToCanvas(slide, undefined, 0.22)
          .then((c) => {
            if (!alive) return;
            setSrc(c.toDataURL('image/jpeg', 0.72));
          })
          .catch(() => {});
      }, 120);
      return () => {
        alive = false;
        window.clearTimeout(timer);
      };
    }, [renderKey]);

    return (
      <div
        className={`aspect-video w-full rounded-lg overflow-hidden border bg-[#090B0E] ${
          isActive ? 'border-[#D4A853]' : 'border-white/[0.08]'
        }`}
      >
        {src ? (
          <img
            src={src}
            alt={slide.title}
            className="w-full h-full object-cover"
            draggable={false}
          />
        ) : (
          <div
            className="w-full h-full flex items-center justify-center text-[11px] text-[#64748B]"
            style={{ backgroundColor: slide.backgroundColor }}
          >
            16:9
          </div>
        )}
      </div>
    );
  }
);

export const StoryboardView: React.FC<StoryboardViewProps> = ({ store }) => {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const slides = store.project.slides;

  return (
    <div
      id="view-storyboard"
      className="flex-1 min-w-0 bg-[#090B0E] overflow-y-auto p-5 sm:p-7"
    >
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-semibold text-white">
              Vista Storyboard ({slides.length} {slides.length === 1 ? 'lámina' : 'láminas'})
            </h2>
            <p className="text-[11.5px] text-[#94A3B8]">
              Arrastra o usa las flechas para reorganizar. Toca cualquier tarjeta para abrirla en el editor.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => store.addBlankSlide()}
              className="studio-btn h-8 px-3 rounded-lg bg-[#D4A853] hover:bg-[#E3BA68] text-[#090B0E] text-[11.5px] font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Nueva lámina
            </button>
            <button
              type="button"
              onClick={() => store.setEditorViewMode('canvas')}
              className="studio-btn h-8 px-3 rounded-lg bg-[#181C24] hover:bg-[#222834] border border-white/[0.1] text-[11.5px] font-medium text-[#E2E8F0]"
            >
              Volver al lienzo
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {slides.map((slide, idx) => {
            const isActive = slide.id === store.activeSlideId;
            const secs = slide.voiceover?.durationSec ?? estimateSlideSeconds(slide.script);
            const hasVideo = slide.layers.some((l) => l.type === 'video' && l.visible);
            const hasBackdrop = Boolean(
              slide.animatedBackdrop && slide.animatedBackdrop.id !== 'none'
            );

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
                onDrop={() => {
                  if (dragIdx !== null && dragIdx !== idx) {
                    store.reorderSlides(dragIdx, idx);
                  }
                  setDragIdx(null);
                  setDragOverIdx(null);
                }}
                onClick={() => {
                  store.setActiveSlideId(slide.id);
                  store.setEditorViewMode('canvas');
                }}
                className={`group rounded-xl p-2.5 border cursor-pointer transition space-y-2 ${
                  dragOverIdx === idx && dragIdx !== idx
                    ? 'bg-[#1D2432] border-[#38BDF8] scale-[1.01]'
                    : isActive
                      ? 'bg-[#161B25] border-[#D4A853]/70 ring-1 ring-[#D4A853]/30'
                      : 'bg-[#11141A] border-white/[0.08] hover:border-white/[0.22]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10.5px] font-mono font-semibold text-[#D4A853]">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <div
                    className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => store.reorderSlides(idx, idx - 1)}
                      className="p-1 rounded hover:bg-white/[0.08] text-[#94A3B8] disabled:opacity-25"
                      title="Mover antes"
                    >
                      <ArrowLeft className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === slides.length - 1}
                      onClick={() => store.reorderSlides(idx, idx + 1)}
                      className="p-1 rounded hover:bg-white/[0.08] text-[#94A3B8] disabled:opacity-25"
                      title="Mover después"
                    >
                      <ArrowRight className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => store.duplicateSlide(slide.id)}
                      className="p-1 rounded hover:bg-white/[0.08] text-[#94A3B8] hover:text-white"
                      title="Duplicar"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => store.deleteSlide(slide.id)}
                      className="p-1 rounded hover:bg-red-500/20 text-[#94A3B8] hover:text-red-300"
                      title="Eliminar"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <StoryboardCardThumb slide={slide} isActive={isActive} />

                <div className="space-y-1">
                  <div className="text-[12px] font-medium text-[#F1F5F9] truncate">
                    {slide.title}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[9.5px] text-[#94A3B8]">
                    <span className="inline-flex items-center gap-0.5 font-mono">
                      <Clock className="w-2.5 h-2.5" />
                      {formatDuration(secs)}
                    </span>
                    {slide.voiceover && (
                      <span className="px-1.5 py-0.2 rounded-full bg-[#10B981]/18 border border-[#10B981]/35 text-[#6EE7B7] inline-flex items-center gap-0.5">
                        <Mic className="w-2.5 h-2.5" />
                        Voz
                      </span>
                    )}
                    {(hasVideo || hasBackdrop) && (
                      <span className="px-1.5 py-0.2 rounded-full bg-[#F472B6]/15 border border-[#F472B6]/35 text-[#F9A8D4] inline-flex items-center gap-0.5">
                        <Video className="w-2.5 h-2.5" />
                        {hasVideo ? 'B-roll' : 'Animado'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
