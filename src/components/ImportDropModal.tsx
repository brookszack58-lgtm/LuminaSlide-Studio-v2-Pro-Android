import React, { useMemo, useRef, useState } from 'react';
import {
  FileArchive,
  FileImage,
  FileText,
  Loader2,
  Presentation,
  Sparkles,
  Type,
  Upload,
  X,
} from 'lucide-react';
import { importAnyFiles, type ImportProgress } from '../services/importers';
import {
  buildSlidesFromDocSections,
  extractDocumentText,
  parseTextIntoSections,
} from '../services/docImporter';
import { importProjectFile } from '../services/storage';
import type { ProjectData, Slide } from '../types/studio';

interface ImportDropModalProps {
  initialTab?: 'slides' | 'docs';
  hasExistingSlides: boolean;
  onClose: () => void;
  onImportSlides: (slides: Slide[], replaceAll: boolean) => void;
  onInsertSlidesAfterActive: (slides: Slide[]) => void;
  onAppendScript: (paragraphs: string[]) => void;
  onInsertTextLayer: (text: string) => void;
  onLoadProject: (project: ProjectData) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const ImportDropModal: React.FC<ImportDropModalProps> = ({
  initialTab = 'slides',
  hasExistingSlides,
  onClose,
  onImportSlides,
  onInsertSlidesAfterActive,
  onAppendScript,
  onInsertTextLayer,
  onLoadProject,
  onNotify,
}) => {
  const [tab, setTab] = useState<'slides' | 'docs'>(initialTab);
  // DEFAULT = Clean Import so no residual/demo elements linger on screen
  const [cleanImport, setCleanImport] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Documentation tab state
  const [docTitle, setDocTitle] = useState('Nueva Presentación');
  const [docText, setDocText] = useState('');
  const [docLoading, setDocLoading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);

  const docSections = useMemo(
    () => parseTextIntoSections(docText, docTitle),
    [docText, docTitle]
  );

  const docParagraphs = useMemo(
    () => docSections.flatMap((s) => (s.fullParagraphs.length > 0 ? s.fullParagraphs : [s.heading])),
    [docSections]
  );

  const applyImportedSlides = (slides: Slide[]) => {
    if (cleanImport || !hasExistingSlides) {
      onImportSlides(slides, true);
    } else {
      onInsertSlidesAfterActive(slides);
    }
  };

  const processSlideFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setError(null);

    try {
      const luminaFile = arr.find((f) => f.name.toLowerCase().endsWith('.luminaslide'));
      if (luminaFile) {
        setProgress({ current: 1, total: 1, label: 'Abriendo proyecto .luminaslide...' });
        const loaded = await importProjectFile(luminaFile);
        onLoadProject(loaded);
        onNotify(`Proyecto "${loaded.name}" cargado`, 'success');
        onClose();
        return;
      }

      const slides = await importAnyFiles(arr, (p) => setProgress(p));
      if (slides.length === 0) {
        setError(
          'No se reconocieron archivos compatibles (PDF, PNG, JPG, WEBP, PPTX o .luminaslide).'
        );
        setProgress(null);
        return;
      }

      applyImportedSlides(slides);
      onNotify(
        cleanImport
          ? `Presentación limpia lista: ${slides.length} ${slides.length === 1 ? 'lámina' : 'láminas'}`
          : `${slides.length} ${slides.length === 1 ? 'lámina añadida' : 'láminas añadidas'} al proyecto`,
        'success'
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al importar los archivos.');
      setProgress(null);
    }
  };

  const processDocFile = async (file: File) => {
    setError(null);
    setDocLoading(true);
    try {
      const { title, rawText } = await extractDocumentText(file);
      setDocTitle(title);
      setDocText(rawText);
      if (!rawText.trim()) {
        setError('El documento no contiene texto legible.');
      } else {
        onNotify(`Documento leído: ${file.name}`, 'info');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo leer el documento.');
    } finally {
      setDocLoading(false);
    }
  };

  const handleDocToSlides = () => {
    if (docSections.length === 0) {
      setError('Carga un archivo o pega contenido para generar diapositivas.');
      return;
    }
    const newSlides = buildSlidesFromDocSections(docSections);
    applyImportedSlides(newSlides);
    onNotify(
      cleanImport
        ? `Presentación creada limpiamente (${newSlides.length} láminas)`
        : `${newSlides.length} láminas creadas desde tu documentación`,
      'success'
    );
    onClose();
  };

  const handleDocToScript = () => {
    if (!hasExistingSlides || docParagraphs.length === 0) return;
    onAppendScript(docParagraphs);
    onNotify(`${docParagraphs.length} párrafos añadidos al Guion actual`, 'success');
    onClose();
  };

  const handleDocToLayer = () => {
    if (!hasExistingSlides || !docText.trim()) return;
    onInsertTextLayer(docText.trim());
    onNotify('Caja de texto insertada en esta lámina', 'success');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-[#11141A] border border-white/[0.12] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div>
            <h2 className="text-[15px] font-semibold text-[#F1F5F9]">
              Importar Diapositivas o Documentación
            </h2>
            <p className="text-[11px] text-[#94A3B8]">
              Por defecto limpia la pantalla anterior para que solo salga lo que importes
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/[0.08] text-[#94A3B8] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Switcher + Clean Import Mode */}
        <div className="px-5 pt-3.5 pb-2.5 bg-[#0E1117]/70 border-b border-white/[0.06] space-y-3">
          <div className="grid grid-cols-2 gap-1.5 bg-[#090B0E] p-1 rounded-xl border border-white/[0.08]">
            <button
              id="import-tab-slides"
              onClick={() => {
                setTab('slides');
                setError(null);
              }}
              className={`h-9 rounded-lg text-[12px] font-medium flex items-center justify-center gap-1.5 transition ${
                tab === 'slides'
                  ? 'bg-[#181C24] text-[#F1F5F9] border border-white/[0.1]'
                  : 'text-[#64748B] hover:text-[#CBD5E1]'
              }`}
            >
              <Presentation className="w-3.5 h-3.5 text-[#D4A853]" />
              Diapositivas (PDF / Img / PPTX)
            </button>
            <button
              id="import-tab-docs"
              onClick={() => {
                setTab('docs');
                setError(null);
              }}
              className={`h-9 rounded-lg text-[12px] font-medium flex items-center justify-center gap-1.5 transition ${
                tab === 'docs'
                  ? 'bg-[#181C24] text-[#F1F5F9] border border-white/[0.1]'
                  : 'text-[#64748B] hover:text-[#CBD5E1]'
              }`}
            >
              <FileText className="w-3.5 h-3.5 text-[#10B981]" />
              Documentación (.docx / .txt / Pegar)
            </button>
          </div>

          {hasExistingSlides && (
            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              <button
                id="import-mode-clean"
                onClick={() => setCleanImport(true)}
                className={`h-8 rounded-lg px-2.5 font-medium border flex items-center justify-center gap-1.5 transition ${
                  cleanImport
                    ? 'bg-[#D4A853]/18 border-[#D4A853] text-[#E3BA68]'
                    : 'bg-[#181C24] border-white/[0.06] text-[#94A3B8] hover:text-white'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                Importación limpia (solo lo nuevo)
              </button>
              <button
                id="import-mode-append"
                onClick={() => setCleanImport(false)}
                className={`h-8 rounded-lg px-2.5 font-medium border flex items-center justify-center gap-1.5 transition ${
                  !cleanImport
                    ? 'bg-[#38BDF8]/18 border-[#38BDF8] text-[#7DD3FC]'
                    : 'bg-[#181C24] border-white/[0.06] text-[#94A3B8] hover:text-white'
                }`}
              >
                Añadir al proyecto actual
              </button>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {tab === 'slides' ? (
            <>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.pptx,.luminaslide,.png,.jpg,.jpeg,.webp,application/pdf,image/*"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) processSlideFiles(e.target.files);
                  e.target.value = '';
                }}
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  if (e.dataTransfer.files) processSlideFiles(e.dataTransfer.files);
                }}
                onClick={() => !progress && fileInputRef.current?.click()}
                className={`cursor-pointer rounded-xl border-2 border-dashed p-8 text-center transition ${
                  dragging
                    ? 'border-[#D4A853] bg-[#D4A853]/10'
                    : 'border-white/[0.14] bg-[#0B0E14] hover:border-[#D4A853]/60'
                }`}
              >
                {progress ? (
                  <div className="space-y-3 py-2">
                    <Loader2 className="w-8 h-8 text-[#D4A853] animate-spin mx-auto" />
                    <p className="text-[13px] font-medium text-[#F1F5F9]">{progress.label}</p>
                    <div className="w-full h-1.5 bg-white/[0.08] rounded-full overflow-hidden max-w-xs mx-auto">
                      <div
                        className="h-full bg-[#D4A853] transition-all"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round((progress.current / Math.max(1, progress.total)) * 100)
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="w-12 h-12 rounded-xl bg-[#D4A853]/15 border border-[#D4A853]/30 flex items-center justify-center mx-auto">
                      <Upload className="w-5 h-5 text-[#D4A853]" />
                    </div>
                    <div>
                      <p className="text-[14px] font-medium text-[#F1F5F9]">
                        Arrastra tus archivos aquí o haz clic para explorar
                      </p>
                      <p className="text-[11px] text-[#64748B] mt-1">
                        PDF (NotebookLM), imágenes PNG/JPG/WEBP, PowerPoint (.pptx) o .luminaslide
                      </p>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 text-[10px] text-[#94A3B8]">
                      <div className="rounded-lg bg-[#181C24] border border-white/[0.06] p-2 flex flex-col items-center gap-1">
                        <FileText className="w-4 h-4 text-[#D4A853]" />
                        <span>PDF HD</span>
                      </div>
                      <div className="rounded-lg bg-[#181C24] border border-white/[0.06] p-2 flex flex-col items-center gap-1">
                        <FileImage className="w-4 h-4 text-[#38BDF8]" />
                        <span>PNG / JPG / WEBP</span>
                      </div>
                      <div className="rounded-lg bg-[#181C24] border border-white/[0.06] p-2 flex flex-col items-center gap-1">
                        <Presentation className="w-4 h-4 text-[#10B981]" />
                        <span>PowerPoint .pptx</span>
                      </div>
                      <div className="rounded-lg bg-[#181C24] border border-white/[0.06] p-2 flex flex-col items-center gap-1">
                        <FileArchive className="w-4 h-4 text-[#E3BA68]" />
                        <span>.luminaslide</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-3.5">
              <input
                ref={docInputRef}
                type="file"
                accept=".docx,.txt,.md,.csv,.json,.pdf,application/pdf,text/plain,text/markdown"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) processDocFile(f);
                  e.target.value = '';
                }}
              />

              <div className="flex items-center gap-2">
                <button
                  onClick={() => docInputRef.current?.click()}
                  disabled={docLoading}
                  className="studio-btn h-9 px-3.5 rounded-lg bg-[#181C24] hover:bg-[#202632] border border-white/[0.1] text-[12px] font-medium text-[#F1F5F9] inline-flex items-center gap-2 disabled:opacity-50"
                >
                  {docLoading ? (
                    <Loader2 className="w-3.5 h-3.5 text-[#D4A853] animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5 text-[#10B981]" />
                  )}
                  Subir archivo (.docx / .txt / .md / .pdf)
                </button>
                <input
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="Título base"
                  className="flex-1 h-9 rounded-lg bg-[#0B0E14] border border-white/[0.08] px-3 text-[12px] text-[#E2E8F0] outline-none select-text"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#94A3B8]">
                    Pega o edita tu documentación (usa <code className="text-[#D4A853]"># Título</code> para separar láminas)
                  </span>
                  <span className="tabular-nums text-[#10B981] font-medium">
                    {docSections.length} {docSections.length === 1 ? 'sección' : 'secciones'} · {docParagraphs.length} párrafos
                  </span>
                </div>
                <textarea
                  id="doc-paste-input"
                  value={docText}
                  onChange={(e) => setDocText(e.target.value)}
                  rows={8}
                  placeholder={`# Idea Principal\nEscribe aquí el primer punto clave.\nSegundo detalle importante para desarrollar.\n\n# Aplicación Práctica\nResumen claro para cerrar tu explicación.`}
                  className="w-full rounded-xl bg-[#0B0E14] border border-white/[0.1] focus:border-[#D4A853]/60 p-3 text-[12.5px] leading-relaxed text-[#F1F5F9] placeholder-[#475569] outline-none select-text resize-y"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <button
                  id="btn-doc-to-slides"
                  onClick={handleDocToSlides}
                  disabled={docSections.length === 0}
                  className="studio-btn h-10 px-3 rounded-lg bg-[#D4A853] hover:bg-[#E3BA68] text-[12px] font-semibold text-[#090B0E] flex items-center justify-center gap-1.5 disabled:opacity-40"
                >
                  <Presentation className="w-4 h-4" />
                  Crear láminas ({docSections.length})
                </button>
                <button
                  id="btn-doc-to-script"
                  onClick={handleDocToScript}
                  disabled={!hasExistingSlides || docParagraphs.length === 0}
                  className="studio-btn h-10 px-3 rounded-lg bg-[#181C24] hover:bg-[#202632] border border-[#10B981]/40 text-[12px] font-medium text-[#A7F3D0] flex items-center justify-center gap-1.5 disabled:opacity-35"
                >
                  <FileText className="w-3.5 h-3.5 text-[#10B981]" />
                  Añadir al Guion
                </button>
                <button
                  id="btn-doc-to-layer"
                  onClick={handleDocToLayer}
                  disabled={!hasExistingSlides || !docText.trim()}
                  className="studio-btn h-10 px-3 rounded-lg bg-[#181C24] hover:bg-[#202632] border border-white/[0.1] text-[12px] font-medium text-[#E2E8F0] flex items-center justify-center gap-1.5 disabled:opacity-35"
                >
                  <Type className="w-3.5 h-3.5 text-[#38BDF8]" />
                  Texto en lámina
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-lg bg-red-500/15 border border-red-500/30 px-3 py-2 text-[12px] text-red-300">
              {error}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
