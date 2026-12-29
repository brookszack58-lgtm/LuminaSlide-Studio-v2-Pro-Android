import React, { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  FileText,
  Layers,
  LayoutTemplate,
  Plus,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import {
  formatDuration,
  type PresetId,
  type Slide,
} from '../types/studio';
import { STYLE_PRESETS } from '../services/imagePipeline';
import {
  SAMPLE_NOTES_OUTLINE,
  SLIDE_TEMPLATES,
  buildSlideFromTemplate,
  convertNotesToSlides,
  parseNotesToOutline,
  resolveTemplatePalette,
  type NotesDensity,
  type SlideTemplateId,
} from '../services/slideTemplates';

interface SlideCreatorModalProps {
  initialTab?: 'templates' | 'notes';
  hasExistingSlides: boolean;
  onInsertSlides: (slides: Slide[], replaceAll: boolean) => void;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const LAYOUT_LABELS: Record<SlideTemplateId | 'contenido-editorial', string> = {
  'portada-impacto': 'Portada',
  'tarjetas-kpi': 'KPIs',
  comparativa: 'Antes / Después',
  'linea-tiempo': 'Línea de tiempo',
  'cita-editorial': 'Cita',
  'cierre-cta': 'Cierre CTA',
  'contenido-editorial': 'Contenido',
};

const TemplateWireframe: React.FC<{ kind: SlideTemplateId; presetId: PresetId }> = ({
  kind,
  presetId,
}) => {
  const p = resolveTemplatePalette(presetId);
  return (
    <div
      className="w-full aspect-video rounded-lg border overflow-hidden relative p-2.5 flex flex-col justify-between"
      style={{ backgroundColor: p.bg, borderColor: `${p.accent}55` }}
    >
      {kind === 'portada-impacto' && (
        <div className="flex items-center gap-2 h-full px-1">
          <div className="w-1 h-12 rounded-full" style={{ backgroundColor: p.accent }} />
          <div className="space-y-1.5 flex-1">
            <div className="h-1.5 w-14 rounded-full" style={{ backgroundColor: p.accent }} />
            <div className="h-3 w-3/4 rounded" style={{ backgroundColor: p.textPrimary }} />
            <div className="h-2.5 w-1/2 rounded" style={{ backgroundColor: p.textPrimary, opacity: 0.7 }} />
            <div className="h-1.5 w-2/3 rounded mt-1" style={{ backgroundColor: p.textSecondary, opacity: 0.55 }} />
          </div>
        </div>
      )}
      {kind === 'tarjetas-kpi' && (
        <div className="h-full flex flex-col gap-2">
          <div className="h-2 w-24 rounded" style={{ backgroundColor: p.textPrimary }} />
          <div className="grid grid-cols-3 gap-1.5 flex-1">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="rounded border p-1.5 flex flex-col justify-center gap-1"
                style={{ backgroundColor: p.surface, borderColor: `${p.border}70` }}
              >
                <div className="h-2.5 w-8 rounded" style={{ backgroundColor: p.accent }} />
                <div className="h-1 w-full rounded" style={{ backgroundColor: p.textSecondary, opacity: 0.5 }} />
                <div className="h-1 w-2/3 rounded" style={{ backgroundColor: p.textSecondary, opacity: 0.35 }} />
              </div>
            ))}
          </div>
        </div>
      )}
      {kind === 'comparativa' && (
        <div className="h-full flex flex-col gap-1.5">
          <div className="h-2 w-20 mx-auto rounded" style={{ backgroundColor: p.textPrimary }} />
          <div className="grid grid-cols-2 gap-2 flex-1">
            <div
              className="rounded border p-1.5 space-y-1"
              style={{ backgroundColor: p.surface, borderColor: `${p.textSecondary}55` }}
            >
              <div className="h-1 w-8 rounded" style={{ backgroundColor: p.textSecondary }} />
              <div className="h-1 w-full rounded" style={{ backgroundColor: p.textSecondary, opacity: 0.4 }} />
              <div className="h-1 w-4/5 rounded" style={{ backgroundColor: p.textSecondary, opacity: 0.4 }} />
            </div>
            <div
              className="rounded border p-1.5 space-y-1"
              style={{ backgroundColor: p.surface, borderColor: p.accent }}
            >
              <div className="h-1 w-10 rounded" style={{ backgroundColor: p.accent }} />
              <div className="h-1 w-full rounded" style={{ backgroundColor: p.textPrimary, opacity: 0.7 }} />
              <div className="h-1 w-4/5 rounded" style={{ backgroundColor: p.textPrimary, opacity: 0.7 }} />
            </div>
          </div>
        </div>
      )}
      {kind === 'linea-tiempo' && (
        <div className="h-full flex flex-col justify-between py-1">
          <div className="h-2 w-24 rounded" style={{ backgroundColor: p.textPrimary }} />
          <div className="relative flex items-center justify-between px-2">
            <div className="absolute left-2 right-2 h-0.5" style={{ backgroundColor: p.accent }} />
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="w-3.5 h-3.5 rounded-full relative z-10"
                style={{ backgroundColor: p.accent }}
              />
            ))}
          </div>
          <div className="grid grid-cols-4 gap-1">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-7 rounded border"
                style={{ backgroundColor: p.surface, borderColor: `${p.border}60` }}
              />
            ))}
          </div>
        </div>
      )}
      {kind === 'cita-editorial' && (
        <div className="h-full flex flex-col items-center justify-center gap-1.5 px-3">
          <div className="h-1 w-6 rounded" style={{ backgroundColor: p.accent }} />
          <div className="h-2 w-full rounded" style={{ backgroundColor: p.textPrimary }} />
          <div className="h-2 w-4/5 rounded" style={{ backgroundColor: p.textPrimary, opacity: 0.85 }} />
          <div className="h-1 w-12 rounded mt-1" style={{ backgroundColor: p.accent }} />
        </div>
      )}
      {kind === 'cierre-cta' && (
        <div className="h-full flex items-center justify-center p-1">
          <div
            className="w-full h-full rounded-lg border flex flex-col items-center justify-center gap-1.5 px-3"
            style={{ backgroundColor: p.surface, borderColor: p.accent }}
          >
            <div className="h-2 w-24 rounded" style={{ backgroundColor: p.textPrimary }} />
            <div className="h-1 w-28 rounded" style={{ backgroundColor: p.textSecondary, opacity: 0.6 }} />
            <div className="h-3 w-16 rounded-full mt-1" style={{ backgroundColor: p.accent }} />
          </div>
        </div>
      )}
    </div>
  );
};

export const SlideCreatorModal: React.FC<SlideCreatorModalProps> = ({
  initialTab = 'templates',
  hasExistingSlides,
  onInsertSlides,
  onClose,
  onNotify,
}) => {
  const [tab, setTab] = useState<'templates' | 'notes'>(initialTab);
  const [presetId, setPresetId] = useState<PresetId>('obsidiana-oro');
  const [rawNotes, setRawNotes] = useState('');
  const [density, setDensity] = useState<NotesDensity>('equilibrada');
  const [replaceAll, setReplaceAll] = useState(!hasExistingSlides);

  const outline = useMemo(
    () => parseNotesToOutline(rawNotes, { presetId, density }),
    [rawNotes, presetId, density]
  );

  const totalEstimatedSec = useMemo(
    () => outline.reduce((sum, item) => sum + item.estimatedSeconds, 0),
    [outline]
  );

  const handleInsertOneTemplate = (templateId: SlideTemplateId, name: string) => {
    const slide = buildSlideFromTemplate(templateId, presetId);
    onInsertSlides([slide], false);
    onNotify(`Plantilla "${name}" insertada con guion listo`, 'success');
    onClose();
  };

  const handleInsertFullPack = () => {
    const pack = SLIDE_TEMPLATES.map((t) => buildSlideFromTemplate(t.id, presetId));
    onInsertSlides(pack, replaceAll);
    onNotify(`Paquete editorial de ${pack.length} láminas insertado`, 'success');
    onClose();
  };

  const handleGenerateFromNotes = () => {
    const slides = convertNotesToSlides(rawNotes, { presetId, density });
    if (slides.length === 0) {
      onNotify('Pega tus notas o pulsa "Cargar ejemplo" primero.', 'error');
      return;
    }
    onInsertSlides(slides, replaceAll);
    onNotify(
      `${slides.length} ${slides.length === 1 ? 'lámina generada' : 'láminas generadas'} con guion sincronizado`,
      'success'
    );
    onClose();
  };

  return (
    <div
      id="modal-slide-creator"
      className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <div className="w-full max-w-4xl max-h-[92dvh] rounded-2xl bg-[#11141A] border border-white/[0.12] shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.08] bg-[#0E1117] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[#D4A853]/18 border border-[#D4A853]/40 flex items-center justify-center text-[#D4A853] shrink-0">
              <LayoutTemplate className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[14px] font-semibold text-white truncate">
                Plantillas editoriales y Notas → Láminas
              </h2>
              <p className="text-[11px] text-[#94A3B8] truncate">
                Crea láminas completas en 1 clic con guion listo para teleprompter (100% offline)
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-[#181C24] hover:bg-[#222834] text-[#94A3B8] hover:text-white flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs + Style Palette Strip */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-white/[0.08] bg-[#0F131A] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex bg-[#090B0E] p-1 rounded-lg border border-white/[0.08]">
              <button
                id="tab-creator-templates"
                onClick={() => setTab('templates')}
                className={`h-7 px-3 rounded-md text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition ${
                  tab === 'templates'
                    ? 'bg-[#D4A853] text-[#090B0E]'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <LayoutTemplate className="w-3.5 h-3.5" />
                Plantillas 1 clic
              </button>
              <button
                id="tab-creator-notes"
                onClick={() => setTab('notes')}
                className={`h-7 px-3 rounded-md text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition ${
                  tab === 'notes'
                    ? 'bg-[#D4A853] text-[#090B0E]'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5" />
                Notas → Láminas + Guion
              </button>
            </div>

            {hasExistingSlides && (
              <label className="inline-flex items-center gap-2 text-[11px] text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={replaceAll}
                  onChange={(e) => setReplaceAll(e.target.checked)}
                  className="accent-[#D4A853] rounded"
                />
                Reemplazar proyecto actual
              </label>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            <span className="text-[10px] font-semibold text-[#64748B] uppercase tracking-wider shrink-0 mr-1">
              Estilo:
            </span>
            {STYLE_PRESETS.filter((s) => s.id !== 'none').map((st) => {
              const selected = presetId === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setPresetId(st.id)}
                  className={`h-6 px-2 rounded-full border text-[10px] font-medium inline-flex items-center gap-1.5 shrink-0 transition ${
                    selected
                      ? 'bg-[#D4A853]/18 border-[#D4A853] text-white'
                      : 'bg-[#181C24] border-white/[0.08] text-[#94A3B8] hover:text-white'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/25"
                    style={{ background: st.swatch }}
                  />
                  {st.name}
                  {selected && <Check className="w-2.5 h-2.5 text-[#D4A853]" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {tab === 'templates' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {SLIDE_TEMPLATES.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="rounded-xl bg-[#181C24] border border-white/[0.08] hover:border-[#D4A853]/55 p-3 flex flex-col gap-2.5 transition"
                  >
                    <TemplateWireframe kind={tpl.previewKind} presetId={presetId} />
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold text-white truncate">
                          {tpl.name}
                        </div>
                        <div className="text-[10.5px] text-[#94A3B8] leading-snug">
                          {tpl.subtitle}
                        </div>
                      </div>
                      <span
                        className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider shrink-0"
                        style={{
                          backgroundColor: `${tpl.accentColor}22`,
                          color: tpl.accentColor,
                        }}
                      >
                        {tpl.badge}
                      </span>
                    </div>
                    <button
                      id={`btn-insert-tpl-${tpl.id}`}
                      type="button"
                      onClick={() => handleInsertOneTemplate(tpl.id, tpl.name)}
                      className="h-8 rounded-lg bg-[#0F131A] hover:bg-[#D4A853] border border-white/[0.1] hover:border-[#D4A853] text-[11px] font-semibold text-[#E2E8F0] hover:text-[#090B0E] inline-flex items-center justify-center gap-1.5 transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Insertar lámina
                    </button>
                  </div>
                ))}
              </div>

              <div className="rounded-xl bg-[#181C24] border border-[#D4A853]/30 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Sparkles className="w-4 h-4 text-[#D4A853] shrink-0" />
                  <div>
                    <div className="text-[12px] font-semibold text-white">
                      ¿Empiezas desde cero?
                    </div>
                    <div className="text-[10.5px] text-[#94A3B8]">
                      Inserta las 6 plantillas coordinadas con el estilo elegido y guion base.
                    </div>
                  </div>
                </div>
                <button
                  id="btn-insert-full-pack"
                  type="button"
                  onClick={handleInsertFullPack}
                  className="h-8 px-4 rounded-lg bg-[#D4A853] hover:bg-[#E3BA68] text-[#090B0E] text-[11.5px] font-semibold inline-flex items-center gap-1.5"
                >
                  <Layers className="w-3.5 h-3.5" />
                  Insertar paquete completo (6 láminas)
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] gap-4">
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11.5px] font-semibold text-[#F1F5F9] inline-flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-[#D4A853]" />
                    Pega tus notas o esquema
                  </label>
                  <button
                    id="btn-load-notes-sample"
                    type="button"
                    onClick={() => setRawNotes(SAMPLE_NOTES_OUTLINE)}
                    className="h-6 px-2.5 rounded-md bg-[#181C24] hover:bg-[#222834] border border-[#D4A853]/35 text-[10.5px] font-semibold text-[#F3CF86]"
                  >
                    Cargar ejemplo
                  </button>
                </div>

                <textarea
                  id="textarea-notes-to-slides"
                  value={rawNotes}
                  onChange={(e) => setRawNotes(e.target.value)}
                  placeholder={`Separa cada lámina con línea en blanco, "---" o "# Título".\nEjemplo:\n# Mi Presentación\nSubtítulo breve\n\n# Resultados\n- +120% alcance\n- 3.5x retorno`}
                  className="w-full min-h-[260px] flex-1 rounded-xl bg-[#090B0E] border border-white/[0.1] focus:border-[#D4A853]/60 p-3 text-[12px] leading-relaxed text-[#E2E8F0] placeholder:text-[#475569] outline-none resize-none font-mono"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10.5px] text-[#94A3B8]">Densidad del guion:</span>
                  <div className="inline-flex bg-[#090B0E] p-0.5 rounded-lg border border-white/[0.08]">
                    {(['compacta', 'equilibrada', 'detallada'] as NotesDensity[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDensity(d)}
                        className={`h-6 px-2.5 rounded-md text-[10.5px] font-medium capitalize transition ${
                          density === d
                            ? 'bg-[#D4A853]/22 text-[#F3CF86] border border-[#D4A853]/50'
                            : 'text-[#94A3B8] hover:text-white border border-transparent'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 min-h-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold text-[#F1F5F9]">
                    Vista previa ({outline.length}{' '}
                    {outline.length === 1 ? 'lámina' : 'láminas'})
                  </span>
                  <span className="text-[10.5px] font-mono text-[#D4A853] inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {formatDuration(totalEstimatedSec)}
                  </span>
                </div>

                <div className="flex-1 min-h-[220px] max-h-[340px] overflow-y-auto space-y-2 pr-1">
                  {outline.length === 0 ? (
                    <div className="h-full rounded-xl border border-dashed border-white/[0.12] bg-[#0F131A] flex flex-col items-center justify-center p-6 text-center gap-2 text-[#64748B]">
                      <Wand2 className="w-6 h-6 opacity-50" />
                      <p className="text-[11.5px] font-medium text-[#94A3B8]">
                        Detectamos automáticamente portadas, KPIs, comparativas, citas, líneas de tiempo y cierre.
                      </p>
                    </div>
                  ) : (
                    outline.map((item, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl bg-[#181C24] border border-white/[0.08] p-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-white truncate">
                            {idx + 1}. {item.title}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-[#38BDF8]/15 border border-[#38BDF8]/30 text-[9px] font-bold text-[#7DD3FC] shrink-0">
                            {LAYOUT_LABELS[item.layout]}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-[#94A3B8]">
                          <span>
                            {item.bullets.length}{' '}
                            {item.bullets.length === 1 ? 'punto' : 'puntos'} · guion incluido
                          </span>
                          <span className="font-mono">{formatDuration(item.estimatedSeconds)}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <button
                  id="btn-generate-notes-slides"
                  type="button"
                  disabled={outline.length === 0}
                  onClick={handleGenerateFromNotes}
                  className="h-9 rounded-xl bg-[#D4A853] hover:bg-[#E3BA68] text-[#090B0E] text-[12px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40 transition"
                >
                  <Sparkles className="w-4 h-4" />
                  Generar {outline.length || ''} {outline.length === 1 ? 'lámina' : 'láminas'} + guion
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
