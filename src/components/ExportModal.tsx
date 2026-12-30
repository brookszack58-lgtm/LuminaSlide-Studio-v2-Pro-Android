import React, { useState } from 'react';
import {
  BookOpenText,
  CheckCircle2,
  Download,
  FileArchive,
  FileImage,
  FileText,
  Film,
  Loader2,
  Mic,
  Presentation,
  Sparkles,
  X,
} from 'lucide-react';
import { formatDuration, type ProjectData, type Slide } from '../types/studio';
import {
  exportAllSlidesZip,
  exportSingleSlideImage,
  exportToEditablePptx,
  exportToHandoutPdf,
  exportToPdf,
} from '../services/exporters';
import {
  DEFAULT_RECORDING_RESOLUTION,
  RECORDING_RESOLUTION_OPTIONS,
  exportAutomatedVideoShowcase,
  resolveRecordingDimensions,
  resolveRecordingResolutionSpec,
  type RecordingAspect,
  type RecordingResolution,
} from '../services/videoRecorder';
import { exportNarratedPresentationVideo } from '../services/narratedVideoCompiler';
import { computeNarratedTimeline } from '../services/voiceoverStore';
import { exportProjectFile } from '../services/storage';

interface ExportModalProps {
  project: ProjectData;
  activeSlide: Slide;
  activeSlideIndex: number;
  onOpenThumbnailStudio?: () => void;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  project,
  activeSlide,
  activeSlideIndex,
  onOpenThumbnailStudio,
  onClose,
  onNotify,
}) => {
  const [busy, setBusy] = useState(false);
  const [statusLabel, setStatusLabel] = useState('');
  const [pct, setPct] = useState(0);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  const [narratedAspect, setNarratedAspect] = useState<RecordingAspect>('16:9');
  const [videoResolution, setVideoResolution] = useState<RecordingResolution>(
    DEFAULT_RECORDING_RESOLUTION
  );
  const [silentSlideSec, setSilentSlideSec] = useState(4);
  const narratedTimeline = computeNarratedTimeline(project.slides, silentSlideSec);
  const resSpec = resolveRecordingResolutionSpec(videoResolution);
  const showcaseDims = resolveRecordingDimensions('16:9', videoResolution);
  const narratedDims = resolveRecordingDimensions(narratedAspect, videoResolution);

  const runExport = async (action: () => Promise<string>) => {
    setBusy(true);
    setDoneMsg(null);
    setPct(10);
    try {
      const fileName = await action();
      setPct(100);
      setDoneMsg(`Descargado: ${fileName}`);
      onNotify(`Archivo listo: ${fileName}`, 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Ocurrió un error al exportar.',
        'error'
      );
      setStatusLabel('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#11141A] border border-white/[0.12] rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div>
            <h2 className="text-[15px] font-semibold text-[#F1F5F9]">
              Exportar Presentación
            </h2>
            <p className="text-[11px] text-[#94A3B8]">
              {project.slides.length} {project.slides.length === 1 ? 'lámina' : 'láminas'} en formato 16:9 Full HD (1920×1080)
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/[0.08] text-[#94A3B8] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-2.5 max-h-[80vh] overflow-y-auto">
          {/* Primary Editable PPTX */}
          <button
            id="btn-export-pptx"
            disabled={busy}
            onClick={() =>
              runExport(() =>
                exportToEditablePptx(project, (lbl, p) => {
                  setStatusLabel(lbl);
                  setPct(p);
                })
              )
            }
            className="studio-btn w-full p-3.5 rounded-xl bg-[#D4A853]/12 hover:bg-[#D4A853]/20 border border-[#D4A853]/45 text-left flex items-center gap-3.5 disabled:opacity-50"
          >
            <div className="w-10 h-10 rounded-lg bg-[#D4A853] text-[#090B0E] flex items-center justify-center shrink-0">
              <Presentation className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-semibold text-[#F1F5F9]">
                PowerPoint Editable (.pptx)
              </div>
              <div className="text-[11px] text-[#CBD5E1]">
                Fondo retocado HD + textos, formas y notas del presentador 100% editables
              </div>
            </div>
            <Download className="w-4 h-4 text-[#D4A853] shrink-0" />
          </button>

          {/* Speaker Handout PDF (Slide + Numbered Script) */}
          <button
            id="btn-export-handout-pdf"
            disabled={busy}
            onClick={() =>
              runExport(() =>
                exportToHandoutPdf(project, (lbl, p) => {
                  setStatusLabel(lbl);
                  setPct(p);
                })
              )
            }
            className="studio-btn w-full p-3 rounded-xl bg-[#181C24] hover:bg-[#202632] border border-[#10B981]/35 text-left flex items-center gap-3.5 disabled:opacity-50"
          >
            <div className="w-10 h-10 rounded-lg bg-[#10B981]/15 text-[#10B981] flex items-center justify-center shrink-0">
              <BookOpenText className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-medium text-[#F1F5F9]">
                PDF Guion del Orador (Lámina + Notas)
              </div>
              <div className="text-[11px] text-[#94A3B8]">
                A4 vertical con miniatura 16:9, tiempos y párrafos numerados para ensayar
              </div>
            </div>
            <Download className="w-4 h-4 text-[#10B981] shrink-0" />
          </button>

          {/* Multipage HD PDF */}
          <button
            id="btn-export-pdf"
            disabled={busy}
            onClick={() =>
              runExport(() =>
                exportToPdf(project, (lbl, p) => {
                  setStatusLabel(lbl);
                  setPct(p);
                })
              )
            }
            className="studio-btn w-full p-3 rounded-xl bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] text-left flex items-center gap-3.5 disabled:opacity-50"
          >
            <div className="w-10 h-10 rounded-lg bg-[#222938] text-[#38BDF8] flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-medium text-[#F1F5F9]">
                PDF Multipágina HD (.pdf)
              </div>
              <div className="text-[11px] text-[#94A3B8]">
                Documento 16:9 listo para compartir o imprimir
              </div>
            </div>
            <Download className="w-4 h-4 text-[#94A3B8] shrink-0" />
          </button>

          {/* Shared Video Resolution Selector (480p -> 4K) */}
          <div className="p-3 rounded-xl bg-[#181C24] border border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-semibold text-[#F1F5F9]">
                Resolución de video (480p → 4K)
              </span>
              <span className="text-[10px] font-mono text-[#D4A853]">
                {resSpec.label} · {showcaseDims.width}×{showcaseDims.height}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1 bg-[#090B0E] p-1 rounded-lg border border-white/[0.06]">
              {RECORDING_RESOLUTION_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  id={`btn-export-res-${opt.id}`}
                  type="button"
                  disabled={busy}
                  onClick={() => setVideoResolution(opt.id)}
                  className={`h-7 rounded-md text-[10.5px] font-semibold font-mono transition disabled:opacity-50 ${
                    videoResolution === opt.id
                      ? opt.id === '2160p' || opt.id === '1440p'
                        ? 'bg-[#D4A853]/25 text-[#F3CF86] border border-[#D4A853]/60'
                        : 'bg-[#10B981]/25 text-[#6EE7B7] border border-[#10B981]/55'
                      : 'text-[#94A3B8] hover:text-white border border-transparent'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              ))}
            </div>
            {videoResolution === '2160p' && (
              <p className="text-[10px] text-amber-300/90 leading-snug">
                4K Ultra HD exige más GPU/RAM en dispositivos móviles; si notas lentitud prueba 2K o 1080p.
              </p>
            )}
          </div>

          {/* Automated Showcase Video */}
          <button
            id="btn-export-video"
            disabled={busy}
            onClick={() =>
              runExport(() =>
                exportAutomatedVideoShowcase(
                  project,
                  (lbl, p) => {
                    setStatusLabel(lbl);
                    setPct(p);
                  },
                  videoResolution
                )
              )
            }
            className="studio-btn w-full p-3 rounded-xl bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] text-left flex items-center gap-3.5 disabled:opacity-50"
          >
            <div className="w-10 h-10 rounded-lg bg-[#222938] text-[#E3BA68] flex items-center justify-center shrink-0">
              <Film className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-medium text-[#F1F5F9]">
                Video Showcase {resSpec.shortLabel} (.mp4 / .webm)
              </div>
              <div className="text-[11px] text-[#94A3B8]">
                Recorrido automático {showcaseDims.width}×{showcaseDims.height} con fundidos y Ken Burns
              </div>
            </div>
            <Download className="w-4 h-4 text-[#94A3B8] shrink-0" />
          </button>

          {/* Automated Narrated Video (Slide-by-Slide Voiceover -> MP4/WebM) */}
          <div className="p-3.5 rounded-xl bg-[#10B981]/10 border border-[#10B981]/35 space-y-2.5">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#10B981]/20 text-[#34D399] flex items-center justify-center shrink-0">
                <Mic className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[13px] font-semibold text-[#F1F5F9]">
                  Video Narrado Automático (Voz por lámina)
                </div>
                <div className="text-[10.5px] text-[#94A3B8]">
                  {narratedTimeline.narratedCount}/{project.slides.length} láminas con voz · {narratedDims.width}×{narratedDims.height} · Dur.:{' '}
                  <span className="font-mono text-[#6EE7B7]">
                    {formatDuration(Math.max(1, Math.round(narratedTimeline.totalDurationSec)))}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
              <div className="inline-flex rounded-lg bg-[#090B0E] border border-white/[0.08] p-0.5">
                {(['16:9', '9:16'] as const).map((asp) => (
                  <button
                    key={asp}
                    type="button"
                    onClick={() => setNarratedAspect(asp)}
                    className={`h-6 px-2 rounded font-mono font-semibold ${
                      narratedAspect === asp
                        ? 'bg-[#10B981]/25 text-[#6EE7B7]'
                        : 'text-[#94A3B8]'
                    }`}
                  >
                    {asp}
                  </button>
                ))}
              </div>
              <div className="inline-flex items-center gap-1 text-[#94A3B8]">
                <span>Sin voz:</span>
                {[3, 4, 6].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setSilentSlideSec(sec)}
                    className={`h-6 px-2 rounded font-mono border ${
                      silentSlideSec === sec
                        ? 'bg-[#D4A853]/20 border-[#D4A853]/50 text-[#F3CF86]'
                        : 'bg-[#090B0E] border-white/[0.08] text-[#94A3B8]'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            <button
              id="btn-export-narrated-video"
              type="button"
              disabled={busy}
              onClick={() =>
                runExport(() =>
                  exportNarratedPresentationVideo(project, {
                    aspect: narratedAspect,
                    resolution: videoResolution,
                    silentSlideSec,
                    onProgress: (lbl, p) => {
                      setStatusLabel(lbl);
                      setPct(p);
                    },
                  })
                )
              }
              className="studio-btn w-full h-8 rounded-lg bg-[#10B981] hover:bg-[#14CC8E] text-[#051812] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Film className="w-3.5 h-3.5" />
              Generar Video Narrado {resSpec.shortLabel} ({narratedAspect})
            </button>
          </div>

          {onOpenThumbnailStudio && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                onClose();
                onOpenThumbnailStudio();
              }}
              className="studio-btn w-full p-3 rounded-xl bg-[#D4A853]/10 hover:bg-[#D4A853]/18 border border-[#D4A853]/35 text-left flex items-center gap-3 disabled:opacity-50"
            >
              <div className="w-9 h-9 rounded-lg bg-[#D4A853]/20 text-[#F3CF86] flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[12.5px] font-semibold text-[#F1F5F9]">
                  Abrir Estudio de Miniaturas y Portadas
                </div>
                <div className="text-[10.5px] text-[#94A3B8]">
                  Portadas YouTube 16:9 y Reels/TikTok 9:16 con zonas seguras y recorte IA
                </div>
              </div>
            </button>
          )}

          {/* Single HD Images */}
          <div className="grid grid-cols-2 gap-2">
            <button
              disabled={busy}
              onClick={() =>
                runExport(async () => {
                  setStatusLabel('Generando PNG 1920×1080...');
                  return exportSingleSlideImage(
                    activeSlide,
                    'png',
                    project.name,
                    activeSlideIndex
                  );
                })
              }
              className="studio-btn p-3 rounded-xl bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] text-left flex items-center gap-2.5 disabled:opacity-50"
            >
              <FileImage className="w-4 h-4 text-[#10B981] shrink-0" />
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[#F1F5F9]">Lámina actual PNG</div>
                <div className="text-[10px] text-[#64748B]">1920×1080</div>
              </div>
            </button>

            <button
              disabled={busy}
              onClick={() =>
                runExport(() =>
                  exportAllSlidesZip(project, 'png', (lbl, p) => {
                    setStatusLabel(lbl);
                    setPct(p);
                  })
                )
              }
              className="studio-btn p-3 rounded-xl bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] text-left flex items-center gap-2.5 disabled:opacity-50"
            >
              <FileImage className="w-4 h-4 text-[#D4A853] shrink-0" />
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[#F1F5F9]">Todas en ZIP (PNG)</div>
                <div className="text-[10px] text-[#64748B]">
                  {project.slides.length} imágenes HD
                </div>
              </div>
            </button>
          </div>

          {/* Save .luminaslide project */}
          <button
            disabled={busy}
            onClick={() =>
              runExport(async () => {
                setStatusLabel('Empaquetando proyecto comprimido...');
                return exportProjectFile(project);
              })
            }
            className="studio-btn w-full p-3 rounded-xl bg-[#141820] hover:bg-[#1C212C] border border-white/[0.06] text-left flex items-center gap-3 disabled:opacity-50"
          >
            <FileArchive className="w-4 h-4 text-[#E3BA68] shrink-0" />
            <div className="flex-1">
              <div className="text-[12px] font-medium text-[#E2E8F0]">
                Guardar respaldo editable (.luminaslide)
              </div>
              <div className="text-[10px] text-[#64748B]">
                Conserva parches, cámaras 2.5D, filtros, capas y guion numerado
              </div>
            </div>
          </button>

          {busy && (
            <div className="pt-2 space-y-1.5">
              <div className="flex items-center gap-2 text-[11px] text-[#D4A853]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{statusLabel}</span>
              </div>
              <div className="w-full h-1.5 bg-white/[0.08] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#D4A853] transition-all duration-200"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )}

          {doneMsg && !busy && (
            <div className="mt-2 rounded-lg bg-[#10B981]/12 border border-[#10B981]/30 px-3 py-2 flex items-center gap-2 text-[12px] text-[#34D399]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span className="truncate">{doneMsg}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
