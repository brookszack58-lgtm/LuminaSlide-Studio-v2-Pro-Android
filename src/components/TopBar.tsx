import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  Bookmark,
  Brush,
  Check,
  ChevronDown,
  Circle,
  Columns2,
  Diamond,
  Download,
  Eraser,
  FileText,
  FolderOpen,
  Frame,
  Grid3x3,
  Hexagon,
  History,
  ImagePlus,
  Layers,
  LayoutGrid,
  LayoutTemplate,
  List,
  Loader2,
  Magnet,
  Maximize2,
  Megaphone,
  MessageSquare,
  Mic,
  Minus,
  MousePointer2,
  PanelLeft,
  PanelRight,
  PenTool,
  Pipette,
  Play,
  Plus,
  Quote,
  RectangleHorizontal,
  Redo2,
  ScanText,
  Settings2,
  Shapes,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Square,
  Stamp,
  Star,
  StickyNote,
  Tag,
  TrendingUp,
  Triangle,
  Type,
  Undo2,
  Upload,
  UserSquare2,
  Video,
} from 'lucide-react';
import type { StudioStore } from '../store/useStudioStore';
import type { ActiveTool, SafeZoneGuideMode, ShapeKind, TextRole } from '../types/studio';

interface TopBarProps {
  store: StudioStore;
  onOpenImportModal: () => void;
  onOpenDocsImport: () => void;
  onOpenSlideCreator?: (tab: 'templates' | 'notes') => void;
  onOpenExportModal: () => void;
  onOpenAISettings: () => void;
  onOpenLivePresentation: () => void;
  onOpenOcrSurgery: () => void;
  onOpenRehearsalCoach: () => void;
  onOpenSnapshots: () => void;
  onOpenRemoteCameraSender?: () => void;
  onOpenThumbnailStudio?: () => void;
  onQuickImportFiles: (files: FileList) => void;
  onImportOverlayImage: (file: File) => void;
  onImportVideoLayer?: (file: File) => void;
  mobilePanel?: 'none' | 'left' | 'right';
  onToggleMobileLeft?: () => void;
  onToggleMobileRight?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  store,
  onOpenImportModal,
  onOpenDocsImport,
  onOpenSlideCreator,
  onOpenExportModal,
  onOpenAISettings,
  onOpenLivePresentation,
  onOpenOcrSurgery,
  onOpenRehearsalCoach,
  onOpenSnapshots,
  onOpenRemoteCameraSender,
  onOpenThumbnailStudio,
  onQuickImportFiles,
  onImportOverlayImage,
  onImportVideoLayer,
  mobilePanel = 'none',
  onToggleMobileLeft,
  onToggleMobileRight,
}) => {
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(store.project.name);
  const importInputRef = useRef<HTMLInputElement>(null);
  const overlayInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const hasSlides = store.project.slides.length > 0;

  const zoomDisplay =
    store.zoomMode === 'fit' ? 'Ajustar' : `${Math.round(store.zoomMode * 100)}%`;

  const stepZoom = (delta: number) => {
    const current = store.zoomMode === 'fit' ? 0.65 : store.zoomMode;
    const next = Math.max(0.25, Math.min(2.5, Math.round((current + delta) * 20) / 20));
    store.setZoomMode(next);
  };

  const tools: Array<{ id: ActiveTool; label: string; keyHint: string; icon: React.ReactNode }> = [
    { id: 'select', label: 'Seleccionar', keyHint: 'V', icon: <MousePointer2 className="w-3.5 h-3.5" /> },
    { id: 'smart-patch-rect', label: 'Parche Rect.', keyHint: 'R', icon: <Eraser className="w-3.5 h-3.5" /> },
    { id: 'smart-patch-brush', label: 'Pincel Parche', keyHint: 'J', icon: <Brush className="w-3.5 h-3.5" /> },
    { id: 'clone-stamp', label: 'Clonador', keyHint: 'S', icon: <Stamp className="w-3.5 h-3.5" /> },
    { id: 'camera-waypoint', label: 'Cámara 2.5D', keyHint: 'C', icon: <Video className="w-3.5 h-3.5" /> },
    { id: 'eyedropper', label: 'Cuentagotas', keyHint: 'I', icon: <Pipette className="w-3.5 h-3.5" /> },
  ];

  const handleAddText = (role: TextRole) => {
    store.addTextLayer(role);
    setAddMenuOpen(false);
  };

  const handleAddShape = (kind: ShapeKind) => {
    store.addShapeLayer(kind);
    setAddMenuOpen(false);
  };

  const commitTitle = () => {
    setEditingTitle(false);
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== store.project.name) {
      store.updateProjectMeta({ name: trimmed });
    } else {
      setTitleDraft(store.project.name);
    }
  };

  return (
    <header className="h-[54px] shrink-0 bg-[#11141A] border-b border-white/[0.08] px-3 flex items-center justify-between gap-2 z-30">
      <input
        ref={importInputRef}
        type="file"
        multiple
        accept=".pdf,.pptx,.luminaslide,.png,.jpg,.jpeg,.webp,application/pdf,image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onQuickImportFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={overlayInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportOverlayImage(f);
          e.target.value = '';
        }}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && onImportVideoLayer) onImportVideoLayer(f);
          e.target.value = '';
        }}
      />

      {/* Left: Mobile Drawer Toggle + Brand & Project Title + Import */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {onToggleMobileLeft && (
          <button
            type="button"
            onClick={onToggleMobileLeft}
            aria-label="Panel de láminas y guion"
            title="Láminas, Capas y Guion"
            className={`lg:hidden studio-btn w-8 h-8 rounded-md border flex items-center justify-center shrink-0 ${
              mobilePanel === 'left'
                ? 'bg-[#D4A853]/20 border-[#D4A853] text-[#E3BA68]'
                : 'bg-[#181C24] hover:bg-[#202632] border-white/[0.08] text-[#CBD5E1]'
            }`}
          >
            <PanelLeft className="w-4 h-4" />
          </button>
        )}
        <div className="hidden sm:flex items-center gap-2 shrink-0">
          <div className="w-7 h-7 rounded-lg bg-[#D4A853] flex items-center justify-center text-[#090B0E] shadow-sm">
            <Layers className="w-4 h-4 stroke-[2.5]" />
          </div>
          <div className="hidden 2xl:flex flex-col leading-none">
            <span className="text-[13px] font-semibold tracking-tight text-[#F1F5F9] whitespace-nowrap">
              LuminaSlide <span className="text-[#D4A853]">Pro</span>
            </span>
          </div>
        </div>

        <div className="h-5 w-px bg-white/[0.08] hidden 2xl:block" />

        <div className="hidden 2xl:flex items-center gap-1 min-w-0">
          {editingTitle ? (
            <input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitTitle();
                if (e.key === 'Escape') {
                  setTitleDraft(store.project.name);
                  setEditingTitle(false);
                }
              }}
              className="bg-[#181C24] border border-[#D4A853]/60 rounded px-2 py-0.5 text-[12px] font-medium text-[#F1F5F9] outline-none w-36"
            />
          ) : (
            <button
              onClick={() => {
                setTitleDraft(store.project.name);
                setEditingTitle(true);
              }}
              title="Renombrar proyecto"
              className="text-[12px] font-medium text-[#E2E8F0] hover:text-white truncate max-w-[125px] px-1.5 py-0.5 rounded hover:bg-white/[0.05] transition"
            >
              {store.project.name}
            </button>
          )}

          <span
            className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-white/[0.04] border border-white/[0.06] shrink-0"
            title="Guardado automático local"
          >
            {store.saveStatus === 'guardando' ? (
              <>
                <Loader2 className="w-2.5 h-2.5 text-[#D4A853] animate-spin" />
                <span className="text-[#94A3B8]">Guardando</span>
              </>
            ) : (
              <>
                <Check className="w-2.5 h-2.5 text-[#10B981]" />
                <span className="text-[#94A3B8]">Guardado</span>
              </>
            )}
          </span>
        </div>

        <button
          id="btn-import"
          onClick={onOpenImportModal}
          className="studio-btn inline-flex items-center gap-1 h-8 px-2.5 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] text-[11px] font-medium text-[#F1F5F9] shrink-0 whitespace-nowrap"
          title="Importar PDF, imágenes, .pptx o .luminaslide"
        >
          <Upload className="w-3.5 h-3.5 text-[#D4A853] shrink-0" />
          <span className="hidden sm:inline">Importar</span>
        </button>

        {onOpenSlideCreator && (
          <button
            id="btn-topbar-templates"
            type="button"
            onClick={() => onOpenSlideCreator('templates')}
            className="studio-btn inline-flex items-center gap-1 h-8 px-2.5 rounded-md bg-[#181C24] hover:bg-[#202632] border border-[#D4A853]/30 text-[11px] font-medium text-[#F3CF86] shrink-0 whitespace-nowrap"
            title="Plantillas editoriales 1 clic y convertidor Notas → Láminas"
          >
            <LayoutTemplate className="w-3.5 h-3.5 text-[#D4A853] shrink-0" />
            <span className="hidden md:inline">Plantillas</span>
          </button>
        )}
      </div>

      {/* Center: Studio Tools + OCR + Compare + Add + Zoom */}
      <div className="flex items-center gap-1 shrink-0">
        <div className="hidden md:flex items-center bg-[#090B0E] p-0.5 rounded-lg border border-white/[0.08]">
          {tools.map((t) => {
            const active = store.activeTool === t.id;
            const disabled = !hasSlides && t.id !== 'select';
            return (
              <button
                key={t.id}
                id={`tool-${t.id}`}
                disabled={disabled}
                onClick={() => {
                  store.setActiveTool(t.id);
                  if (t.id !== 'select') store.setSelectedLayerId(null);
                }}
                title={`${t.label} (${t.keyHint})`}
                className={`studio-btn inline-flex items-center justify-center h-7 w-7 rounded-md text-[11px] font-medium disabled:opacity-35 disabled:pointer-events-none ${
                  active
                    ? 'bg-[#D4A853] text-[#090B0E] shadow-sm'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-white/[0.05]'
                }`}
              >
                {t.icon}
              </button>
            );
          })}
        </div>

        {/* Cirugía OCR */}
        <button
          id="btn-ocr-surgery"
          disabled={!hasSlides}
          onClick={onOpenOcrSurgery}
          title="Cirugía NotebookLM — Detectar y limpiar texto incrustado en 1 clic (OCR local)"
          className="studio-btn hidden sm:inline-flex items-center gap-1 h-8 px-2 rounded-md bg-[#181C24] hover:bg-[#202632] border border-[#D4A853]/35 text-[11px] font-medium text-[#E3BA68] shrink-0 whitespace-nowrap disabled:opacity-35 disabled:pointer-events-none"
        >
          <ScanText className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden lg:inline">OCR</span>
          <span className="hidden 2xl:inline">Cirugía</span>
        </button>

        {/* Antes / Después Split Toggle */}
        <button
          id="btn-compare-split"
          disabled={!hasSlides}
          onClick={() => store.setCompareSplitMode((v) => !v)}
          title="Comparar Antes / Después (Tecla \)"
          className={`studio-btn hidden md:inline-flex items-center gap-1 h-8 px-2 rounded-md border text-[11px] font-medium shrink-0 whitespace-nowrap disabled:opacity-35 disabled:pointer-events-none ${
            store.compareSplitMode
              ? 'bg-[#38BDF8]/20 border-[#38BDF8] text-[#38BDF8]'
              : 'bg-[#181C24] hover:bg-[#202632] border-white/[0.08] text-[#CBD5E1]'
          }`}
        >
          <Columns2 className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden 2xl:inline">Antes/Después</span>
        </button>

        {/* Add Elements Dropdown */}
        <div className="relative">
          <button
            id="btn-add-layer"
            onClick={() => setAddMenuOpen((v) => !v)}
            className="studio-btn inline-flex items-center gap-1 h-8 px-2 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] text-[11px] font-medium text-[#F1F5F9] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#D4A853]" />
            <span className="hidden sm:inline">Añadir</span>
            <ChevronDown className="w-3 h-3 text-[#94A3B8]" />
          </button>

          {addMenuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setAddMenuOpen(false)} />
              <div className="absolute left-0 top-[calc(100%+6px)] w-72 max-h-[78vh] overflow-y-auto bg-[#141820] border border-white/[0.12] rounded-xl shadow-2xl p-1.5 z-50">
                <button
                  id="btn-add-docs"
                  onClick={() => {
                    setAddMenuOpen(false);
                    onOpenDocsImport();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left text-[12px] font-medium text-[#E3BA68] bg-[#D4A853]/10 hover:bg-[#D4A853]/20 border border-[#D4A853]/25 mb-1.5"
                >
                  <FileText className="w-3.5 h-3.5 text-[#D4A853] shrink-0" />
                  <span>Importar documentación (.docx / .txt / .md / Pegar)</span>
                </button>
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Tipografía editorial (14)
                </div>
                <div className="grid grid-cols-2 gap-1 px-1 pb-1">
                  {[
                    { id: 'title' as TextRole, label: 'Título editorial', icon: <Type className="w-3.5 h-3.5 text-[#D4A853]" /> },
                    { id: 'subtitle' as TextRole, label: 'Subtítulo', icon: <Type className="w-3.5 h-3.5 text-[#94A3B8]" /> },
                    { id: 'giant-anchor' as TextRole, label: 'Palabra Ancla', icon: <Sparkles className="w-3.5 h-3.5 text-[#D4A853]" /> },
                    { id: 'quote' as TextRole, label: 'Cita Glass', icon: <Quote className="w-3.5 h-3.5 text-[#38BDF8]" /> },
                    { id: 'minimal-quote' as TextRole, label: 'Cita pura', icon: <Quote className="w-3.5 h-3.5 text-[#E2E8F0]" /> },
                    { id: 'paragraph-num' as TextRole, label: 'Nº Párrafo', icon: <FolderOpen className="w-3.5 h-3.5 text-[#10B981]" /> },
                    { id: 'kicker' as TextRole, label: 'Etiqueta / Pill', icon: <Tag className="w-3.5 h-3.5 text-[#D4A853]" /> },
                    { id: 'kpi-stat' as TextRole, label: 'Dato KPI (94%)', icon: <TrendingUp className="w-3.5 h-3.5 text-[#10B981]" /> },
                    { id: 'callout' as TextRole, label: 'Nota destacada', icon: <StickyNote className="w-3.5 h-3.5 text-[#38BDF8]" /> },
                    { id: 'lower-third' as TextRole, label: 'Cintillo ponente', icon: <UserSquare2 className="w-3.5 h-3.5 text-[#D4A853]" /> },
                    { id: 'signature' as TextRole, label: 'Firma editorial', icon: <PenTool className="w-3.5 h-3.5 text-[#F3CF86]" /> },
                    { id: 'chapter-tag' as TextRole, label: 'Capítulo', icon: <Bookmark className="w-3.5 h-3.5 text-[#CBD5E1]" /> },
                    { id: 'bullet-list' as TextRole, label: 'Lista editorial', icon: <List className="w-3.5 h-3.5 text-[#38BDF8]" /> },
                    { id: 'impact-banner' as TextRole, label: 'Banner impacto', icon: <Megaphone className="w-3.5 h-3.5 text-[#D4A853]" /> },
                  ].map((item) => (
                    <button
                      key={item.id}
                      disabled={!hasSlides}
                      onClick={() => handleAddText(item.id)}
                      className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-left text-[11px] text-[#E2E8F0] hover:bg-white/[0.08] border border-white/[0.04] disabled:opacity-35 disabled:pointer-events-none truncate"
                    >
                      <span className="shrink-0">{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </button>
                  ))}
                </div>
                <div className="my-1.5 h-px bg-white/[0.07]" />
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Gráficos y recursos (15)
                </div>
                <div className="grid grid-cols-2 gap-1 px-1 pb-1">
                  {[
                    { id: 'divider' as ShapeKind, label: 'Línea fina', icon: <Minus className="w-3.5 h-3.5 text-[#D4A853]" /> },
                    { id: 'accent-bar' as ShapeKind, label: 'Barra lateral', icon: <RectangleHorizontal className="w-3.5 h-3.5 text-[#D4A853] rotate-90" /> },
                    { id: 'highlighter' as ShapeKind, label: 'Resaltador', icon: <Square className="w-3.5 h-3.5 text-[#E3BA68]" /> },
                    { id: 'pill' as ShapeKind, label: 'Cápsula / Pill', icon: <RectangleHorizontal className="w-3.5 h-3.5 text-[#D4A853]" /> },
                    { id: 'rect' as ShapeKind, label: 'Tarjeta', icon: <Shapes className="w-3.5 h-3.5 text-[#94A3B8]" /> },
                    { id: 'glass-card' as ShapeKind, label: 'Panel Glass', icon: <Layers className="w-3.5 h-3.5 text-[#38BDF8]" /> },
                    { id: 'frame' as ShapeKind, label: 'Marco', icon: <Frame className="w-3.5 h-3.5 text-[#D4A853]" /> },
                    { id: 'circle' as ShapeKind, label: 'Círculo', icon: <Circle className="w-3.5 h-3.5 text-[#94A3B8]" /> },
                    { id: 'arrow-right' as ShapeKind, label: 'Flecha der.', icon: <ArrowRight className="w-3.5 h-3.5 text-[#D4A853]" /> },
                    { id: 'arrow-up' as ShapeKind, label: 'Flecha arriba', icon: <ArrowUp className="w-3.5 h-3.5 text-[#10B981]" /> },
                    { id: 'triangle' as ShapeKind, label: 'Triángulo', icon: <Triangle className="w-3.5 h-3.5 text-[#38BDF8]" /> },
                    { id: 'diamond' as ShapeKind, label: 'Rombo', icon: <Diamond className="w-3.5 h-3.5 text-[#D4A853]" /> },
                    { id: 'hexagon' as ShapeKind, label: 'Hexágono', icon: <Hexagon className="w-3.5 h-3.5 text-[#38BDF8]" /> },
                    { id: 'star' as ShapeKind, label: 'Estrella', icon: <Star className="w-3.5 h-3.5 text-[#FDE047]" /> },
                    { id: 'callout-bubble' as ShapeKind, label: 'Globo diálogo', icon: <MessageSquare className="w-3.5 h-3.5 text-[#D4A853]" /> },
                  ].map((item) => (
                    <button
                      key={item.id}
                      disabled={!hasSlides}
                      onClick={() => handleAddShape(item.id)}
                      className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-left text-[11px] text-[#E2E8F0] hover:bg-white/[0.08] border border-white/[0.04] disabled:opacity-35 disabled:pointer-events-none truncate"
                    >
                      <span className="shrink-0">{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </button>
                  ))}
                </div>
                <button
                  disabled={!hasSlides}
                  onClick={() => {
                    setAddMenuOpen(false);
                    overlayInputRef.current?.click();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left text-[12px] text-[#E2E8F0] hover:bg-white/[0.07] disabled:opacity-35 disabled:pointer-events-none"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-[#38BDF8]" />
                  <span>Subir PNG / Logo / Icono</span>
                </button>
                {onImportVideoLayer && (
                  <button
                    id="btn-add-broll-video"
                    disabled={!hasSlides}
                    onClick={() => {
                      setAddMenuOpen(false);
                      videoInputRef.current?.click();
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left text-[12px] text-[#E2E8F0] hover:bg-white/[0.07] disabled:opacity-35 disabled:pointer-events-none"
                  >
                    <Video className="w-3.5 h-3.5 text-[#F472B6]" />
                    <span>Video B-roll (MP4 / WebM)</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        {/* Undo / Redo */}
        <div className="hidden sm:flex items-center gap-0.5">
          <button
            onClick={store.undo}
            disabled={!store.canUndo}
            title="Deshacer (Ctrl+Z)"
            className="studio-btn w-7 h-7 rounded-md flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/[0.06] disabled:opacity-30 disabled:pointer-events-none"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={store.redo}
            disabled={!store.canRedo}
            title="Rehacer (Ctrl+Y)"
            className="studio-btn w-7 h-7 rounded-md flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/[0.06] disabled:opacity-30 disabled:pointer-events-none"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Zoom & Guides */}
        <div className="hidden xl:flex items-center gap-0.5 bg-[#090B0E] px-1 py-0.5 rounded-lg border border-white/[0.08]">
          <button
            onClick={() => stepZoom(-0.1)}
            title="Alejar"
            className="w-6 h-6 rounded flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/[0.06]"
          >
            <Minus className="w-3 h-3" />
          </button>
          <button
            onClick={() => store.setZoomMode('fit')}
            title="Ajustar lienzo 16:9"
            className="px-1.5 h-6 text-[10px] font-medium tabular-nums text-[#E2E8F0] hover:bg-white/[0.06] rounded min-w-[46px]"
          >
            {zoomDisplay}
          </button>
          <button
            onClick={() => stepZoom(0.1)}
            title="Acercar"
            className="w-6 h-6 rounded flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/[0.06]"
          >
            <Plus className="w-3 h-3" />
          </button>
          <button
            onClick={() =>
              store.updateProjectMeta({ showThirdsGrid: !store.project.showThirdsGrid })
            }
            title="Regla de tercios"
            className={`w-6 h-6 rounded flex items-center justify-center ${
              store.project.showThirdsGrid
                ? 'bg-[#D4A853]/20 text-[#D4A853]'
                : 'text-[#64748B] hover:text-[#E2E8F0]'
            }`}
          >
            <Grid3x3 className="w-3 h-3" />
          </button>
          <button
            onClick={() =>
              store.updateProjectMeta({ snapToGuides: !store.project.snapToGuides })
            }
            title="Guías magnéticas"
            className={`w-6 h-6 rounded flex items-center justify-center ${
              store.project.snapToGuides
                ? 'bg-[#38BDF8]/20 text-[#38BDF8]'
                : 'text-[#64748B] hover:text-[#E2E8F0]'
            }`}
          >
            <Magnet className="w-3 h-3" />
          </button>
          <button
            onClick={() => store.setZoomMode('fit')}
            title="Centrar 16:9"
            className="w-6 h-6 rounded flex items-center justify-center text-[#64748B] hover:text-[#E2E8F0]"
          >
            <Maximize2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Right: Snapshots, AI Settings, Rehearsal Coach, Present Live, Export, Mobile Inspector */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        {/* Storyboard, Safe-Zone Guide & Thumbnail Studio (v2.8.0) */}
        <button
          id="btn-toggle-storyboard"
          type="button"
          onClick={() =>
            store.setEditorViewMode(
              store.editorViewMode === 'storyboard' ? 'canvas' : 'storyboard'
            )
          }
          title={
            store.editorViewMode === 'storyboard'
              ? 'Volver al lienzo editor'
              : 'Vista Storyboard (cuadrícula de láminas)'
          }
          className={`studio-btn inline-flex items-center gap-1 h-8 px-2 rounded-md border text-[11px] font-medium whitespace-nowrap transition ${
            store.editorViewMode === 'storyboard'
              ? 'bg-[#D4A853] text-[#090B0E] border-[#D4A853]'
              : 'bg-[#181C24] hover:bg-[#202632] border-white/[0.08] text-[#CBD5E1] hover:text-white'
          }`}
        >
          <LayoutGrid className="w-3.5 h-3.5" />
          <span className="hidden 2xl:inline">Storyboard</span>
        </button>

        <button
          id="btn-safe-zone-guide"
          type="button"
          onClick={() => {
            const curr: SafeZoneGuideMode = store.project.safeZoneGuide || 'none';
            const next: SafeZoneGuideMode =
              curr === 'none' ? 'reels-9-16' : curr === 'reels-9-16' ? 'youtube-16-9' : 'none';
            store.updateProjectMeta({ safeZoneGuide: next });
          }}
          title="Guías de zona segura no exportables (Reels/TikTok 9:16 y YouTube 16:9)"
          className={`studio-btn hidden sm:inline-flex items-center gap-1 h-8 px-2 rounded-md border text-[10.5px] font-semibold whitespace-nowrap transition ${
            store.project.safeZoneGuide === 'reels-9-16'
              ? 'bg-[#EC4899]/20 border-[#EC4899]/55 text-[#F9A8D4]'
              : store.project.safeZoneGuide === 'youtube-16-9'
                ? 'bg-[#38BDF8]/20 border-[#38BDF8]/55 text-[#7DD3FC]'
                : 'bg-[#181C24] hover:bg-[#202632] border-white/[0.08] text-[#94A3B8] hover:text-white'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>
            {store.project.safeZoneGuide === 'reels-9-16'
              ? '9:16'
              : store.project.safeZoneGuide === 'youtube-16-9'
                ? 'YT'
                : 'Guía'}
          </span>
        </button>

        {onOpenThumbnailStudio && (
          <button
            id="btn-thumbnail-studio"
            type="button"
            disabled={!hasSlides}
            onClick={onOpenThumbnailStudio}
            title="Estudio de Miniaturas y Portadas (16:9 YouTube & 9:16 Reels)"
            className="studio-btn hidden sm:inline-flex items-center gap-1 h-8 px-2 rounded-md bg-[#181C24] hover:bg-[#202632] border border-[#D4A853]/35 text-[11px] font-medium text-[#F3CF86] whitespace-nowrap disabled:opacity-35 disabled:pointer-events-none"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#D4A853]" />
            <span className="hidden lg:inline">Portadas</span>
          </button>
        )}

        <button
          id="btn-snapshots"
          onClick={onOpenSnapshots}
          title="Historial de versiones (Snapshots)"
          className="studio-btn hidden md:flex w-8 h-8 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] items-center justify-center text-[#94A3B8] hover:text-[#F1F5F9]"
        >
          <History className="w-3.5 h-3.5" />
        </button>

        <button
          id="btn-ai-settings"
          onClick={onOpenAISettings}
          title="Configuración IA opcional"
          className="studio-btn hidden md:flex w-8 h-8 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] items-center justify-center text-[#94A3B8] hover:text-[#F1F5F9]"
        >
          <Settings2 className="w-3.5 h-3.5" />
        </button>

        {onOpenRemoteCameraSender && (
          <button
            id="btn-remote-camera-sender"
            type="button"
            onClick={onOpenRemoteCameraSender}
            title="Usar este teléfono como cámara remota HD (Wi-Fi QR)"
            aria-label="Cámara Remota"
            className="studio-btn inline-flex items-center gap-1 h-8 px-2 rounded-md bg-[#181C24] hover:bg-[#202632] border border-[#D4A853]/35 text-[11px] font-medium text-[#F3CF86] whitespace-nowrap"
          >
            <Smartphone className="w-3.5 h-3.5 text-[#D4A853]" />
            <span className="hidden sm:inline">Cám. Remota</span>
          </button>
        )}

        <button
          id="btn-rehearsal-coach"
          disabled={!hasSlides}
          onClick={onOpenRehearsalCoach}
          title="Modo Ensayo con Coach de Voz (PPM y muletillas)"
          className="studio-btn hidden sm:inline-flex items-center gap-1 h-8 px-2 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] text-[11px] font-medium text-[#E2E8F0] whitespace-nowrap disabled:opacity-35 disabled:pointer-events-none"
        >
          <Mic className="w-3.5 h-3.5 text-[#38BDF8]" />
          <span className="hidden lg:inline">Ensayar</span>
        </button>

        <button
          id="btn-present-live"
          disabled={!hasSlides}
          onClick={onOpenLivePresentation}
          title="Presentar en vivo"
          aria-label="En Vivo"
          className="studio-btn inline-flex items-center gap-1.5 h-8 px-2 sm:px-2.5 rounded-md bg-[#10B981] hover:bg-[#12CC8E] text-[#051812] text-[11px] font-semibold whitespace-nowrap disabled:opacity-35 disabled:pointer-events-none"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          <span className="hidden sm:inline">En Vivo</span>
        </button>

        <button
          id="btn-export"
          disabled={!hasSlides}
          onClick={onOpenExportModal}
          title="Exportar presentación"
          aria-label="Exportar"
          className="studio-btn inline-flex items-center gap-1.5 h-8 px-2 sm:px-2.5 rounded-md bg-[#D4A853] hover:bg-[#E3BA68] text-[#090B0E] text-[11px] font-semibold whitespace-nowrap disabled:opacity-35 disabled:pointer-events-none"
        >
          <Download className="w-3.5 h-3.5 stroke-[2.4]" />
          <span className="hidden sm:inline">Exportar</span>
        </button>

        {onToggleMobileRight && (
          <button
            type="button"
            onClick={onToggleMobileRight}
            aria-label="Panel inspector"
            title="Inspector de escena y capas"
            className={`lg:hidden studio-btn w-8 h-8 rounded-md border flex items-center justify-center shrink-0 ${
              mobilePanel === 'right'
                ? 'bg-[#D4A853]/20 border-[#D4A853] text-[#E3BA68]'
                : 'bg-[#181C24] hover:bg-[#202632] border-white/[0.08] text-[#CBD5E1]'
            }`}
          >
            <PanelRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </header>
  );
};
