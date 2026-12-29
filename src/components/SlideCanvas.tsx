import React, { useEffect, useRef, useState } from 'react';
import {
  Circle as KonvaCircle,
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  Stage,
  Text as KonvaText,
  Transformer,
} from 'react-konva';
import Konva from 'konva';
import { Columns2, FileText, Plus, Sparkles, Upload } from 'lucide-react';
import type { StudioStore } from '../store/useStudioStore';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  createId,
  type ImageOverlayLayer,
  type ShapeLayer,
  type TextLayer,
  type VideoOverlayLayer,
} from '../types/studio';
import {
  loadImageCached,
  renderBackgroundPlateCanvas,
  renderBaseAndRetouchCanvas,
} from '../services/imagePipeline';
import { drawAnimatedBackdrop } from '../services/animatedBackdrops';
import { extractScenePalette } from '../services/colorPalette';
import { getShapePolygonPoints, isPolygonShape } from '../utils/shapeGeometry';
import { detectConstrainedDevice } from '../utils/cameraBeauty';
import { resolveCanvasPadding, resolveOptimalCanvasDpr } from '../utils/performanceUtils';

interface SlideCanvasProps {
  store: StudioStore;
  onOpenImportSlides: () => void;
  onOpenImportDocs: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const SNAP_THRESHOLD = 8;

const OverlayImageNode: React.FC<{
  layer: ImageOverlayLayer;
  commonProps: Record<string, unknown>;
}> = ({ layer, commonProps }) => {
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    let alive = true;
    loadImageCached(layer.src)
      .then((el) => {
        if (alive) setImgEl(el);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [layer.src]);

  if (!imgEl) return null;
  return (
    <KonvaImage
      {...commonProps}
      image={imgEl}
      width={layer.width}
      height={layer.height}
      globalCompositeOperation={(layer.blendMode || 'source-over') as GlobalCompositeOperation}
      shadowEnabled={layer.shadowEnabled}
      shadowColor="rgba(0,0,0,0.55)"
      shadowBlur={24}
      shadowOffsetY={10}
    />
  );
};

const OverlayVideoNode: React.FC<{
  layer: VideoOverlayLayer;
  commonProps: Record<string, unknown>;
}> = ({ layer, commonProps }) => {
  const [posterEl, setPosterEl] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!layer.posterSrc) return;
    let alive = true;
    loadImageCached(layer.posterSrc)
      .then((el) => {
        if (alive) setPosterEl(el);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [layer.posterSrc]);

  const badgeLabel =
    layer.durationSec > 0
      ? `B-ROLL · ${Math.floor(layer.durationSec / 60)}:${String(Math.floor(layer.durationSec % 60)).padStart(2, '0')}`
      : 'B-ROLL · VIDEO';

  return (
    <Group
      {...commonProps}
      width={layer.width}
      height={layer.height}
      globalCompositeOperation={(layer.blendMode || 'source-over') as GlobalCompositeOperation}
    >
      <Rect
        width={layer.width}
        height={layer.height}
        cornerRadius={layer.cornerRadius || 0}
        fill="#0B111C"
        stroke="rgba(56, 189, 248, 0.65)"
        strokeWidth={2}
        shadowEnabled={layer.shadowEnabled}
        shadowColor="rgba(0,0,0,0.55)"
        shadowBlur={24}
        shadowOffsetY={10}
      />
      {posterEl && (
        <KonvaImage
          image={posterEl}
          width={layer.width}
          height={layer.height}
          cornerRadius={layer.cornerRadius || 0}
        />
      )}
      <Rect
        x={12}
        y={12}
        width={Math.min(layer.width - 24, 178)}
        height={32}
        cornerRadius={8}
        fill="rgba(9, 11, 14, 0.78)"
        stroke="rgba(56, 189, 248, 0.55)"
        strokeWidth={1.5}
        listening={false}
      />
      <KonvaText
        x={22}
        y={20}
        text={badgeLabel}
        fontSize={16}
        fontStyle="bold"
        fill="#38BDF8"
        listening={false}
      />
    </Group>
  );
};

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export const SlideCanvas: React.FC<SlideCanvasProps> = ({
  store,
  onOpenImportSlides,
  onOpenImportDocs,
  onNotify,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const stageACacheRef = useRef<{ key: string; canvas: HTMLCanvasElement } | null>(null);
  const splitDraggingRef = useRef(false);
  const frameRef = useRef<HTMLDivElement>(null);

  const [containerSize, setContainerSize] = useState({ w: 960, h: 600 });
  const [plateCanvas, setPlateCanvas] = useState<HTMLCanvasElement | null>(null);
  const [originalDataUrl, setOriginalDataUrl] = useState<string>('');
  const [snapGuides, setSnapGuides] = useState<{ v: number[]; h: number[] }>({ v: [], h: [] });
  const [inlineEdit, setInlineEdit] = useState<{ layer: TextLayer; rect: DOMRect } | null>(null);

  const [patchRect, setPatchRect] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const [brushStroke, setBrushStroke] = useState<number[] | null>(null);
  const [pointerPos, setPointerPos] = useState<{ x: number; y: number } | null>(null);
  const [loupeColor, setLoupeColor] = useState<string>('#000000');
  const [isDrawing, setIsDrawing] = useState(false);

  const slide = store.activeSlide;

  useEffect(() => {
    Konva.pixelRatio = resolveOptimalCanvasDpr(
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      detectConstrainedDevice()
    );
  }, []);

  const isTouchPointer =
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerSize({
          w: entry.contentRect.width,
          h: entry.contentRect.height,
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const padding = resolveCanvasPadding(containerSize.w);
  const fitScale = Math.max(
    0.15,
    Math.min(
      (containerSize.w - padding * 2) / CANVAS_WIDTH,
      (containerSize.h - padding * 2) / CANVAS_HEIGHT
    )
  );
  const scale = store.zoomMode === 'fit' ? fitScale : store.zoomMode;
  const displayW = CANVAS_WIDTH * scale;
  const displayH = CANVAS_HEIGHT * scale;

  const stageAKey = slide
    ? `${slide.id}|${slide.backgroundColor}|${slide.baseImageSrc?.length || 0}|${JSON.stringify(
        slide.animatedBackdrop || null
      )}|${slide.adjustments.fitMode}|${slide.adjustments.zoom}|${slide.adjustments.panX}|${slide.adjustments.panY}|${JSON.stringify(
        slide.retouchOps
      )}`
    : '';
  const stageBKey = slide
    ? `${stageAKey}|${JSON.stringify(slide.adjustments)}|${JSON.stringify(slide.scrim)}`
    : '';

  const [backdropCanvas, setBackdropCanvas] = useState<HTMLCanvasElement | null>(null);
  const backdropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hasLiveBackdrop = Boolean(
    slide?.animatedBackdrop &&
      slide.animatedBackdrop.id !== 'none' &&
      slide.animatedBackdrop.intensity > 0
  );

  useEffect(() => {
    if (!slide || !hasLiveBackdrop || !slide.animatedBackdrop) {
      setBackdropCanvas(null);
      return;
    }
    if (!backdropCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = 960;
      c.height = 540;
      backdropCanvasRef.current = c;
    }
    const canvas = backdropCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    setBackdropCanvas(canvas);
    const startMs = performance.now();
    const cfg = slide.animatedBackdrop;
    const draw = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      drawAnimatedBackdrop(ctx, canvas.width, canvas.height, cfg, (performance.now() - startMs) / 1000, true);
      stageRef.current?.batchDraw();
    };
    draw();
    const id = window.setInterval(draw, 42);
    return () => window.clearInterval(id);
  }, [slide?.id, hasLiveBackdrop, slide?.animatedBackdrop?.id, slide?.animatedBackdrop?.speed, slide?.animatedBackdrop?.intensity]);

  useEffect(() => {
    if (!slide) return;
    let alive = true;

    const runPipeline = async () => {
      let stageA: HTMLCanvasElement;
      if (stageACacheRef.current && stageACacheRef.current.key === stageAKey) {
        stageA = stageACacheRef.current.canvas;
      } else {
        stageA = await renderBaseAndRetouchCanvas(slide);
        if (!alive) return;
        stageACacheRef.current = { key: stageAKey, canvas: stageA };
        // Extract harmonious scene color palette automatically
        try {
          const palette = extractScenePalette(stageA, 6);
          if (alive) store.setScenePalette(palette);
        } catch {
          // ignore
        }
      }

      const stageB = await renderBackgroundPlateCanvas(slide, stageA);
      if (!alive) return;
      setPlateCanvas(stageB);
    };

    runPipeline().catch(() => {});
    return () => {
      alive = false;
    };
  }, [stageBKey]);

  // Render untouched original image when Before/After Split Compare is enabled
  useEffect(() => {
    if (!store.compareSplitMode || !slide) return;
    let alive = true;
    renderBaseAndRetouchCanvas({ ...slide, retouchOps: [] }).then((c) => {
      if (alive) setOriginalDataUrl(c.toDataURL('image/jpeg', 0.9));
    });
    return () => {
      alive = false;
    };
  }, [store.compareSplitMode, slide?.id, slide?.baseImageSrc, slide?.adjustments.zoom, slide?.adjustments.panX, slide?.adjustments.panY, slide?.adjustments.fitMode]);

  // Dragging the Before/After split handle (supports mouse & touch)
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!splitDraggingRef.current || !frameRef.current) return;
      const r = frameRef.current.getBoundingClientRect();
      const pct = Math.max(5, Math.min(95, ((e.clientX - r.left) / r.width) * 100));
      store.setCompareSplitPct(pct);
    };
    const onUp = () => {
      splitDraggingRef.current = false;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [store]);

  const multiDragRef = useRef<{
    draggedId: string;
    origins: Map<string, { x: number; y: number }>;
  } | null>(null);

  useEffect(() => {
    const tr = transformerRef.current;
    const stage = stageRef.current;
    if (!tr || !stage) return;

    if (store.selectedLayerIds.length > 0 && store.activeTool === 'select' && !inlineEdit && slide) {
      const unlockedNodes: Konva.Node[] = [];
      for (const id of store.selectedLayerIds) {
        const layerObj = slide.layers.find((l) => l.id === id);
        if (!layerObj || layerObj.locked || !layerObj.visible) continue;
        const node = stage.findOne(`#${id}`);
        if (node) unlockedNodes.push(node);
      }
      tr.nodes(unlockedNodes);
      tr.getLayer()?.batchDraw();
      return;
    }
    tr.nodes([]);
    tr.getLayer()?.batchDraw();
  }, [store.selectedLayerIds, store.activeTool, slide?.layers, inlineEdit]);

  useEffect(() => {
    if (!inlineEdit) return;
    if (inlineEdit.layer.id !== store.selectedLayerId) {
      setInlineEdit(null);
    }
  }, [store.selectedLayerId, store.activeSlideId]);

  const getCanonicalPointer = (stage: Konva.Stage | null) => {
    if (!stage) return null;
    const pos = stage.getPointerPosition();
    if (!pos) return null;
    return {
      x: Math.max(0, Math.min(CANVAS_WIDTH, pos.x / scale)),
      y: Math.max(0, Math.min(CANVAS_HEIGHT, pos.y / scale)),
    };
  };

  const sampleColorAt = (cx: number, cy: number): string => {
    if (!plateCanvas) return '#FFFFFF';
    const ctx = plateCanvas.getContext('2d');
    if (!ctx) return '#FFFFFF';
    const px = Math.max(0, Math.min(CANVAS_WIDTH - 1, Math.round(cx)));
    const py = Math.max(0, Math.min(CANVAS_HEIGHT - 1, Math.round(cy)));
    const d = ctx.getImageData(px, py, 1, 1).data;
    return rgbToHex(d[0], d[1], d[2]);
  };

  const handleStageMouseDown = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    const stage = stageRef.current;
    const pt = getCanonicalPointer(stage);
    if (!pt) return;

    if (store.activeTool === 'eyedropper') {
      const hex = sampleColorAt(pt.x, pt.y);
      store.handleEyedropperPick(hex);
      onNotify(`Color muestreado: ${hex}`, 'success');
      return;
    }

    if (store.activeTool === 'smart-patch-rect' || store.activeTool === 'camera-waypoint') {
      setIsDrawing(true);
      setPatchRect({ x: pt.x, y: pt.y, width: 0, height: 0 });
      return;
    }

    if (store.activeTool === 'smart-patch-brush') {
      setIsDrawing(true);
      setBrushStroke([pt.x, pt.y]);
      return;
    }

    if (store.activeTool === 'clone-stamp') {
      const isAlt = 'altKey' in e.evt && e.evt.altKey;
      const isRight = 'button' in e.evt && e.evt.button === 2;
      if (isAlt || isRight || !store.cloneSource) {
        store.setCloneSource({ x: pt.x, y: pt.y });
        onNotify(
          `Origen de clonado fijado (${Math.round(pt.x)}, ${Math.round(pt.y)}). Ahora pinta sobre el área a limpiar.`
        );
        return;
      }
      setIsDrawing(true);
      setBrushStroke([pt.x, pt.y]);
      return;
    }

    if (e.target === stage || e.target.name() === 'bg-plate') {
      store.setSelectedLayerId(null);
      setInlineEdit(null);
    }
  };

  const handleStageMouseMove = () => {
    const pt = getCanonicalPointer(stageRef.current);
    if (!pt) return;
    setPointerPos(pt);

    if (store.activeTool === 'eyedropper') {
      setLoupeColor(sampleColorAt(pt.x, pt.y));
    }

    if (!isDrawing) return;

    if (
      (store.activeTool === 'smart-patch-rect' || store.activeTool === 'camera-waypoint') &&
      patchRect
    ) {
      setPatchRect((prev) =>
        prev
          ? {
              ...prev,
              width: pt.x - prev.x,
              height:
                store.activeTool === 'camera-waypoint'
                  ? ((pt.x - prev.x) * 9) / 16
                  : pt.y - prev.y,
            }
          : null
      );
    } else if (
      (store.activeTool === 'smart-patch-brush' || store.activeTool === 'clone-stamp') &&
      brushStroke
    ) {
      const lastX = brushStroke[brushStroke.length - 2];
      const lastY = brushStroke[brushStroke.length - 1];
      if (Math.hypot(pt.x - lastX, pt.y - lastY) >= 4) {
        setBrushStroke((prev) => (prev ? [...prev, pt.x, pt.y] : [pt.x, pt.y]));
      }
    }
  };

  const handleStageMouseUp = () => {
    if (!isDrawing) return;
    setIsDrawing(false);

    if (store.activeTool === 'camera-waypoint' && patchRect) {
      const rx = patchRect.width >= 0 ? patchRect.x : patchRect.x + patchRect.width;
      const ry = patchRect.height >= 0 ? patchRect.y : patchRect.y + patchRect.height;
      const rw = Math.abs(patchRect.width);
      const rh = Math.max(90, Math.round((rw * 9) / 16));
      setPatchRect(null);
      if (rw >= 140) {
        store.addCameraWaypoint({
          x: Math.max(0, Math.min(CANVAS_WIDTH - rw, rx)),
          y: Math.max(0, Math.min(CANVAS_HEIGHT - rh, ry)),
          width: Math.min(CANVAS_WIDTH, rw),
          height: Math.min(CANVAS_HEIGHT, rh),
        });
        onNotify('Encuadre de Cámara 2.5D añadido', 'success');
      }
      return;
    }

    if (store.activeTool === 'smart-patch-rect' && patchRect) {
      const rx = patchRect.width >= 0 ? patchRect.x : patchRect.x + patchRect.width;
      const ry = patchRect.height >= 0 ? patchRect.y : patchRect.y + patchRect.height;
      const rw = Math.abs(patchRect.width);
      const rh = Math.abs(patchRect.height);
      setPatchRect(null);
      if (rw >= 10 && rh >= 10) {
        store.addRetouchOp({
          id: createId('patch'),
          kind: 'smart-patch-rect',
          x: Math.round(rx),
          y: Math.round(ry),
          width: Math.round(rw),
          height: Math.round(rh),
          feather: store.brushSettings.feather ?? 6,
        });
        onNotify('Parche Inteligente aplicado', 'success');
      }
    } else if (store.activeTool === 'smart-patch-brush' && brushStroke && brushStroke.length >= 2) {
      const pts = [...brushStroke];
      setBrushStroke(null);
      store.addRetouchOp({
        id: createId('brush'),
        kind: 'smart-patch-brush',
        points: pts,
        radius: store.brushSettings.radius,
      });
      onNotify('Limpieza con pincel aplicada', 'success');
    } else if (
      store.activeTool === 'clone-stamp' &&
      brushStroke &&
      brushStroke.length >= 2 &&
      store.cloneSource
    ) {
      const pts = [...brushStroke];
      const src = { ...store.cloneSource };
      setBrushStroke(null);
      store.addRetouchOp({
        id: createId('clone'),
        kind: 'clone-stamp',
        sourceX: src.x,
        sourceY: src.y,
        points: pts,
        radius: store.brushSettings.radius,
        hardness: store.brushSettings.hardness,
        opacity: store.brushSettings.opacity,
      });
      onNotify('Tampón Clonador aplicado', 'success');
    }
  };

  const handleLayerDragMove = (
    layerId: string,
    e: Konva.KonvaEventObject<DragEvent>
  ) => {
    if (!store.project.snapToGuides || !slide) return;
    const node = e.target;
    const x = node.x();
    const y = node.y();
    const w = node.width() * node.scaleX();
    const h = node.height() * node.scaleY();

    const vTargets = [CANVAS_WIDTH / 2, 96, CANVAS_WIDTH - 96];
    const hTargets = [CANVAS_HEIGHT / 2, 64, CANVAS_HEIGHT - 64];

    for (const other of slide.layers) {
      if (other.id === layerId || !other.visible) continue;
      vTargets.push(other.x, other.x + other.width / 2);
      hTargets.push(other.y);
      if (other.type !== 'text') {
        vTargets.push(other.x + other.width);
        hTargets.push(other.y + other.height / 2, other.y + other.height);
      }
    }

    const activeV: number[] = [];
    const activeH: number[] = [];
    let snappedX = x;
    let snappedY = y;

    for (const vt of vTargets) {
      if (Math.abs(x - vt) < SNAP_THRESHOLD) {
        snappedX = vt;
        activeV.push(vt);
        break;
      }
      if (Math.abs(x + w / 2 - vt) < SNAP_THRESHOLD) {
        snappedX = vt - w / 2;
        activeV.push(vt);
        break;
      }
    }

    for (const ht of hTargets) {
      if (Math.abs(y - ht) < SNAP_THRESHOLD) {
        snappedY = ht;
        activeH.push(ht);
        break;
      }
      if (h > 0 && Math.abs(y + h / 2 - ht) < SNAP_THRESHOLD) {
        snappedY = ht - h / 2;
        activeH.push(ht);
        break;
      }
    }

    node.position({ x: snappedX, y: snappedY });
    setSnapGuides({ v: activeV, h: activeH });
  };

  const handleOpenInlineEdit = (t: TextLayer, node: Konva.Node) => {
    const stageEl = stageRef.current?.container();
    if (!stageEl) return;
    const stageRect = stageEl.getBoundingClientRect();
    const box = node.getClientRect();
    setInlineEdit({
      layer: t,
      rect: new DOMRect(
        stageRect.left + box.x,
        stageRect.top + box.y,
        Math.max(120, box.width),
        Math.max(40, box.height)
      ),
    });
  };

  const cursorStyle =
    store.activeTool === 'eyedropper' ||
    store.activeTool === 'smart-patch-rect' ||
    store.activeTool === 'camera-waypoint'
      ? 'crosshair'
      : store.activeTool === 'smart-patch-brush' || store.activeTool === 'clone-stamp'
        ? 'none'
        : 'default';

  const normalizedPatchRect = patchRect
    ? {
        x: patchRect.width >= 0 ? patchRect.x : patchRect.x + patchRect.width,
        y: patchRect.height >= 0 ? patchRect.y : patchRect.y + patchRect.height,
        width: Math.abs(patchRect.width),
        height: Math.abs(patchRect.height),
      }
    : null;

  return (
    <main
      ref={containerRef}
      className="flex-1 bg-[#090B0E] relative overflow-auto flex items-center justify-center p-6 min-w-0 min-h-0"
      onContextMenu={(e) => {
        if (store.activeTool === 'clone-stamp') e.preventDefault();
      }}
    >
      {!slide && (
        <div
          id="empty-workspace-state"
          className="max-w-xl w-full rounded-2xl border border-white/[0.08] bg-[#11141A]/90 p-8 sm:p-10 text-center space-y-6 shadow-2xl"
        >
          <div className="mx-auto w-14 h-14 rounded-2xl bg-[#D4A853]/12 border border-[#D4A853]/35 flex items-center justify-center text-[#D4A853]">
            <Sparkles className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-semibold text-[#F1F5F9] tracking-tight">
              Tu estudio está limpio y listo
            </h2>
            <p className="text-[13px] text-[#94A3B8] leading-relaxed">
              Importa tus diapositivas o documentación para trabajar sin elementos residuales.
            </p>
          </div>
          <div className="flex flex-col gap-2.5">
            <button
              id="btn-empty-import-slides"
              onClick={onOpenImportSlides}
              className="studio-btn w-full h-11 rounded-xl bg-[#D4A853] hover:bg-[#E3BA68] text-[#090B0E] text-[13px] font-semibold flex items-center justify-center gap-2"
            >
              <Upload className="w-4 h-4 stroke-[2.3]" />
              <span>Importar Diapositivas (PDF / Imágenes / PPTX)</span>
            </button>
            <button
              id="btn-empty-import-docs"
              onClick={onOpenImportDocs}
              className="studio-btn w-full h-11 rounded-xl bg-[#181C24] hover:bg-[#202632] border border-white/[0.1] text-[#F1F5F9] text-[13px] font-medium flex items-center justify-center gap-2"
            >
              <FileText className="w-4 h-4 text-[#38BDF8]" />
              <span>Importar Documentación (.docx / .txt / .md / Pegar)</span>
            </button>
            <button
              id="btn-empty-blank-slide"
              onClick={store.addBlankSlide}
              className="studio-btn w-full h-10 rounded-xl bg-transparent hover:bg-white/[0.05] border border-white/[0.08] text-[#CBD5E1] text-[12px] font-medium flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5 text-[#D4A853]" />
              <span>Nueva Lámina Vacía</span>
            </button>
          </div>
          <div className="pt-1">
            <button
              id="btn-empty-load-demo"
              onClick={store.loadDemoProject}
              className="text-[11px] text-[#64748B] hover:text-[#D4A853] underline underline-offset-4 transition"
            >
              Cargar presentación de ejemplo
            </button>
          </div>
        </div>
      )}
      {slide && (
        <div
          ref={frameRef}
          className="relative shadow-[0_24px_80px_rgba(0,0,0,0.72)] ring-1 ring-white/[0.1] shrink-0"
          style={{
            width: displayW,
            height: displayH,
            cursor: cursorStyle,
          }}
        >
          <Stage
            ref={stageRef}
            width={displayW}
            height={displayH}
            scaleX={scale}
            scaleY={scale}
            onMouseDown={handleStageMouseDown}
            onMouseMove={handleStageMouseMove}
            onMouseUp={handleStageMouseUp}
            onTouchStart={handleStageMouseDown}
            onTouchMove={handleStageMouseMove}
            onTouchEnd={handleStageMouseUp}
            onMouseLeave={() => {
              setPointerPos(null);
              if (isDrawing) handleStageMouseUp();
            }}
          >
            {/* Background Graded Plate (Stage B) */}
            <Layer>
              <Rect
                name="bg-plate"
                x={0}
                y={0}
                width={CANVAS_WIDTH}
                height={CANVAS_HEIGHT}
                fill={slide.backgroundColor}
              />
              {hasLiveBackdrop && backdropCanvas && (
                <KonvaImage
                  name="bg-plate"
                  image={backdropCanvas}
                  x={0}
                  y={0}
                  width={CANVAS_WIDTH}
                  height={CANVAS_HEIGHT}
                  listening={false}
                />
              )}
              {plateCanvas && (!hasLiveBackdrop || Boolean(slide.baseImageSrc)) && (
                <KonvaImage
                  name="bg-plate"
                  image={plateCanvas}
                  x={0}
                  y={0}
                  width={CANVAS_WIDTH}
                  height={CANVAS_HEIGHT}
                  opacity={hasLiveBackdrop && slide.baseImageSrc ? 0.72 : 1}
                />
              )}

              {store.project.showThirdsGrid && (
                <Group listening={false}>
                  {[CANVAS_WIDTH / 3, (CANVAS_WIDTH * 2) / 3].map((x) => (
                    <Line
                      key={`tv-${x}`}
                      points={[x, 0, x, CANVAS_HEIGHT]}
                      stroke="rgba(212, 168, 83, 0.35)"
                      strokeWidth={1.5}
                      dash={[10, 8]}
                    />
                  ))}
                  {[CANVAS_HEIGHT / 3, (CANVAS_HEIGHT * 2) / 3].map((y) => (
                    <Line
                      key={`th-${y}`}
                      points={[0, y, CANVAS_WIDTH, y]}
                      stroke="rgba(212, 168, 83, 0.35)"
                      strokeWidth={1.5}
                      dash={[10, 8]}
                    />
                  ))}
                </Group>
              )}
            </Layer>

            {/* Editable Layers */}
            <Layer>
              {slide.layers.map((layer) => {
                if (!layer.visible) return null;
                const isInteractive = store.activeTool === 'select' && !layer.locked;

                const commonProps = {
                  id: layer.id,
                  x: layer.x,
                  y: layer.y,
                  rotation: layer.rotation,
                  opacity: layer.opacity,
                  draggable: isInteractive,
                  listening: store.activeTool === 'select',
                  onClick: (e: Konva.KonvaEventObject<MouseEvent>) => {
                    if (store.activeTool !== 'select') return;
                    e.cancelBubble = true;
                    store.selectLayer(layer.id, Boolean(e.evt?.shiftKey));
                  },
                  onDragStart: () => {
                    if (
                      store.selectedLayerIds.length > 1 &&
                      store.selectedLayerIds.includes(layer.id) &&
                      slide
                    ) {
                      const origins = new Map<string, { x: number; y: number }>();
                      for (const id of store.selectedLayerIds) {
                        const target = slide.layers.find((l) => l.id === id);
                        if (target && !target.locked) {
                          origins.set(id, { x: target.x, y: target.y });
                        }
                      }
                      multiDragRef.current = { draggedId: layer.id, origins };
                    } else {
                      multiDragRef.current = null;
                      store.setSelectedLayerId(layer.id);
                    }
                  },
                  onDragMove: (e: Konva.KonvaEventObject<DragEvent>) => {
                    handleLayerDragMove(layer.id, e);
                    const md = multiDragRef.current;
                    if (md && md.draggedId === layer.id) {
                      const originDragged = md.origins.get(layer.id);
                      const stage = stageRef.current;
                      if (originDragged && stage) {
                        const dx = e.target.x() - originDragged.x;
                        const dy = e.target.y() - originDragged.y;
                        md.origins.forEach((orig, id) => {
                          if (id === layer.id) return;
                          const sibling = stage.findOne(`#${id}`);
                          if (sibling) {
                            sibling.position({ x: orig.x + dx, y: orig.y + dy });
                          }
                        });
                      }
                    }
                  },
                  onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => {
                    setSnapGuides({ v: [], h: [] });
                    const md = multiDragRef.current;
                    if (md && md.draggedId === layer.id) {
                      const originDragged = md.origins.get(layer.id);
                      multiDragRef.current = null;
                      if (originDragged) {
                        const dx = Math.round(e.target.x() - originDragged.x);
                        const dy = Math.round(e.target.y() - originDragged.y);
                        if (dx !== 0 || dy !== 0) {
                          store.moveSelectedLayersBy(dx, dy);
                        }
                        return;
                      }
                    }
                    store.updateLayer(layer.id, {
                      x: Math.round(e.target.x()),
                      y: Math.round(e.target.y()),
                    });
                  },
                };

                if (layer.type === 'shape') {
                  const s = layer as ShapeLayer;
                  if (s.shapeKind === 'circle') {
                    return (
                      <KonvaCircle
                        key={s.id}
                        {...commonProps}
                        offsetX={-s.width / 2}
                        offsetY={-s.height / 2}
                        radius={Math.max(s.width, s.height) / 2}
                        fill={s.fill}
                        fillOpacity={s.fillOpacity}
                        stroke={s.strokeWidth > 0 ? s.stroke : undefined}
                        strokeWidth={s.strokeWidth}
                        globalCompositeOperation={
                          (s.blendMode || 'source-over') as GlobalCompositeOperation
                        }
                        onTransformEnd={(e) => {
                          const node = e.target;
                          const sx = node.scaleX();
                          const sy = node.scaleY();
                          node.scaleX(1);
                          node.scaleY(1);
                          store.updateLayer(s.id, {
                            x: Math.round(node.x()),
                            y: Math.round(node.y()),
                            width: Math.max(16, Math.round(s.width * sx)),
                            height: Math.max(16, Math.round(s.height * sy)),
                            rotation: Math.round(node.rotation()),
                          });
                        }}
                      />
                    );
                  }
                  if (isPolygonShape(s.shapeKind)) {
                    return (
                      <Line
                        key={s.id}
                        {...commonProps}
                        closed
                        points={getShapePolygonPoints(s.shapeKind, s.width, s.height)}
                        fill={s.fillOpacity > 0 ? s.fill : undefined}
                        opacity={s.opacity * (s.fillOpacity > 0 ? Math.max(0.01, s.fillOpacity) : 1)}
                        stroke={s.strokeWidth > 0 ? s.stroke : undefined}
                        strokeWidth={s.strokeWidth}
                        lineJoin="round"
                        globalCompositeOperation={
                          (s.blendMode || 'source-over') as GlobalCompositeOperation
                        }
                        onTransformEnd={(e) => {
                          const node = e.target;
                          const sx = node.scaleX();
                          const sy = node.scaleY();
                          node.scaleX(1);
                          node.scaleY(1);
                          store.updateLayer(s.id, {
                            x: Math.round(node.x()),
                            y: Math.round(node.y()),
                            width: Math.max(16, Math.round(s.width * sx)),
                            height: Math.max(16, Math.round(s.height * sy)),
                            rotation: Math.round(node.rotation()),
                          });
                        }}
                      />
                    );
                  }
                  return (
                    <Rect
                      key={s.id}
                      {...commonProps}
                      width={s.width}
                      height={s.height}
                      cornerRadius={s.cornerRadius}
                      fill={s.fillOpacity > 0 ? s.fill : undefined}
                      opacity={s.opacity * (s.fillOpacity > 0 ? Math.max(0.01, s.fillOpacity) : 1)}
                      stroke={s.strokeWidth > 0 ? s.stroke : undefined}
                      strokeWidth={s.strokeWidth}
                      globalCompositeOperation={
                        (s.blendMode || 'source-over') as GlobalCompositeOperation
                      }
                      onTransformEnd={(e) => {
                        const node = e.target;
                        const sx = node.scaleX();
                        const sy = node.scaleY();
                        node.scaleX(1);
                        node.scaleY(1);
                        store.updateLayer(s.id, {
                          x: Math.round(node.x()),
                          y: Math.round(node.y()),
                          width: Math.max(10, Math.round(node.width() * sx)),
                          height: Math.max(2, Math.round(node.height() * sy)),
                          rotation: Math.round(node.rotation()),
                        });
                      }}
                    />
                  );
                }

                if (layer.type === 'image') {
                  return (
                    <OverlayImageNode
                      key={layer.id}
                      layer={layer}
                      commonProps={{
                        ...commonProps,
                        onTransformEnd: (e: Konva.KonvaEventObject<Event>) => {
                          const node = e.target;
                          const sx = node.scaleX();
                          const sy = node.scaleY();
                          node.scaleX(1);
                          node.scaleY(1);
                          store.updateLayer(layer.id, {
                            x: Math.round(node.x()),
                            y: Math.round(node.y()),
                            width: Math.max(20, Math.round(layer.width * sx)),
                            height: Math.max(20, Math.round(layer.height * sy)),
                            rotation: Math.round(node.rotation()),
                          });
                        },
                      }}
                    />
                  );
                }

                if (layer.type === 'video') {
                  return (
                    <OverlayVideoNode
                      key={layer.id}
                      layer={layer}
                      commonProps={{
                        ...commonProps,
                        onTransformEnd: (e: Konva.KonvaEventObject<Event>) => {
                          const node = e.target;
                          const sx = node.scaleX();
                          const sy = node.scaleY();
                          node.scaleX(1);
                          node.scaleY(1);
                          store.updateLayer(layer.id, {
                            x: Math.round(node.x()),
                            y: Math.round(node.y()),
                            width: Math.max(80, Math.round(layer.width * sx)),
                            height: Math.max(48, Math.round(layer.height * sy)),
                            rotation: Math.round(node.rotation()),
                          });
                        },
                      }}
                    />
                  );
                }

                const t = layer as TextLayer;
                const displayText = t.uppercase ? t.text.toUpperCase() : t.text;
                const pad = t.bgEnabled ? t.bgPadding : 0;
                const textHeightEst = Math.max(
                  t.fontSize * t.lineHeight,
                  displayText.split('\n').length * t.fontSize * t.lineHeight
                );

                return (
                  <Group
                    key={t.id}
                    {...commonProps}
                    width={t.width}
                    height={textHeightEst + pad * 2}
                    onDblClick={(e) => {
                      if (store.activeTool !== 'select' || t.locked) return;
                      e.cancelBubble = true;
                      handleOpenInlineEdit(t, e.currentTarget);
                    }}
                    onTransformEnd={(e) => {
                      const node = e.target;
                      const sx = node.scaleX();
                      const sy = node.scaleY();
                      node.scaleX(1);
                      node.scaleY(1);
                      const avgScale = (sx + sy) / 2;
                      store.updateLayer(t.id, {
                        x: Math.round(node.x()),
                        y: Math.round(node.y()),
                        width: Math.max(60, Math.round(t.width * sx)),
                        fontSize: Math.max(
                          12,
                          Math.min(
                            260,
                            Math.round(t.fontSize * (Math.abs(sy - 1) > 0.05 ? avgScale : 1))
                          )
                        ),
                        rotation: Math.round(node.rotation()),
                      });
                    }}
                  >
                    {t.bgEnabled && (
                      <Rect
                        x={0}
                        y={0}
                        width={t.width}
                        height={textHeightEst + pad * 2}
                        cornerRadius={t.bgRadius}
                        fill={t.bgColor}
                        opacity={t.bgOpacity}
                        stroke={t.bgBorderWidth > 0 ? t.bgBorderColor : undefined}
                        strokeWidth={t.bgBorderWidth}
                        globalCompositeOperation={
                          (t.blendMode || 'source-over') as GlobalCompositeOperation
                        }
                      />
                    )}
                    <KonvaText
                      x={pad}
                      y={pad}
                      width={Math.max(20, t.width - pad * 2)}
                      text={displayText}
                      fontFamily={t.fontFamily}
                      fontSize={t.fontSize}
                      fontStyle={`${t.fontStyle === 'italic' ? 'italic ' : ''}${
                        t.fontWeight >= 600 ? 'bold' : 'normal'
                      }`}
                      fill={t.color}
                      align={t.align}
                      lineHeight={t.lineHeight}
                      letterSpacing={t.letterSpacing}
                      globalCompositeOperation={
                        (t.blendMode || 'source-over') as GlobalCompositeOperation
                      }
                      shadowEnabled={t.shadowEnabled}
                      shadowColor={t.shadowColor}
                      shadowBlur={t.shadowBlur}
                      shadowOffsetX={t.shadowOffsetX}
                      shadowOffsetY={t.shadowOffsetY}
                      stroke={t.outlineEnabled ? t.outlineColor : undefined}
                      strokeWidth={t.outlineEnabled ? t.outlineWidth : 0}
                      fillAfterStrokeEnabled={true}
                    />
                  </Group>
                );
              })}

              <Transformer
                ref={transformerRef}
                rotateEnabled={true}
                borderStroke="#D4A853"
                borderStrokeWidth={2}
                anchorFill="#11141A"
                anchorStroke="#D4A853"
                anchorStrokeWidth={2}
                anchorSize={isTouchPointer ? 16 : 10}
                anchorCornerRadius={isTouchPointer ? 4 : 2}
                boundBoxFunc={(oldBox, newBox) => {
                  if (Math.abs(newBox.width) < 16 || Math.abs(newBox.height) < 6) {
                    return oldBox;
                  }
                  return newBox;
                }}
              />
            </Layer>

            {/* Top Interactive Overlay Layer (Snap Guides, Safe Zones, 2.5D Camera Frames, Retouch Previews) */}
            <Layer listening={false}>
              {/* Non-exported Safe-Zone Guides (Reels/TikTok 9:16 or YouTube 16:9) */}
              {store.project.safeZoneGuide === 'reels-9-16' && (
                <Group>
                  {/* Dim outer 16:9 wings outside centered 608x1080 vertical crop */}
                  <Rect x={0} y={0} width={656} height={CANVAS_HEIGHT} fill="rgba(0,0,0,0.42)" />
                  <Rect x={1264} y={0} width={656} height={CANVAS_HEIGHT} fill="rgba(0,0,0,0.42)" />
                  {/* TikTok / Reels HUD unsafe strips inside 9:16 crop */}
                  <Rect x={656} y={0} width={608} height={110} fill="rgba(236,72,153,0.16)" />
                  <Rect x={656} y={820} width={608} height={260} fill="rgba(236,72,153,0.18)" />
                  <Rect x={1159} y={110} width={105} height={710} fill="rgba(236,72,153,0.14)" />
                  {/* Outer 9:16 vertical crop frame */}
                  <Rect
                    x={656}
                    y={2}
                    width={608}
                    height={CANVAS_HEIGHT - 4}
                    stroke="#EC4899"
                    strokeWidth={3}
                    dash={[14, 8]}
                  />
                  {/* Label badge */}
                  <Rect x={672} y={18} width={332} height={32} fill="rgba(236,72,153,0.9)" cornerRadius={6} />
                  <KonvaText
                    x={684}
                    y={26}
                    text="ZONA SEGURA 9:16 · REELS / TIKTOK"
                    fontFamily="Inter"
                    fontSize={15}
                    fontStyle="bold"
                    fill="#FFFFFF"
                  />
                </Group>
              )}

              {store.project.safeZoneGuide === 'youtube-16-9' && (
                <Group>
                  {/* 5% action-safe margin */}
                  <Rect
                    x={96}
                    y={54}
                    width={1728}
                    height={972}
                    stroke="#38BDF8"
                    strokeWidth={2.5}
                    dash={[14, 8]}
                  />
                  {/* Bottom-right YouTube duration badge unsafe box */}
                  <Rect
                    x={1690}
                    y={970}
                    width={200}
                    height={76}
                    fill="rgba(56,189,248,0.22)"
                    stroke="#38BDF8"
                    strokeWidth={2}
                    cornerRadius={8}
                  />
                  <KonvaText
                    x={1716}
                    y={999}
                    text="DURACIÓN YT"
                    fontFamily="Inter"
                    fontSize={19}
                    fontStyle="bold"
                    fill="#E0F2FE"
                  />
                  <Rect x={96} y={14} width={290} height={30} fill="rgba(56,189,248,0.9)" cornerRadius={6} />
                  <KonvaText
                    x={108}
                    y={22}
                    text="ZONA SEGURA YOUTUBE 16:9"
                    fontFamily="Inter"
                    fontSize={15}
                    fontStyle="bold"
                    fill="#082F49"
                  />
                </Group>
              )}

              {/* 2.5D Camera Waypoint Frames when camera tool active */}
              {store.activeTool === 'camera-waypoint' &&
                (slide.cameraWaypoints || []).map((wp) => (
                  <Group key={wp.id} x={wp.x} y={wp.y}>
                    <Rect
                      width={wp.width}
                      height={wp.height}
                      fill="rgba(212, 168, 83, 0.08)"
                      stroke="#D4A853"
                      strokeWidth={3}
                      dash={[12, 6]}
                      cornerRadius={8}
                    />
                    <Rect
                      x={0}
                      y={-34}
                      width={Math.max(115, wp.label.length * 10 + 18)}
                      height={30}
                      fill="#D4A853"
                      cornerRadius={[6, 6, 0, 0]}
                    />
                    <KonvaText
                      x={10}
                      y={-27}
                      text={wp.label.toUpperCase()}
                      fontFamily="Inter"
                      fontSize={16}
                      fontStyle="bold"
                      fill="#090B0E"
                    />
                  </Group>
                ))}

              {snapGuides.v.map((x, i) => (
                <Line
                  key={`gv-${i}`}
                  points={[x, 0, x, CANVAS_HEIGHT]}
                  stroke="#38BDF8"
                  strokeWidth={2}
                  dash={[8, 6]}
                />
              ))}
              {snapGuides.h.map((y, i) => (
                <Line
                  key={`gh-${i}`}
                  points={[0, y, CANVAS_WIDTH, y]}
                  stroke="#38BDF8"
                  strokeWidth={2}
                  dash={[8, 6]}
                />
              ))}

              {normalizedPatchRect && (
                <Rect
                  x={normalizedPatchRect.x}
                  y={normalizedPatchRect.y}
                  width={normalizedPatchRect.width}
                  height={normalizedPatchRect.height}
                  fill={
                    store.activeTool === 'camera-waypoint'
                      ? 'rgba(212, 168, 83, 0.14)'
                      : 'rgba(56, 189, 248, 0.16)'
                  }
                  stroke={store.activeTool === 'camera-waypoint' ? '#D4A853' : '#38BDF8'}
                  strokeWidth={3}
                  dash={[10, 6]}
                />
              )}

              {brushStroke && brushStroke.length >= 2 && (
                <Line
                  points={brushStroke}
                  stroke={
                    store.activeTool === 'clone-stamp'
                      ? 'rgba(212, 168, 83, 0.55)'
                      : 'rgba(56, 189, 248, 0.45)'
                  }
                  strokeWidth={store.brushSettings.radius * 2}
                  lineCap="round"
                  lineJoin="round"
                />
              )}

              {store.activeTool === 'clone-stamp' && store.cloneSource && (
                <Group x={store.cloneSource.x} y={store.cloneSource.y}>
                  <KonvaCircle radius={14} stroke="#38BDF8" strokeWidth={2.5} />
                  <Line points={[-24, 0, 24, 0]} stroke="#38BDF8" strokeWidth={2} />
                  <Line points={[0, -24, 0, 24]} stroke="#38BDF8" strokeWidth={2} />
                </Group>
              )}

              {pointerPos &&
                (store.activeTool === 'smart-patch-brush' ||
                  store.activeTool === 'clone-stamp') && (
                  <KonvaCircle
                    x={pointerPos.x}
                    y={pointerPos.y}
                    radius={store.brushSettings.radius}
                    stroke={store.activeTool === 'clone-stamp' ? '#D4A853' : '#38BDF8'}
                    strokeWidth={2.5}
                    dash={store.activeTool === 'clone-stamp' ? [8, 6] : undefined}
                  />
                )}
            </Layer>
          </Stage>

          {/* Before / After Interactive Split Compare Overlay */}
          {store.compareSplitMode && originalDataUrl && (
            <div className="absolute inset-0 z-20 pointer-events-none select-none">
              <div
                className="absolute inset-y-0 left-0 overflow-hidden"
                style={{ width: `${store.compareSplitPct}%` }}
              >
                <img
                  src={originalDataUrl}
                  alt="Original antes de retocar"
                  style={{ width: displayW, height: displayH, maxWidth: 'none' }}
                  className="object-cover"
                  draggable={false}
                />
                <span className="absolute top-3 left-3 px-2 py-0.5 rounded bg-black/75 border border-white/20 text-[10px] font-bold tracking-wider text-white">
                  ORIGINAL
                </span>
              </div>

              <span className="absolute top-3 right-3 px-2 py-0.5 rounded bg-[#D4A853] text-[10px] font-bold tracking-wider text-[#090B0E]">
                ESTUDIO PRO
              </span>

              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  splitDraggingRef.current = true;
                }}
                style={{ left: `${store.compareSplitPct}%` }}
                className="absolute inset-y-0 w-1 bg-[#D4A853] pointer-events-auto cursor-ew-resize touch-none"
              >
                <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-9 h-9 rounded-full bg-[#D4A853] text-[#090B0E] shadow-xl flex items-center justify-center">
                  <Columns2 className="w-4 h-4" />
                </div>
              </div>
            </div>
          )}

          {/* Eyedropper Magnified Color Loupe */}
          {store.activeTool === 'eyedropper' && pointerPos && (
            <div
              className="pointer-events-none absolute flex items-center gap-2 px-2.5 py-1 rounded-full bg-[#11141A]/95 border border-white/20 shadow-xl text-[11px] font-mono text-white"
              style={{
                left: Math.min(displayW - 110, pointerPos.x * scale + 18),
                top: Math.max(8, pointerPos.y * scale - 38),
              }}
            >
              <span
                className="w-4 h-4 rounded-full border border-white/40"
                style={{ backgroundColor: loupeColor }}
              />
              {loupeColor}
            </div>
          )}

          {/* Contextual Hint Pill */}
          {store.activeTool !== 'select' && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-[#11141A]/90 border border-white/[0.12] text-[11px] text-[#E2E8F0] shadow-lg backdrop-blur">
              {store.activeTool === 'smart-patch-rect' &&
                'Arrastra un rectángulo sobre el texto viejo para limpiarlo localmente'}
              {store.activeTool === 'smart-patch-brush' &&
                'Pinta sobre los textos o marcas que quieras borrar del fondo'}
              {store.activeTool === 'camera-waypoint' &&
                'Arrastra un marco 16:9 sobre un detalle para crear una parada de Cámara 2.5D'}
              {store.activeTool === 'clone-stamp' &&
                (store.cloneSource
                  ? 'Pinta sobre la zona a cubrir · Alt+Clic para mover el origen'
                  : 'Alt+Clic sobre textura limpia para fijar el punto de origen')}
              {store.activeTool === 'eyedropper' &&
                'Haz clic en el lienzo para capturar el color exacto'}
            </div>
          )}
        </div>
      )}

      {/* Inline Double-Click Textarea Editor */}
      {inlineEdit && (
        <textarea
          autoFocus
          value={inlineEdit.layer.text}
          onChange={(e) => {
            const val = e.target.value;
            store.updateLayer(inlineEdit.layer.id, { text: val }, 'inline');
            setInlineEdit((prev) =>
              prev ? { ...prev, layer: { ...prev.layer, text: val } } : null
            );
          }}
          onBlur={() => setInlineEdit(null)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setInlineEdit(null);
          }}
          style={{
            position: 'fixed',
            left: inlineEdit.rect.left,
            top: inlineEdit.rect.top,
            width: Math.max(160, inlineEdit.rect.width + 16),
            minHeight: Math.max(48, inlineEdit.rect.height + 16),
            fontFamily: inlineEdit.layer.fontFamily,
            fontSize: Math.max(14, inlineEdit.layer.fontSize * scale),
            fontWeight: inlineEdit.layer.fontWeight,
            fontStyle: inlineEdit.layer.fontStyle,
            lineHeight: inlineEdit.layer.lineHeight,
            textAlign: inlineEdit.layer.align,
            color: inlineEdit.layer.color,
            background: 'rgba(11, 14, 20, 0.86)',
            border: '2px solid #D4A853',
            borderRadius: 6,
            padding: 6,
            outline: 'none',
            zIndex: 60,
            resize: 'both',
          }}
          className="select-text"
        />
      )}
    </main>
  );
};
