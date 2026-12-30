import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Download,
  Eraser,
  ExternalLink,
  EyeOff,
  Flashlight,
  Hand,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  MousePointer,
  Music2,
  Pause,
  Pencil,
  Play,
  Radio,
  RotateCcw,
  Scissors,
  Share2,
  SlidersHorizontal,
  Smartphone,
  SplitSquareHorizontal,
  Square,
  Tv2,
  Video,
  X,
} from 'lucide-react';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  SCRIPT_CUES,
  TRANSITION_OPTIONS,
  estimateSlideSeconds,
  formatDuration,
  type CameraWaypoint,
  type ProjectData,
  type Slide,
  type TransitionType,
  type VideoOverlayLayer,
} from '../types/studio';
import { getTransitionConfig } from '../utils/transitions';
import { renderFullSlideToCanvas } from '../services/exporters';
import {
  DEFAULT_RECORDING_RESOLUTION,
  RECORDING_RESOLUTION_OPTIONS,
  clampTrimRange,
  exportCompletedRecording,
  resolveRecordingResolutionSpec,
  startLiveStudioRecording,
  type CompletedRecording,
  type LiveStudioRecordingHandle,
  type RecordingAspect,
  type RecordingAudioSource,
  type RecordingResolution,
  type RecordingSourceMode,
  type VerticalLayoutMode,
} from '../services/videoRecorder';
import {
  DEFAULT_FACECAM_CONFIG,
  computeFacecamRect,
  createBeautyScratchBuffers,
  detectConstrainedDevice,
  drawBeautifiedCameraFrame,
  drawProcessedFacecamToContext,
  type FacecamConfig,
} from '../utils/cameraBeauty';
import { aiCameraEngine } from '../services/aiCameraEngine';
import { mapCanvasRectToFittedStage } from '../utils/performanceUtils';
import {
  getExternalDisplayStatus,
  getNativeAudienceHubSnapshot,
  getNativeCameraCapabilities,
  hideNativeCameraRect,
  isAndroidNativeApp,
  isNativeCameraAvailable,
  pushNativeRtmpAudioPcm,
  pushNativeRtmpVideoFrame,
  pushNativeStageFrame,
  saveBlobCrossPlatform,
  setNativeAudienceHandoutHtml,
  setNativeAudiencePoll,
  setNativeBatterySaverMode,
  setNativeCameraExposure,
  setNativeCameraFocus,
  setNativeCameraZoom,
  setNativeHandsFreeKeysEnabled,
  setNativeKeepScreenOn,
  startAudienceStageHub,
  startExternalDisplay,
  startNativeCamera,
  startNativeRtmpStream,
  stopAudienceStageHub,
  stopExternalDisplay,
  stopNativeCamera,
  stopNativeRtmpStream,
  subscribeNativeRemoteKey,
  subscribeNativeRtmpEvent,
  switchNativeCameraLens,
  syncNativeBeautyConfig,
  syncNativeCameraRect,
  updateNativeAudienceQuestion,
  type NativeCameraHardwareCapabilities,
} from '../utils/nativeBridge';
import {
  startRemoteCameraHost,
  type RemoteCameraCapabilities,
  type RemoteCameraControlCommand,
  type RemoteCameraHostHandle,
  type RemoteSlideNavAction,
  type RemoteStreamStats,
} from '../services/remoteCameraRtc';
import {
  CameraBeautyPopover,
  type RemoteCameraHostUiState,
} from './CameraBeautyPopover';
import {
  LiveAudioPopover,
  LiveAudiencePopover,
  LiveBroadcastPopover,
  LiveHandsFreePopover,
  LiveRtmpPopover,
} from './LiveStudioPopovers';
import {
  liveAudioStudio,
  type LiveAudioState,
  type MusicTrackId,
  type SoundEffectId,
} from '../services/liveAudioStudio';
import {
  buildPresentationHandoutHtml,
  computePollPercentages,
  createPollState,
  type AudienceHubSnapshot,
  type AudiencePollState,
  type ExternalDisplayStatus,
} from '../services/audienceHub';
import {
  CameraHandGestureDetector,
  computeSlidePaceStatus,
  type HandsFreeAction,
} from '../services/handsFreeControl';
import {
  JUMP_CUT_PRESETS,
  analyzeVideoBlobForJumpCut,
  createJumpCutConfig,
  findNextJumpCutSeekTime,
  recomputeJumpCutAfterToggles,
  type JumpCutAnalysis,
  type JumpCutConfig,
  type JumpCutPresetId,
} from '../services/jumpCutEngine';
import {
  voiceTeleprompter,
  type VoiceTeleprompterSnapshot,
} from '../services/voiceTeleprompter';
import { resolveVideoAssetUrl } from '../services/videoAssetStore';
import { renderBackgroundPlateCanvas } from '../services/imagePipeline';
import {
  IDLE_RTMP_STATUS,
  RTMP_PLATFORMS,
  RTMP_QUALITY_PRESETS,
  float32ToInt16PcmBase64,
  loadRtmpSettings,
  resolveRtmpDimensions,
  saveRtmpSettings,
  validateRtmpSettings,
  type RtmpLiveStatus,
  type RtmpStreamSettings,
} from '../services/rtmpLiveService';
import {
  createDefaultBroadcastState,
  drawBroadcastOverlaysToCanvas,
  type BroadcastOverlayState,
} from '../services/broadcastOverlay';

const CHANNEL_NAME = 'luminaslide-live-sync';

type StageTool = 'none' | 'laser' | 'spotlight' | 'draw';

interface LiveStroke {
  color: string;
  points: Array<{ x: number; y: number }>;
}

interface PinnedQuestionPayload {
  author: string;
  text: string;
}

interface LiveMessage {
  type: 'sync';
  index: number;
  blackout: boolean;
  transition: TransitionType;
  direction?: 'forward' | 'backward';
  slideDataUrl?: string;
  cameraTransform?: string;
  stageTool?: StageTool;
  pointer?: { nx: number; ny: number } | null;
  strokes?: LiveStroke[];
  poll?: AudiencePollState | null;
  pinnedQuestion?: PinnedQuestionPayload | null;
}

function computeCameraTransform(wp: CameraWaypoint | null): string {
  if (!wp) return 'scale(1) translate3d(0%, 0%, 0)';
  const scale = Math.max(1, Math.min(4.2, CANVAS_WIDTH / Math.max(160, wp.width)));
  const cx = wp.x + wp.width / 2;
  const cy = wp.y + wp.height / 2;
  const tx = ((CANVAS_WIDTH / 2 - cx) / CANVAS_WIDTH) * 100;
  const ty = ((CANVAS_HEIGHT / 2 - cy) / CANVAS_HEIGHT) * 100;
  return `scale(${scale.toFixed(3)}) translate3d(${tx.toFixed(2)}%, ${ty.toFixed(2)}%, 0)`;
}

const BroadcastCanvasOverlay: React.FC<{
  state: BroadcastOverlayState;
  logoImg?: HTMLImageElement | null;
}> = ({ state, logoImg }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const logoRef = useRef(logoImg);
  logoRef.current = logoImg;

  const needsAnimation =
    state.countdown.active ||
    state.ticker.enabled ||
    Boolean(state.activeLowerThirdId);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawBroadcastOverlaysToCanvas(
        ctx,
        canvas.width,
        canvas.height,
        stateRef.current,
        Date.now(),
        logoRef.current
      );
    };

    draw();
    if (!needsAnimation) return;

    const fpsMs = state.ticker.enabled ? 33 : 100;
    const id = window.setInterval(draw, fpsMs);
    return () => window.clearInterval(id);
  }, [state, logoImg, needsAnimation]);

  return (
    <canvas
      ref={canvasRef}
      width={CANVAS_WIDTH}
      height={CANVAS_HEIGHT}
      className={`absolute inset-0 w-full h-full object-contain pointer-events-none ${
        state.countdown.active ? 'z-[26]' : 'z-[24]'
      }`}
    />
  );
};

const StageOverlays: React.FC<{
  stageTool: StageTool;
  pointer: { nx: number; ny: number } | null;
  strokes: LiveStroke[];
  poll?: AudiencePollState | null;
  pinnedQuestion?: PinnedQuestionPayload | null;
  broadcastState?: BroadcastOverlayState | null;
  broadcastLogoImg?: HTMLImageElement | null;
}> = ({
  stageTool,
  pointer,
  strokes,
  poll,
  pinnedQuestion,
  broadcastState,
  broadcastLogoImg,
}) => {
  const pollStats = poll && poll.showOnStage ? computePollPercentages(poll.counts) : null;
  const hasBroadcastActive = Boolean(
    broadcastState &&
      (broadcastState.countdown.active ||
        broadcastState.activeLowerThirdId ||
        broadcastState.ticker.enabled ||
        broadcastState.cornerLogo.enabled)
  );
  return (
  <>
    {/* Live Broadcast Package Overlays (Countdown, Lower-Third, Ticker, Corner Logo) */}
    {hasBroadcastActive && broadcastState && (
      <BroadcastCanvasOverlay state={broadcastState} logoImg={broadcastLogoImg} />
    )}

    {/* Live Freehand Annotation Strokes */}
    {strokes.length > 0 && (
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full pointer-events-none z-20"
      >
        {strokes.map((st, idx) => (
          <polyline
            key={idx}
            fill="none"
            stroke={st.color}
            strokeWidth="0.65"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={st.points.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
          />
        ))}
      </svg>
    )}

    {/* Live Audience Poll Overlay */}
    {poll && poll.showOnStage && pollStats && (
      <div className="absolute right-3 bottom-3 w-[min(290px,46%)] rounded-xl bg-[#0B0D12]/92 border border-[#D4A853]/55 backdrop-blur-md p-3 shadow-2xl pointer-events-none z-[25] space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[9px] font-bold uppercase tracking-wider text-[#D4A853]">
          <span>Encuesta en vivo</span>
          <span className="font-mono text-[#34D399]">{pollStats.total} votos</span>
        </div>
        <div className="text-[11.5px] font-semibold text-white leading-snug">{poll.question}</div>
        <div className="space-y-1">
          {poll.options.map((opt, i) => (
            <div key={i} className="space-y-0.5">
              <div className="flex justify-between text-[9.5px] text-[#CBD5E1]">
                <span className="truncate">{opt}</span>
                <span className="font-mono text-[#F3CF86] ml-1 shrink-0">{pollStats.percentages[i]}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#D4A853] to-[#10B981]"
                  style={{ width: `${pollStats.percentages[i]}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    )}

    {/* Pinned Audience Q&A Card */}
    {pinnedQuestion && (
      <div className="absolute left-3 bottom-3 max-w-[min(360px,52%)] rounded-xl bg-[#0B0D12]/94 border-l-4 border-[#38BDF8] border border-white/10 backdrop-blur-md px-3 py-2.5 shadow-2xl pointer-events-none z-[25]">
        <div className="text-[9px] font-bold uppercase tracking-wider text-[#7DD3FC]">
          Pregunta de {pinnedQuestion.author}
        </div>
        <div className="text-[11.5px] text-white leading-snug mt-0.5">{pinnedQuestion.text}</div>
      </div>
    )}

    {/* Spotlight Halo (Foco Linterna) */}
    {stageTool === 'spotlight' && pointer && (
      <div
        className="absolute inset-0 pointer-events-none z-20 transition-none"
        style={{
          background: `radial-gradient(circle 125px at ${pointer.nx * 100}% ${
            pointer.ny * 100
          }%, rgba(0,0,0,0) 0%, rgba(0,0,0,0.22) 60%, rgba(0,0,0,0.84) 100%)`,
        }}
      />
    )}

    {/* Glowing Laser Pointer */}
    {stageTool === 'laser' && pointer && (
      <div
        className="absolute pointer-events-none z-30 -translate-x-1/2 -translate-y-1/2"
        style={{
          left: `${pointer.nx * 100}%`,
          top: `${pointer.ny * 100}%`,
        }}
      >
        <div className="w-4 h-4 rounded-full bg-red-500 shadow-[0_0_16px_6px_rgba(239,68,68,0.8)] border border-white/80" />
      </div>
    )}
  </>
  );
};

const FacecamStageOverlay: React.FC<{
  videoEl: HTMLVideoElement | null;
  config: FacecamConfig;
  nativeCameraActive: boolean;
  popoverOpen: boolean;
  isRemoteHd?: boolean;
}> = ({ videoEl, config, nativeCameraActive, popoverOpen, isRemoteHd = false }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const configRef = useRef(config);
  configRef.current = config;
  const isRemoteHdRef = useRef(isRemoteHd);
  isRemoteHdRef.current = isRemoteHd;

  const rect = useMemo(
    () => computeFacecamRect(CANVAS_WIDTH, CANVAS_HEIGHT, config),
    [config.shape, config.position, config.sizePct]
  );

  const [fittedBox, setFittedBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    const parent = el?.parentElement;
    if (!parent) return;

    const measure = () => {
      const pr = parent.getBoundingClientRect();
      if (pr.width > 4 && pr.height > 4) {
        const mapped = mapCanvasRectToFittedStage(pr.width, pr.height, rect, CANVAS_WIDTH, CANVAS_HEIGHT);
        setFittedBox((prev) =>
          prev &&
          Math.abs(prev.left - mapped.left) < 0.5 &&
          Math.abs(prev.top - mapped.top) < 0.5 &&
          Math.abs(prev.width - mapped.width) < 0.5 &&
          Math.abs(prev.height - mapped.height) < 0.5
            ? prev
            : mapped
        );
      }
    };

    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(parent);
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
    };
  }, [rect, config.enabled, nativeCameraActive, videoEl]);

  // Sync native Android CameraX GPU overlay rect when native camera is driving stage PiP
  useEffect(() => {
    if (!config.enabled || !nativeCameraActive) return;
    if (popoverOpen) {
      hideNativeCameraRect();
      return;
    }
    const el = containerRef.current;
    if (!el) return;

    const pushRect = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 4 && r.height > 4) {
        if (config.shape === 'circle') {
          const side = Math.min(r.width, r.height);
          const x = r.left + (r.width - side) / 2;
          const y = r.top + (r.height - side) / 2;
          syncNativeCameraRect({
            x,
            y,
            w: side,
            h: side,
            radius: side / 2,
            visible: true,
            drawBorder: true,
          });
        } else {
          const radius = Math.round(Math.min(r.width, r.height) * 0.12);
          syncNativeCameraRect({
            x: r.left,
            y: r.top,
            w: r.width,
            h: r.height,
            radius,
            visible: true,
            drawBorder: true,
          });
        }
      }
    };

    pushRect();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(pushRect) : null;
    ro?.observe(el);
    window.addEventListener('resize', pushRect);
    window.addEventListener('orientationchange', pushRect);

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', pushRect);
      window.removeEventListener('orientationchange', pushRect);
      hideNativeCameraRect();
    };
  }, [config.enabled, config.shape, config.position, config.sizePct, nativeCameraActive, popoverOpen, fittedBox]);

  useEffect(() => {
    const avatarOn = Boolean(config.photoAvatar?.enabled);
    if (!config.enabled || nativeCameraActive || popoverOpen || (!avatarOn && !videoEl)) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const buffers = createBeautyScratchBuffers();
    let rafId = 0;
    let lastDraw = 0;

    const render = (now: number) => {
      if (now - lastDraw < 30) {
        rafId = window.requestAnimationFrame(render);
        return;
      }
      lastDraw = now;

      const cfg = configRef.current;
      const w = canvas.width;
      const h = canvas.height;
      const isAvatar = Boolean(cfg.photoAvatar?.enabled);
      const isTransparent = isAvatar
        ? cfg.photoAvatar.bgMode === 'transparent' ||
          (cfg.photoAvatar.bgMode === 'virtual-bg' && cfg.virtualBg.mode === 'transparent')
        : cfg.virtualBg.mode === 'transparent';
      const rad = cfg.shape === 'circle' ? Math.min(w, h) / 2 : Math.round(Math.min(w, h) * 0.12);
      ctx.clearRect(0, 0, w, h);

      const processed = aiCameraEngine.processFrame(videoEl, cfg, isRemoteHdRef.current);
      if (processed) {
        drawProcessedFacecamToContext(
          ctx,
          processed,
          { x: 4, y: 4, w: w - 8, h: h - 8, radius: rad },
          {
            transparentCutout: isTransparent,
            drawFrameBorder: !isTransparent,
          }
        );
      } else if (!isAvatar && videoEl) {
        drawBeautifiedCameraFrame(
          ctx,
          videoEl,
          { x: 4, y: 4, w: w - 8, h: h - 8, radius: rad },
          cfg,
          buffers,
          { drawFrameBorder: true }
        );
      }
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [config.enabled, config.shape, config.photoAvatar?.enabled, nativeCameraActive, popoverOpen, videoEl]);

  if (!config.enabled || (!nativeCameraActive && !videoEl && !config.photoAvatar?.enabled)) return null;

  const canvasW = Math.max(180, Math.min(420, Math.round(rect.w * 1.15)));
  const canvasH = Math.max(180, Math.min(420, Math.round(rect.h * 1.15)));

  const stageBoxStyle = fittedBox
    ? {
        left: `${fittedBox.left}px`,
        top: `${fittedBox.top}px`,
        width: `${fittedBox.width}px`,
        height: `${fittedBox.height}px`,
      }
    : {
        left: `${(rect.x / CANVAS_WIDTH) * 100}%`,
        top: `${(rect.y / CANVAS_HEIGHT) * 100}%`,
        width: `${(rect.w / CANVAS_WIDTH) * 100}%`,
        height: `${(rect.h / CANVAS_HEIGHT) * 100}%`,
      };

  return (
    <div
      ref={containerRef}
      className="absolute pointer-events-none z-[25]"
      style={stageBoxStyle}
    >
      {!nativeCameraActive && (
        <canvas
          ref={canvasRef}
          width={canvasW}
          height={canvasH}
          className="w-full h-full drop-shadow-[0_10px_24px_rgba(0,0,0,0.6)]"
        />
      )}
    </div>
  );
};

const LiveSlideFrame: React.FC<{
  slide: Slide;
  transition: TransitionType;
  direction?: 'forward' | 'backward';
  maxBuildStep?: number;
  cameraTransform?: string;
  className?: string;
  batterySaverMode?: boolean;
  onRendered?: (dataUrl: string, canvas: HTMLCanvasElement) => void;
}> = ({
  slide,
  transition,
  direction = 'forward',
  maxBuildStep,
  cameraTransform = 'scale(1) translate3d(0%, 0%, 0)',
  className = '',
  batterySaverMode = false,
  onRendered,
}) => {
  const [imgSrc, setImgSrc] = useState<string>('');
  const [prevImgSrc, setPrevImgSrc] = useState<string>('');
  const [frameTick, setFrameTick] = useState(0);
  const [isSameSlideReveal, setIsSameSlideReveal] = useState(false);
  const currentImgRef = useRef<string>('');
  const lastSlideIdRef = useRef<string>('');
  const clearPrevTimerRef = useRef<number | null>(null);
  const dynamicCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const onRenderedRef = useRef(onRendered);
  onRenderedRef.current = onRendered;

  const isDynamic = useMemo(() => {
    const hasBackdrop = Boolean(
      slide.animatedBackdrop &&
        slide.animatedBackdrop.id !== 'none' &&
        slide.animatedBackdrop.intensity > 0
    );
    const hasVideo = slide.layers.some(
      (l) =>
        l.type === 'video' &&
        l.visible &&
        (maxBuildStep === undefined || (l.buildStep || 0) <= maxBuildStep)
    );
    return hasBackdrop || hasVideo;
  }, [slide.animatedBackdrop, slide.layers, maxBuildStep]);

  const isZoomed = !cameraTransform.startsWith('scale(1)');
  const effectiveTransition: TransitionType = isSameSlideReveal ? 'crossfade' : transition;
  const cfg = getTransitionConfig(effectiveTransition, {
    isCameraZoomed: isZoomed,
    direction,
  });

  // Static fast-path (unchanged crisp JPEG + CSS transitions)
  useEffect(() => {
    if (isDynamic) return;
    let alive = true;
    renderFullSlideToCanvas(slide, undefined, 1, maxBuildStep)
      .then((c) => {
        if (!alive) return;
        const url = c.toDataURL('image/jpeg', 0.92);
        const previous = currentImgRef.current;
        const sameSlide = Boolean(lastSlideIdRef.current && lastSlideIdRef.current === slide.id);
        const nextTransition: TransitionType = sameSlide ? 'crossfade' : transition;
        const nextCfg = getTransitionConfig(nextTransition, {
          isCameraZoomed: !cameraTransform.startsWith('scale(1)'),
          direction,
        });

        if (clearPrevTimerRef.current) {
          window.clearTimeout(clearPrevTimerRef.current);
          clearPrevTimerRef.current = null;
        }

        if (previous && previous !== url && nextCfg.keepPreviousUnderneath && nextCfg.durationMs > 0) {
          setPrevImgSrc(previous);
          clearPrevTimerRef.current = window.setTimeout(() => {
            setPrevImgSrc('');
            clearPrevTimerRef.current = null;
          }, nextCfg.durationMs + 40);
        } else {
          setPrevImgSrc('');
        }

        lastSlideIdRef.current = slide.id;
        currentImgRef.current = url;
        setIsSameSlideReveal(sameSlide);
        setImgSrc(url);
        setFrameTick((t) => t + 1);
        onRenderedRef.current?.(url, c);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [slide, maxBuildStep, isDynamic]);

  // Dynamic path: live B-roll <video> elements + procedural animated backdrop compositor
  useEffect(() => {
    if (!isDynamic) return;
    let alive = true;
    const videoEls = new Map<string, HTMLVideoElement>();
    let intervalId: number | null = null;
    let staticPlate: HTMLCanvasElement | null = null;
    const startMs = performance.now();

    const setup = async () => {
      staticPlate = await renderBackgroundPlateCanvas(slide);
      if (!alive) return;

      const visibleVideos = slide.layers.filter(
        (l): l is VideoOverlayLayer =>
          l.type === 'video' &&
          l.visible &&
          (maxBuildStep === undefined || (l.buildStep || 0) <= maxBuildStep)
      );

      for (const vl of visibleVideos) {
        const url = await resolveVideoAssetUrl(vl.assetKey);
        if (!alive || !url) continue;
        const v = document.createElement('video');
        v.src = url;
        v.loop = vl.loop !== false;
        v.muted = vl.muted !== false;
        v.volume = Math.max(0, Math.min(1, vl.volume ?? 0.7));
        v.playbackRate = Math.max(0.5, Math.min(2, vl.playbackRate ?? 1));
        v.playsInline = true;
        v.preload = 'auto';
        v.crossOrigin = 'anonymous';
        void v.play().catch(() => {
          // If autoplay with audio was blocked, retry muted
          v.muted = true;
          void v.play().catch(() => {});
        });
        videoEls.set(vl.id, v);
      }

      if (!alive) return;
      let busy = false;
      let firstPush = true;
      const stepMs = batterySaverMode ? 56 : 33;

      const tick = async () => {
        if (!alive || busy) return;
        busy = true;
        try {
          const tSec = (performance.now() - startMs) / 1000;
          const composed = await renderFullSlideToCanvas(
            slide,
            staticPlate || undefined,
            1,
            maxBuildStep,
            { liveVideoElements: videoEls, backdropTimeSec: tSec }
          );
          if (!alive) return;
          const target = dynamicCanvasRef.current;
          if (target) {
            if (target.width !== CANVAS_WIDTH || target.height !== CANVAS_HEIGHT) {
              target.width = CANVAS_WIDTH;
              target.height = CANVAS_HEIGHT;
            }
            const tctx = target.getContext('2d');
            tctx?.drawImage(composed, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
            onRenderedRef.current?.(firstPush ? target.toDataURL('image/jpeg', 0.85) : '', target);
            firstPush = false;
          }
        } catch {
          // ignore transient frame error
        } finally {
          busy = false;
        }
      };

      void tick();
      intervalId = window.setInterval(() => {
        void tick();
      }, stepMs);
    };

    void setup();

    return () => {
      alive = false;
      if (intervalId !== null) window.clearInterval(intervalId);
      videoEls.forEach((v) => {
        try {
          v.pause();
          v.src = '';
        } catch {
          // ignore
        }
      });
      videoEls.clear();
    };
  }, [slide, maxBuildStep, isDynamic, batterySaverMode]);

  useEffect(() => {
    return () => {
      if (clearPrevTimerRef.current) {
        window.clearTimeout(clearPrevTimerRef.current);
      }
    };
  }, []);

  return (
    <div
      className={`relative w-full h-full overflow-hidden bg-black flex items-center justify-center ${className}`}
      style={cfg.needsPerspective ? { perspective: '1400px' } : undefined}
    >
      {isDynamic ? (
        <div
          className="relative w-full h-full transition-transform duration-[850ms] ease-[cubic-bezier(0.22,1,0.36,1)] origin-center flex items-center justify-center"
          style={{
            transform: cameraTransform,
            transformStyle: cfg.needsPerspective ? 'preserve-3d' : undefined,
          }}
        >
          <canvas
            ref={dynamicCanvasRef}
            width={CANVAS_WIDTH}
            height={CANVAS_HEIGHT}
            className={`w-full h-full object-contain ${cfg.enterClass}`}
          />
        </div>
      ) : imgSrc ? (
        <div
          className="relative w-full h-full transition-transform duration-[850ms] ease-[cubic-bezier(0.22,1,0.36,1)] origin-center"
          style={{
            transform: cameraTransform,
            transformStyle: cfg.needsPerspective ? 'preserve-3d' : undefined,
          }}
        >
          {prevImgSrc && (
            <img
              key={`prev-${frameTick}`}
              src={prevImgSrc}
              alt=""
              aria-hidden="true"
              className={`absolute inset-0 w-full h-full object-contain pointer-events-none ${cfg.exitClass}`}
              draggable={false}
            />
          )}
          <img
            key={`curr-${slide.id}-${effectiveTransition}-${maxBuildStep ?? 'all'}-${frameTick}`}
            src={imgSrc}
            alt={slide.title}
            className={`relative w-full h-full object-contain ${cfg.enterClass}`}
            draggable={false}
          />
        </div>
      ) : (
        <div className="w-full h-full" style={{ backgroundColor: slide.backgroundColor }} />
      )}
    </div>
  );
};

const ScriptLineRenderer: React.FC<{ text: string; fontSize: number }> = ({
  text,
  fontSize,
}) => {
  const parts = useMemo(() => text.split(/(\[[^\]]+\])/g), [text]);
  return (
    <p className="leading-relaxed text-[#F1F5F9] select-text" style={{ fontSize: `${fontSize}px` }}>
      {parts.map((part, i) => {
        if (part.startsWith('[') && part.endsWith(']')) {
          const match = SCRIPT_CUES.find((c) => c.tag.toLowerCase() === part.toLowerCase());
          return (
            <span
              key={i}
              style={{
                color: match?.color || '#D4A853',
                backgroundColor: match?.bg || 'rgba(212, 168, 83, 0.16)',
                fontSize: `${Math.max(12, fontSize - 4)}px`,
              }}
              className="inline-block align-middle mx-1 px-2.5 py-0.5 rounded-full font-semibold border border-white/10"
            >
              {part}
            </span>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </p>
  );
};

/**
 * Standalone Audience Projector View opened at `?audience=1`
 */
export const AudienceProjectorView: React.FC = () => {
  const [frame, setFrame] = useState<{
    url: string;
    prevUrl: string;
    blackout: boolean;
    transition: TransitionType;
    direction: 'forward' | 'backward';
    cameraTransform: string;
    stageTool: StageTool;
    pointer: { nx: number; ny: number } | null;
    strokes: LiveStroke[];
    poll: AudiencePollState | null;
    pinnedQuestion: PinnedQuestionPayload | null;
    tick: number;
  }>({
    url: '',
    prevUrl: '',
    blackout: false,
    transition: 'crossfade',
    direction: 'forward',
    cameraTransform: 'scale(1) translate3d(0%, 0%, 0)',
    stageTool: 'none',
    pointer: null,
    strokes: [],
    poll: null,
    pinnedQuestion: null,
    tick: 0,
  });

  useEffect(() => {
    let clearTimer: number | null = null;
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.onmessage = (ev: MessageEvent<LiveMessage>) => {
      if (ev.data?.type === 'sync') {
        setFrame((prev) => {
          const nextUrl = ev.data.slideDataUrl || prev.url;
          const changed = Boolean(ev.data.slideDataUrl && ev.data.slideDataUrl !== prev.url);
          const nextTransition = ev.data.transition;
          const nextDirection = ev.data.direction || 'forward';
          const cfg = getTransitionConfig(nextTransition, {
            isCameraZoomed: !(ev.data.cameraTransform || prev.cameraTransform).startsWith('scale(1)'),
            direction: nextDirection,
          });
          if (changed && prev.url && cfg.keepPreviousUnderneath && cfg.durationMs > 0) {
            if (clearTimer) window.clearTimeout(clearTimer);
            clearTimer = window.setTimeout(() => {
              setFrame((curr) => ({ ...curr, prevUrl: '' }));
            }, cfg.durationMs + 40);
          }
          return {
            url: nextUrl,
            prevUrl: changed && cfg.keepPreviousUnderneath && cfg.durationMs > 0 ? prev.url : prev.prevUrl,
            blackout: ev.data.blackout,
            transition: nextTransition,
            direction: nextDirection,
            cameraTransform: ev.data.cameraTransform || prev.cameraTransform,
            stageTool: ev.data.stageTool ?? prev.stageTool,
            pointer: ev.data.pointer !== undefined ? ev.data.pointer : prev.pointer,
            strokes: ev.data.strokes ?? prev.strokes,
            poll: ev.data.poll !== undefined ? ev.data.poll : prev.poll,
            pinnedQuestion:
              ev.data.pinnedQuestion !== undefined ? ev.data.pinnedQuestion : prev.pinnedQuestion,
            tick: changed ? prev.tick + 1 : prev.tick,
          };
        });
      }
    };
    ch.postMessage({ type: 'audience-ready' });
    return () => {
      if (clearTimer) window.clearTimeout(clearTimer);
      ch.close();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'f') {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen?.().catch(() => {});
        } else {
          document.exitFullscreen?.().catch(() => {});
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const isZoomed = !frame.cameraTransform.startsWith('scale(1)');
  const cfg = getTransitionConfig(frame.transition, {
    isCameraZoomed: isZoomed,
    direction: frame.direction,
  });

  return (
    <div className="fixed inset-0 bg-black flex items-center justify-center overflow-hidden">
      {frame.blackout ? (
        <div className="w-full h-full bg-black" />
      ) : frame.url ? (
        <div
          className="relative w-full h-full overflow-hidden"
          style={cfg.needsPerspective ? { perspective: '1400px' } : undefined}
        >
          <div
            className="relative w-full h-full transition-transform duration-[850ms] ease-[cubic-bezier(0.22,1,0.36,1)] origin-center"
            style={{
              transform: frame.cameraTransform,
              transformStyle: cfg.needsPerspective ? 'preserve-3d' : undefined,
            }}
          >
            {frame.prevUrl && (
              <img
                key={`aud-prev-${frame.tick}`}
                src={frame.prevUrl}
                alt=""
                aria-hidden="true"
                className={`absolute inset-0 w-full h-full object-contain pointer-events-none ${cfg.exitClass}`}
              />
            )}
            <img
              key={`aud-curr-${frame.tick}-${frame.transition}`}
              src={frame.url}
              alt="Proyección en vivo"
              className={`relative w-full h-full object-contain ${cfg.enterClass}`}
            />
          </div>
          <StageOverlays
            stageTool={frame.stageTool}
            pointer={frame.pointer}
            strokes={frame.strokes}
            poll={frame.poll}
            pinnedQuestion={frame.pinnedQuestion}
          />
        </div>
      ) : (
        <div className="text-center text-[#94A3B8] space-y-2 p-6">
          <Monitor className="w-10 h-10 mx-auto text-[#D4A853]" />
          <p className="text-lg font-medium text-[#F1F5F9]">Pantalla del Público conectada</p>
          <p className="text-sm">
            Pulsa <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white">F</kbd> para pantalla completa.
          </p>
        </div>
      )}
    </div>
  );
};

interface LivePresentationModalProps {
  project: ProjectData;
  initialSlideIndex: number;
  onChangeDefaultTransition: (t: TransitionType) => void;
  onClose: () => void;
}

export const LivePresentationModal: React.FC<LivePresentationModalProps> = ({
  project,
  initialSlideIndex,
  onChangeDefaultTransition,
  onClose,
}) => {
  const [index, setIndex] = useState(initialSlideIndex);
  const [navDirection, setNavDirection] = useState<'forward' | 'backward'>('forward');
  const [buildStep, setBuildStep] = useState(0);
  const [activeCamIndex, setActiveCamIndex] = useState(-1); // -1 = full view
  const [presenterMode, setPresenterMode] = useState(true);
  const [blackout, setBlackout] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [transition, setTransition] = useState<TransitionType>(
    project.defaultTransition || 'ken-burns'
  );
  const [scriptFontSize, setScriptFontSize] = useState(21);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [timerRunning, setTimerRunning] = useState(true);
  const [currentDataUrl, setCurrentDataUrl] = useState<string>('');

  // Stage Pro tools
  const [stageTool, setStageTool] = useState<StageTool>('none');
  const [pointer, setPointer] = useState<{ nx: number; ny: number } | null>(null);
  const [strokes, setStrokes] = useState<LiveStroke[]>([]);
  const drawingRef = useRef(false);

  // Live video recording, screen capture, webcam & natural beauty filter
  const [recording, setRecording] = useState(false);
  const [recordingPaused, setRecordingPaused] = useState(false);
  const [recordingMode, setRecordingMode] = useState<RecordingSourceMode>('stage');
  const [recordingAspect, setRecordingAspect] = useState<RecordingAspect>('16:9');
  const [recordingResolution, setRecordingResolution] = useState<RecordingResolution>(() => {
    try {
      const saved = window.localStorage.getItem('luminaslide_recording_resolution_v1');
      if (RECORDING_RESOLUTION_OPTIONS.some((opt) => opt.id === saved)) {
        return saved as RecordingResolution;
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_RECORDING_RESOLUTION;
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('luminaslide_recording_resolution_v1', recordingResolution);
    } catch {
      // ignore storage errors
    }
  }, [recordingResolution]);
  const [verticalLayout, setVerticalLayout] = useState<VerticalLayoutMode>('split');
  const [includeMic, setIncludeMic] = useState(true);
  const [audioSource, setAudioSource] = useState<RecordingAudioSource>('local');
  const [recordingSec, setRecordingSec] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [micWarning, setMicWarning] = useState<string | null>(null);
  const [completedRecording, setCompletedRecording] = useState<CompletedRecording | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [trimEndSec, setTrimEndSec] = useState(0);
  const [previewDurationSec, setPreviewDurationSec] = useState(0);
  const [exportBusy, setExportBusy] = useState<'gallery' | 'share' | null>(null);
  const [studioPopoverOpen, setStudioPopoverOpen] = useState(false);
  const [audioPopoverOpen, setAudioPopoverOpen] = useState(false);
  const [audiencePopoverOpen, setAudiencePopoverOpen] = useState(false);
  const [handsFreePopoverOpen, setHandsFreePopoverOpen] = useState(false);
  const [rtmpPopoverOpen, setRtmpPopoverOpen] = useState(false);
  const [broadcastPopoverOpen, setBroadcastPopoverOpen] = useState(false);
  const [broadcastState, setBroadcastState] = useState<BroadcastOverlayState>(() =>
    createDefaultBroadcastState(project.name)
  );
  const [broadcastLogoImg, setBroadcastLogoImg] = useState<HTMLImageElement | null>(null);
  const broadcastStateRef = useRef<BroadcastOverlayState>(broadcastState);
  broadcastStateRef.current = broadcastState;
  const broadcastLogoImgRef = useRef<HTMLImageElement | null>(null);
  broadcastLogoImgRef.current = broadcastLogoImg;

  // Option 3 AVANZADO: Jump-Cut IA Silence Remover state
  const [jumpCutConfig, setJumpCutConfig] = useState<JumpCutConfig>(() =>
    createJumpCutConfig('natural')
  );
  const [jumpCutAnalysis, setJumpCutAnalysis] = useState<JumpCutAnalysis | null>(null);
  const [jumpCutAnalyzing, setJumpCutAnalyzing] = useState(false);
  const [jumpCutApplyOnExport, setJumpCutApplyOnExport] = useState(true);
  const [jumpCutPreviewSkip, setJumpCutPreviewSkip] = useState(false);

  // Option 4 AVANZADO: Voice-Follow Teleprompter Pro state
  const [teleprompterSnap, setTeleprompterSnap] = useState<VoiceTeleprompterSnapshot>(() =>
    voiceTeleprompter.getSnapshot()
  );
  const [teleprompterMirror, setTeleprompterMirror] = useState(false);
  const [teleprompterAutoAdvance, setTeleprompterAutoAdvance] = useState(false);
  const activeWordElRef = useRef<HTMLButtonElement | null>(null);
  const autoAdvancedSlideIdxRef = useRef<number>(-1);

  // Option 6: Direct RTMP / RTMPS Live Streaming state
  const [rtmpSettings, setRtmpSettings] = useState<RtmpStreamSettings>(() => loadRtmpSettings());
  const [rtmpStatus, setRtmpStatus] = useState<RtmpLiveStatus>(IDLE_RTMP_STATUS);
  const [rtmpValidationError, setRtmpValidationError] = useState<string | null>(null);
  const rtmpVideoIntervalRef = useRef<number | null>(null);
  const rtmpAudioCtxRef = useRef<AudioContext | null>(null);
  const rtmpMicStreamRef = useRef<MediaStream | null>(null);
  const rtmpCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rtmpBeautyBufsRef = useRef(createBeautyScratchBuffers());

  // Pillar 1: Live Audio Studio state
  const [audioState, setAudioState] = useState<LiveAudioState>(() => liveAudioStudio.getState());

  // Pillar 3: Clean External Stage & Audience QR Hub state
  const [externalDisplay, setExternalDisplay] = useState<ExternalDisplayStatus>(() =>
    getExternalDisplayStatus()
  );
  const [hubActive, setHubActive] = useState(false);
  const [hubSnapshot, setHubSnapshot] = useState<AudienceHubSnapshot | null>(null);
  const [localPoll, setLocalPoll] = useState<AudiencePollState | null>(null);

  // Pillar 5: Hands-Free Control, Pacing & Battery Saver state
  const [handGesturesEnabled, setHandGesturesEnabled] = useState(false);
  const [lastGestureLabel, setLastGestureLabel] = useState<string | null>(null);
  const [bluetoothKeysEnabled, setBluetoothKeysEnabled] = useState(false);
  const [batterySaverMode, setBatterySaverMode] = useState(false);
  const [showPaceBar, setShowPaceBar] = useState(true);
  const [defaultSlideTargetSec, setDefaultSlideTargetSec] = useState(45);
  const [slideElapsedSec, setSlideElapsedSec] = useState(0);
  const gestureDetectorRef = useRef<CameraHandGestureDetector | null>(null);
  const lastStagePushAtRef = useRef(0);
  const stageScratchCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [liveNotice, setLiveNotice] = useState<{
    msg: string;
    tone: 'info' | 'warn' | 'error';
  } | null>(null);

  // Facecam + Men's Natural Beauty + 2.5D Photo Avatar state
  const [facecamConfig, setFacecamConfig] = useState<FacecamConfig>(() => {
    try {
      const raw = window.localStorage.getItem('luminaslide_photo_avatar_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<FacecamConfig['photoAvatar']>;
        if (parsed && typeof parsed === 'object') {
          return {
            ...DEFAULT_FACECAM_CONFIG,
            enabled: Boolean(parsed.enabled && parsed.photoDataUrl),
            photoAvatar: {
              ...DEFAULT_FACECAM_CONFIG.photoAvatar,
              ...parsed,
            },
          };
        }
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_FACECAM_CONFIG;
  });

  useEffect(() => {
    try {
      const av = facecamConfig.photoAvatar;
      const toStore = {
        ...av,
        photoDataUrl:
          av.photoDataUrl && av.photoDataUrl.length < 700_000 ? av.photoDataUrl : null,
      };
      window.localStorage.setItem('luminaslide_photo_avatar_v1', JSON.stringify(toStore));
    } catch {
      // ignore quota/storage errors
    }
  }, [facecamConfig.photoAvatar]);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [nativeCameraActive, setNativeCameraActive] = useState(false);
  const [cameraSource, setCameraSource] = useState<'local' | 'remote'>('local');
  const [remoteCamState, setRemoteCamState] = useState<RemoteCameraHostUiState>({
    status: 'idle',
    qrPayload: '',
    qrSvg: '',
  });
  const [remoteCaps, setRemoteCaps] = useState<RemoteCameraCapabilities | null>(null);
  const [remoteStats, setRemoteStats] = useState<RemoteStreamStats | null>(null);
  const [hasRemoteAudioTrack, setHasRemoteAudioTrack] = useState(false);
  const [nativeHwCaps, setNativeHwCaps] = useState<NativeCameraHardwareCapabilities | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioStreamRef = useRef<MediaStream | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteHostRef = useRef<RemoteCameraHostHandle | null>(null);
  const slideActionsRef = useRef<{
    goNext: () => void;
    goPrev: () => void;
    toggleBlackout: () => void;
    toggleRecording: () => void;
    togglePauseRecording: () => void;
  }>({
    goNext: () => {},
    goPrev: () => {},
    toggleBlackout: () => {},
    toggleRecording: () => {},
    togglePauseRecording: () => {},
  });
  const shouldUseNativeCamera =
    isNativeCameraAvailable() &&
    cameraSource === 'local' &&
    facecamConfig.cameraEnginePreference === 'native' &&
    facecamConfig.virtualBg.mode === 'none' &&
    !facecamConfig.photoAvatar.enabled &&
    !facecamConfig.autoFrame &&
    !handGesturesEnabled &&
    !recording;

  // Live compositor frame refs (always up-to-date for 30fps recording)
  const renderedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevRenderedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastRenderedSlideIdRef = useRef<string>('');
  const transitionStartMsRef = useRef<number>(0);
  const transitionDurationMsRef = useRef<number>(600);
  const activeRecRef = useRef<LiveStudioRecordingHandle | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const liveFrameStateRef = useRef<{
    transition: TransitionType;
    direction: 'forward' | 'backward';
    blackout: boolean;
    cameraWaypoint: CameraWaypoint | null;
    stageTool: StageTool;
    pointer: { nx: number; ny: number } | null;
    strokes: LiveStroke[];
    facecamConfig: FacecamConfig;
  }>({
    transition: project.defaultTransition || 'ken-burns',
    direction: 'forward',
    blackout: false,
    cameraWaypoint: null,
    stageTool: 'none',
    pointer: null,
    strokes: [],
    facecamConfig: DEFAULT_FACECAM_CONFIG,
  });

  const rootRef = useRef<HTMLDivElement>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);

  const slide = project.slides[index];
  const nextSlide = project.slides[index + 1] || null;
  const activeTransition: TransitionType = slide?.transitionOverride || transition;
  const targetSlideSec = slide ? estimateSlideSeconds(slide.script) : 0;

  const maxBuildStep = useMemo(() => {
    if (!slide) return 0;
    return Math.max(0, ...slide.layers.map((l) => l.buildStep || 0));
  }, [slide]);

  const waypoints = slide?.cameraWaypoints || [];
  const activeWaypoint =
    activeCamIndex >= 0 && activeCamIndex < waypoints.length
      ? waypoints[activeCamIndex]
      : null;
  const cameraTransform = useMemo(
    () => computeCameraTransform(activeWaypoint),
    [activeWaypoint]
  );

  // Reset per-slide progressive builds, camera & annotations on slide change
  useEffect(() => {
    setBuildStep(0);
    setActiveCamIndex(-1);
    setStrokes([]);
    setSlideElapsedSec(0);
  }, [index]);

  const activePoll: AudiencePollState | null = hubSnapshot?.poll ?? localPoll;
  const activePinnedQuestion: PinnedQuestionPayload | null = useMemo(() => {
    const q = hubSnapshot?.questions?.find((item) => item.pinned && !item.answered);
    return q ? { author: q.author, text: q.text } : null;
  }, [hubSnapshot?.questions]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
      setSlideElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  // Broadcast live state to Audience window
  useEffect(() => {
    const ch = new BroadcastChannel(CHANNEL_NAME);
    channelRef.current = ch;
    ch.onmessage = (ev) => {
      if (ev.data?.type === 'audience-ready' && currentDataUrl) {
        ch.postMessage({
          type: 'sync',
          index,
          blackout,
          transition: activeTransition,
          direction: navDirection,
          slideDataUrl: currentDataUrl,
          cameraTransform,
          stageTool,
          pointer,
          strokes,
          poll: activePoll,
          pinnedQuestion: activePinnedQuestion,
        } satisfies LiveMessage);
      }
    };
    return () => {
      ch.close();
      channelRef.current = null;
    };
  }, [
    currentDataUrl,
    index,
    blackout,
    activeTransition,
    navDirection,
    cameraTransform,
    stageTool,
    pointer,
    strokes,
    activePoll,
    activePinnedQuestion,
  ]);

  useEffect(() => {
    channelRef.current?.postMessage({
      type: 'sync',
      index,
      blackout,
      transition: activeTransition,
      direction: navDirection,
      slideDataUrl: currentDataUrl || undefined,
      cameraTransform,
      stageTool,
      pointer,
      strokes,
      poll: activePoll,
      pinnedQuestion: activePinnedQuestion,
    } satisfies LiveMessage);
  }, [
    index,
    blackout,
    activeTransition,
    navDirection,
    currentDataUrl,
    cameraTransform,
    stageTool,
    pointer,
    strokes,
    activePoll,
    activePinnedQuestion,
  ]);

  useEffect(() => {
    const handler = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      rootRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  // Progressive build-aware navigation
  const goNext = () => {
    setNavDirection('forward');
    if (buildStep < maxBuildStep) {
      setBuildStep((b) => b + 1);
      return;
    }
    if (index < project.slides.length - 1) {
      setIndex((i) => i + 1);
    }
  };

  const goPrev = () => {
    setNavDirection('backward');
    if (buildStep > 0) {
      setBuildStep((b) => b - 1);
      return;
    }
    if (index > 0) {
      setIndex((i) => i - 1);
    }
  };

  const cycleCamera = () => {
    if (waypoints.length === 0) return;
    setActiveCamIndex((prev) => (prev + 1 >= waypoints.length ? -1 : prev + 1));
  };

  const showNotice = useCallback((msg: string, tone: 'info' | 'warn' | 'error' = 'info') => {
    setLiveNotice({ msg, tone });
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setLiveNotice(null);
      noticeTimerRef.current = null;
    }, 4800);
  }, []);

  // Preload Broadcast Corner Logo image when dataUrl changes
  useEffect(() => {
    const src = broadcastState.cornerLogo.dataUrl;
    if (!src) {
      setBroadcastLogoImg(null);
      return;
    }
    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (alive) setBroadcastLogoImg(img);
    };
    img.onerror = () => {
      if (alive) setBroadcastLogoImg(null);
    };
    img.src = src;
    return () => {
      alive = false;
    };
  }, [broadcastState.cornerLogo.dataUrl]);

  // 1-second Broadcast Pre-Show Countdown interval
  useEffect(() => {
    if (!broadcastState.countdown.active) return;
    const id = window.setInterval(() => {
      setBroadcastState((prev) => {
        if (!prev.countdown.active) return prev;
        const nextRem = prev.countdown.remainingSec - 1;
        if (nextRem <= 0) {
          showNotice('¡En vivo! Cuenta regresiva finalizada', 'info');
          return {
            ...prev,
            countdown: {
              ...prev.countdown,
              active: false,
              remainingSec: prev.countdown.totalSec,
            },
          };
        }
        return {
          ...prev,
          countdown: {
            ...prev.countdown,
            remainingSec: nextRem,
          },
        };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [broadcastState.countdown.active, showNotice]);

  // Keep mutable frame ref synced for the 30fps recording compositor
  useEffect(() => {
    liveFrameStateRef.current = {
      transition: activeTransition,
      direction: navDirection,
      blackout,
      cameraWaypoint: activeWaypoint,
      stageTool,
      pointer,
      strokes,
      facecamConfig,
    };
  }, [
    activeTransition,
    navDirection,
    blackout,
    activeWaypoint,
    stageTool,
    pointer,
    strokes,
    facecamConfig,
  ]);

  const handleSlideRendered = useCallback(
    (url: string, canvas: HTMLCanvasElement) => {
      if (url) setCurrentDataUrl(url);
      const prev = renderedCanvasRef.current;
      const sameSlide = Boolean(
        lastRenderedSlideIdRef.current && slide && lastRenderedSlideIdRef.current === slide.id
      );
      if (prev && prev !== canvas) {
        prevRenderedCanvasRef.current = prev;
        transitionStartMsRef.current = performance.now();
        const cfg = getTransitionConfig(sameSlide ? 'crossfade' : activeTransition, {
          isCameraZoomed: Boolean(activeWaypoint),
          direction: navDirection,
        });
        transitionDurationMsRef.current = cfg.durationMs || 0;
      }
      if (slide) lastRenderedSlideIdRef.current = slide.id;
      renderedCanvasRef.current = canvas;
    },
    [slide, activeTransition, activeWaypoint, navDirection]
  );

  const stopRemoteCameraSession = useCallback(() => {
    remoteHostRef.current?.stop();
    remoteHostRef.current = null;
    remoteAudioStreamRef.current = null;
    setHasRemoteAudioTrack(false);
    setRemoteCaps(null);
    setRemoteStats(null);
    setRemoteCamState({ status: 'idle', qrPayload: '', qrSvg: '' });
  }, []);

  // Stop webcam, native CameraX & remote WebRTC session helper
  const engineModeRef = useRef<'none' | 'native' | 'webrtc'>('none');
  const engineSwitchSeqRef = useRef(0);

  const stopCamera = useCallback(() => {
    engineSwitchSeqRef.current++;
    engineModeRef.current = 'none';
    setCameraLoading(false);
    stopRemoteCameraSession();
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    if (cameraVideoRef.current) {
      cameraVideoRef.current.srcObject = null;
    }
    hideNativeCameraRect();
    stopNativeCamera();
    setNativeCameraActive(false);
    setNativeHwCaps(null);
    setNativeKeepScreenOn(false);
    setCameraActive(false);
    setFacecamConfig((prev) => ({ ...prev, enabled: false }));
  }, [stopRemoteCameraSession]);

  const handleSendRemoteControl = useCallback(
    (cmd: RemoteCameraControlCommand) => {
      remoteHostRef.current?.sendControl(cmd);
    },
    []
  );

  const handleNativeExposure = useCallback((ev: number) => {
    if (setNativeCameraExposure(ev)) {
      setNativeHwCaps(getNativeCameraCapabilities());
    }
  }, []);

  const handleNativeFocus = useCallback((manual: boolean, distance01: number) => {
    if (setNativeCameraFocus(manual, distance01)) {
      setNativeHwCaps(getNativeCameraCapabilities());
    }
  }, []);

  const handleNativeZoom = useCallback((ratio: number) => {
    if (setNativeCameraZoom(ratio)) {
      setNativeHwCaps(getNativeCameraCapabilities());
    }
  }, []);

  const handleSwitchNativeLens = useCallback(
    async (front: boolean) => {
      const res = await switchNativeCameraLens(front);
      if (res.ok) {
        setNativeHwCaps(getNativeCameraCapabilities());
      } else if (res.error) {
        showNotice(res.error, 'warn');
      }
    },
    [showNotice]
  );

  const pushTeleprompterState = useCallback(() => {
    if (!remoteHostRef.current || !slide) return;
    remoteHostRef.current.syncTeleprompter({
      slideIndex: index,
      totalSlides: project.slides.length,
      slideTitle: slide.title || `Diapositiva ${index + 1}`,
      scriptParagraphs: slide.script.map((p) => p.text).filter((t) => t.trim().length > 0),
      nextSlideTitle: nextSlide?.title || null,
      blackout,
      recording,
      recordingPaused,
      recordingSec,
      elapsedSec,
    });
  }, [
    index,
    project.slides.length,
    slide,
    nextSlide?.title,
    blackout,
    recording,
    recordingPaused,
    recordingSec,
    elapsedSec,
  ]);

  const pushTeleprompterRef = useRef(pushTeleprompterState);
  pushTeleprompterRef.current = pushTeleprompterState;

  useEffect(() => {
    if (remoteCamState.status !== 'connected') return;
    pushTeleprompterState();
  }, [remoteCamState.status, pushTeleprompterState]);

  const startRemoteCameraSession = useCallback(async () => {
    stopCamera();
    setCameraError(null);
    setCameraLoading(true);
    try {
      const handle = await startRemoteCameraHost({
        onStream: (stream) => {
          cameraStreamRef.current = stream;
          const vid = cameraVideoRef.current;
          if (vid) {
            vid.srcObject = stream;
            void vid.play().catch(() => {});
          }
          setNativeCameraActive(false);
          setCameraActive(true);
          setFacecamConfig((prev) => ({ ...prev, enabled: true }));
          setNativeKeepScreenOn(true);
          setRemoteCamState((prev) => ({ ...prev, status: 'connected', error: undefined }));
          showNotice('Cámara remota Pro conectada (Wi-Fi 1080p)', 'info');
        },
        onRemoteAudioStream: (stream) => {
          remoteAudioStreamRef.current = stream;
          setHasRemoteAudioTrack(Boolean(stream && stream.getAudioTracks().length > 0));
        },
        onRemoteSlideAction: (action: RemoteSlideNavAction) => {
          const actions = slideActionsRef.current;
          if (action === 'next') actions.goNext();
          else if (action === 'prev') actions.goPrev();
          else if (action === 'blackout') actions.toggleBlackout();
          else if (action === 'toggleRecord') actions.toggleRecording();
          else if (action === 'togglePauseRecord') actions.togglePauseRecording();
        },
        onControlChannelOpen: () => {
          pushTeleprompterRef.current();
        },
        onStatusChange: (status, msg) => {
          if (status === 'disconnected' || status === 'error') {
            remoteAudioStreamRef.current = null;
            setHasRemoteAudioTrack(false);
            setRemoteCaps(null);
            setRemoteStats(null);
            setRemoteCamState((prev) => ({
              ...prev,
              status: status === 'error' ? 'error' : 'idle',
              error: msg,
            }));
            if (status === 'disconnected') {
              setCameraActive(false);
              setFacecamConfig((prev) => ({ ...prev, enabled: false }));
            }
          }
        },
        onRemoteCapabilities: setRemoteCaps,
        onStats: setRemoteStats,
      });
      remoteHostRef.current = handle;
      setRemoteCamState({
        status: 'waiting',
        qrPayload: handle.info.qrPayload,
        qrSvg: handle.info.qrSvg,
        ip: handle.info.ip,
        port: handle.info.port,
        pin: handle.info.pin,
        room: handle.info.room,
        mode: handle.info.mode,
        manualOffer: handle.info.manualOffer,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo iniciar la señalización Wi-Fi.';
      setRemoteCamState({ status: 'error', qrPayload: '', qrSvg: '', error: msg });
      setCameraError(msg);
      showNotice(msg, 'error');
    } finally {
      setCameraLoading(false);
    }
  }, [showNotice, stopCamera]);

  const handleChangeCameraSource = useCallback(
    (src: 'local' | 'remote') => {
      if (src === cameraSource) return;
      stopCamera();
      setCameraError(null);
      setCameraSource(src);
      if (src === 'remote') {
        void startRemoteCameraSession();
      }
    },
    [cameraSource, startRemoteCameraSession, stopCamera]
  );

  const handleApplyManualRemoteAnswer = useCallback(
    async (code: string) => {
      try {
        await remoteHostRef.current?.applyManualAnswerCode(code);
      } catch {
        setRemoteCamState((prev) => ({
          ...prev,
          error: 'Código Answer inválido. Verifica que esté copiado completo.',
        }));
      }
    },
    []
  );

  const openWebRtcCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      const msg = 'Tu navegador no permite acceso a la cámara web.';
      setCameraError(msg);
      showNotice(msg, 'error');
      return false;
    }
    const constrained =
      facecamConfig.performanceMode === 'fluid' ||
      (facecamConfig.performanceMode === 'auto' && detectConstrainedDevice());

    const wantsHighResCam =
      !constrained &&
      (recordingResolution === '1080p' ||
        recordingResolution === '1440p' ||
        recordingResolution === '2160p');

    let timedOut = false;
    let timeoutId = 0;
    const streamPromise = navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: constrained ? 960 : wantsHighResCam ? 1920 : 1280 },
        height: { ideal: constrained ? 540 : wantsHighResCam ? 1080 : 720 },
        frameRate: { ideal: 30, max: 30 },
        facingMode: 'user',
      },
      audio: false,
    });
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = window.setTimeout(() => {
        timedOut = true;
        reject(new Error('CAMERA_TIMEOUT'));
      }, 7000);
    });

    let stream: MediaStream;
    try {
      stream = await Promise.race([streamPromise, timeoutPromise]);
    } finally {
      window.clearTimeout(timeoutId);
    }
    if (timedOut) {
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }

    cameraStreamRef.current = stream;
    const vid = cameraVideoRef.current;
    if (vid) {
      vid.srcObject = stream;
      await Promise.race([
        vid.play().catch(() => {}),
        new Promise<void>((r) => window.setTimeout(r, 2500)),
      ]);
    }
    return true;
  }, [facecamConfig.performanceMode, recordingResolution, showNotice]);

  const facecamConfigRef = useRef(facecamConfig);
  facecamConfigRef.current = facecamConfig;
  const openWebRtcCameraRef = useRef(openWebRtcCamera);
  openWebRtcCameraRef.current = openWebRtcCamera;

  const toggleCamera = useCallback(async () => {
    if (cameraActive) {
      stopCamera();
      return;
    }
    setCameraLoading(true);
    setCameraError(null);
    const seq = ++engineSwitchSeqRef.current;
    try {
      const constrained =
        facecamConfig.performanceMode === 'fluid' ||
        (facecamConfig.performanceMode === 'auto' && detectConstrainedDevice());

      if (shouldUseNativeCamera) {
        const res = await startNativeCamera(constrained);
        if (seq !== engineSwitchSeqRef.current) return;
        if (!res.ok) {
          const msg = res.error || 'No se pudo iniciar CameraX GPU.';
          setCameraError(msg);
          showNotice(msg, 'error');
          return;
        }
        engineModeRef.current = 'native';
        setNativeCameraActive(true);
        setNativeHwCaps(getNativeCameraCapabilities());
        setCameraActive(true);
        setFacecamConfig((prev) => ({ ...prev, enabled: true }));
        syncNativeBeautyConfig(facecamConfig, false);
        setNativeKeepScreenOn(true);
        showNotice('Cámara nativa CameraX GPU activada', 'info');
        return;
      }

      const ok = await openWebRtcCamera();
      if (seq !== engineSwitchSeqRef.current || !ok) return;
      engineModeRef.current = 'webrtc';
      setNativeCameraActive(false);
      setCameraActive(true);
      setFacecamConfig((prev) => ({ ...prev, enabled: true }));
      setNativeKeepScreenOn(true);
      showNotice(
        facecamConfig.photoAvatar.enabled
          ? 'Cámara oculta activa para rastrear gestos del Avatar'
          : 'Cámara activada con Belleza IA Pro · GPU',
        'info'
      );
    } catch (err) {
      const isTimeout = err instanceof Error && err.message === 'CAMERA_TIMEOUT';
      const avatarOn = Boolean(facecamConfig.photoAvatar?.enabled);
      const msg = isTimeout
        ? avatarOn
          ? 'La cámara tardó demasiado en responder; tu Avatar sigue activo con micrófono y voz.'
          : 'La cámara tardó demasiado en responder. Intenta de nuevo.'
        : err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Permiso de cámara denegado. Habilítalo en el navegador para mostrar tu rostro.'
          : err instanceof DOMException && err.name === 'NotFoundError'
            ? 'No se detectó ninguna cámara conectada en este dispositivo.'
            : avatarOn
              ? 'Cámara no disponible ahora; tu Avatar sigue activo con micrófono y voz.'
              : 'No se pudo encender la cámara web.';
      setCameraError(msg);
      showNotice(msg, 'error');
    } finally {
      if (seq === engineSwitchSeqRef.current) {
        setCameraLoading(false);
      }
    }
  }, [
    cameraActive,
    facecamConfig,
    openWebRtcCamera,
    shouldUseNativeCamera,
    showNotice,
    stopCamera,
  ]);

  // Seamless handoff between native CameraX GPU and WebGL IA (for Avatar, Virtual BG, Auto-Frame, or Recording)
  useEffect(() => {
    if (!cameraActive) {
      engineModeRef.current = 'none';
      return;
    }
    const targetMode: 'native' | 'webrtc' = shouldUseNativeCamera ? 'native' : 'webrtc';
    if (engineModeRef.current === targetMode) return;

    const seq = ++engineSwitchSeqRef.current;

    const switchEngine = async () => {
      setCameraLoading(true);
      setCameraError(null);
      try {
        if (targetMode === 'webrtc') {
          hideNativeCameraRect();
          stopNativeCamera();
          setNativeCameraActive(false);
          setNativeHwCaps(null);
          engineModeRef.current = 'none';
          // Give Android CameraX enough time to fully release the sensor before WebRTC requests it
          await new Promise((r) => window.setTimeout(r, 350));
          if (seq !== engineSwitchSeqRef.current) return;
          const ok = await openWebRtcCameraRef.current();
          if (seq !== engineSwitchSeqRef.current) return;
          if (ok) {
            engineModeRef.current = 'webrtc';
          } else {
            setCameraActive(false);
          }
        } else {
          cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
          cameraStreamRef.current = null;
          if (cameraVideoRef.current) {
            cameraVideoRef.current.srcObject = null;
          }
          engineModeRef.current = 'none';
          await new Promise((r) => window.setTimeout(r, 250));
          if (seq !== engineSwitchSeqRef.current) return;
          const cfg = facecamConfigRef.current;
          const constrained =
            cfg.performanceMode === 'fluid' ||
            (cfg.performanceMode === 'auto' && detectConstrainedDevice());
          const res = await startNativeCamera(constrained);
          if (seq !== engineSwitchSeqRef.current) return;
          if (res.ok) {
            engineModeRef.current = 'native';
            setNativeCameraActive(true);
            setNativeHwCaps(getNativeCameraCapabilities());
            syncNativeBeautyConfig(cfg, false);
          } else {
            setCameraError(res.error || 'No se pudo reactivar CameraX GPU.');
          }
        }
      } catch (err) {
        if (seq === engineSwitchSeqRef.current) {
          const isTimeout = err instanceof Error && err.message === 'CAMERA_TIMEOUT';
          const avatarOn = Boolean(facecamConfigRef.current.photoAvatar?.enabled);
          setCameraActive(false);
          setCameraError(
            isTimeout && avatarOn
              ? 'La cámara tardó en iniciar; tu Avatar sigue activo moviendo la boca con tu voz.'
              : isTimeout
                ? 'La cámara tardó demasiado en iniciar. Toca "Activar cámara" para reintentar.'
                : err instanceof Error
                  ? err.message
                  : 'Error al alternar motor de cámara.'
          );
        }
      } finally {
        if (seq === engineSwitchSeqRef.current) {
          setCameraLoading(false);
        }
      }
    };

    void switchEngine();
  }, [cameraActive, shouldUseNativeCamera]);

  const anyOverlayBlockingStage =
    studioPopoverOpen ||
    audioPopoverOpen ||
    audiencePopoverOpen ||
    handsFreePopoverOpen ||
    rtmpPopoverOpen ||
    broadcastPopoverOpen ||
    Boolean(completedRecording);

  // Keep native beauty config synced when studio popover is closed
  useEffect(() => {
    if (!nativeCameraActive || anyOverlayBlockingStage) return;
    syncNativeBeautyConfig(facecamConfig, false);
  }, [nativeCameraActive, anyOverlayBlockingStage, facecamConfig]);

  // Defensively hide native CameraX TextureView overlay whenever any popover, modal, or blackout covers the stage
  useEffect(() => {
    if (!nativeCameraActive) return;
    if (
      completedRecording ||
      blackout ||
      audioPopoverOpen ||
      audiencePopoverOpen ||
      handsFreePopoverOpen ||
      rtmpPopoverOpen ||
      broadcastPopoverOpen
    ) {
      hideNativeCameraRect();
    }
  }, [
    nativeCameraActive,
    completedRecording,
    blackout,
    audioPopoverOpen,
    audiencePopoverOpen,
    handsFreePopoverOpen,
    rtmpPopoverOpen,
    broadcastPopoverOpen,
  ]);

  const finishRecording = useCallback(async () => {
    const handle = activeRecRef.current;
    if (!handle) return;
    activeRecRef.current = null;
    setRecording(false);
    setRecordingPaused(false);
    setAudioLevel(0);
    setStudioPopoverOpen(false);
    setAudioPopoverOpen(false);
    setAudiencePopoverOpen(false);
    setHandsFreePopoverOpen(false);
    setRtmpPopoverOpen(false);
    setBroadcastPopoverOpen(false);
    hideNativeCameraRect();
    try {
      const result = await handle.stop();
      setCompletedRecording((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return result;
      });
    } catch {
      showNotice('No se pudo finalizar el archivo de video.', 'error');
    }
  }, [showNotice]);

  const togglePauseRecording = useCallback(() => {
    const handle = activeRecRef.current;
    if (!recording || !handle) return;
    if (handle.isPaused()) {
      handle.resume();
      setRecordingPaused(false);
      showNotice('Grabación reanudada', 'info');
    } else {
      handle.pause();
      setRecordingPaused(true);
      showNotice('Grabación en pausa', 'info');
    }
  }, [recording, showNotice]);

  const toggleRecording = useCallback(async () => {
    if (recording && activeRecRef.current) {
      await finishRecording();
      return;
    }
    if (recordingMode === 'stage' && !renderedCanvasRef.current) {
      showNotice('Espera un instante a que cargue la diapositiva.', 'warn');
      return;
    }
    setMicWarning(null);
    // Stop idle ambient ducking monitor before opening the recorder mic to prevent dual-mic contention on Android
    liveAudioStudio.stopAmbientDuckingMic();
    try {
      const effectiveAudioSource: RecordingAudioSource = includeMic ? audioSource : 'none';
      const studioBusStream = liveAudioStudio.ensureAudioBus();
      const handle = await startLiveStudioRecording({
        projectName: project.name,
        mode: recordingMode,
        aspect: recordingAspect,
        resolution: recordingResolution,
        verticalLayout,
        includeMic: effectiveAudioSource !== 'none',
        audioSource: effectiveAudioSource,
        remoteAudioStream: remoteAudioStreamRef.current,
        extraAudioStream: studioBusStream,
        noiseReduction: audioState.noiseReduction,
        onVoiceLevel: (lvl) => voiceTeleprompter.feedExternalVoiceLevel(lvl),
        preferMp4: true,
        getFrameState: () => ({
          currentCanvas: renderedCanvasRef.current,
          previousCanvas: prevRenderedCanvasRef.current,
          transition: liveFrameStateRef.current.transition,
          transitionStartMs: transitionStartMsRef.current,
          transitionDurationMs: transitionDurationMsRef.current,
          direction: liveFrameStateRef.current.direction,
          blackout: liveFrameStateRef.current.blackout,
          cameraWaypoint: liveFrameStateRef.current.cameraWaypoint,
          stageTool: liveFrameStateRef.current.stageTool,
          pointer: liveFrameStateRef.current.pointer,
          strokes: liveFrameStateRef.current.strokes,
          facecamVideo: cameraVideoRef.current,
          facecamConfig: liveFrameStateRef.current.facecamConfig,
          isRemoteFacecam: cameraSource === 'remote',
          broadcastState: broadcastStateRef.current,
          broadcastLogoImage: broadcastLogoImgRef.current,
        }),
        onExternalStop: () => {
          void finishRecording();
        },
      });
      activeRecRef.current = handle;
      setRecordingSec(0);
      setRecordingPaused(false);
      setRecording(true);
      if (handle.micWarning) {
        setMicWarning(handle.micWarning);
        showNotice(handle.micWarning, 'warn');
      } else {
        const audioLabel =
          handle.audioSourceUsed === 'remote'
            ? 'mic. remoto'
            : handle.audioSourceUsed === 'both'
              ? 'doble micrófono'
              : handle.hasMicAudio
                ? 'tu voz'
                : null;
        const resLabel = resolveRecordingResolutionSpec(handle.resolution).shortLabel;
        const formatLabel =
          handle.aspect === '9:16'
            ? `Vertical 9:16 ${resLabel}`
            : `escena 16:9 ${resLabel}`;
        showNotice(
          recordingMode === 'screen'
            ? audioLabel
              ? `Grabando pantalla ${resLabel} + ${audioLabel} en vivo`
              : `Grabando pantalla ${resLabel} en vivo`
            : audioLabel
              ? `Grabando ${formatLabel} + ${audioLabel} (MP4 Pro)`
              : `Grabando ${formatLabel} (MP4 Pro)`,
          'info'
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo iniciar la grabación de video.';
      showNotice(msg, 'error');
    }
  }, [
    recording,
    recordingMode,
    recordingAspect,
    recordingResolution,
    verticalLayout,
    includeMic,
    audioSource,
    audioState.noiseReduction,
    cameraSource,
    project.name,
    finishRecording,
    showNotice,
  ]);

  useEffect(() => {
    if (!completedRecording) {
      setPreviewDurationSec(0);
      setTrimStartSec(0);
      setTrimEndSec(0);
      setExportBusy(null);
      setJumpCutAnalysis(null);
      setJumpCutAnalyzing(false);
      setJumpCutPreviewSkip(false);
      return;
    }
    const dur = Math.max(1, Number((completedRecording.durationMs / 1000).toFixed(2)));
    setPreviewDurationSec(dur);
    setTrimStartSec(0);
    setTrimEndSec(dur);
    setExportBusy(null);
    setJumpCutAnalysis(null);
    setJumpCutAnalyzing(false);
    setJumpCutPreviewSkip(false);
    setJumpCutApplyOnExport(true);
  }, [completedRecording]);

  const handleAnalyzeJumpCut = useCallback(
    async (overrideConfig?: JumpCutConfig) => {
      if (!completedRecording || jumpCutAnalyzing) return;
      const cfg = overrideConfig ?? jumpCutConfig;
      setJumpCutAnalyzing(true);
      try {
        const dur = Math.max(0.5, previewDurationSec || completedRecording.durationMs / 1000);
        const analysis = await analyzeVideoBlobForJumpCut(completedRecording.blob, cfg, dur);
        setJumpCutAnalysis(analysis);
        if (analysis.cutCount > 0) {
          showNotice(
            `Jump-Cut listo: ${analysis.cutCount} silencios detectados (-${analysis.savedPct}%)`,
            'info'
          );
        } else {
          showNotice(analysis.warning || 'No se encontraron silencios largos para cortar.', 'warn');
        }
      } catch {
        showNotice('Error al analizar silencios de la grabación.', 'error');
      } finally {
        setJumpCutAnalyzing(false);
      }
    },
    [completedRecording, jumpCutAnalyzing, jumpCutConfig, previewDurationSec, showNotice]
  );

  const handleExportRecording = useCallback(
    async (destination: 'gallery' | 'share-only') => {
      if (!completedRecording || exportBusy) return;
      setExportBusy(destination === 'gallery' ? 'gallery' : 'share');
      try {
        const useJumpCut =
          jumpCutApplyOnExport &&
          jumpCutAnalysis &&
          jumpCutAnalysis.cutCount > 0 &&
          jumpCutAnalysis.keepRanges.length > 0;
        const res = await exportCompletedRecording(completedRecording, {
          destination,
          startSec: trimStartSec,
          endSec: trimEndSec,
          durationSec: Math.max(0.5, previewDurationSec || completedRecording.durationMs / 1000),
          jumpCutSegments: useJumpCut ? jumpCutAnalysis.keepRanges : undefined,
        });
        showNotice(res.message, 'info');
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'No se pudo exportar o compartir el video.';
        showNotice(msg, 'error');
      } finally {
        setExportBusy(null);
      }
    },
    [
      completedRecording,
      exportBusy,
      trimStartSec,
      trimEndSec,
      previewDurationSec,
      jumpCutApplyOnExport,
      jumpCutAnalysis,
      showNotice,
    ]
  );

  slideActionsRef.current = {
    goNext,
    goPrev,
    toggleBlackout: () => setBlackout((v) => !v),
    toggleRecording: () => {
      void toggleRecording();
    },
    togglePauseRecording,
  };

  // Live recording elapsed timer + real-time audio VU meter polling + Avatar lip-sync
  useEffect(() => {
    if (!recording) {
      return;
    }
    const id = window.setInterval(() => {
      const handle = activeRecRef.current;
      if (!handle) return;
      setRecordingSec(Math.floor(handle.getElapsedMs() / 1000));
      const lvl = handle.getAudioLevel();
      setAudioLevel(lvl);
      aiCameraEngine.setVoiceLevel(lvl);
    }, 50);
    return () => {
      window.clearInterval(id);
      aiCameraEngine.setVoiceLevel(0);
    };
  }, [recording]);

  // Live microphone lip-sync for Photo Avatar 2.5D whenever Avatar is ON (even when NOT recording!)
  const avatarLipSyncEnabled = Boolean(
    facecamConfig.photoAvatar?.enabled && facecamConfig.photoAvatar?.photoDataUrl && includeMic
  );
  useEffect(() => {
    if (!avatarLipSyncEnabled || recording) {
      if (!recording) {
        aiCameraEngine.setVoiceLevel(0);
      }
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) return;

    let cancelled = false;
    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let rafId = 0;
    let smoothed = 0;
    let smoothedFormant = 0.5;
    let noiseFloor = 0.014;

    const startMic = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const AudioCtxCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtxCtor) return;
        audioCtx = new AudioCtxCtor();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {});
        }
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.35;
        source.connect(analyser);

        const timeData = new Float32Array(analyser.fftSize);
        const freqData = new Uint8Array(analyser.frequencyBinCount);
        const hzPerBin = (audioCtx.sampleRate || 48000) / analyser.fftSize;
        const lowStart = Math.max(1, Math.floor(150 / hzPerBin));
        const lowEnd = Math.min(freqData.length - 1, Math.ceil(650 / hzPerBin));
        const highStart = Math.max(lowEnd + 1, Math.floor(900 / hzPerBin));
        const highEnd = Math.min(freqData.length - 1, Math.ceil(2800 / hzPerBin));
        let lastTick = 0;

        const poll = (now: number) => {
          if (cancelled) return;
          if (now - lastTick >= 33) {
            lastTick = now;
            analyser.getFloatTimeDomainData(timeData);
            let sumSq = 0;
            for (let i = 0; i < timeData.length; i++) {
              const s = timeData[i];
              sumSq += s * s;
            }
            const rms = Math.sqrt(sumSq / timeData.length);
            // Slowly adapt room noise floor downward/upward during quiet moments
            if (rms < noiseFloor + 0.012) {
              noiseFloor = noiseFloor * 0.96 + Math.max(0.006, rms) * 0.04;
            }
            const speech = Math.max(0, (rms - noiseFloor * 1.5) * 4.8);
            const target = Math.min(1, speech);
            // Responsive consonant/vowel envelope with crisp closure on pauses
            const k = target > smoothed ? 0.48 : 0.34;
            smoothed = smoothed + (target - smoothed) * k;

            if (smoothed >= 0.03) {
              analyser.getByteFrequencyData(freqData);
              let lowEnergy = 0;
              let highEnergy = 0;
              for (let i = lowStart; i <= lowEnd; i++) lowEnergy += freqData[i];
              for (let i = highStart; i <= highEnd; i++) highEnergy += freqData[i];
              const lowAvg = lowEnergy / Math.max(1, lowEnd - lowStart + 1);
              const highAvg = highEnergy / Math.max(1, highEnd - highStart + 1);
              // Low formant energy -> rounded O/U (0); higher formant energy -> wide A/E/I (1)
              const rawFormant = highAvg / Math.max(1, lowAvg * 0.72 + highAvg);
              smoothedFormant = smoothedFormant * 0.65 + Math.max(0, Math.min(1, rawFormant)) * 0.35;
            }

            aiCameraEngine.setVoiceLevel(smoothed < 0.02 ? 0 : smoothed, smoothedFormant);
          }
          rafId = window.requestAnimationFrame(poll);
        };
        rafId = window.requestAnimationFrame(poll);
      } catch {
        // Microphone unavailable or denied: avatar remains smoothly alive via camera/breathing/demo
      }
    };

    void startMic();
    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
      if (audioCtx) {
        void audioCtx.close().catch(() => {});
      }
      aiCameraEngine.setVoiceLevel(0);
    };
  }, [avatarLipSyncEnabled, recording]);

  // Subscribe to Live Audio Studio state
  useEffect(() => liveAudioStudio.subscribe(setAudioState), []);

  // Ambient mic monitor for live auto-ducking ONLY when music plays while NOT recording
  useEffect(() => {
    if (audioState.playing && audioState.autoDucking && !recording) {
      void liveAudioStudio.startAmbientDuckingMic();
    } else {
      liveAudioStudio.stopAmbientDuckingMic();
    }
  }, [audioState.playing, audioState.autoDucking, recording]);

  // Sync Battery Saver throttling to AI camera engine & native Android screen brightness
  useEffect(() => {
    aiCameraEngine.setBatterySaver(batterySaverMode);
    setNativeBatterySaverMode(batterySaverMode);
  }, [batterySaverMode]);

  // Refresh external HDMI display status when opening Audience popover
  useEffect(() => {
    if (audiencePopoverOpen) {
      setExternalDisplay(getExternalDisplayStatus());
    }
  }, [audiencePopoverOpen]);

  // Sync PDF handout & poll Audience QR Hub snapshot while active
  useEffect(() => {
    if (!hubActive) return;
    setNativeAudienceHandoutHtml(buildPresentationHandoutHtml(project));
  }, [hubActive, project]);

  useEffect(() => {
    if (!hubActive) return;
    const refresh = () => {
      const snap = getNativeAudienceHubSnapshot();
      if (snap) setHubSnapshot(snap);
    };
    refresh();
    const id = window.setInterval(refresh, 1500);
    return () => window.clearInterval(id);
  }, [hubActive]);

  // Push clean stage frame to HDMI / Wi-Fi /stage (zero overhead when inactive)
  useEffect(() => {
    if ((!externalDisplay.active && !hubActive) || !slide) return;
    const now = performance.now();
    if (now - lastStagePushAtRef.current < 120) return;
    lastStagePushAtRef.current = now;

    if (blackout && !broadcastState.countdown.active) {
      pushNativeStageFrame('', true, slide.title || '', index + 1, project.slides.length);
      return;
    }
    const src = renderedCanvasRef.current;
    if (!src && !broadcastState.countdown.active) return;
    try {
      let scratch = stageScratchCanvasRef.current;
      if (!scratch) {
        scratch = document.createElement('canvas');
        scratch.width = 1280;
        scratch.height = 720;
        stageScratchCanvasRef.current = scratch;
      }
      const sctx = scratch.getContext('2d');
      if (!sctx) return;
      sctx.clearRect(0, 0, 1280, 720);
      if (src) {
        sctx.drawImage(src, 0, 0, 1280, 720);
      }
      drawBroadcastOverlaysToCanvas(
        sctx,
        1280,
        720,
        broadcastStateRef.current,
        Date.now(),
        broadcastLogoImgRef.current
      );
      const b64 = scratch.toDataURL('image/jpeg', 0.78);
      pushNativeStageFrame(b64, false, slide.title || '', index + 1, project.slides.length);
    } catch {
      // skip transient canvas encode errors
    }
  }, [
    externalDisplay.active,
    hubActive,
    currentDataUrl,
    blackout,
    index,
    slide,
    project.slides.length,
    activePoll,
    activePinnedQuestion,
    broadcastState,
    broadcastLogoImg,
  ]);

  const handleHandsFreeAction = useCallback(
    (action: HandsFreeAction) => {
      if (action === 'next') {
        slideActionsRef.current.goNext();
        return 'Siguiente';
      }
      if (action === 'prev') {
        slideActionsRef.current.goPrev();
        return 'Anterior';
      }
      if (recording) {
        slideActionsRef.current.togglePauseRecording();
      } else {
        setTimerRunning((v) => !v);
      }
      return 'Pausa / Seguir';
    },
    [recording]
  );

  // Camera hand gesture detector
  useEffect(() => {
    if (!handGesturesEnabled) {
      gestureDetectorRef.current?.stop();
      return;
    }
    if (!cameraActive) {
      void toggleCamera();
      return;
    }
    if (nativeCameraActive) {
      return;
    }
    const detector = gestureDetectorRef.current ?? new CameraHandGestureDetector();
    gestureDetectorRef.current = detector;
    detector.start(
      () => cameraVideoRef.current,
      (action) => {
        const label = handleHandsFreeAction(action);
        setLastGestureLabel(label);
        showNotice(`✋ Gesto: ${label}`, 'info');
      },
      {
        mirrored: () => liveFrameStateRef.current.facecamConfig.mirror,
        batterySaver: () => batterySaverMode,
      }
    );
    return () => {
      detector.stop();
    };
  }, [
    handGesturesEnabled,
    cameraActive,
    nativeCameraActive,
    batterySaverMode,
    toggleCamera,
    handleHandsFreeAction,
    showNotice,
  ]);

  // Bluetooth / hardware volume / media clicker remote keys
  useEffect(() => {
    setNativeHandsFreeKeysEnabled(bluetoothKeysEnabled);
    if (!bluetoothKeysEnabled) return;
    return subscribeNativeRemoteKey((action) => {
      const label = handleHandsFreeAction(action);
      setLastGestureLabel(`Botón: ${label}`);
    });
  }, [bluetoothKeysEnabled, handleHandsFreeAction]);

  const openOnlyPopover = useCallback(
    (target: 'none' | 'studio' | 'audio' | 'audience' | 'handsfree' | 'rtmp' | 'broadcast') => {
      setStudioPopoverOpen(target === 'studio');
      setAudioPopoverOpen(target === 'audio');
      setAudiencePopoverOpen(target === 'audience');
      setHandsFreePopoverOpen(target === 'handsfree');
      setRtmpPopoverOpen(target === 'rtmp');
      setBroadcastPopoverOpen(target === 'broadcast');
    },
    []
  );

  // ---------- Option 4 AVANZADO: Voice-Follow Teleprompter Pro ----------
  useEffect(() => {
    const unsub = voiceTeleprompter.subscribe((snap) => {
      setTeleprompterSnap(snap);
    });
    return () => {
      unsub();
    };
  }, []);

  const currentScriptJoined = useMemo(
    () => slide.script.map((p) => p.text).join('\n\n'),
    [slide.script]
  );

  useEffect(() => {
    voiceTeleprompter.setScript(currentScriptJoined, true);
    autoAdvancedSlideIdxRef.current = -1;
  }, [slide.id, currentScriptJoined]);

  useEffect(() => {
    if (!teleprompterSnap.active) return;
    activeWordElRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [teleprompterSnap.active, teleprompterSnap.currentWordIndex]);

  useEffect(() => {
    if (
      !teleprompterSnap.active ||
      !teleprompterAutoAdvance ||
      !teleprompterSnap.reachedEnd ||
      teleprompterSnap.totalWords < 2
    ) {
      return;
    }
    if (autoAdvancedSlideIdxRef.current === index) return;
    if (index < project.slides.length - 1 || buildStep < maxBuildStep) {
      autoAdvancedSlideIdxRef.current = index;
      const t = window.setTimeout(() => {
        slideActionsRef.current.goNext();
      }, 900);
      return () => window.clearTimeout(t);
    }
  }, [
    teleprompterSnap.active,
    teleprompterSnap.reachedEnd,
    teleprompterSnap.totalWords,
    teleprompterAutoAdvance,
    index,
    project.slides.length,
    buildStep,
    maxBuildStep,
  ]);

  const handleToggleVoiceTeleprompter = useCallback(() => {
    if (teleprompterSnap.active) {
      voiceTeleprompter.stop();
      showNotice('Teleprompter por voz detenido', 'info');
    } else {
      void voiceTeleprompter.start();
      showNotice('Teleprompter siguiendo tu voz (es-ES / fallback offline)', 'info');
    }
  }, [teleprompterSnap.active, showNotice]);

  // ---------- Option 6: Direct RTMP / RTMPS Live Streaming ----------
  useEffect(() => {
    return subscribeNativeRtmpEvent((st) => {
      setRtmpStatus(st);
    });
  }, []);

  const stopRtmpFeeders = useCallback(() => {
    if (rtmpVideoIntervalRef.current !== null) {
      window.clearInterval(rtmpVideoIntervalRef.current);
      rtmpVideoIntervalRef.current = null;
    }
    rtmpMicStreamRef.current?.getTracks().forEach((t) => t.stop());
    rtmpMicStreamRef.current = null;
    if (rtmpAudioCtxRef.current && rtmpAudioCtxRef.current.state !== 'closed') {
      rtmpAudioCtxRef.current.close().catch(() => {});
    }
    rtmpAudioCtxRef.current = null;
  }, []);

  const handleChangeRtmpSettings = useCallback((next: RtmpStreamSettings) => {
    setRtmpSettings(next);
    setRtmpValidationError(null);
    saveRtmpSettings(next);
  }, []);

  const handleStopRtmpStream = useCallback(() => {
    stopRtmpFeeders();
    stopNativeRtmpStream();
    setRtmpStatus((prev) => ({
      ...prev,
      status: prev.status === 'error' ? 'error' : 'stopped',
      bitrateKbps: 0,
      fps: 0,
    }));
    showNotice('Transmisión en vivo detenida', 'info');
  }, [stopRtmpFeeders, showNotice]);

  const handleStartRtmpStream = useCallback(async () => {
    const check = validateRtmpSettings(rtmpSettings);
    if (!check.ok) {
      setRtmpValidationError(check.error || 'Configuración RTMP inválida.');
      return;
    }
    setRtmpValidationError(null);
    if (!isAndroidNativeApp()) {
      setRtmpValidationError(
        'La transmisión RTMP/RTMPS directa por hardware requiere el APK de Android.'
      );
      return;
    }

    const quality = RTMP_QUALITY_PRESETS[rtmpSettings.qualityId];
    const dims = resolveRtmpDimensions(rtmpSettings.aspect);
    const platformName = RTMP_PLATFORMS[rtmpSettings.platformId].label;

    const initial = startNativeRtmpStream({
      url: rtmpSettings.serverUrl,
      streamKey: rtmpSettings.streamKey,
      width: dims.width,
      height: dims.height,
      fps: quality.fps,
      bitrateKbps: quality.bitrateKbps,
      audioBitrateKbps: 128,
      platform: platformName,
    });
    if (!initial) {
      setRtmpValidationError('El motor nativo RTMP no está disponible en esta compilación.');
      return;
    }
    setRtmpStatus(initial);
    showNotice(`Conectando con ${platformName}...`, 'info');
  }, [rtmpSettings, showNotice]);

  // Run ~20 FPS JPEG video feeder + 44.1 kHz PCM audio feeder while RTMP status === 'live'
  useEffect(() => {
    if (rtmpStatus.status !== 'live') {
      stopRtmpFeeders();
      return;
    }

    const dims = resolveRtmpDimensions(rtmpSettings.aspect);
    if (!rtmpCanvasRef.current) {
      rtmpCanvasRef.current = document.createElement('canvas');
    }
    const canvas = rtmpCanvasRef.current;
    canvas.width = dims.width;
    canvas.height = dims.height;
    const ctx = canvas.getContext('2d', { alpha: false });

    const pushFrame = () => {
      if (!ctx) return;
      ctx.fillStyle = '#07090D';
      ctx.fillRect(0, 0, dims.width, dims.height);
      const st = liveFrameStateRef.current;
      if (!st.blackout && renderedCanvasRef.current) {
        const src = renderedCanvasRef.current;
        if (rtmpSettings.aspect === '9:16') {
          const sw = dims.width - 28;
          const sh = Math.round((sw * 9) / 16);
          ctx.drawImage(src, 14, Math.round((dims.height - sh) / 2), sw, sh);
        } else {
          ctx.drawImage(src, 0, 0, dims.width, dims.height);
        }
        // Facecam PiP overlay if active
        if (
          st.facecamConfig.enabled &&
          cameraVideoRef.current &&
          cameraVideoRef.current.readyState >= 2
        ) {
          const rect = computeFacecamRect(dims.width, dims.height, st.facecamConfig);
          const processed = aiCameraEngine.processFrame(
            cameraVideoRef.current,
            st.facecamConfig,
            cameraSource === 'remote'
          );
          if (processed) {
            drawProcessedFacecamToContext(ctx, processed, rect, {
              transparentCutout: st.facecamConfig.virtualBg.mode === 'transparent',
              drawFrameBorder: st.facecamConfig.virtualBg.mode !== 'transparent',
            });
          } else {
            drawBeautifiedCameraFrame(
              ctx,
              cameraVideoRef.current,
              rect,
              st.facecamConfig,
              rtmpBeautyBufsRef.current
            );
          }
        }
      }
      drawBroadcastOverlaysToCanvas(
        ctx,
        dims.width,
        dims.height,
        broadcastStateRef.current,
        Date.now(),
        broadcastLogoImgRef.current
      );
      try {
        pushNativeRtmpVideoFrame(canvas.toDataURL('image/jpeg', 0.72));
      } catch {
        // ignore transient encoding error
      }
    };

    pushFrame();
    rtmpVideoIntervalRef.current = window.setInterval(pushFrame, 50);

    // Lightweight PCM audio feeder (skipped gracefully if mic unavailable/denied)
    let cancelled = false;
    if (
      rtmpSettings.includeAudio &&
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices?.getUserMedia &&
      typeof AudioContext !== 'undefined'
    ) {
      navigator.mediaDevices
        .getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        })
        .then(async (stream) => {
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          rtmpMicStreamRef.current = stream;
          const actx = new AudioContext({ sampleRate: 44100 });
          rtmpAudioCtxRef.current = actx;
          if (actx.state === 'suspended') {
            await actx.resume().catch(() => {});
          }
          const src = actx.createMediaStreamSource(stream);
          const proc = actx.createScriptProcessor(2048, 1, 1);
          proc.onaudioprocess = (ev) => {
            if (cancelled) return;
            const input = ev.inputBuffer.getChannelData(0);
            pushNativeRtmpAudioPcm(float32ToInt16PcmBase64(input));
          };
          src.connect(proc);
          const silentGain = actx.createGain();
          silentGain.gain.value = 0;
          proc.connect(silentGain);
          silentGain.connect(actx.destination);
        })
        .catch(() => {
          // Video stream continues even if mic denied
        });
    }

    return () => {
      cancelled = true;
      stopRtmpFeeders();
    };
  }, [rtmpStatus.status, rtmpSettings.aspect, rtmpSettings.includeAudio, cameraSource, stopRtmpFeeders]);

  const handleSelectMusicTrack = useCallback(
    (trackId: MusicTrackId) => {
      const curr = liveAudioStudio.getState();
      if (curr.trackId === trackId && curr.playing) {
        liveAudioStudio.stopMusic();
      } else {
        liveAudioStudio.startMusic(trackId);
      }
    },
    []
  );

  const handleTogglePlayMusic = useCallback(() => {
    if (liveAudioStudio.getState().playing) {
      liveAudioStudio.stopMusic();
    } else {
      liveAudioStudio.startMusic();
    }
  }, []);

  const handleToggleNoiseReduction = useCallback(() => {
    const next = !liveAudioStudio.getState().noiseReduction;
    liveAudioStudio.setNoiseReduction(next);
    activeRecRef.current?.setNoiseReduction?.(next);
    showNotice(
      next ? 'Reducción de ruido ambiental activada' : 'Reducción de ruido desactivada',
      'info'
    );
  }, [showNotice]);

  const handlePlaySfx = useCallback((id: SoundEffectId) => {
    liveAudioStudio.playSfx(id);
  }, []);

  const handleToggleExternalDisplay = useCallback(() => {
    if (externalDisplay.active) {
      stopExternalDisplay();
      setExternalDisplay(getExternalDisplayStatus());
      showNotice('Salida externa HDMI detenida', 'info');
      return;
    }
    const res = startExternalDisplay();
    setExternalDisplay(getExternalDisplayStatus());
    if (res.ok) {
      showNotice(
        `Salida limpia activa en ${res.displayName || 'pantalla externa'}`,
        'info'
      );
    } else if (res.error) {
      showNotice(res.error, 'warn');
    }
  }, [externalDisplay.active, showNotice]);

  const handleToggleAudienceHub = useCallback(() => {
    if (hubActive) {
      stopAudienceStageHub();
      setHubActive(false);
      setHubSnapshot(null);
      showNotice('Hub interactivo QR detenido', 'info');
      return;
    }
    const info = startAudienceStageHub();
    if (!info) {
      showNotice(
        'El Hub QR por Wi-Fi corre nativamente en la app Android. En web puedes usar Ventana Público, encuestas locales y Resumen PDF.',
        'warn'
      );
      return;
    }
    if (!info.ok) {
      showNotice(info.error || 'Conecta el teléfono a una red Wi-Fi primero.', 'warn');
      return;
    }
    setNativeAudienceHandoutHtml(buildPresentationHandoutHtml(project));
    if (localPoll) setNativeAudiencePoll(localPoll);
    setHubActive(true);
    setHubSnapshot(getNativeAudienceHubSnapshot());
    showNotice(`Hub QR listo en http://${info.ip}:${info.port}`, 'info');
  }, [hubActive, project, localPoll, showNotice]);

  const handleLaunchPoll = useCallback(
    (question: string, options: string[]) => {
      const poll = createPollState(question, options);
      setLocalPoll(poll);
      setNativeAudiencePoll(poll);
      if (hubActive) {
        const snap = getNativeAudienceHubSnapshot();
        if (snap) setHubSnapshot(snap);
      }
      showNotice('Encuesta en vivo activada', 'info');
    },
    [hubActive, showNotice]
  );

  const handleTogglePollShowOnStage = useCallback(() => {
    const base = hubSnapshot?.poll ?? localPoll;
    if (!base) return;
    const updated = { ...base, showOnStage: !base.showOnStage };
    setLocalPoll(updated);
    setNativeAudiencePoll(updated);
    if (hubActive) {
      const snap = getNativeAudienceHubSnapshot();
      if (snap) setHubSnapshot(snap);
    }
  }, [hubSnapshot?.poll, localPoll, hubActive]);

  const handleTogglePollOpen = useCallback(() => {
    const base = hubSnapshot?.poll ?? localPoll;
    if (!base) return;
    const updated = { ...base, open: !base.open };
    setLocalPoll(updated);
    setNativeAudiencePoll(updated);
    if (hubActive) {
      const snap = getNativeAudienceHubSnapshot();
      if (snap) setHubSnapshot(snap);
    }
  }, [hubSnapshot?.poll, localPoll, hubActive]);

  const handleClearPoll = useCallback(() => {
    setLocalPoll(null);
    setNativeAudiencePoll(null);
    if (hubActive) {
      const snap = getNativeAudienceHubSnapshot();
      if (snap) setHubSnapshot(snap);
    }
  }, [hubActive]);

  const handleQuestionAction = useCallback(
    (id: string, action: 'pin' | 'unpin' | 'answered' | 'delete' | 'clear') => {
      updateNativeAudienceQuestion(id, action);
      if (hubActive) {
        const snap = getNativeAudienceHubSnapshot();
        if (snap) setHubSnapshot(snap);
      }
    },
    [hubActive]
  );

  const handleExportHandoutLocal = useCallback(() => {
    const html = buildPresentationHandoutHtml(project);
    const safeName = (project.name || 'LuminaSlide').replace(/[^\p{L}\p{N}\-_\s]/gu, '').trim().replace(/\s+/g, '_') || 'LuminaSlide';
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    void saveBlobCrossPlatform(blob, `${safeName}_Resumen.html`, true);
    showNotice('Resumen PDF listo para guardar o compartir', 'info');
  }, [project, showNotice]);

  // Cleanup recorder, webcam, audio, audience hub, hands-free & timers on unmount
  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
      if (activeRecRef.current) {
        activeRecRef.current.stop().catch(() => {});
      }
      gestureDetectorRef.current?.stop();
      voiceTeleprompter.stop();
      stopRtmpFeeders();
      stopNativeRtmpStream();
      liveAudioStudio.stopMusic();
      liveAudioStudio.stopAmbientDuckingMic();
      stopAudienceStageHub();
      stopExternalDisplay();
      setNativeHandsFreeKeysEnabled(false);
      setNativeBatterySaverMode(false);
      aiCameraEngine.setBatterySaver(false);
      remoteHostRef.current?.stop();
      remoteHostRef.current = null;
      cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
      hideNativeCameraRect();
      stopNativeCamera();
      setNativeKeepScreenOn(false);
    };
  }, []);

  const closeCompletedPreview = useCallback(() => {
    setCompletedRecording((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return null;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (completedRecording) {
        if (e.key === 'Escape') closeCompletedPreview();
        return;
      }
      if (bluetoothKeysEnabled) {
        if (e.key === 'MediaTrackNext') {
          e.preventDefault();
          handleHandsFreeAction('next');
          return;
        }
        if (e.key === 'MediaTrackPrevious') {
          e.preventDefault();
          handleHandsFreeAction('prev');
          return;
        }
        if (e.key === 'MediaPlayPause') {
          e.preventDefault();
          handleHandsFreeAction('toggle-pause');
          return;
        }
      }
      const k = e.key.toLowerCase();
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goPrev();
      } else if (k === 'b') {
        e.preventDefault();
        setBlackout((v) => !v);
      } else if (k === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (k === 'p') {
        e.preventDefault();
        setPresenterMode((v) => !v);
      } else if (k === 'l') {
        e.preventDefault();
        setStageTool((t) => (t === 'laser' ? 'none' : 'laser'));
      } else if (k === 's') {
        e.preventDefault();
        setStageTool((t) => (t === 'spotlight' ? 'none' : 'spotlight'));
      } else if (k === 'd') {
        e.preventDefault();
        setStageTool((t) => (t === 'draw' ? 'none' : 'draw'));
      } else if (k === 'c') {
        e.preventDefault();
        cycleCamera();
      } else if (e.key === 'Escape') {
        if (
          studioPopoverOpen ||
          audioPopoverOpen ||
          audiencePopoverOpen ||
          handsFreePopoverOpen ||
          rtmpPopoverOpen ||
          broadcastPopoverOpen
        ) {
          openOnlyPopover('none');
        } else if (!document.fullscreenElement) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    index,
    buildStep,
    maxBuildStep,
    waypoints.length,
    project.slides.length,
    completedRecording,
    studioPopoverOpen,
    audioPopoverOpen,
    audiencePopoverOpen,
    handsFreePopoverOpen,
    rtmpPopoverOpen,
    broadcastPopoverOpen,
    bluetoothKeysEnabled,
    handleHandsFreeAction,
    openOnlyPopover,
    closeCompletedPreview,
  ]);

  const openAudienceWindow = () => {
    const url = `${window.location.origin}${window.location.pathname}?audience=1`;
    window.open(url, 'LuminaSlideAudience', 'width=1280,height=720');
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    setPointer({ nx, ny });

    if (stageTool === 'draw' && drawingRef.current) {
      setStrokes((prev) => {
        if (prev.length === 0) return prev;
        const copy = [...prev];
        const last = copy[copy.length - 1];
        copy[copy.length - 1] = {
          ...last,
          points: [...last.points, { x: nx, y: ny }],
        };
        return copy;
      });
    }
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stageTool === 'spotlight' || stageTool === 'laser') {
      const r = e.currentTarget.getBoundingClientRect();
      setPointer({
        nx: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
        ny: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
      });
    }
    if (stageTool !== 'draw') return;
    const r = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    drawingRef.current = true;
    setStrokes((prev) => [...prev, { color: '#D4A853', points: [{ x: nx, y: ny }] }]);
  };

  const handleStagePointerUp = () => {
    drawingRef.current = false;
  };

  if (!slide) return null;

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 h-[100dvh] z-50 bg-[#07090D] flex flex-col select-none"
    >
      {/* Offscreen webcam / remote WebRTC video feed (avoid display:none so Android Chromium keeps decoding at 30fps) */}
      <video
        ref={cameraVideoRef}
        autoPlay
        muted
        playsInline
        className="fixed -left-[9999px] top-0 w-[2px] h-[2px] opacity-0 pointer-events-none"
        aria-hidden="true"
      />

      {/* Inline status notice banner */}
      {liveNotice && (
        <div className="fixed top-[60px] left-1/2 -translate-x-1/2 z-[70] max-w-[92vw]">
          <div
            className={`px-3.5 py-2 rounded-xl border text-[12px] font-medium shadow-2xl backdrop-blur-md flex items-center gap-2 ${
              liveNotice.tone === 'error'
                ? 'bg-red-950/90 border-red-500/40 text-red-200'
                : liveNotice.tone === 'warn'
                  ? 'bg-amber-950/90 border-amber-500/40 text-amber-200'
                  : 'bg-[#11141A]/95 border-[#D4A853]/40 text-[#F1F5F9]'
            }`}
          >
            {liveNotice.tone === 'error' || liveNotice.tone === 'warn' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
            )}
            <span>{liveNotice.msg}</span>
            <button
              onClick={() => setLiveNotice(null)}
              className="ml-1 text-white/60 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Top Presenter Control Bar */}
      <div className="h-[52px] shrink-0 px-2 sm:px-3 bg-[#11141A] border-b border-white/[0.08] flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#10B981] bg-[#10B981]/10 border border-[#10B981]/30 px-2 py-1 rounded-full shrink-0">
            <span className="w-2 h-2 rounded-full bg-[#10B981]" />
            <span className="hidden sm:inline">EN VIVO</span>
          </span>
          <span className="text-[12.5px] font-medium text-[#E2E8F0] tabular-nums shrink-0">
            {index + 1} / {project.slides.length}
          </span>
          {maxBuildStep > 0 && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#D4A853]/15 text-[#E3BA68] border border-[#D4A853]/30 tabular-nums shrink-0">
              Paso {buildStep}/{maxBuildStep}
            </span>
          )}
          <span className="text-[12px] text-[#64748B] truncate max-w-[160px] hidden 2xl:inline">
            {slide.title}
          </span>
        </div>

        {/* Stage Pro Controls: 5 grouped sections for clean phone/tablet scrolling */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* 1. Escenario */}
          <div className="flex items-center bg-[#090B0E] p-0.5 rounded-lg border border-white/[0.08] shrink-0">
            <button
              onClick={() => setStageTool('none')}
              title="Cursor normal"
              className={`h-7 px-2 rounded-md text-[11px] ${
                stageTool === 'none'
                  ? 'bg-[#202632] text-white'
                  : 'text-[#64748B] hover:text-white'
              }`}
            >
              <MousePointer className="w-3.5 h-3.5" />
            </button>
            <button
              id="btn-live-laser"
              onClick={() => setStageTool((t) => (t === 'laser' ? 'none' : 'laser'))}
              title="Puntero Láser (L)"
              className={`h-7 px-2 rounded-md text-[11px] inline-flex items-center gap-1 ${
                stageTool === 'laser'
                  ? 'bg-red-500 text-white'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <Circle className="w-3 h-3 fill-current" />
              <span className="hidden 2xl:inline">Láser</span>
            </button>
            <button
              id="btn-live-spotlight"
              onClick={() => setStageTool((t) => (t === 'spotlight' ? 'none' : 'spotlight'))}
              title="Foco Linterna (S)"
              className={`h-7 px-2 rounded-md text-[11px] inline-flex items-center gap-1 ${
                stageTool === 'spotlight'
                  ? 'bg-[#D4A853] text-[#090B0E]'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <Flashlight className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">Foco</span>
            </button>
            <button
              id="btn-live-draw"
              onClick={() => setStageTool((t) => (t === 'draw' ? 'none' : 'draw'))}
              title="Marcador en vivo (D)"
              className={`h-7 px-2 rounded-md text-[11px] inline-flex items-center gap-1 ${
                stageTool === 'draw'
                  ? 'bg-[#38BDF8] text-[#090B0E]'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            {strokes.length > 0 && (
              <button
                onClick={() => setStrokes([])}
                title="Borrar trazos"
                className="h-7 px-1.5 rounded-md text-[#94A3B8] hover:text-white"
              >
                <Eraser className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="w-px h-5 bg-white/[0.08] shrink-0" />

          {/* 2. Cámara & Estudio */}
          <div className="flex items-center bg-[#090B0E] p-0.5 rounded-lg border border-white/[0.08] shrink-0">
            <button
              id="btn-live-camera"
              onClick={toggleCamera}
              disabled={cameraLoading}
              title={
                cameraActive
                  ? 'Apagar cámara del presentador'
                  : 'Encender cámara con filtro Belleza Natural'
              }
              className={`h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition ${
                cameraActive
                  ? 'bg-[#D4A853] text-[#090B0E]'
                  : 'text-[#CBD5E1] hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              {cameraActive ? (
                <Camera className="w-3.5 h-3.5" />
              ) : (
                <CameraOff className="w-3.5 h-3.5" />
              )}
              <span className="hidden lg:inline">Cámara</span>
            </button>
            <button
              id="btn-live-studio-panel"
              onClick={() => openOnlyPopover(studioPopoverOpen ? 'none' : 'studio')}
              title="Opciones de Grabación (Escena/Pantalla), Micrófono y Filtro Belleza"
              className={`h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition ${
                studioPopoverOpen
                  ? 'bg-[#202632] text-[#D4A853]'
                  : 'text-[#94A3B8] hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">
                {recordingMode === 'screen' ? 'Pantalla' : 'Estudio'}
              </span>
            </button>
          </div>

          <div className="w-px h-5 bg-white/[0.08] shrink-0" />

          {/* 3. Producción */}
          <div className="flex items-center bg-[#090B0E] p-0.5 rounded-lg border border-white/[0.08] shrink-0">
            <button
              id="btn-live-audio-studio"
              type="button"
              onClick={() => openOnlyPopover(audioPopoverOpen ? 'none' : 'audio')}
              title="Audio en vivo: Música, auto-ducking, efectos SFX y reducción de ruido"
              className={`h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition ${
                audioPopoverOpen
                  ? 'bg-[#D4A853] text-[#090B0E]'
                  : audioState.playing
                    ? 'bg-[#D4A853]/20 text-[#F3CF86]'
                    : 'text-[#94A3B8] hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <Music2 className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">Audio</span>
            </button>
            <button
              id="btn-live-audience-hub"
              type="button"
              onClick={() => openOnlyPopover(audiencePopoverOpen ? 'none' : 'audience')}
              title="Salida externa HDMI/Wi-Fi, QR interactivo, encuestas, preguntas y PDF"
              className={`relative h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition ${
                audiencePopoverOpen
                  ? 'bg-[#38BDF8] text-[#090B0E]'
                  : hubActive || externalDisplay.active
                    ? 'bg-[#38BDF8]/20 text-[#7DD3FC]'
                    : 'text-[#94A3B8] hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">Público</span>
              {(hubSnapshot?.questions.filter((q) => !q.answered).length ?? 0) > 0 && (
                <span className="w-4 h-4 rounded-full bg-[#38BDF8] text-[#090B0E] text-[9px] font-bold flex items-center justify-center leading-none">
                  {Math.min(9, hubSnapshot!.questions.filter((q) => !q.answered).length)}
                </span>
              )}
            </button>
            <button
              id="btn-live-handsfree"
              type="button"
              onClick={() => openOnlyPopover(handsFreePopoverOpen ? 'none' : 'handsfree')}
              title="Manos libres: Gestos en cámara, botones Bluetooth, ritmo y ahorro de batería"
              className={`h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition ${
                handsFreePopoverOpen
                  ? 'bg-[#10B981] text-[#051812]'
                  : handGesturesEnabled || bluetoothKeysEnabled || batterySaverMode
                    ? 'bg-[#10B981]/20 text-[#6EE7B7]'
                    : 'text-[#94A3B8] hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <Hand className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">Gestos</span>
            </button>
            <button
              id="btn-live-broadcast"
              type="button"
              onClick={() => openOnlyPopover(broadcastPopoverOpen ? 'none' : 'broadcast')}
              title="Paquete Broadcast: Cuenta regresiva, rótulos (lower-thirds), ticker y logo de esquina"
              className={`h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition ${
                broadcastPopoverOpen
                  ? 'bg-[#D4A853] text-[#090B0E]'
                  : broadcastState.countdown.active ||
                      broadcastState.activeLowerThirdId ||
                      broadcastState.ticker.enabled ||
                      broadcastState.cornerLogo.enabled
                    ? 'bg-[#D4A853]/20 text-[#F3CF86]'
                    : 'text-[#94A3B8] hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <Tv2 className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">TV</span>
            </button>
            <button
              id="btn-live-rtmp"
              type="button"
              onClick={() => openOnlyPopover(rtmpPopoverOpen ? 'none' : 'rtmp')}
              title="Transmisión en Vivo directa (YouTube, Facebook RTMPS, Twitch, RTMP)"
              className={`h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition relative ${
                rtmpPopoverOpen
                  ? 'bg-red-500 text-white'
                  : rtmpStatus.status === 'live'
                    ? 'bg-red-500/25 text-red-200 ring-1 ring-red-400/50'
                    : 'text-[#94A3B8] hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <Radio
                className={`w-3.5 h-3.5 ${rtmpStatus.status === 'live' ? 'animate-pulse text-red-300' : ''}`}
              />
              <span className="hidden 2xl:inline">
                {rtmpStatus.status === 'live' ? 'EN VIVO' : 'Transmitir'}
              </span>
              {rtmpStatus.status === 'live' && (
                <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-ping" />
              )}
            </button>
          </div>

          <div className="w-px h-5 bg-white/[0.08] shrink-0" />

          {/* 4. Grabación */}
          <div className="inline-flex items-center gap-1 shrink-0">
            {recordingMode !== 'screen' && (
              <button
                id="btn-live-aspect-toggle"
                type="button"
                disabled={recording}
                onClick={() =>
                  setRecordingAspect((prev) => (prev === '16:9' ? '9:16' : '16:9'))
                }
                title={
                  recordingAspect === '9:16'
                    ? 'Cambiar a formato Horizontal 16:9 (YouTube / Clases)'
                    : 'Cambiar a formato Vertical 9:16 (TikTok / Reels / Shorts)'
                }
                className={`h-8 px-2 rounded-md border text-[10.5px] font-semibold font-mono inline-flex items-center gap-1 transition disabled:opacity-45 ${
                  recordingAspect === '9:16'
                    ? 'bg-[#EC4899]/20 border-[#EC4899]/55 text-[#F9A8D4]'
                    : 'bg-[#181C24] border-white/[0.1] text-[#CBD5E1] hover:border-[#D4A853]/50 hover:text-white'
                }`}
              >
                <Smartphone className="w-3 h-3 shrink-0" />
                <span>{recordingAspect}</span>
              </button>
            )}
            <select
              id="select-live-resolution"
              aria-label="Resolución de grabación"
              disabled={recording}
              value={recordingResolution}
              onChange={(e) => setRecordingResolution(e.target.value as RecordingResolution)}
              title="Resolución de grabación (desde 480p SD hasta 4K Ultra HD)"
              className={`h-8 px-1.5 rounded-md border text-[10.5px] font-semibold font-mono outline-none transition disabled:opacity-45 cursor-pointer ${
                recordingResolution === '2160p' || recordingResolution === '1440p'
                  ? 'bg-[#D4A853]/18 border-[#D4A853]/55 text-[#F3CF86]'
                  : 'bg-[#181C24] border-white/[0.1] text-[#CBD5E1] hover:border-[#D4A853]/50 hover:text-white'
              }`}
            >
              {RECORDING_RESOLUTION_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id} className="bg-[#11141A] text-[#F1F5F9]">
                  {opt.shortLabel}
                </option>
              ))}
            </select>
            <button
              id="btn-live-record"
              onClick={toggleRecording}
              title={
                recording
                  ? 'Detener grabación y previsualizar video'
                  : recordingMode === 'screen'
                    ? 'Grabar pantalla/pestaña con voz'
                    : recordingAspect === '9:16'
                      ? 'Grabar Vertical 9:16 (TikTok/Reels/Shorts) con voz'
                      : 'Grabar escena 16:9 HD con voz'
              }
              className={`h-8 px-2.5 rounded-md text-[11px] font-semibold border inline-flex items-center gap-1.5 transition shrink-0 ${
                recording
                  ? recordingPaused
                    ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                    : 'bg-red-500/25 border-red-400 text-red-100 shadow-[0_0_14px_rgba(239,68,68,0.3)]'
                  : 'bg-[#181C24] border-white/[0.1] text-[#E2E8F0] hover:border-red-400/50 hover:text-white'
              }`}
            >
              {recording ? (
                <>
                  <Square
                    className={`w-3 h-3 shrink-0 ${
                      recordingPaused
                        ? 'fill-amber-400 text-amber-400'
                        : 'fill-red-400 text-red-400'
                    }`}
                  />
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      recordingPaused ? 'text-amber-200' : 'text-red-200'
                    }`}
                  >
                    {recordingPaused ? 'PAUSA' : 'REC'} {formatDuration(recordingSec)}
                  </span>
                  {includeMic && !micWarning && !recordingPaused && (
                    <span
                      className="inline-flex items-end gap-[2px] h-3 ml-0.5"
                      title="Micrófono capturando audio"
                    >
                      {[0.25, 0.55, 0.85].map((thresh, idx) => (
                        <span
                          key={idx}
                          className={`w-[2.5px] rounded-full transition-all duration-75 ${
                            audioLevel >= thresh * 0.45 ? 'bg-[#10B981]' : 'bg-white/20'
                          }`}
                          style={{
                            height: `${Math.max(
                              3,
                              Math.min(12, Math.round(3 + audioLevel * (idx + 1) * 4))
                            )}px`,
                          }}
                        />
                      ))}
                    </span>
                  )}
                </>
              ) : (
                <>
                  <Circle className="w-3 h-3 text-red-400 fill-red-400 shrink-0" />
                  <span>
                    {recordingMode === 'screen'
                      ? 'Grabar Pantalla'
                      : recordingAspect === '9:16'
                        ? 'Grabar 9:16'
                        : 'Grabar'}
                  </span>
                </>
              )}
            </button>

            {recording && (
              <button
                id="btn-live-pause-record"
                type="button"
                onClick={togglePauseRecording}
                title={recordingPaused ? 'Reanudar grabación' : 'Pausar grabación'}
                className={`h-8 px-2 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 transition shrink-0 ${
                  recordingPaused
                    ? 'bg-[#10B981]/20 border-[#10B981]/55 text-[#6EE7B7] hover:bg-[#10B981]/30'
                    : 'bg-[#181C24] border-white/[0.12] text-[#E2E8F0] hover:border-amber-400/60'
                }`}
              >
                {recordingPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                <span className="hidden xl:inline">{recordingPaused ? 'Seguir' : 'Pausa'}</span>
              </button>
            )}
          </div>

          <div className="w-px h-5 bg-white/[0.08] shrink-0" />

          {/* 5. Control */}
          <div className="flex items-center gap-1 bg-[#090B0E] border border-white/[0.08] rounded-lg px-2 py-1 shrink-0">
            <span className="text-[12px] font-mono font-semibold tabular-nums text-[#D4A853]">
              {formatDuration(elapsedSec)}
            </span>
            <button
              onClick={() => setTimerRunning((v) => !v)}
              className="p-0.5 text-[#94A3B8] hover:text-white"
            >
              {timerRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            </button>
            <button
              onClick={() => setElapsedSec(0)}
              className="p-0.5 text-[#94A3B8] hover:text-white"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>

          <select
            id="select-live-transition"
            aria-label="Transición en vivo"
            value={transition}
            onChange={(e) => {
              const t = e.target.value as TransitionType;
              setTransition(t);
              onChangeDefaultTransition(t);
            }}
            className="studio-select h-8 rounded-md px-2 text-[11px] outline-none max-w-[115px] sm:max-w-[165px] shrink-0"
          >
            {TRANSITION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                Transición: {opt.shortLabel}
              </option>
            ))}
          </select>

          <button
            onClick={() => setBlackout((v) => !v)}
            title="Oscurecer pantalla (B)"
            className={`h-8 px-2 rounded-md text-[11px] font-medium border inline-flex items-center gap-1 transition shrink-0 ${
              blackout
                ? 'bg-[#D4A853] text-[#090B0E] border-[#D4A853]'
                : 'bg-[#181C24] text-[#CBD5E1] border-white/[0.08]'
            }`}
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline">Negro (B)</span>
          </button>

          <button
            onClick={() => setPresenterMode((v) => !v)}
            title="Alternar Vista Presentador (P)"
            className={`h-8 w-8 rounded-md border flex items-center justify-center shrink-0 ${
              presenterMode
                ? 'bg-[#181C24] text-[#D4A853] border-[#D4A853]/40'
                : 'bg-[#181C24] text-[#CBD5E1] border-white/[0.08]'
            }`}
          >
            <SplitSquareHorizontal className="w-3.5 h-3.5" />
          </button>

          {!isAndroidNativeApp() && (
            <button
              onClick={openAudienceWindow}
              title="Ventana Público sincronizada"
              className="h-8 w-8 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] flex items-center justify-center text-[#38BDF8] shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}

          {!isAndroidNativeApp() && (
            <button
              onClick={toggleFullscreen}
              title="Pantalla completa (F)"
              className="h-8 w-8 rounded-md bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] flex items-center justify-center text-[#CBD5E1] shrink-0"
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          <button
            onClick={onClose}
            className="h-8 px-2.5 rounded-md bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-[11px] font-medium text-red-300 inline-flex items-center gap-1 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            <span>Salir</span>
          </button>
        </div>
      </div>

      {/* Slim Visual Slide Pacing Bar */}
      {showPaceBar && (() => {
        const deckTarget = project.slides.reduce(
          (sum, s) => sum + (estimateSlideSeconds(s.script) || defaultSlideTargetSec),
          0
        );
        const slideTarget = estimateSlideSeconds(slide.script) || defaultSlideTargetSec;
        const pace = computeSlidePaceStatus(slideElapsedSec, slideTarget, elapsedSec, deckTarget);
        const barColor =
          pace.status === 'overtime'
            ? 'bg-red-500'
            : pace.status === 'warning'
              ? 'bg-amber-400'
              : 'bg-[#10B981]';
        const pillClass =
          pace.status === 'overtime'
            ? 'text-red-300 bg-red-500/15 border-red-500/35'
            : pace.status === 'warning'
              ? 'text-amber-200 bg-amber-500/15 border-amber-500/35'
              : 'text-[#6EE7B7] bg-[#10B981]/15 border-[#10B981]/35';
        return (
          <div
            id="slide-pace-bar"
            className="h-[26px] shrink-0 px-3 bg-[#0C0F15] border-b border-white/[0.06] flex items-center gap-2.5 text-[10px]"
          >
            <span className="font-mono tabular-nums text-[#E2E8F0] shrink-0">
              Lámina: {formatDuration(pace.slideElapsedSec)} / {formatDuration(pace.slideTargetSec)}
            </span>
            <div className="flex-1 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className={`h-full rounded-full transition-[width] duration-300 ${barColor}`}
                style={{ width: `${Math.min(100, pace.progressPct)}%` }}
              />
            </div>
            <span className={`px-1.5 py-0.2 rounded-full border font-semibold shrink-0 ${pillClass}`}>
              {pace.label}
            </span>
            <span className="hidden sm:inline font-mono tabular-nums text-[#94A3B8] shrink-0">
              Total: {formatDuration(pace.deckElapsedSec)} / {formatDuration(pace.deckTargetSec)}
            </span>
            {batterySaverMode && (
              <span className="hidden md:inline px-1.5 rounded bg-[#D4A853]/18 border border-[#D4A853]/35 text-[#F3CF86] font-semibold shrink-0">
                Ahorro energía
              </span>
            )}
            {handGesturesEnabled && (
              <span className="hidden md:inline px-1.5 rounded bg-[#10B981]/18 border border-[#10B981]/35 text-[#6EE7B7] font-semibold shrink-0">
                Gestos ON
              </span>
            )}
          </div>
        );
      })()}

      {!presenterMode ? (
        <div
          className={`flex-1 relative bg-black flex items-center justify-center overflow-hidden ${
            stageTool !== 'none' ? 'touch-none' : ''
          } ${
            stageTool === 'laser' ? 'cursor-none' : stageTool === 'draw' ? 'cursor-crosshair' : ''
          }`}
          onPointerMove={handleStagePointerMove}
          onPointerDown={handleStagePointerDown}
          onPointerUp={handleStagePointerUp}
          onPointerLeave={() => {
            setPointer(null);
            drawingRef.current = false;
          }}
        >
          {blackout ? (
            <div className="text-center text-[#475569] space-y-1">
              <EyeOff className="w-8 h-8 mx-auto opacity-50" />
              <p className="text-xs">Pantalla en negro · Pulsa B para reanudar</p>
            </div>
          ) : (
            <>
              <LiveSlideFrame
                slide={slide}
                transition={activeTransition}
                direction={navDirection}
                maxBuildStep={buildStep}
                cameraTransform={cameraTransform}
                batterySaverMode={batterySaverMode}
                onRendered={handleSlideRendered}
              />
              <StageOverlays
                stageTool={stageTool}
                pointer={pointer}
                strokes={strokes}
                poll={activePoll}
                pinnedQuestion={activePinnedQuestion}
                broadcastState={broadcastState}
                broadcastLogoImg={broadcastLogoImg}
              />
              <FacecamStageOverlay
                videoEl={cameraVideoRef.current}
                config={facecamConfig}
                nativeCameraActive={nativeCameraActive}
                popoverOpen={anyOverlayBlockingStage}
                isRemoteHd={cameraSource === 'remote'}
              />
            </>
          )}
          <button
            onClick={goPrev}
            disabled={index === 0 && buildStep === 0}
            className="absolute left-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/50 hover:bg-black/80 border border-white/15 flex items-center justify-center text-white disabled:opacity-20 z-30"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
          <button
            onClick={goNext}
            disabled={index === project.slides.length - 1 && buildStep >= maxBuildStep}
            className="absolute right-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/50 hover:bg-black/80 border border-white/15 flex items-center justify-center text-white disabled:opacity-20 z-30"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        </div>
      ) : (
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-2 sm:gap-3 p-2 sm:p-3 lg:p-4 min-h-0 overflow-hidden bg-[#090B0E]">
          {/* Left: Current Slide with interactive overlays + 2.5D Camera Bar + Next Slide */}
          <div className="flex flex-col gap-2 sm:gap-2.5 min-h-0">
            <div
              className={`flex-1 min-h-0 relative rounded-xl overflow-hidden border border-white/[0.1] bg-black shadow-2xl ${
                stageTool !== 'none' ? 'touch-none' : ''
              } ${
                stageTool === 'laser'
                  ? 'cursor-none'
                  : stageTool === 'draw'
                    ? 'cursor-crosshair'
                    : ''
              }`}
              onPointerMove={handleStagePointerMove}
              onPointerDown={handleStagePointerDown}
              onPointerUp={handleStagePointerUp}
              onPointerLeave={() => {
                setPointer(null);
                drawingRef.current = false;
              }}
            >
              {blackout ? (
                <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-black text-[#D4A853]">
                  <EyeOff className="w-10 h-10" />
                  <span className="text-sm font-semibold">PANTALLA DEL PÚBLICO EN NEGRO</span>
                  <span className="text-xs text-[#64748B]">Pulsa B para reanudar</span>
                </div>
              ) : (
                <>
                  <LiveSlideFrame
                    slide={slide}
                    transition={activeTransition}
                    direction={navDirection}
                    maxBuildStep={buildStep}
                    cameraTransform={cameraTransform}
                    batterySaverMode={batterySaverMode}
                    onRendered={handleSlideRendered}
                  />
                  <StageOverlays
                    stageTool={stageTool}
                    pointer={pointer}
                    strokes={strokes}
                    poll={activePoll}
                    pinnedQuestion={activePinnedQuestion}
                    broadcastState={broadcastState}
                    broadcastLogoImg={broadcastLogoImg}
                  />
                  <FacecamStageOverlay
                    videoEl={cameraVideoRef.current}
                    config={facecamConfig}
                    nativeCameraActive={nativeCameraActive}
                    popoverOpen={anyOverlayBlockingStage}
                    isRemoteHd={cameraSource === 'remote'}
                  />
                </>
              )}
            </div>

            {/* 2.5D Virtual Camera Quick Bar */}
            {waypoints.length > 0 && (
              <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-[#11141A] border border-white/[0.08] overflow-x-auto no-scrollbar">
                <Video className="w-3.5 h-3.5 text-[#D4A853] shrink-0" />
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] mr-1 shrink-0">
                  Cámara 2.5D (C):
                </span>
                <button
                  onClick={() => setActiveCamIndex(-1)}
                  className={`h-6 px-2.5 rounded text-[11px] font-medium shrink-0 border transition ${
                    activeCamIndex === -1
                      ? 'bg-[#D4A853] text-[#090B0E] border-[#D4A853]'
                      : 'bg-[#181C24] text-[#CBD5E1] border-white/[0.08] hover:text-white'
                  }`}
                >
                  Vista General
                </button>
                {waypoints.map((wp, wi) => (
                  <button
                    key={wp.id}
                    onClick={() => setActiveCamIndex(wi)}
                    className={`h-6 px-2.5 rounded text-[11px] font-medium shrink-0 border transition ${
                      activeCamIndex === wi
                        ? 'bg-[#D4A853] text-[#090B0E] border-[#D4A853]'
                        : 'bg-[#181C24] text-[#CBD5E1] border-white/[0.08] hover:text-white'
                    }`}
                  >
                    {wp.label}
                  </button>
                ))}
              </div>
            )}

            <div className="h-auto sm:h-[108px] shrink-0 flex items-center gap-2 sm:gap-3">
              <div className="hidden sm:flex w-[172px] h-full shrink-0 rounded-lg overflow-hidden border border-white/[0.1] bg-[#11141A] flex-col">
                <div className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B] border-b border-white/[0.06]">
                  Siguiente
                </div>
                <div className="flex-1 min-h-0 bg-black flex items-center justify-center">
                  {nextSlide ? (
                    <LiveSlideFrame slide={nextSlide} transition="cut" />
                  ) : (
                    <span className="text-[11px] text-[#475569]">Fin de la charla</span>
                  )}
                </div>
              </div>

              <div className="flex-1 h-auto sm:h-full rounded-lg bg-[#11141A] border border-white/[0.08] p-2 sm:p-3 flex items-center justify-between gap-2 sm:gap-3">
                <button
                  onClick={goPrev}
                  disabled={index === 0 && buildStep === 0}
                  className="studio-btn flex-1 sm:flex-initial justify-center h-11 px-4 rounded-lg bg-[#181C24] hover:bg-[#202632] border border-white/[0.08] text-sm font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-30"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Anterior
                </button>

                <div className="text-center hidden sm:block">
                  <div className="text-[10px] text-[#64748B]">
                    Atajos: <kbd className="px-1 bg-white/10 rounded text-[#CBD5E1]">←/→</kbd>{' '}
                    <kbd className="px-1 bg-white/10 rounded text-[#CBD5E1]">L</kbd> láser{' '}
                    <kbd className="px-1 bg-white/10 rounded text-[#CBD5E1]">S</kbd> foco{' '}
                    <kbd className="px-1 bg-white/10 rounded text-[#CBD5E1]">C</kbd> cámara{' '}
                    <kbd className="px-1 bg-white/10 rounded text-[#CBD5E1]">B</kbd> negro
                  </div>
                  <div className="text-[11px] text-[#94A3B8] mt-1 tabular-nums">
                    Tiempo sugerido:{' '}
                    <span className="text-[#10B981] font-medium">
                      {formatDuration(targetSlideSec)}
                    </span>
                  </div>
                </div>

                <button
                  id="btn-live-next"
                  onClick={goNext}
                  disabled={index === project.slides.length - 1 && buildStep >= maxBuildStep}
                  className="studio-btn flex-1 sm:flex-initial justify-center h-11 px-4 rounded-lg bg-[#D4A853] hover:bg-[#E3BA68] text-sm font-semibold text-[#090B0E] inline-flex items-center gap-1.5 disabled:opacity-30"
                >
                  {buildStep < maxBuildStep ? `Revelar ${buildStep + 1}/${maxBuildStep}` : 'Siguiente'}
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Right: Large Numbered Oral Script Teleprompter (Voice-Follow Pro) */}
          <div className="rounded-xl bg-[#11141A] border border-white/[0.08] flex flex-col min-h-0 overflow-hidden">
            <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#0E1117]/80 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#D4A853] flex items-center gap-1.5">
                    <span>Guion del Presentador</span>
                    {teleprompterSnap.active && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[9px] font-mono border ${
                          teleprompterSnap.adLibbing
                            ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                            : teleprompterSnap.mode === 'asr'
                              ? 'bg-[#10B981]/20 border-[#10B981]/50 text-[#6EE7B7]'
                              : 'bg-[#38BDF8]/20 border-[#38BDF8]/50 text-[#7DD3FC]'
                        }`}
                      >
                        {teleprompterSnap.adLibbing
                          ? 'Improvisando…'
                          : teleprompterSnap.mode === 'asr'
                            ? 'Voz IA'
                            : 'Acústico offline'}
                      </span>
                    )}
                  </div>
                  <div className="text-[13px] font-semibold text-[#F1F5F9] truncate">{slide.title}</div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    id="btn-voice-teleprompter-toggle"
                    type="button"
                    onClick={handleToggleVoiceTeleprompter}
                    className={`h-7 px-2.5 rounded-md border text-[10.5px] font-semibold inline-flex items-center gap-1 transition ${
                      teleprompterSnap.active
                        ? 'bg-[#D4A853] text-[#090B0E] border-[#D4A853]'
                        : 'bg-[#181C24] hover:bg-[#222834] text-[#E2E8F0] border-white/[0.1]'
                    }`}
                  >
                    <Mic className="w-3 h-3" />
                    <span>{teleprompterSnap.active ? 'Siguiendo' : 'Seguir voz'}</span>
                  </button>
                  <button
                    onClick={() => setScriptFontSize((s) => Math.max(15, s - 2))}
                    className="w-7 h-7 rounded bg-[#181C24] border border-white/[0.08] text-xs font-bold text-[#CBD5E1] hover:text-white"
                  >
                    A-
                  </button>
                  <button
                    onClick={() => setScriptFontSize((s) => Math.min(34, s + 2))}
                    className="w-7 h-7 rounded bg-[#181C24] border border-white/[0.08] text-xs font-bold text-[#CBD5E1] hover:text-white"
                  >
                    A+
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[10px] text-[#94A3B8]">
                <label className="inline-flex items-center gap-1.5">
                  <span className="font-mono text-[#F3CF86]">{teleprompterSnap.wpm} WPM</span>
                  <input
                    type="range"
                    min={100}
                    max={200}
                    step={5}
                    value={teleprompterSnap.wpm}
                    onChange={(e) => voiceTeleprompter.setWpm(Number(e.target.value))}
                    className="w-16 accent-[#D4A853] h-1 cursor-pointer"
                  />
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer hover:text-white">
                  <input
                    type="checkbox"
                    checked={teleprompterAutoAdvance}
                    onChange={(e) => setTeleprompterAutoAdvance(e.target.checked)}
                    className="accent-[#10B981]"
                  />
                  <span>Auto-avanzar lámina</span>
                </label>
                <button
                  type="button"
                  onClick={() => setTeleprompterMirror((v) => !v)}
                  className={`px-1.5 py-0.5 rounded border text-[9.5px] font-medium ${
                    teleprompterMirror
                      ? 'bg-[#38BDF8]/20 border-[#38BDF8]/50 text-[#7DD3FC]'
                      : 'bg-[#181C24] border-white/[0.08] text-[#94A3B8]'
                  }`}
                >
                  Espejo
                </button>
                <button
                  type="button"
                  onClick={() => voiceTeleprompter.reset()}
                  className="px-1.5 py-0.5 rounded border border-white/[0.08] bg-[#181C24] text-[#94A3B8] hover:text-white text-[9.5px]"
                >
                  Reiniciar
                </button>
              </div>
              {teleprompterSnap.active && teleprompterSnap.errorMessage && (
                <div className="text-[9.5px] text-amber-200/90 leading-snug">
                  {teleprompterSnap.errorMessage}
                </div>
              )}
            </div>

            <div
              className="flex-1 overflow-y-auto p-5 space-y-5"
              style={teleprompterMirror ? { transform: 'scaleX(-1)' } : undefined}
            >
              {slide.script.length === 0 || slide.script.every((p) => !p.text.trim()) ? (
                <p className="text-[#64748B] italic text-sm">
                  Esta lámina aún no tiene guion asignado.
                </p>
              ) : teleprompterSnap.active ? (
                <div
                  className="rounded-xl bg-[#181C24] border border-white/[0.08] p-4 leading-relaxed flex flex-wrap gap-x-1.5 gap-y-2 items-baseline"
                  style={{ fontSize: `${scriptFontSize}px` }}
                >
                  {voiceTeleprompter.getTokens().map((tok) => {
                    const isCurrent = tok.index === teleprompterSnap.currentWordIndex;
                    const isPast = tok.index < teleprompterSnap.currentWordIndex;
                    if (tok.isCue) {
                      return (
                        <span
                          key={tok.index}
                          className="px-2 py-0.5 rounded-full text-[0.65em] font-semibold bg-[#D4A853]/18 border border-[#D4A853]/45 text-[#F3CF86]"
                        >
                          {tok.raw}
                        </span>
                      );
                    }
                    return (
                      <button
                        key={tok.index}
                        ref={isCurrent ? activeWordElRef : undefined}
                        type="button"
                        onClick={() => voiceTeleprompter.jumpToWord(tok.index)}
                        className={`rounded px-1 transition text-left ${
                          isCurrent
                            ? 'bg-[#D4A853]/30 text-[#FEF08A] ring-1 ring-[#D4A853] shadow-[0_0_16px_rgba(212,168,83,0.45)] font-semibold'
                            : isPast
                              ? 'text-[#64748B]'
                              : 'text-[#F1F5F9] hover:text-[#F3CF86]'
                        }`}
                      >
                        {tok.raw}
                      </button>
                    );
                  })}
                </div>
              ) : (
                slide.script.map((para, pIdx) => (
                  <div
                    key={para.id}
                    className="rounded-xl bg-[#181C24] border border-white/[0.06] p-4 space-y-2"
                  >
                    <div className="inline-flex items-center gap-2">
                      <span className="w-7 h-7 rounded-full bg-[#D4A853] text-[#090B0E] font-bold text-xs flex items-center justify-center">
                        {pIdx + 1}
                      </span>
                      <span className="text-xs font-semibold uppercase tracking-wider text-[#D4A853]">
                        Párrafo {pIdx + 1}
                      </span>
                    </div>
                    <ScriptLineRenderer text={para.text} fontSize={scriptFontSize} />
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Camera, Recording Mode & Natural Beauty Studio Panel */}
      <CameraBeautyPopover
        open={studioPopoverOpen && !completedRecording}
        onClose={() => setStudioPopoverOpen(false)}
        recording={recording}
        recordingPaused={recordingPaused}
        onTogglePauseRecording={togglePauseRecording}
        recordingMode={recordingMode}
        onChangeRecordingMode={setRecordingMode}
        recordingAspect={recordingAspect}
        onChangeRecordingAspect={setRecordingAspect}
        recordingResolution={recordingResolution}
        onChangeRecordingResolution={setRecordingResolution}
        verticalLayout={verticalLayout}
        onChangeVerticalLayout={setVerticalLayout}
        includeMic={includeMic}
        onToggleMic={() => {
          setIncludeMic((prev) => {
            const next = !prev;
            if (next && audioSource === 'none') setAudioSource('local');
            if (!next) setAudioSource('none');
            return next;
          });
        }}
        audioSource={audioSource}
        onChangeAudioSource={(src) => {
          setAudioSource(src);
          setIncludeMic(src !== 'none');
        }}
        hasRemoteMicEnabled={Boolean(remoteCaps?.remoteMicEnabled || hasRemoteAudioTrack)}
        audioLevel={audioLevel}
        micWarning={micWarning}
        facecamConfig={facecamConfig}
        onChangeFacecamConfig={setFacecamConfig}
        cameraActive={cameraActive}
        nativeCameraActive={nativeCameraActive}
        cameraLoading={cameraLoading}
        cameraError={cameraError}
        cameraVideoEl={cameraVideoRef.current}
        onToggleCamera={toggleCamera}
        onStartStopRecording={toggleRecording}
        cameraSource={cameraSource}
        onChangeCameraSource={handleChangeCameraSource}
        remoteCamState={remoteCamState}
        onStartRemoteCamera={startRemoteCameraSession}
        onStopRemoteCamera={stopCamera}
        onApplyManualRemoteAnswer={handleApplyManualRemoteAnswer}
        remoteCaps={remoteCaps}
        remoteStats={remoteStats}
        onSendRemoteControl={handleSendRemoteControl}
        nativeHwCaps={nativeHwCaps}
        onNativeExposure={handleNativeExposure}
        onNativeFocus={handleNativeFocus}
        onNativeZoom={handleNativeZoom}
        onSwitchNativeLens={handleSwitchNativeLens}
      />

      <LiveAudioPopover
        open={audioPopoverOpen}
        onClose={() => setAudioPopoverOpen(false)}
        audioState={audioState}
        recording={recording}
        onSelectTrack={handleSelectMusicTrack}
        onTogglePlayMusic={handleTogglePlayMusic}
        onChangeVolume={(v) => liveAudioStudio.setMusicVolume(v)}
        onToggleAutoDucking={() => liveAudioStudio.setAutoDucking(!audioState.autoDucking)}
        onToggleMonitorLocally={() => liveAudioStudio.setMonitorLocally(!audioState.monitorLocally)}
        onToggleNoiseReduction={handleToggleNoiseReduction}
        onPlaySfx={handlePlaySfx}
      />

      <LiveAudiencePopover
        open={audiencePopoverOpen}
        onClose={() => setAudiencePopoverOpen(false)}
        externalDisplay={externalDisplay}
        hubSnapshot={
          hubSnapshot ??
          (localPoll
            ? {
                ok: false,
                ip: '',
                port: 0,
                token: '',
                stageUrl: '',
                audienceUrl: '',
                handoutUrl: '',
                poll: localPoll,
                questions: [],
              }
            : null)
        }
        hubActive={hubActive}
        onToggleExternalDisplay={handleToggleExternalDisplay}
        onOpenAudienceWindow={openAudienceWindow}
        onToggleAudienceHub={handleToggleAudienceHub}
        onLaunchPoll={handleLaunchPoll}
        onTogglePollShowOnStage={handleTogglePollShowOnStage}
        onTogglePollOpen={handleTogglePollOpen}
        onClearPoll={handleClearPoll}
        onQuestionAction={handleQuestionAction}
        onExportHandoutLocal={handleExportHandoutLocal}
        onNotify={showNotice}
      />

      <LiveHandsFreePopover
        open={handsFreePopoverOpen}
        onClose={() => setHandsFreePopoverOpen(false)}
        handGesturesEnabled={handGesturesEnabled}
        onToggleHandGestures={() => setHandGesturesEnabled((v) => !v)}
        lastGestureLabel={lastGestureLabel}
        cameraActive={cameraActive}
        bluetoothKeysEnabled={bluetoothKeysEnabled}
        onToggleBluetoothKeys={() => setBluetoothKeysEnabled((v) => !v)}
        batterySaverMode={batterySaverMode}
        onToggleBatterySaver={() => setBatterySaverMode((v) => !v)}
        showPaceBar={showPaceBar}
        onTogglePaceBar={() => setShowPaceBar((v) => !v)}
        defaultSlideTargetSec={defaultSlideTargetSec}
        onChangeDefaultSlideTargetSec={setDefaultSlideTargetSec}
      />

      <LiveRtmpPopover
        open={rtmpPopoverOpen}
        onClose={() => setRtmpPopoverOpen(false)}
        settings={rtmpSettings}
        onChangeSettings={handleChangeRtmpSettings}
        status={rtmpStatus}
        onStartStream={() => {
          void handleStartRtmpStream();
        }}
        onStopStream={handleStopRtmpStream}
        validationError={rtmpValidationError}
      />

      <LiveBroadcastPopover
        open={broadcastPopoverOpen}
        onClose={() => setBroadcastPopoverOpen(false)}
        state={broadcastState}
        onChangeState={setBroadcastState}
        onNotify={showNotice}
      />

      {/* Post-Recording Verification, Fast Trim, Jump-Cut IA, Gallery Save & Native Share Modal */}
      {completedRecording && (() => {
        const effectiveDur = Math.max(0.5, previewDurationSec || completedRecording.durationMs / 1000);
        const trimInfo = clampTrimRange(trimStartSec, trimEndSec || effectiveDur, effectiveDur);
        const trimmedLen = Math.max(0.5, trimInfo.endSec - trimInfo.startSec);
        const leftPct = effectiveDur > 0 ? Math.max(0, Math.min(100, (trimInfo.startSec / effectiveDur) * 100)) : 0;
        const widthPct = effectiveDur > 0 ? Math.max(1, Math.min(100 - leftPct, (trimmedLen / effectiveDur) * 100)) : 100;
        const isVertical = completedRecording.aspect === '9:16';
        const willJumpCut = Boolean(
          jumpCutApplyOnExport &&
            jumpCutAnalysis &&
            jumpCutAnalysis.cutCount > 0 &&
            jumpCutAnalysis.keepRanges.length > 0
        );
        const silenceSegments =
          jumpCutAnalysis?.segments.filter((s) => s.kind === 'silence') ?? [];

        return (
          <div
            id="modal-recording-preview"
            className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          >
            <div className="w-full max-w-3xl rounded-2xl bg-[#11141A] border border-white/[0.12] shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
              <div className="px-5 py-3.5 border-b border-white/[0.08] bg-[#0E1117] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-lg bg-[#10B981]/15 border border-[#10B981]/30 flex items-center justify-center text-[#10B981]">
                    <CheckCircle2 className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="text-[14px] font-semibold text-white">
                      Grabación lista para recortar, limpiar silencios o compartir
                    </h3>
                    <p className="text-[11px] text-[#94A3B8]">
                      Guarda directo en Galería (Movies/LuminaSlide) o comparte por WhatsApp, TikTok o Drive
                    </p>
                  </div>
                </div>
                <button
                  disabled={exportBusy !== null}
                  onClick={closeCompletedPreview}
                  className="w-8 h-8 rounded-lg bg-[#181C24] hover:bg-[#222834] text-[#94A3B8] hover:text-white flex items-center justify-center disabled:opacity-40"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto">
                <div className="rounded-xl overflow-hidden bg-black border border-white/[0.1] flex items-center justify-center">
                  <video
                    ref={previewVideoRef}
                    id="recorded-video-player"
                    src={completedRecording.url}
                    controls
                    playsInline
                    preload="metadata"
                    onLoadedMetadata={(e) => {
                      const vid = e.currentTarget;
                      if (Number.isFinite(vid.duration) && vid.duration > 0.5) {
                        const dur = Number(vid.duration.toFixed(2));
                        setPreviewDurationSec(dur);
                        setTrimStartSec((prev) => Math.max(0, Math.min(dur - 0.5, prev)));
                        setTrimEndSec(dur);
                      }
                    }}
                    onTimeUpdate={(e) => {
                      const vid = e.currentTarget;
                      if (!vid.paused && jumpCutPreviewSkip && jumpCutAnalysis?.keepRanges.length) {
                        const jumpTo = findNextJumpCutSeekTime(
                          vid.currentTime,
                          jumpCutAnalysis.keepRanges
                        );
                        if (jumpTo !== null) {
                          const lastEnd =
                            jumpCutAnalysis.keepRanges[jumpCutAnalysis.keepRanges.length - 1].endSec;
                          if (jumpTo >= lastEnd - 0.04) {
                            vid.pause();
                            vid.currentTime = jumpCutAnalysis.keepRanges[0].startSec;
                          } else {
                            vid.currentTime = jumpTo;
                          }
                          return;
                        }
                      }
                      if (
                        trimInfo.isTrimmed &&
                        !vid.paused &&
                        vid.currentTime >= trimInfo.endSec - 0.04
                      ) {
                        vid.pause();
                        vid.currentTime = trimInfo.startSec;
                      }
                    }}
                    className={`w-full bg-black ${isVertical ? 'max-h-[46dvh] w-auto' : 'max-h-[48dvh]'}`}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="px-2.5 py-1 rounded-lg bg-[#181C24] border border-white/[0.08] text-[#E2E8F0] font-mono tabular-nums">
                    Duración: {formatDuration(Math.max(1, Math.round(effectiveDur)))}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#181C24] border border-white/[0.08] text-[#CBD5E1] font-mono">
                    {(completedRecording.blob.size / (1024 * 1024)).toFixed(2)} MB (.
                    {completedRecording.fileExt})
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-lg border inline-flex items-center gap-1 ${
                      isVertical
                        ? 'bg-[#EC4899]/15 border-[#EC4899]/35 text-[#F9A8D4]'
                        : 'bg-[#181C24] border-white/[0.08] text-[#CBD5E1]'
                    }`}
                  >
                    {isVertical ? (
                      <Smartphone className="w-3.5 h-3.5" />
                    ) : (
                      <Monitor className="w-3.5 h-3.5 text-[#D4A853]" />
                    )}
                    {completedRecording.mode === 'screen'
                      ? 'Pantalla / Pestaña'
                      : isVertical
                        ? `Vertical 9:16 · ${completedRecording.width}×${completedRecording.height}`
                        : `Horizontal 16:9 · ${completedRecording.width}×${completedRecording.height}`}
                  </span>
                  {completedRecording.hasAudio ? (
                    <span className="px-2.5 py-1 rounded-lg bg-[#10B981]/15 border border-[#10B981]/30 text-[#34D399] inline-flex items-center gap-1">
                      <Mic className="w-3.5 h-3.5" />
                      {completedRecording.hasMicAudio ? 'Voz grabada' : 'Audio de pestaña'}
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-200 inline-flex items-center gap-1">
                      <MicOff className="w-3.5 h-3.5" />
                      Solo video (sin micrófono)
                    </span>
                  )}
                </div>

                {/* Fast Lossless Clip Trimmer */}
                <div className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[12px] font-semibold text-[#F1F5F9]">
                      <Scissors className="w-3.5 h-3.5 text-[#D4A853]" />
                      <span>Recorte rápido (Inicio / Fin)</span>
                      {trimInfo.isTrimmed && (
                        <span className="px-1.5 py-0.5 rounded bg-[#D4A853]/18 border border-[#D4A853]/40 text-[9.5px] font-mono text-[#F3CF86]">
                          Sin pérdida
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[10.5px] font-mono tabular-nums text-[#CBD5E1]">
                      <span>Inicio: {trimInfo.startSec.toFixed(1)}s</span>
                      <span className="text-[#475569]">·</span>
                      <span>Fin: {trimInfo.endSec.toFixed(1)}s</span>
                      <span className="text-[#475569]">·</span>
                      <span className="text-[#34D399]">Final: {trimmedLen.toFixed(1)}s</span>
                    </div>
                  </div>

                  {/* Visual selected range bar */}
                  <div className="relative h-2 rounded-full bg-[#090B0E] border border-white/[0.06] overflow-hidden">
                    <div
                      className="absolute top-0 bottom-0 rounded-full bg-gradient-to-r from-[#D4A853] to-[#10B981]"
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="space-y-1 text-[10.5px] text-[#94A3B8]">
                      <div className="flex items-center justify-between">
                        <span>Punto de inicio</span>
                        <span className="font-mono text-[#F3CF86]">{trimInfo.startSec.toFixed(1)}s</span>
                      </div>
                      <input
                        id="input-trim-start"
                        type="range"
                        min={0}
                        max={effectiveDur}
                        step={0.1}
                        disabled={exportBusy !== null}
                        value={trimInfo.startSec}
                        onChange={(e) => {
                          const next = Number(e.target.value);
                          const clamped = clampTrimRange(next, trimInfo.endSec, effectiveDur);
                          setTrimStartSec(clamped.startSec);
                          setTrimEndSec(clamped.endSec);
                          if (previewVideoRef.current) {
                            previewVideoRef.current.currentTime = clamped.startSec;
                          }
                        }}
                        className="w-full accent-[#D4A853] h-1.5 cursor-pointer"
                      />
                    </label>

                    <label className="space-y-1 text-[10.5px] text-[#94A3B8]">
                      <div className="flex items-center justify-between">
                        <span>Punto final</span>
                        <span className="font-mono text-[#34D399]">{trimInfo.endSec.toFixed(1)}s</span>
                      </div>
                      <input
                        id="input-trim-end"
                        type="range"
                        min={0}
                        max={effectiveDur}
                        step={0.1}
                        disabled={exportBusy !== null}
                        value={trimInfo.endSec}
                        onChange={(e) => {
                          const next = Number(e.target.value);
                          const clamped = clampTrimRange(trimInfo.startSec, next, effectiveDur);
                          setTrimStartSec(clamped.startSec);
                          setTrimEndSec(clamped.endSec);
                          if (previewVideoRef.current) {
                            previewVideoRef.current.currentTime = Math.max(
                              clamped.startSec,
                              clamped.endSec - 0.1
                            );
                          }
                        }}
                        className="w-full accent-[#10B981] h-1.5 cursor-pointer"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      id="btn-trim-preview"
                      type="button"
                      disabled={exportBusy !== null}
                      onClick={() => {
                        setJumpCutPreviewSkip(false);
                        const vid = previewVideoRef.current;
                        if (!vid) return;
                        vid.currentTime = trimInfo.startSec;
                        void vid.play().catch(() => {});
                      }}
                      className="h-7 px-3 rounded-lg bg-[#0F131A] hover:bg-[#222834] border border-white/[0.1] text-[11px] font-medium text-[#E2E8F0] inline-flex items-center gap-1.5 disabled:opacity-45"
                    >
                      <Play className="w-3 h-3 text-[#D4A853]" />
                      Probar recorte
                    </button>
                    <button
                      id="btn-trim-reset"
                      type="button"
                      disabled={exportBusy !== null || !trimInfo.isTrimmed}
                      onClick={() => {
                        setTrimStartSec(0);
                        setTrimEndSec(effectiveDur);
                        if (previewVideoRef.current) {
                          previewVideoRef.current.currentTime = 0;
                        }
                      }}
                      className="h-7 px-3 rounded-lg bg-[#0F131A] hover:bg-[#222834] border border-white/[0.08] text-[11px] font-medium text-[#94A3B8] hover:text-white inline-flex items-center gap-1.5 disabled:opacity-40"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Restablecer
                    </button>
                  </div>
                </div>

                {/* Jump-Cut IA: Intelligent Silence Remover */}
                <div className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[12px] font-semibold text-[#F1F5F9]">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <span>Jump-Cut IA (Eliminar silencios)</span>
                      {jumpCutAnalysis && jumpCutAnalysis.cutCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-[#10B981]/18 border border-[#10B981]/40 text-[9.5px] font-mono text-[#6EE7B7]">
                          Ahorras {jumpCutAnalysis.totalCutSec.toFixed(1)}s (-{jumpCutAnalysis.savedPct}%) · {jumpCutAnalysis.cutCount} cortes
                        </span>
                      )}
                    </div>
                    <button
                      id="btn-jumpcut-analyze"
                      type="button"
                      disabled={jumpCutAnalyzing || exportBusy !== null}
                      onClick={() => void handleAnalyzeJumpCut()}
                      className="h-7 px-3 rounded-lg bg-[#38BDF8]/18 hover:bg-[#38BDF8]/28 border border-[#38BDF8]/45 text-[11px] font-semibold text-[#7DD3FC] inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {jumpCutAnalyzing ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <SlidersHorizontal className="w-3 h-3" />
                      )}
                      {jumpCutAnalysis ? 'Re-analizar' : 'Analizar silencios'}
                    </button>
                  </div>

                  {/* 3 Presets */}
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['dinamico', 'natural', 'pausas-largas'] as JumpCutPresetId[]).map((pid) => {
                      const preset = JUMP_CUT_PRESETS[pid];
                      const active = jumpCutConfig.presetId === pid;
                      return (
                        <button
                          key={pid}
                          type="button"
                          disabled={jumpCutAnalyzing || exportBusy !== null}
                          onClick={() => {
                            const nextCfg = createJumpCutConfig(pid);
                            setJumpCutConfig(nextCfg);
                            if (jumpCutAnalysis) {
                              void handleAnalyzeJumpCut(nextCfg);
                            }
                          }}
                          className={`px-2 py-1.5 rounded-lg border text-left transition ${
                            active
                              ? 'bg-[#38BDF8]/18 border-[#38BDF8]/60 text-white'
                              : 'bg-[#090B0E] border-white/[0.08] text-[#94A3B8] hover:border-white/[0.2]'
                          }`}
                        >
                          <div className="text-[10.5px] font-semibold">{preset.label}</div>
                          <div className="text-[9px] opacity-75 truncate">{preset.description}</div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Fine Sliders */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[10px] text-[#94A3B8]">
                    <label className="space-y-1">
                      <div className="flex justify-between">
                        <span>Umbral</span>
                        <span className="font-mono text-[#F3CF86]">{jumpCutConfig.thresholdDb} dB</span>
                      </div>
                      <input
                        type="range"
                        min={-50}
                        max={-18}
                        step={1}
                        value={jumpCutConfig.thresholdDb}
                        onChange={(e) =>
                          setJumpCutConfig((prev) => ({
                            ...prev,
                            thresholdDb: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-[#D4A853] h-1.5 cursor-pointer"
                      />
                    </label>
                    <label className="space-y-1">
                      <div className="flex justify-between">
                        <span>Silencio mín.</span>
                        <span className="font-mono text-[#7DD3FC]">{jumpCutConfig.minSilenceSec.toFixed(2)}s</span>
                      </div>
                      <input
                        type="range"
                        min={0.25}
                        max={1.5}
                        step={0.05}
                        value={jumpCutConfig.minSilenceSec}
                        onChange={(e) =>
                          setJumpCutConfig((prev) => ({
                            ...prev,
                            minSilenceSec: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-[#38BDF8] h-1.5 cursor-pointer"
                      />
                    </label>
                    <label className="space-y-1">
                      <div className="flex justify-between">
                        <span>Margen (Padding)</span>
                        <span className="font-mono text-[#34D399]">{jumpCutConfig.paddingSec.toFixed(2)}s</span>
                      </div>
                      <input
                        type="range"
                        min={0.04}
                        max={0.35}
                        step={0.02}
                        value={jumpCutConfig.paddingSec}
                        onChange={(e) =>
                          setJumpCutConfig((prev) => ({
                            ...prev,
                            paddingSec: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-[#10B981] h-1.5 cursor-pointer"
                      />
                    </label>
                  </div>

                  {/* 120-Bar Waveform Timeline */}
                  {jumpCutAnalysis && (
                    <div className="space-y-2.5">
                      <div className="h-12 rounded-lg bg-[#090B0E] border border-white/[0.08] px-1.5 py-1.5 flex items-center gap-[1px]">
                        {jumpCutAnalysis.waveformPeaks.map((pk, idx) => {
                          const barTime = (idx / Math.max(1, jumpCutAnalysis.waveformPeaks.length)) * jumpCutAnalysis.durationSec;
                          const inCutSilence = jumpCutAnalysis.segments.some(
                            (s) =>
                              s.kind === 'silence' &&
                              !s.kept &&
                              barTime >= s.startSec &&
                              barTime <= s.endSec
                          );
                          return (
                            <div
                              key={idx}
                              className={`flex-1 rounded-full transition-colors ${
                                inCutSilence ? 'bg-red-500/45' : 'bg-[#10B981]/85'
                              }`}
                              style={{ height: `${Math.max(12, Math.round(pk * 100))}%` }}
                            />
                          );
                        })}
                      </div>

                      {jumpCutAnalysis.warning && (
                        <div className="text-[10px] text-amber-200 bg-amber-500/12 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
                          {jumpCutAnalysis.warning}
                        </div>
                      )}

                      {silenceSegments.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[9.5px] uppercase tracking-wider text-[#64748B] font-semibold">
                            Pausas detectadas (toca para conservar una pausa dramática)
                          </div>
                          <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                            {silenceSegments.map((seg, i) => (
                              <button
                                key={seg.id}
                                type="button"
                                onClick={() =>
                                  setJumpCutAnalysis((prev) =>
                                    prev ? recomputeJumpCutAfterToggles(prev, seg.id) : prev
                                  )
                                }
                                className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono border transition ${
                                  seg.kept
                                    ? 'bg-[#D4A853]/20 border-[#D4A853]/55 text-[#F3CF86]'
                                    : 'bg-red-500/15 border-red-500/40 text-red-200'
                                }`}
                              >
                                Pausa {i + 1} ({(seg.endSec - seg.startSec).toFixed(1)}s) ·{' '}
                                {seg.kept ? 'Conservar' : 'Cortar'}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <button
                          id="btn-jumpcut-preview"
                          type="button"
                          disabled={exportBusy !== null || jumpCutAnalysis.cutCount === 0}
                          onClick={() => {
                            const vid = previewVideoRef.current;
                            if (!vid) return;
                            setJumpCutPreviewSkip(true);
                            vid.currentTime = jumpCutAnalysis.keepRanges[0]?.startSec ?? 0;
                            void vid.play().catch(() => {});
                          }}
                          className={`h-7 px-3 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 disabled:opacity-40 ${
                            jumpCutPreviewSkip
                              ? 'bg-[#10B981]/20 border-[#10B981]/50 text-[#6EE7B7]'
                              : 'bg-[#0F131A] hover:bg-[#222834] border-white/[0.1] text-[#E2E8F0]'
                          }`}
                        >
                          <Play className="w-3 h-3 text-[#10B981]" />
                          {jumpCutPreviewSkip ? 'Previsualizando sin silencios' : 'Probar sin silencios'}
                        </button>
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-[#E2E8F0] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={jumpCutApplyOnExport}
                            onChange={(e) => setJumpCutApplyOnExport(e.target.checked)}
                            className="accent-[#10B981]"
                          />
                          <span>Aplicar Jump-Cut al exportar</span>
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#0E1117] flex flex-wrap items-center justify-between gap-2">
                <button
                  disabled={exportBusy !== null}
                  onClick={closeCompletedPreview}
                  className="h-9 px-4 rounded-lg bg-[#181C24] hover:bg-[#222834] border border-white/[0.08] text-[12px] font-medium text-[#CBD5E1] hover:text-white disabled:opacity-40"
                >
                  Cerrar y volver
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    id="btn-share-recording"
                    type="button"
                    disabled={exportBusy !== null}
                    onClick={() => void handleExportRecording('share-only')}
                    className="h-9 px-4 rounded-lg bg-[#181C24] hover:bg-[#222834] border border-[#38BDF8]/45 text-[#7DD3FC] text-[12px] font-semibold inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    {exportBusy === 'share' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Share2 className="w-4 h-4" />
                    )}
                    {willJumpCut
                      ? 'Compartir sin silencios'
                      : trimInfo.isTrimmed
                        ? 'Compartir recorte'
                        : 'Compartir'}
                  </button>
                  <button
                    id="btn-save-gallery"
                    type="button"
                    disabled={exportBusy !== null}
                    onClick={() => void handleExportRecording('gallery')}
                    className="h-9 px-5 rounded-lg bg-[#D4A853] hover:bg-[#E3BA68] text-[#090B0E] text-[12px] font-semibold inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    {exportBusy === 'gallery' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    {willJumpCut
                      ? 'Guardar sin silencios en Galería'
                      : trimInfo.isTrimmed
                        ? 'Guardar recorte en Galería'
                        : 'Guardar en Galería'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
