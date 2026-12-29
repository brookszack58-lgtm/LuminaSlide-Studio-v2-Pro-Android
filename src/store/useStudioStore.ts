import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_SCRIM,
  createId,
  type ActiveTool,
  type AISettings,
  type BrushSettings,
  type DetectedOcrBlock,
  type ImageAdjustments,
  type ProjectData,
  type RetouchOperation,
  type ScrimConfig,
  type ShapeKind,
  type Slide,
  type SlideLayer,
  type TextLayer,
  type TransitionType,
  type SlideVoiceoverMeta,
} from '../types/studio';
import { createDefaultTextLayer, createDemoProject } from '../data/demoProject';
import {
  buildStylePatchForLayer,
  computeMultiAlignPatches,
  computeMultiNudgePatches,
  extractLayerStyle,
  type CopiedLayerStyle,
} from '../utils/editorProUtils';
import {
  loadAISettings,
  loadProjectFromIDB,
  saveAISettings,
  saveProjectToIDB,
} from '../services/storage';

const MAX_HISTORY = 50;

export type SaveStatus = 'guardando' | 'guardado' | 'error';

export type LayerAlignment =
  | 'left'
  | 'center-h'
  | 'right'
  | 'top'
  | 'center-v'
  | 'bottom';

export function useStudioStore() {
  const [project, setProject] = useState<ProjectData>(() => createDemoProject());
  const [hydrated, setHydrated] = useState(false);
  const [activeSlideId, setActiveSlideId] = useState<string>('');
  const [selectedLayerId, setSelectedLayerIdRaw] = useState<string | null>(null);
  const [selectedLayerIds, setSelectedLayerIdsRaw] = useState<string[]>([]);
  const [copiedLayerStyle, setCopiedLayerStyle] = useState<CopiedLayerStyle | null>(null);
  const [editorViewMode, setEditorViewMode] = useState<'canvas' | 'storyboard'>('canvas');

  const setSelectedLayerId = useCallback((id: string | null) => {
    setSelectedLayerIdRaw(id);
    setSelectedLayerIdsRaw(id ? [id] : []);
  }, []);

  const setSelectedLayerIds = useCallback((ids: string[]) => {
    const uniq = Array.from(new Set(ids.filter(Boolean)));
    setSelectedLayerIdsRaw(uniq);
    setSelectedLayerIdRaw(uniq.length > 0 ? uniq[uniq.length - 1] : null);
  }, []);

  const selectLayer = useCallback((id: string | null, additive = false) => {
    if (!id) {
      setSelectedLayerIdsRaw([]);
      setSelectedLayerIdRaw(null);
      return;
    }
    if (!additive) {
      setSelectedLayerIdsRaw([id]);
      setSelectedLayerIdRaw(id);
      return;
    }
    setSelectedLayerIdsRaw((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      setSelectedLayerIdRaw(next.length > 0 ? next[next.length - 1] : null);
      return next;
    });
  }, []);

  const [activeTool, setActiveTool] = useState<ActiveTool>('select');
  const [zoomMode, setZoomMode] = useState<'fit' | number>('fit');
  const [cloneSource, setCloneSource] = useState<{ x: number; y: number } | null>(null);
  const [brushSettings, setBrushSettings] = useState<BrushSettings>({
    radius: 36,
    hardness: 35,
    opacity: 92,
    feather: 6,
  });
  const [aiSettings, setAISettingsState] = useState<AISettings>(() => loadAISettings());
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('guardado');
  const [eyedropperCallback, setEyedropperCallback] = useState<((hex: string) => void) | null>(
    null
  );

  // v2 Pro UI state
  const [compareSplitMode, setCompareSplitMode] = useState(false);
  const [compareSplitPct, setCompareSplitPct] = useState(50);
  const [scenePalette, setScenePalette] = useState<string[]>([
    '#D4A853',
    '#38BDF8',
    '#10B981',
    '#E2E8F0',
    '#334155',
    '#0B0D12',
  ]);

  const pastRef = useRef<ProjectData[]>([]);
  const futureRef = useRef<ProjectData[]>([]);
  const [, forceHistoryTick] = useState(0);
  const lastCoalesceKeyRef = useRef<{ key: string; ts: number } | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let mounted = true;
    const forceFresh = new URLSearchParams(window.location.search).get('fresh') === '1';
    if (forceFresh) {
      const demo = createDemoProject();
      setProject(demo);
      setActiveSlideId(demo.slides[0].id);
      setHydrated(true);
      return () => {
        mounted = false;
      };
    }

    loadProjectFromIDB()
      .then((saved) => {
        if (!mounted) return;
        if (saved && saved.slides.length > 0) {
          setProject(saved);
          setActiveSlideId(saved.slides[0].id);
        } else {
          const demo = createDemoProject();
          setProject(demo);
          setActiveSlideId(demo.slides[0].id);
        }
        setHydrated(true);
      })
      .catch(() => {
        if (!mounted) return;
        const demo = createDemoProject();
        setProject(demo);
        setActiveSlideId(demo.slides[0].id);
        setHydrated(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (project.slides.length === 0) return;
    if (!project.slides.some((s) => s.id === activeSlideId)) {
      setActiveSlideId(project.slides[0].id);
      setSelectedLayerId(null);
    }
  }, [project.slides, activeSlideId]);

  useEffect(() => {
    if (!hydrated) return;
    setSaveStatus('guardando');
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveProjectToIDB(project)
        .then(() => setSaveStatus('guardado'))
        .catch(() => setSaveStatus('error'));
    }, 600);
    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [project, hydrated]);

  const activeSlideIndex = Math.max(
    0,
    project.slides.findIndex((s) => s.id === activeSlideId)
  );
  const activeSlide: Slide | null = project.slides[activeSlideIndex] || project.slides[0] || null;
  const selectedLayer: SlideLayer | null =
    activeSlide?.layers.find((l) => l.id === selectedLayerId) || null;

  const commitProject = useCallback(
    (updater: (prev: ProjectData) => ProjectData, coalesceKey?: string) => {
      setProject((prev) => {
        const now = Date.now();
        const shouldCoalesce =
          coalesceKey &&
          lastCoalesceKeyRef.current &&
          lastCoalesceKeyRef.current.key === coalesceKey &&
          now - lastCoalesceKeyRef.current.ts < 800;

        if (!shouldCoalesce) {
          pastRef.current.push(prev);
          if (pastRef.current.length > MAX_HISTORY) {
            pastRef.current.shift();
          }
          futureRef.current = [];
        }
        lastCoalesceKeyRef.current = coalesceKey ? { key: coalesceKey, ts: now } : null;

        const next = updater(prev);
        return { ...next, updatedAt: now };
      });
      forceHistoryTick((n) => n + 1);
    },
    []
  );

  const undo = useCallback(() => {
    if (pastRef.current.length === 0) return;
    lastCoalesceKeyRef.current = null;
    setProject((curr) => {
      const previous = pastRef.current.pop()!;
      futureRef.current.push(curr);
      return previous;
    });
    forceHistoryTick((n) => n + 1);
  }, []);

  const redo = useCallback(() => {
    if (futureRef.current.length === 0) return;
    lastCoalesceKeyRef.current = null;
    setProject((curr) => {
      const next = futureRef.current.pop()!;
      pastRef.current.push(curr);
      return next;
    });
    forceHistoryTick((n) => n + 1);
  }, []);

  const updateProjectMeta = useCallback(
    (patch: Partial<ProjectData>, coalesceKey?: string) => {
      commitProject((prev) => ({ ...prev, ...patch }), coalesceKey);
    },
    [commitProject]
  );

  const loadNewProject = useCallback((nextProject: ProjectData) => {
    pastRef.current = [];
    futureRef.current = [];
    lastCoalesceKeyRef.current = null;
    setProject(nextProject);
    setActiveSlideId(nextProject.slides[0]?.id || '');
    setSelectedLayerId(null);
    setActiveTool('select');
    forceHistoryTick((n) => n + 1);
  }, []);

  const updateSlide = useCallback(
    (slideId: string, updater: (slide: Slide) => Slide, coalesceKey?: string) => {
      commitProject(
        (prev) => ({
          ...prev,
          slides: prev.slides.map((s) => (s.id === slideId ? updater(s) : s)),
        }),
        coalesceKey
      );
    },
    [commitProject]
  );

  const updateActiveSlide = useCallback(
    (updater: (slide: Slide) => Slide, coalesceKey?: string) => {
      if (!activeSlide) return;
      updateSlide(activeSlide.id, updater, coalesceKey);
    },
    [activeSlide, updateSlide]
  );

  const updateActiveAdjustments = useCallback(
    (patch: Partial<ImageAdjustments>, coalesceKey?: string) => {
      updateActiveSlide(
        (s) => ({
          ...s,
          adjustments: { ...s.adjustments, ...patch },
        }),
        coalesceKey ? `adj-${activeSlide?.id}-${coalesceKey}` : undefined
      );
    },
    [updateActiveSlide, activeSlide?.id]
  );

  const updateActiveScrim = useCallback(
    (patch: Partial<ScrimConfig>, coalesceKey?: string) => {
      updateActiveSlide(
        (s) => ({
          ...s,
          scrim: { ...s.scrim, ...patch },
        }),
        coalesceKey ? `scrim-${activeSlide?.id}-${coalesceKey}` : undefined
      );
    },
    [updateActiveSlide, activeSlide?.id]
  );

  const applyStyleToAllSlides = useCallback(() => {
    if (!activeSlide) return;
    const {
      brightness,
      contrast,
      saturation,
      temperature,
      sharpness,
      vignette,
      grain,
      presetId,
    } = activeSlide.adjustments;
    const scrimCopy = { ...activeSlide.scrim };

    commitProject((prev) => ({
      ...prev,
      slides: prev.slides.map((s) => ({
        ...s,
        adjustments: {
          ...s.adjustments,
          brightness,
          contrast,
          saturation,
          temperature,
          sharpness,
          vignette,
          grain,
          presetId,
        },
        scrim: { ...scrimCopy },
      })),
    }));
  }, [activeSlide, commitProject]);

  const addRetouchOp = useCallback(
    (op: RetouchOperation) => {
      updateActiveSlide((s) => ({
        ...s,
        retouchOps: [...s.retouchOps, op],
      }));
    },
    [updateActiveSlide]
  );

  const undoLastRetouchOp = useCallback(() => {
    updateActiveSlide((s) => ({
      ...s,
      retouchOps: s.retouchOps.slice(0, -1),
    }));
  }, [updateActiveSlide]);

  const clearRetouchOps = useCallback(() => {
    updateActiveSlide((s) => ({
      ...s,
      retouchOps: [],
    }));
  }, [updateActiveSlide]);

  const addCameraWaypoint = useCallback(
    (rect: { x: number; y: number; width: number; height: number }) => {
      updateActiveSlide((s) => {
        const list = s.cameraWaypoints || [];
        const num = list.length + 1;
        return {
          ...s,
          cameraWaypoints: [
            ...list,
            {
              id: createId('cam'),
              label: `Cam ${num}`,
              x: Math.round(rect.x),
              y: Math.round(rect.y),
              width: Math.max(160, Math.round(rect.width)),
              height: Math.max(90, Math.round(rect.height)),
            },
          ],
        };
      });
    },
    [updateActiveSlide]
  );

  const removeCameraWaypoint = useCallback(
    (id: string) => {
      updateActiveSlide((s) => ({
        ...s,
        cameraWaypoints: (s.cameraWaypoints || [])
          .filter((w) => w.id !== id)
          .map((w, i) => ({
            ...w,
            label: w.label.replace(/^Cam \d+/, `Cam ${i + 1}`),
          })),
      }));
    },
    [updateActiveSlide]
  );

  const clearCameraWaypoints = useCallback(() => {
    updateActiveSlide((s) => ({ ...s, cameraWaypoints: [] }));
  }, [updateActiveSlide]);

  const autoAssignBuildSteps = useCallback(() => {
    updateActiveSlide((s) => {
      const hasAny = s.layers.some((l) => (l.buildStep || 0) > 0);
      if (hasAny) {
        return {
          ...s,
          layers: s.layers.map((l) => ({ ...l, buildStep: 0 })),
        };
      }
      const sortedIds = [...s.layers]
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .map((l) => l.id);
      return {
        ...s,
        layers: s.layers.map((l) => ({
          ...l,
          buildStep: sortedIds.indexOf(l.id) + 1,
        })),
      };
    });
  }, [updateActiveSlide]);

  const applyCornerWatermarkPatch = useCallback(
    (corner: 'bottom-right' | 'bottom-left', allSlides = false) => {
      const rectOp: RetouchOperation = {
        id: createId('patch'),
        kind: 'smart-patch-rect',
        x: corner === 'bottom-right' ? 1585 : 15,
        y: 982,
        width: 320,
        height: 86,
        feather: 6,
      };
      if (allSlides) {
        commitProject((prev) => ({
          ...prev,
          slides: prev.slides.map((s) =>
            s.baseImageSrc
              ? {
                  ...s,
                  retouchOps: [
                    ...s.retouchOps,
                    { ...rectOp, id: createId('patch') },
                  ],
                }
              : s
          ),
        }));
      } else {
        updateActiveSlide((s) =>
          s.baseImageSrc ? { ...s, retouchOps: [...s.retouchOps, rectOp] } : s
        );
      }
    },
    [commitProject, updateActiveSlide]
  );

  const optimizeImageReadability = useCallback(() => {
    updateActiveSlide((s) => ({
      ...s,
      adjustments: {
        ...s.adjustments,
        contrast: 18,
        sharpness: 34,
        brightness: 4,
        grain: 0,
      },
    }));
  }, [updateActiveSlide]);

  const applyOcrSurgery = useCallback(
    (blocks: DetectedOcrBlock[], paddingPx = 0) => {
      const pad = Math.max(0, Math.min(20, Math.round(paddingPx)));
      const padRect = (r: { x: number; y: number; width: number; height: number }) => {
        const x = Math.max(0, r.x - pad);
        const y = Math.max(0, r.y - pad);
        const maxW = CANVAS_WIDTH - x;
        const maxH = CANVAS_HEIGHT - y;
        return {
          x,
          y,
          width: Math.min(maxW, Math.max(4, r.width + pad * 2)),
          height: Math.min(maxH, Math.max(4, r.height + pad * 2)),
        };
      };
      let createdLayers: SlideLayer[] = [];
      updateActiveSlide((s) => {
        const newPatches: RetouchOperation[] = [];
        const newLayers: SlideLayer[] = [];
        const newParas: { id: string; text: string }[] = [];

        for (const b of blocks) {
          if (b.action === 'ignore') continue;
          // Emit ONE shared batch multi-rect patch per block so lines never sample each other's ink
          if (b.lineBoxes && b.lineBoxes.length > 0) {
            newPatches.push({
              id: createId('mpatch'),
              kind: 'smart-patch-multi-rect',
              rects: b.lineBoxes.map(padRect),
            });
          } else {
            newPatches.push({
              id: createId('mpatch'),
              kind: 'smart-patch-multi-rect',
              rects: [padRect({ x: b.x, y: b.y, width: b.width, height: b.height })],
            });
          }

          if (b.action === 'to-layer') {
            const isHeadline = b.estimatedFontSize >= 48;
            const isQuote = /^[«"“]/.test(b.text.trim());
            const role = isHeadline ? 'title' : isQuote ? 'quote' : 'body';
            const fontFamily = isHeadline
              ? 'Playfair Display'
              : isQuote
                ? 'Cormorant Garamond'
                : 'Inter';

            newLayers.push(
              createDefaultTextLayer(role, {
                name: b.text.slice(0, 26).replace(/\n/g, ' '),
                text: b.text,
                x: b.x,
                y: b.y,
                width: Math.min(CANVAS_WIDTH - b.x - 16, Math.max(200, b.width + 28)),
                fontFamily,
                fontSize: b.estimatedFontSize,
                fontWeight: isHeadline ? 700 : isQuote ? 600 : 400,
                fontStyle: isQuote ? 'italic' : 'normal',
                color: b.sampledColor,
                shadowEnabled: false,
                bgEnabled: false,
                lineHeight: isHeadline ? 1.12 : isQuote ? 1.3 : 1.28,
                letterSpacing: isHeadline ? -0.5 : 0,
              })
            );
          } else if (b.action === 'to-script') {
            newParas.push({
              id: createId('p'),
              text: b.text.replace(/\n+/g, ' ').trim(),
            });
          }
        }

        createdLayers = newLayers;

        const existingScript = s.script.filter(
          (p) =>
            p.text.trim().length > 0 &&
            !p.text.includes('Esta lámina tiene todo el texto incrustado')
        );

        return {
          ...s,
          retouchOps: [...s.retouchOps, ...newPatches],
          layers: [...s.layers, ...newLayers],
          script: newParas.length > 0 ? [...existingScript, ...newParas] : s.script,
        };
      });

      setActiveTool('select');
      setSelectedLayerId(createdLayers.length === 1 ? createdLayers[0].id : null);
    },
    [updateActiveSlide]
  );

  const harmonizeLayersWithPalette = useCallback(
    (palette: string[]) => {
      if (palette.length === 0) return;
      const accent = palette[0];
      updateActiveSlide((s) => ({
        ...s,
        layers: s.layers.map((l) => {
          if (
            l.type === 'shape' &&
            (l.shapeKind === 'divider' ||
              l.shapeKind === 'accent-bar' ||
              l.shapeKind === 'arrow-right' ||
              l.shapeKind === 'arrow-up' ||
              l.shapeKind === 'star' ||
              l.shapeKind === 'frame')
          ) {
            return l.shapeKind === 'frame'
              ? { ...l, stroke: accent }
              : { ...l, fill: accent, stroke: accent };
          }
          if (l.type === 'text' && (l.role === 'paragraph-num' || l.role === 'impact-banner')) {
            return { ...l, bgColor: accent };
          }
          if (l.type === 'text' && l.role === 'lower-third') {
            return { ...l, bgBorderColor: accent };
          }
          if (
            l.type === 'text' &&
            (l.role === 'giant-anchor' ||
              l.role === 'kpi-stat' ||
              l.role === 'kicker' ||
              l.role === 'signature')
          ) {
            return { ...l, color: accent };
          }
          return l;
        }),
      }));
    },
    [updateActiveSlide]
  );

  const addSlides = useCallback(
    (newSlides: Slide[], replaceAll = false) => {
      if (newSlides.length === 0) return;
      commitProject((prev) => ({
        ...prev,
        slides: replaceAll ? newSlides : [...prev.slides, ...newSlides],
      }));
      setActiveSlideId(newSlides[0].id);
      setSelectedLayerId(null);
      if (replaceAll) {
        setActiveTool('select');
        setCompareSplitMode(false);
      }
    },
    [commitProject]
  );

  const insertSlidesAfterActive = useCallback(
    (newSlides: Slide[]) => {
      if (newSlides.length === 0) return;
      commitProject((prev) => {
        if (prev.slides.length === 0) {
          return { ...prev, slides: newSlides };
        }
        const idx = prev.slides.findIndex((s) => s.id === activeSlideId);
        const insertAt = idx >= 0 ? idx + 1 : prev.slides.length;
        const slides = [...prev.slides];
        slides.splice(insertAt, 0, ...newSlides);
        return { ...prev, slides };
      });
      setActiveSlideId(newSlides[0].id);
      setSelectedLayerId(null);
      setActiveTool('select');
    },
    [activeSlideId, commitProject]
  );

  const clearWorkspace = useCallback(() => {
    commitProject((prev) => ({
      ...prev,
      slides: [],
    }));
    setActiveSlideId('');
    setSelectedLayerId(null);
    setActiveTool('select');
    setCompareSplitMode(false);
  }, [commitProject]);

  const loadDemoProject = useCallback(() => {
    const demo = createDemoProject();
    commitProject(() => demo);
    setActiveSlideId(demo.slides[0]?.id || '');
    setSelectedLayerId(null);
    setActiveTool('select');
    setCompareSplitMode(false);
  }, [commitProject]);

  const appendScriptParagraphs = useCallback(
    (paragraphs: string[]) => {
      const clean = paragraphs.map((p) => p.trim()).filter(Boolean);
      if (clean.length === 0) return;
      updateActiveSlide((s) => ({
        ...s,
        script: [
          ...s.script.filter((p) => p.text.trim().length > 0),
          ...clean.map((text) => ({ id: createId('p'), text })),
        ],
      }));
    },
    [updateActiveSlide]
  );

  const addBlankSlide = useCallback(() => {
    const newSlide: Slide = {
      id: createId('slide'),
      title: `Lámina ${project.slides.length + 1}`,
      backgroundColor: '#0E1219',
      baseImageSrc: null,
      naturalWidth: CANVAS_WIDTH,
      naturalHeight: CANVAS_HEIGHT,
      adjustments: { ...DEFAULT_ADJUSTMENTS },
      scrim: { ...DEFAULT_SCRIM },
      retouchOps: [],
      layers: [
        createDefaultTextLayer('title', {
          x: 180,
          y: 360,
          text: 'Nuevo título editorial',
        }),
        createDefaultTextLayer('subtitle', {
          x: 180,
          y: 490,
          text: 'Añade una imagen de fondo o edita este mensaje directamente en el lienzo.',
        }),
      ],
      script: [{ id: createId('p'), text: 'Introduce esta idea con calma. [Pausa 2s]' }],
    };
    commitProject((prev) => ({
      ...prev,
      slides: [...prev.slides, newSlide],
    }));
    setActiveSlideId(newSlide.id);
    setSelectedLayerId(null);
  }, [project.slides.length, commitProject]);

  const duplicateSlide = useCallback(
    (slideId: string) => {
      commitProject((prev) => {
        const idx = prev.slides.findIndex((s) => s.id === slideId);
        if (idx === -1) return prev;
        const orig = prev.slides[idx];
        const copy: Slide = {
          ...JSON.parse(JSON.stringify(orig)),
          id: createId('slide'),
          title: `${orig.title} (Copia)`,
        };
        copy.layers = copy.layers.map((l) => ({ ...l, id: createId(l.type) }));
        copy.script = copy.script.map((p) => ({ ...p, id: createId('p') }));
        const slides = [...prev.slides];
        slides.splice(idx + 1, 0, copy);
        setActiveSlideId(copy.id);
        return { ...prev, slides };
      });
    },
    [commitProject]
  );

  const deleteSlide = useCallback(
    (slideId: string) => {
      commitProject((prev) => {
        const idx = prev.slides.findIndex((s) => s.id === slideId);
        const slides = prev.slides.filter((s) => s.id !== slideId);
        if (slides.length === 0) {
          setActiveSlideId('');
          setSelectedLayerId(null);
        } else if (activeSlideId === slideId) {
          setActiveSlideId(slides[Math.min(idx, slides.length - 1)].id);
          setSelectedLayerId(null);
        }
        return { ...prev, slides };
      });
    },
    [activeSlideId, commitProject]
  );

  const reorderSlides = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (fromIndex === toIndex) return;
      commitProject((prev) => {
        const slides = [...prev.slides];
        const [moved] = slides.splice(fromIndex, 1);
        slides.splice(toIndex, 0, moved);
        return { ...prev, slides };
      });
    },
    [commitProject]
  );

  const addTextLayer = useCallback(
    (role: TextLayer['role'], overrides?: Partial<TextLayer>) => {
      if (!activeSlide) return;
      let nextBadgeNum = overrides?.badgeNumber;
      if (role === 'paragraph-num' && nextBadgeNum === undefined) {
        const existingNums = activeSlide.layers
          .filter((l): l is TextLayer => l.type === 'text' && l.role === 'paragraph-num')
          .map((l) => l.badgeNumber || parseInt(l.text, 10) || 0);
        nextBadgeNum = existingNums.length > 0 ? Math.max(...existingNums) + 1 : 1;
      }
      const layer = createDefaultTextLayer(role, {
        ...overrides,
        ...(role === 'paragraph-num' ? { badgeNumber: nextBadgeNum } : {}),
      });
      if (!overrides?.x && !overrides?.y) {
        const count = activeSlide.layers.length;
        layer.x = Math.min(1400, layer.x + (count % 5) * 28);
        layer.y = Math.min(820, layer.y + (count % 5) * 28);
      }
      updateActiveSlide((s) => ({ ...s, layers: [...s.layers, layer] }));
      setSelectedLayerId(layer.id);
      setActiveTool('select');
    },
    [activeSlide, updateActiveSlide]
  );

  const addShapeLayer = useCallback(
    (shapeKind: ShapeKind) => {
      const base = {
        id: createId('shp'),
        type: 'shape' as const,
        shapeKind,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        blendMode: 'source-over' as const,
        buildStep: 0,
      };
      let layer: SlideLayer;
      switch (shapeKind) {
        case 'divider':
          layer = {
            ...base,
            name: 'Línea divisoria',
            x: 160,
            y: 540,
            width: 360,
            height: 4,
            fill: '#D4A853',
            fillOpacity: 1,
            stroke: '#D4A853',
            strokeWidth: 0,
            cornerRadius: 2,
          };
          break;
        case 'highlighter':
          layer = {
            ...base,
            name: 'Resaltador',
            x: 200,
            y: 420,
            width: 480,
            height: 68,
            fill: '#D4A853',
            fillOpacity: 0.36,
            stroke: '#D4A853',
            strokeWidth: 0,
            cornerRadius: 10,
          };
          break;
        case 'circle':
          layer = {
            ...base,
            name: 'Círculo suave',
            x: 820,
            y: 400,
            width: 260,
            height: 260,
            fill: '#11141A',
            fillOpacity: 0.48,
            stroke: '#D4A853',
            strokeWidth: 2,
            cornerRadius: 999,
          };
          break;
        case 'pill':
          layer = {
            ...base,
            name: 'Cápsula / Badge',
            x: 180,
            y: 200,
            width: 320,
            height: 76,
            fill: '#D4A853',
            fillOpacity: 0.92,
            stroke: '#F6E0A8',
            strokeWidth: 1.5,
            cornerRadius: 999,
          };
          break;
        case 'glass-card':
          layer = {
            ...base,
            name: 'Panel Glass Editorial',
            x: 180,
            y: 220,
            width: 680,
            height: 360,
            fill: '#0F172A',
            fillOpacity: 0.72,
            stroke: '#38BDF8',
            strokeWidth: 2,
            cornerRadius: 28,
          };
          break;
        case 'accent-bar':
          layer = {
            ...base,
            name: 'Barra lateral acento',
            x: 140,
            y: 260,
            width: 14,
            height: 360,
            fill: '#D4A853',
            fillOpacity: 1,
            stroke: '#D4A853',
            strokeWidth: 0,
            cornerRadius: 7,
          };
          break;
        case 'frame':
          layer = {
            ...base,
            name: 'Marco editorial',
            x: 84,
            y: 64,
            width: 1752,
            height: 952,
            fill: '#000000',
            fillOpacity: 0,
            stroke: '#D4A853',
            strokeWidth: 3,
            cornerRadius: 16,
          };
          break;
        case 'arrow-right':
          layer = {
            ...base,
            name: 'Flecha derecha',
            x: 780,
            y: 480,
            width: 240,
            height: 110,
            fill: '#D4A853',
            fillOpacity: 0.94,
            stroke: '#FDE68A',
            strokeWidth: 2,
            cornerRadius: 0,
          };
          break;
        case 'arrow-up':
          layer = {
            ...base,
            name: 'Flecha arriba',
            x: 900,
            y: 360,
            width: 120,
            height: 240,
            fill: '#10B981',
            fillOpacity: 0.92,
            stroke: '#A7F3D0',
            strokeWidth: 2,
            cornerRadius: 0,
          };
          break;
        case 'triangle':
          layer = {
            ...base,
            name: 'Triángulo acento',
            x: 840,
            y: 390,
            width: 220,
            height: 200,
            fill: '#38BDF8',
            fillOpacity: 0.35,
            stroke: '#38BDF8',
            strokeWidth: 3,
            cornerRadius: 0,
          };
          break;
        case 'diamond':
          layer = {
            ...base,
            name: 'Rombo geométrico',
            x: 850,
            y: 400,
            width: 210,
            height: 210,
            fill: '#D4A853',
            fillOpacity: 0.28,
            stroke: '#D4A853',
            strokeWidth: 3,
            cornerRadius: 0,
          };
          break;
        case 'hexagon':
          layer = {
            ...base,
            name: 'Hexágono pro',
            x: 830,
            y: 390,
            width: 240,
            height: 210,
            fill: '#111827',
            fillOpacity: 0.72,
            stroke: '#38BDF8',
            strokeWidth: 3,
            cornerRadius: 0,
          };
          break;
        case 'star':
          layer = {
            ...base,
            name: 'Estrella destacada',
            x: 870,
            y: 380,
            width: 180,
            height: 180,
            fill: '#D4A853',
            fillOpacity: 0.95,
            stroke: '#FEF08A',
            strokeWidth: 2,
            cornerRadius: 0,
          };
          break;
        case 'callout-bubble':
          layer = {
            ...base,
            name: 'Globo / Diálogo',
            x: 680,
            y: 260,
            width: 440,
            height: 210,
            fill: '#0F172A',
            fillOpacity: 0.86,
            stroke: '#D4A853',
            strokeWidth: 3,
            cornerRadius: 0,
          };
          break;
        default:
          layer = {
            ...base,
            name: 'Tarjeta translúcida',
            x: 220,
            y: 280,
            width: 560,
            height: 300,
            fill: '#11141A',
            fillOpacity: 0.62,
            stroke: 'rgba(255,255,255,0.2)',
            strokeWidth: 1.5,
            cornerRadius: 20,
          };
          break;
      }

      updateActiveSlide((s) => ({ ...s, layers: [...s.layers, layer] }));
      setSelectedLayerId(layer.id);
      setActiveTool('select');
    },
    [updateActiveSlide]
  );

  const addImageOverlayLayer = useCallback(
    (src: string, name: string, natW: number, natH: number) => {
      const maxDim = 420;
      const scale = Math.min(1, maxDim / Math.max(natW || 400, natH || 400));
      const width = Math.max(60, Math.round((natW || 320) * scale));
      const height = Math.max(60, Math.round((natH || 320) * scale));
      const layer: SlideLayer = {
        id: createId('img'),
        type: 'image',
        name,
        src,
        x: Math.round((CANVAS_WIDTH - width) / 2),
        y: Math.round((CANVAS_HEIGHT - height) / 2),
        width,
        height,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        blendMode: 'source-over',
        buildStep: 0,
        shadowEnabled: false,
      };
      updateActiveSlide((s) => ({ ...s, layers: [...s.layers, layer] }));
      setSelectedLayerId(layer.id);
      setActiveTool('select');
    },
    [updateActiveSlide]
  );

  const addVideoOverlayLayer = useCallback(
    (asset: {
      assetKey: string;
      name: string;
      posterSrc: string;
      durationSec: number;
      width: number;
      height: number;
    }) => {
      const maxW = 760;
      const maxH = 440;
      const scale = Math.min(
        1,
        maxW / Math.max(160, asset.width || 1280),
        maxH / Math.max(90, asset.height || 720)
      );
      const width = Math.max(200, Math.round((asset.width || 1280) * scale));
      const height = Math.max(120, Math.round((asset.height || 720) * scale));
      const layer: SlideLayer = {
        id: createId('vid'),
        type: 'video',
        name: asset.name || 'Clip B-roll',
        assetKey: asset.assetKey,
        posterSrc: asset.posterSrc,
        durationSec: asset.durationSec,
        x: Math.round((CANVAS_WIDTH - width) / 2),
        y: Math.round((CANVAS_HEIGHT - height) / 2),
        width,
        height,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        blendMode: 'source-over',
        buildStep: 0,
        shadowEnabled: true,
        cornerRadius: 20,
        loop: true,
        muted: true,
        volume: 0.7,
        playbackRate: 1,
        fitMode: 'cover',
      };
      updateActiveSlide((s) => ({ ...s, layers: [...s.layers, layer] }));
      setSelectedLayerId(layer.id);
      setActiveTool('select');
    },
    [updateActiveSlide]
  );

  const updateActiveAnimatedBackdrop = useCallback(
    (patch: Partial<{ id: Slide['animatedBackdrop'] extends infer T ? T extends { id: infer I } ? I : string : string; speed: number; intensity: number }>) => {
      updateActiveSlide((s) => {
        const current = s.animatedBackdrop || { id: 'none' as const, speed: 1, intensity: 75 };
        return {
          ...s,
          animatedBackdrop: {
            ...current,
            ...patch,
          } as NonNullable<Slide['animatedBackdrop']>,
        };
      }, 'animated-backdrop');
    },
    [updateActiveSlide]
  );

  const applyAnimatedBackdropToAllSlides = useCallback(
    (backdrop: Slide['animatedBackdrop']) => {
      commitProject((prev) => ({
        ...prev,
        slides: prev.slides.map((s) => ({
          ...s,
          animatedBackdrop: backdrop ? { ...backdrop } : undefined,
        })),
      }));
    },
    [commitProject]
  );

  const updateLayer = useCallback(
    (layerId: string, patch: Partial<SlideLayer>, coalesceKey?: string) => {
      updateActiveSlide(
        (s) => ({
          ...s,
          layers: s.layers.map((l) =>
            l.id === layerId ? ({ ...l, ...patch } as SlideLayer) : l
          ),
        }),
        coalesceKey ? `lyr-${layerId}-${coalesceKey}` : undefined
      );
    },
    [updateActiveSlide]
  );

  const alignLayer = useCallback(
    (layerId: string, alignment: LayerAlignment) => {
      if (!activeSlide) return;
      const target = activeSlide.layers.find((l) => l.id === layerId);
      if (!target) return;
      const estH =
        target.type === 'text'
          ? Math.max(target.fontSize * 1.3, target.text.split('\n').length * target.fontSize * target.lineHeight + (target.bgEnabled ? target.bgPadding * 2 : 0))
          : target.height;

      const patch: Partial<SlideLayer> = {};
      if (alignment === 'left') patch.x = 96;
      else if (alignment === 'center-h') patch.x = Math.round((CANVAS_WIDTH - target.width) / 2);
      else if (alignment === 'right') patch.x = Math.round(CANVAS_WIDTH - target.width - 96);
      else if (alignment === 'top') patch.y = 64;
      else if (alignment === 'center-v') patch.y = Math.round((CANVAS_HEIGHT - estH) / 2);
      else if (alignment === 'bottom') patch.y = Math.round(CANVAS_HEIGHT - estH - 64);

      updateLayer(layerId, patch);
    },
    [activeSlide, updateLayer]
  );

  const deleteLayer = useCallback(
    (layerId: string) => {
      updateActiveSlide((s) => ({
        ...s,
        layers: s.layers.filter((l) => l.id !== layerId),
      }));
      if (selectedLayerId === layerId) setSelectedLayerId(null);
    },
    [updateActiveSlide, selectedLayerId]
  );

  const duplicateLayer = useCallback(
    (layerId: string) => {
      if (!activeSlide) return;
      const orig = activeSlide.layers.find((l) => l.id === layerId);
      if (!orig) return;
      const copy: SlideLayer = {
        ...JSON.parse(JSON.stringify(orig)),
        id: createId(orig.type),
        name: `${orig.name} (Copia)`,
        x: orig.x + 28,
        y: orig.y + 28,
      };
      updateActiveSlide((s) => ({ ...s, layers: [...s.layers, copy] }));
      setSelectedLayerId(copy.id);
    },
    [activeSlide, updateActiveSlide]
  );

  const moveLayerOrder = useCallback(
    (layerId: string, dir: 'front' | 'back' | 'up' | 'down') => {
      updateActiveSlide((s) => {
        const layers = [...s.layers];
        const idx = layers.findIndex((l) => l.id === layerId);
        if (idx === -1) return s;
        const [item] = layers.splice(idx, 1);
        if (dir === 'front') layers.push(item);
        else if (dir === 'back') layers.unshift(item);
        else if (dir === 'up') layers.splice(Math.min(layers.length, idx + 1), 0, item);
        else layers.splice(Math.max(0, idx - 1), 0, item);
        return { ...s, layers };
      });
    },
    [updateActiveSlide]
  );

  const setAISettings = useCallback((next: AISettings) => {
    setAISettingsState(next);
    saveAISettings(next);
  }, []);

  const updateSlideTransition = useCallback(
    (transition: TransitionType | undefined) => {
      updateActiveSlide((s) => ({ ...s, transitionOverride: transition }));
    },
    [updateActiveSlide]
  );

  const startEyedropper = useCallback((onPick: (hex: string) => void) => {
    setEyedropperCallback(() => onPick);
    setActiveTool('eyedropper');
  }, []);

  const handleEyedropperPick = useCallback(
    (hex: string) => {
      if (eyedropperCallback) {
        eyedropperCallback(hex);
      } else if (selectedLayer && selectedLayer.type === 'text') {
        updateLayer(selectedLayer.id, { color: hex });
      }
      setEyedropperCallback(null);
      setActiveTool('select');
    },
    [eyedropperCallback, selectedLayer, updateLayer]
  );

  const setSlideVoiceover = useCallback(
    (slideId: string, voiceover: SlideVoiceoverMeta | undefined) => {
      updateSlide(slideId, (s) => ({ ...s, voiceover }));
    },
    [updateSlide]
  );

  const moveSelectedLayersBy = useCallback(
    (dx: number, dy: number) => {
      if (selectedLayerIds.length === 0) return;
      updateActiveSlide((s) => {
        const patches = computeMultiNudgePatches(s.layers, selectedLayerIds, dx, dy);
        return {
          ...s,
          layers: s.layers.map((l) =>
            patches[l.id] ? ({ ...l, ...patches[l.id] } as SlideLayer) : l
          ),
        };
      }, 'multi-nudge');
    },
    [selectedLayerIds, updateActiveSlide]
  );

  const alignSelectedLayers = useCallback(
    (alignment: LayerAlignment) => {
      if (selectedLayerIds.length === 0) return;
      updateActiveSlide((s) => {
        const patches = computeMultiAlignPatches(s.layers, selectedLayerIds, alignment);
        return {
          ...s,
          layers: s.layers.map((l) =>
            patches[l.id] ? ({ ...l, ...patches[l.id] } as SlideLayer) : l
          ),
        };
      });
    },
    [selectedLayerIds, updateActiveSlide]
  );

  const deleteSelectedLayers = useCallback(() => {
    if (selectedLayerIds.length === 0) return;
    const idSet = new Set(selectedLayerIds);
    updateActiveSlide((s) => ({
      ...s,
      layers: s.layers.filter((l) => !idSet.has(l.id)),
    }));
    setSelectedLayerId(null);
  }, [selectedLayerIds, updateActiveSlide, setSelectedLayerId]);

  const duplicateSelectedLayers = useCallback(() => {
    if (!activeSlide || selectedLayerIds.length === 0) return;
    const idSet = new Set(selectedLayerIds);
    const copies = activeSlide.layers
      .filter((l) => idSet.has(l.id))
      .map(
        (orig): SlideLayer => ({
          ...JSON.parse(JSON.stringify(orig)),
          id: createId(orig.type),
          name: `${orig.name} (Copia)`,
          x: orig.x + 28,
          y: orig.y + 28,
        })
      );
    if (copies.length === 0) return;
    updateActiveSlide((s) => ({ ...s, layers: [...s.layers, ...copies] }));
    setSelectedLayerIds(copies.map((c) => c.id));
  }, [activeSlide, selectedLayerIds, updateActiveSlide, setSelectedLayerIds]);

  const copySelectedLayerStyle = useCallback((): boolean => {
    if (!selectedLayer) return false;
    const st = extractLayerStyle(selectedLayer);
    if (!st) return false;
    setCopiedLayerStyle(st);
    return true;
  }, [selectedLayer]);

  const pasteStyleToSelectedLayers = useCallback((): number => {
    if (!copiedLayerStyle || !activeSlide || selectedLayerIds.length === 0) return 0;
    const idSet = new Set(selectedLayerIds);
    const eligibleCount = activeSlide.layers.filter(
      (l) => idSet.has(l.id) && !l.locked && buildStylePatchForLayer(l, copiedLayerStyle) !== null
    ).length;
    if (eligibleCount === 0) return 0;
    updateActiveSlide((s) => ({
      ...s,
      layers: s.layers.map((l) => {
        if (!idSet.has(l.id) || l.locked) return l;
        const patch = buildStylePatchForLayer(l, copiedLayerStyle);
        return patch ? ({ ...l, ...patch } as SlideLayer) : l;
      }),
    }));
    return eligibleCount;
  }, [copiedLayerStyle, activeSlide, selectedLayerIds, updateActiveSlide]);

  return {
    project,
    hydrated,
    activeSlide,
    activeSlideId,
    activeSlideIndex,
    setActiveSlideId: (id: string) => {
      setActiveSlideId(id);
      setSelectedLayerId(null);
      setCloneSource(null);
    },
    selectedLayerId,
    setSelectedLayerId,
    selectedLayerIds,
    setSelectedLayerIds,
    selectLayer,
    selectedLayer,
    copiedLayerStyle,
    copySelectedLayerStyle,
    pasteStyleToSelectedLayers,
    editorViewMode,
    setEditorViewMode,
    activeTool,
    setActiveTool,
    zoomMode,
    setZoomMode,
    cloneSource,
    setCloneSource,
    brushSettings,
    setBrushSettings,
    aiSettings,
    setAISettings,
    saveStatus,
    compareSplitMode,
    setCompareSplitMode,
    compareSplitPct,
    setCompareSplitPct,
    scenePalette,
    setScenePalette,
    canUndo: pastRef.current.length > 0,
    canRedo: futureRef.current.length > 0,
    undo,
    redo,
    updateProjectMeta,
    loadNewProject,
    updateSlide,
    updateActiveSlide,
    updateActiveAdjustments,
    updateActiveScrim,
    applyStyleToAllSlides,
    addRetouchOp,
    undoLastRetouchOp,
    clearRetouchOps,
    addCameraWaypoint,
    removeCameraWaypoint,
    clearCameraWaypoints,
    autoAssignBuildSteps,
    applyCornerWatermarkPatch,
    optimizeImageReadability,
    applyOcrSurgery,
    harmonizeLayersWithPalette,
    addSlides,
    insertSlidesAfterActive,
    clearWorkspace,
    loadDemoProject,
    appendScriptParagraphs,
    addBlankSlide,
    duplicateSlide,
    deleteSlide,
    reorderSlides,
    setSlideVoiceover,
    addTextLayer,
    addShapeLayer,
    addImageOverlayLayer,
    addVideoOverlayLayer,
    updateActiveAnimatedBackdrop,
    applyAnimatedBackdropToAllSlides,
    updateLayer,
    alignLayer,
    alignSelectedLayers,
    moveSelectedLayersBy,
    deleteSelectedLayers,
    duplicateSelectedLayers,
    deleteLayer,
    duplicateLayer,
    moveLayerOrder,
    updateSlideTransition,
    startEyedropper,
    handleEyedropperPick,
  };
}

export type StudioStore = ReturnType<typeof useStudioStore>;
