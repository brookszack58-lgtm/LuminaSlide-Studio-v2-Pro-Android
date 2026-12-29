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
  Presentation,
  X,
} from 'lucide-react';
import type { ProjectData, Slide } from '../types/studio';
import {
  exportAllSlidesZip,
  exportSingleSlideImage,
  exportToEditablePptx,
  exportToHandoutPdf,
  exportToPdf,
} from '../services/exporters';
import { exportAutomatedVideoShowcase } from '../services/videoRecorder';
import { exportProjectFile } from '../services/storage';

interface ExportModalProps {
  project: ProjectData;
  activeSlide: Slide;
  activeSlideIndex: number;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  project,
  activeSlide,
  activeSlideIndex,
  onClose,
  onNotify,
}) => {
  const [busy, setBusy] = useState(false);
  const [statusLabel, setStatusLabel] = useState('');
  const [pct, setPct] = useState(0);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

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

          {/* Automated HD Showcase Video (.webm) */}
          <button
            id="btn-export-video"
            disabled={busy}
            onClick={() =>
              runExport(() =>
                exportAutomatedVideoShowcase(project, (lbl, p) => {
                  setStatusLabel(lbl);
                  setPct(p);
                })
              )
            }
            className="studio-btn w-full p-3 rounded-xl bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] text-left flex items-center gap-3.5 disabled:opacity-50"
          >
            <div className="w-10 h-10 rounded-lg bg-[#222938] text-[#E3BA68] flex items-center justify-center shrink-0">
              <Film className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-medium text-[#F1F5F9]">
                Video Showcase HD (.webm)
              </div>
              <div className="text-[11px] text-[#94A3B8]">
                Recorrido automático 720p con fundidos suaves y efecto Ken Burns
              </div>
            </div>
            <Download className="w-4 h-4 text-[#94A3B8] shrink-0" />
          </button>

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
