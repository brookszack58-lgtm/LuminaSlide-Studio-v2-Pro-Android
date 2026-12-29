import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Info, Loader2, Upload, AlertTriangle } from 'lucide-react';
import { useStudioStore } from './store/useStudioStore';
import { TopBar } from './components/TopBar';
import { LeftPanel } from './components/LeftPanel';
import { SlideCanvas } from './components/SlideCanvas';
import { RightInspector } from './components/RightInspector';
import { importAnyFiles } from './services/importers';
import { importProjectFile } from './services/storage';
import { saveVideoFileToStore } from './services/videoAssetStore';

const ImportDropModal = lazy(() =>
  import('./components/ImportDropModal').then((m) => ({ default: m.ImportDropModal }))
);
const ExportModal = lazy(() =>
  import('./components/ExportModal').then((m) => ({ default: m.ExportModal }))
);
const AISettingsModal = lazy(() =>
  import('./components/AISettingsModal').then((m) => ({ default: m.AISettingsModal }))
);
const OcrSurgeryModal = lazy(() =>
  import('./components/OcrSurgeryModal').then((m) => ({ default: m.OcrSurgeryModal }))
);
const RehearsalCoachModal = lazy(() =>
  import('./components/RehearsalCoachModal').then((m) => ({ default: m.RehearsalCoachModal }))
);
const SnapshotsModal = lazy(() =>
  import('./components/SnapshotsModal').then((m) => ({ default: m.SnapshotsModal }))
);
const SlideCreatorModal = lazy(() =>
  import('./components/SlideCreatorModal').then((m) => ({ default: m.SlideCreatorModal }))
);
const ThumbnailStudioModal = lazy(() =>
  import('./components/ThumbnailStudioModal').then((m) => ({ default: m.ThumbnailStudioModal }))
);
const StoryboardView = lazy(() =>
  import('./components/StoryboardView').then((m) => ({ default: m.StoryboardView }))
);
const LivePresentationModal = lazy(() =>
  import('./components/LivePresentationModal').then((m) => ({ default: m.LivePresentationModal }))
);
const AudienceProjectorView = lazy(() =>
  import('./components/LivePresentationModal').then((m) => ({ default: m.AudienceProjectorView }))
);
const RemoteCameraSenderView = lazy(() =>
  import('./components/RemoteCameraSenderView').then((m) => ({ default: m.RemoteCameraSenderView }))
);

const LazyOverlayFallback: React.FC = () => (
  <div className="fixed inset-0 z-[75] bg-black/55 backdrop-blur-[2px] flex items-center justify-center pointer-events-none">
    <div className="px-4 py-2.5 rounded-full bg-[#11141A]/95 border border-white/[0.12] text-[12px] font-medium text-[#E2E8F0] flex items-center gap-2 shadow-2xl">
      <Loader2 className="w-4 h-4 text-[#D4A853] animate-spin" />
      <span>Cargando…</span>
    </div>
  </div>
);

interface ToastState {
  msg: string;
  tone: 'info' | 'success' | 'error';
  id: number;
}

export default function App() {
  const isAudienceWindow = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('audience') === '1';
  }, []);

  const remoteCamRoom = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('remotecam') || '';
  }, []);

  if (isAudienceWindow) {
    return (
      <Suspense fallback={<LazyOverlayFallback />}>
        <AudienceProjectorView />
      </Suspense>
    );
  }

  if (remoteCamRoom) {
    return (
      <Suspense fallback={<LazyOverlayFallback />}>
        <RemoteCameraSenderView initialRoom={remoteCamRoom} />
      </Suspense>
    );
  }

  return <StudioWorkspace />;
}

function StudioWorkspace() {
  const store = useStudioStore();
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importModalTab, setImportModalTab] = useState<'slides' | 'docs'>('slides');
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [thumbnailModalOpen, setThumbnailModalOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [liveModalOpen, setLiveModalOpen] = useState(false);
  const [ocrModalOpen, setOcrModalOpen] = useState(false);
  const [coachModalOpen, setCoachModalOpen] = useState(false);
  const [snapshotsModalOpen, setSnapshotsModalOpen] = useState(false);
  const [creatorModalTab, setCreatorModalTab] = useState<'templates' | 'notes' | null>(null);
  const [remoteSenderOpen, setRemoteSenderOpen] = useState(false);
  const [globalDragOver, setGlobalDragOver] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [mobilePanel, setMobilePanel] = useState<'none' | 'left' | 'right'>('none');

  const openImportModal = useCallback((tab: 'slides' | 'docs' = 'slides') => {
    setImportModalTab(tab);
    setImportModalOpen(true);
  }, []);

  const notify = useCallback(
    (msg: string, tone: 'info' | 'success' | 'error' = 'info') => {
      const id = Date.now();
      setToast({ msg, tone, id });
      window.setTimeout(() => {
        setToast((curr) => (curr && curr.id === id ? null : curr));
      }, 3600);
    },
    []
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      const isEditingText =
        tag === 'input' || tag === 'textarea' || (e.target as HTMLElement)?.isContentEditable;

      if (
        liveModalOpen ||
        importModalOpen ||
        exportModalOpen ||
        thumbnailModalOpen ||
        aiModalOpen ||
        ocrModalOpen ||
        coachModalOpen ||
        snapshotsModalOpen ||
        creatorModalTab !== null
      )
        return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (!isEditingText) {
          e.preventDefault();
          store.undo();
        }
        return;
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        if (!isEditingText) {
          e.preventDefault();
          store.redo();
        }
        return;
      }

      if (isEditingText) return;

      const k = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && e.altKey && k === 'c') {
        e.preventDefault();
        if (store.copySelectedLayerStyle()) {
          notify('Estilo de capa copiado', 'info');
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.altKey && k === 'v') {
        e.preventDefault();
        const count = store.pasteStyleToSelectedLayers();
        notify(
          count > 0
            ? `Estilo aplicado a ${count} ${count === 1 ? 'capa' : 'capas'}`
            : 'No hay capas compatibles o estilo copiado',
          count > 0 ? 'success' : 'info'
        );
        return;
      }
      if (
        (e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown') &&
        store.selectedLayerIds.length > 0
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 2;
        if (e.key === 'ArrowLeft') store.moveSelectedLayersBy(-step, 0);
        else if (e.key === 'ArrowRight') store.moveSelectedLayersBy(step, 0);
        else if (e.key === 'ArrowUp') store.moveSelectedLayersBy(0, -step);
        else if (e.key === 'ArrowDown') store.moveSelectedLayersBy(0, step);
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (store.selectedLayerIds.length > 1) {
          e.preventDefault();
          store.deleteSelectedLayers();
        } else if (store.selectedLayerId) {
          e.preventDefault();
          store.deleteLayer(store.selectedLayerId);
        }
      } else if (k === 'v') {
        store.setActiveTool('select');
      } else if (k === 'r') {
        store.setActiveTool('smart-patch-rect');
        store.setSelectedLayerId(null);
      } else if (k === 'j') {
        store.setActiveTool('smart-patch-brush');
        store.setSelectedLayerId(null);
      } else if (k === 's' && !e.metaKey && !e.ctrlKey) {
        store.setActiveTool('clone-stamp');
        store.setSelectedLayerId(null);
      } else if (k === 'c' && !e.metaKey && !e.ctrlKey) {
        store.setActiveTool('camera-waypoint');
        store.setSelectedLayerId(null);
      } else if (k === 'i') {
        store.setActiveTool('eyedropper');
      } else if (e.key === '\\') {
        e.preventDefault();
        store.setCompareSplitMode((v) => !v);
      } else if (e.key === 'Escape') {
        store.setActiveTool('select');
        store.setSelectedLayerId(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    store,
    notify,
    liveModalOpen,
    importModalOpen,
    exportModalOpen,
    thumbnailModalOpen,
    aiModalOpen,
    ocrModalOpen,
    coachModalOpen,
    snapshotsModalOpen,
    creatorModalTab,
  ]);

  const handleQuickImportFiles = async (files: FileList) => {
    try {
      const arr = Array.from(files);
      const luminaFile = arr.find((f) => f.name.toLowerCase().endsWith('.luminaslide'));
      if (luminaFile) {
        const proj = await importProjectFile(luminaFile);
        store.loadNewProject(proj);
        notify(`Proyecto "${proj.name}" cargado`, 'success');
        return;
      }
      const slides = await importAnyFiles(arr);
      if (slides.length > 0) {
        const shouldReplace =
          store.project.slides.length === 0 ||
          store.project.name === 'Presentación Editorial Demo';
        if (shouldReplace) {
          store.addSlides(slides, true);
          notify(
            `${slides.length} ${slides.length === 1 ? 'lámina importada' : 'láminas importadas'} en modo limpio`,
            'success'
          );
        } else {
          store.insertSlidesAfterActive(slides);
          notify(
            `${slides.length} ${slides.length === 1 ? 'lámina añadida' : 'láminas añadidas'} al proyecto`,
            'success'
          );
        }
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al importar archivos.', 'error');
    }
  };

  const handleImportOverlayImage = (file: File) => {
    if (!store.activeSlide) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const img = new Image();
      img.onload = () => {
        store.addImageOverlayLayer(
          dataUrl,
          file.name.replace(/\.[^.]+$/, ''),
          img.naturalWidth,
          img.naturalHeight
        );
        notify('Imagen superpuesta añadida al lienzo', 'success');
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleImportVideoLayer = async (file: File) => {
    if (!store.activeSlide) {
      notify('Primero selecciona o crea una lámina', 'info');
      return;
    }
    try {
      notify('Importando clip B-roll...', 'info');
      const asset = await saveVideoFileToStore(file);
      store.addVideoOverlayLayer(asset);
      notify(`B-roll añadido: ${asset.name}`, 'success');
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'No se pudo importar el video B-roll.',
        'error'
      );
    }
  };

  return (
    <div
      className="h-[100dvh] w-full flex flex-col bg-[#090B0E] text-[#F1F5F9] overflow-hidden relative"
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
          setGlobalDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setGlobalDragOver(false);
      }}
      onDrop={(e) => {
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          setGlobalDragOver(false);
          handleQuickImportFiles(e.dataTransfer.files);
        }
      }}
    >
      <TopBar
        store={store}
        onOpenImportModal={() => openImportModal('slides')}
        onOpenDocsImport={() => openImportModal('docs')}
        onOpenSlideCreator={(tab) => setCreatorModalTab(tab)}
        onOpenExportModal={() => {
          if (store.activeSlide) setExportModalOpen(true);
        }}
        onOpenAISettings={() => setAiModalOpen(true)}
        onOpenLivePresentation={() => {
          if (store.project.slides.length > 0) setLiveModalOpen(true);
        }}
        onOpenOcrSurgery={() => {
          if (store.activeSlide) setOcrModalOpen(true);
        }}
        onOpenRehearsalCoach={() => {
          if (store.project.slides.length > 0) setCoachModalOpen(true);
        }}
        onOpenSnapshots={() => setSnapshotsModalOpen(true)}
        onOpenRemoteCameraSender={() => setRemoteSenderOpen(true)}
        onOpenThumbnailStudio={() => {
          if (store.activeSlide) setThumbnailModalOpen(true);
        }}
        onQuickImportFiles={handleQuickImportFiles}
        onImportOverlayImage={handleImportOverlayImage}
        onImportVideoLayer={handleImportVideoLayer}
        mobilePanel={mobilePanel}
        onToggleMobileLeft={() =>
          setMobilePanel((p) => (p === 'left' ? 'none' : 'left'))
        }
        onToggleMobileRight={() =>
          setMobilePanel((p) => (p === 'right' ? 'none' : 'right'))
        }
      />

      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {mobilePanel !== 'none' && (
          <div
            className="lg:hidden fixed inset-0 top-[94px] z-30 bg-black/55 backdrop-blur-[1px]"
            onClick={() => setMobilePanel('none')}
          />
        )}

        <div
          className={`${
            mobilePanel === 'left'
              ? 'fixed top-[94px] bottom-0 left-0 z-40 shadow-2xl flex'
              : 'hidden'
          } lg:relative lg:top-auto lg:bottom-auto lg:left-auto lg:z-auto lg:shadow-none lg:flex shrink-0 h-full min-h-0`}
        >
          <LeftPanel
            store={store}
            onOpenDocsImport={() => {
              setMobilePanel('none');
              openImportModal('docs');
            }}
            onOpenSlideCreator={(tab) => {
              setMobilePanel('none');
              setCreatorModalTab(tab);
            }}
            onOpenExportModal={() => {
              setMobilePanel('none');
              if (store.activeSlide) setExportModalOpen(true);
            }}
            onNotify={notify}
            onCloseMobile={() => setMobilePanel('none')}
          />
        </div>

        {store.editorViewMode === 'storyboard' ? (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-[#090B0E] text-[#94A3B8] text-xs gap-2">
                <Loader2 className="w-4 h-4 text-[#D4A853] animate-spin" />
                <span>Cargando Storyboard…</span>
              </div>
            }
          >
            <StoryboardView store={store} />
          </Suspense>
        ) : (
          <SlideCanvas
            store={store}
            onOpenImportSlides={() => openImportModal('slides')}
            onOpenImportDocs={() => openImportModal('docs')}
            onNotify={notify}
          />
        )}

        <div
          className={`${
            mobilePanel === 'right'
              ? 'fixed top-[94px] bottom-0 right-0 z-40 shadow-2xl flex'
              : 'hidden'
          } lg:relative lg:top-auto lg:bottom-auto lg:right-auto lg:z-auto lg:shadow-none lg:flex shrink-0 h-full min-h-0`}
        >
          <RightInspector
            store={store}
            onOpenAISettings={() => {
              setMobilePanel('none');
              setAiModalOpen(true);
            }}
            onOpenOcrSurgery={() => {
              setMobilePanel('none');
              if (store.activeSlide) setOcrModalOpen(true);
            }}
            onNotify={notify}
            onCloseMobile={() => setMobilePanel('none')}
          />
        </div>
      </div>

      {globalDragOver && (
        <div
          className="fixed inset-0 z-50 bg-[#090B0E]/85 backdrop-blur-sm border-4 border-dashed border-[#D4A853] flex flex-col items-center justify-center gap-3"
          onDragLeave={() => setGlobalDragOver(false)}
        >
          <div className="w-16 h-16 rounded-2xl bg-[#D4A853]/20 border border-[#D4A853] flex items-center justify-center">
            <Upload className="w-8 h-8 text-[#D4A853]" />
          </div>
          <h2 className="text-xl font-semibold text-white">
            Suelta tus archivos para importar
          </h2>
          <p className="text-sm text-[#94A3B8]">
            Admite PDF (NotebookLM), PNG/JPG/WEBP, PowerPoint (.pptx) y .luminaslide
          </p>
        </div>
      )}

      <Suspense fallback={<LazyOverlayFallback />}>
        {importModalOpen && (
          <ImportDropModal
            initialTab={importModalTab}
            hasExistingSlides={store.project.slides.length > 0}
            onClose={() => setImportModalOpen(false)}
            onImportSlides={(slides, replaceAll) => store.addSlides(slides, replaceAll)}
            onInsertSlidesAfterActive={(slides) => store.insertSlidesAfterActive(slides)}
            onAppendScript={(paragraphs) => store.appendScriptParagraphs(paragraphs)}
            onInsertTextLayer={(text) =>
              store.addTextLayer('body', {
                name: 'Texto importado',
                text,
                x: 180,
                y: 240,
                width: 1200,
                fontSize: 32,
                shadowEnabled: false,
              })
            }
            onLoadProject={(proj) => store.loadNewProject(proj)}
            onNotify={notify}
          />
        )}

        {exportModalOpen && store.activeSlide && (
          <ExportModal
            project={store.project}
            activeSlide={store.activeSlide}
            activeSlideIndex={store.activeSlideIndex}
            onOpenThumbnailStudio={() => {
              setExportModalOpen(false);
              setThumbnailModalOpen(true);
            }}
            onClose={() => setExportModalOpen(false)}
            onNotify={notify}
          />
        )}

        {thumbnailModalOpen && store.activeSlide && (
          <ThumbnailStudioModal
            slide={store.activeSlide}
            projectName={store.project.name}
            onAddSlideFromCover={(s) => store.insertSlidesAfterActive([s])}
            onClose={() => setThumbnailModalOpen(false)}
            onNotify={notify}
          />
        )}

        {aiModalOpen && (
          <AISettingsModal
            settings={store.aiSettings}
            onSave={store.setAISettings}
            onClose={() => setAiModalOpen(false)}
            onNotify={notify}
          />
        )}

        {ocrModalOpen && store.activeSlide && (
          <OcrSurgeryModal
            slide={store.activeSlide}
            onApply={store.applyOcrSurgery}
            onClearRetouches={store.clearRetouchOps}
            onClose={() => setOcrModalOpen(false)}
            onNotify={notify}
          />
        )}

        {coachModalOpen && store.project.slides.length > 0 && (
          <RehearsalCoachModal
            project={store.project}
            initialSlideIndex={store.activeSlideIndex}
            onClose={() => setCoachModalOpen(false)}
            onNotify={notify}
          />
        )}

        {snapshotsModalOpen && (
          <SnapshotsModal
            project={store.project}
            onRestore={store.loadNewProject}
            onClose={() => setSnapshotsModalOpen(false)}
            onNotify={notify}
          />
        )}

        {creatorModalTab !== null && (
          <SlideCreatorModal
            initialTab={creatorModalTab}
            hasExistingSlides={store.project.slides.length > 0}
            onInsertSlides={(slides, replaceAll) => {
              if (replaceAll) {
                store.addSlides(slides, true);
              } else {
                store.insertSlidesAfterActive(slides);
              }
            }}
            onClose={() => setCreatorModalTab(null)}
            onNotify={notify}
          />
        )}

        {liveModalOpen && store.project.slides.length > 0 && (
          <LivePresentationModal
            project={store.project}
            initialSlideIndex={store.activeSlideIndex}
            onChangeDefaultTransition={(t) =>
              store.updateProjectMeta({ defaultTransition: t })
            }
            onClose={() => setLiveModalOpen(false)}
          />
        )}

        {remoteSenderOpen && (
          <RemoteCameraSenderView onClose={() => setRemoteSenderOpen(false)} />
        )}
      </Suspense>

      {toast && (
        <div
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-[70] px-4 py-2 rounded-full border shadow-2xl flex items-center gap-2 text-[12px] font-medium backdrop-blur-md transition ${
            toast.tone === 'success'
              ? 'bg-[#0C1D16]/95 border-[#10B981]/40 text-[#34D399]'
              : toast.tone === 'error'
                ? 'bg-[#231012]/95 border-red-500/40 text-red-300'
                : 'bg-[#11141A]/95 border-white/15 text-[#F1F5F9]'
          }`}
        >
          {toast.tone === 'success' ? (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          ) : toast.tone === 'error' ? (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Info className="w-3.5 h-3.5 shrink-0 text-[#D4A853]" />
          )}
          <span>{toast.msg}</span>
        </div>
      )}
    </div>
  );
}
