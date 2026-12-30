import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Circle,
  Eye,
  Flashlight,
  FlipHorizontal2,
  Focus,
  Image as ImageIcon,
  Layers,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  Presentation,
  QrCode,
  RefreshCw,
  ScanFace,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Sun,
  Upload,
  UserRound,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  BEAUTY_PRESETS,
  CAMERA_COLOR_FILTERS,
  createBeautyScratchBuffers,
  drawBeautifiedCameraFrame,
  drawProcessedFacecamToContext,
  type BeautyPresetId,
  type CameraBeautySettings,
  type CameraEnginePreference,
  type CameraPerformanceMode,
  type FacecamConfig,
  type FacecamPosition,
  type FacecamShape,
  type PhotoAvatarBgMode,
  type PhotoAvatarConfig,
  type StudioBgPresetId,
  type VirtualBgMode,
} from '../utils/cameraBeauty';
import {
  hideNativeCameraRect,
  isNativeCameraAvailable,
  syncNativeBeautyConfig,
  syncNativeCameraRect,
  type NativeCameraHardwareCapabilities,
} from '../utils/nativeBridge';
import type {
  RemoteBitratePreset,
  RemoteCameraCapabilities,
  RemoteCameraControlCommand,
  RemoteStreamStats,
  SenderBeautyMode,
} from '../services/remoteCameraRtc';
import { STUDIO_BACKGROUNDS } from '../data/studioBackgrounds';
import { aiCameraEngine, type AICameraStatusSnapshot } from '../services/aiCameraEngine';
import {
  DEFAULT_RECORDING_RESOLUTION,
  RECORDING_RESOLUTION_OPTIONS,
  resolveRecordingDimensions,
  resolveRecordingResolutionSpec,
  type RecordingAspect,
  type RecordingAudioSource,
  type RecordingResolution,
  type RecordingSourceMode,
  type VerticalLayoutMode,
} from '../services/videoRecorder';

type StudioTab = 'record' | 'beauty' | 'background' | 'avatar';

export interface RemoteCameraHostUiState {
  status: 'idle' | 'waiting' | 'connected' | 'error';
  qrPayload: string;
  qrSvg: string;
  ip?: string;
  port?: number;
  pin?: string;
  room?: string;
  mode?: 'wifi-lan' | 'web-room' | 'manual';
  manualOffer?: string;
  error?: string;
}

const PERF_MODE_OPTIONS: Array<{ id: CameraPerformanceMode; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'fluid', label: 'Fluido (Sin lag)' },
  { id: 'ultra', label: 'Ultra HD' },
];

const ENGINE_OPTIONS: Array<{ id: CameraEnginePreference; label: string }> = [
  { id: 'native', label: 'CameraX GPU (APK)' },
  { id: 'webgl', label: 'WebGL IA (Fondos)' },
];

const REMOTE_BITRATE_OPTIONS: Array<{ id: RemoteBitratePreset; label: string }> = [
  { id: 'fluid', label: 'Fluido 3.5M' },
  { id: 'hd', label: 'HD 5.5M' },
  { id: 'ultra', label: 'Ultra 7.5M' },
];

const REMOTE_BEAUTY_OPTIONS: Array<{ id: SenderBeautyMode; label: string }> = [
  { id: 'off', label: 'Off' },
  { id: 'b612-warm', label: 'Cálido' },
  { id: 'b612-soft', label: 'Suave' },
];

const AUDIO_SOURCE_OPTIONS: Array<{ id: RecordingAudioSource; label: string }> = [
  { id: 'local', label: 'Este equipo' },
  { id: 'remote', label: 'Tel. remoto' },
  { id: 'both', label: 'Ambos' },
  { id: 'none', label: 'Silencio' },
];

interface CameraBeautyPopoverProps {
  open: boolean;
  onClose: () => void;
  recording: boolean;
  recordingPaused?: boolean;
  onTogglePauseRecording?: () => void;
  recordingMode: RecordingSourceMode;
  onChangeRecordingMode: (mode: RecordingSourceMode) => void;
  recordingAspect?: RecordingAspect;
  onChangeRecordingAspect?: (aspect: RecordingAspect) => void;
  recordingResolution?: RecordingResolution;
  onChangeRecordingResolution?: (resolution: RecordingResolution) => void;
  verticalLayout?: VerticalLayoutMode;
  onChangeVerticalLayout?: (layout: VerticalLayoutMode) => void;
  includeMic: boolean;
  onToggleMic: () => void;
  audioSource?: RecordingAudioSource;
  onChangeAudioSource?: (src: RecordingAudioSource) => void;
  hasRemoteMicEnabled?: boolean;
  audioLevel: number;
  micWarning: string | null;
  facecamConfig: FacecamConfig;
  onChangeFacecamConfig: (updater: (prev: FacecamConfig) => FacecamConfig) => void;
  cameraActive: boolean;
  nativeCameraActive?: boolean;
  cameraLoading: boolean;
  cameraError: string | null;
  cameraVideoEl: HTMLVideoElement | null;
  onToggleCamera: () => void;
  onStartStopRecording: () => void;
  cameraSource?: 'local' | 'remote';
  onChangeCameraSource?: (src: 'local' | 'remote') => void;
  remoteCamState?: RemoteCameraHostUiState;
  onStartRemoteCamera?: () => void;
  onStopRemoteCamera?: () => void;
  onApplyManualRemoteAnswer?: (code: string) => void;
  remoteCaps?: RemoteCameraCapabilities | null;
  remoteStats?: RemoteStreamStats | null;
  onSendRemoteControl?: (cmd: RemoteCameraControlCommand) => void;
  nativeHwCaps?: NativeCameraHardwareCapabilities | null;
  onNativeExposure?: (ev: number) => void;
  onNativeFocus?: (manual: boolean, distance01: number) => void;
  onNativeZoom?: (ratio: number) => void;
  onSwitchNativeLens?: (front: boolean) => void;
}

const SHAPE_OPTIONS: Array<{ id: FacecamShape; label: string }> = [
  { id: 'circle', label: 'Círculo' },
  { id: 'card', label: 'Tarjeta' },
  { id: 'wide', label: '16:9' },
];

const POSITION_OPTIONS: Array<{ id: FacecamPosition; label: string }> = [
  { id: 'top-left', label: 'Sup. Izq' },
  { id: 'top-right', label: 'Sup. Der' },
  { id: 'bottom-left', label: 'Inf. Izq' },
  { id: 'bottom-right', label: 'Inf. Der' },
];

const VERTICAL_LAYOUT_OPTIONS: Array<{ id: VerticalLayoutMode; label: string }> = [
  { id: 'split', label: 'Dividida' },
  { id: 'camera-card', label: 'Cámara Full' },
  { id: 'slide-focus', label: 'Lámina Pro' },
];

export const CameraBeautyPopover: React.FC<CameraBeautyPopoverProps> = ({
  open,
  onClose,
  recording,
  recordingPaused = false,
  onTogglePauseRecording,
  recordingMode,
  onChangeRecordingMode,
  recordingAspect = '16:9',
  onChangeRecordingAspect,
  recordingResolution = DEFAULT_RECORDING_RESOLUTION,
  onChangeRecordingResolution,
  verticalLayout = 'split',
  onChangeVerticalLayout,
  includeMic,
  onToggleMic,
  audioSource,
  onChangeAudioSource,
  hasRemoteMicEnabled = false,
  audioLevel,
  micWarning,
  facecamConfig,
  onChangeFacecamConfig,
  cameraActive,
  nativeCameraActive = false,
  cameraLoading,
  cameraError,
  cameraVideoEl,
  onToggleCamera,
  onStartStopRecording,
  cameraSource = 'local',
  onChangeCameraSource,
  remoteCamState,
  onStartRemoteCamera,
  onStopRemoteCamera,
  onApplyManualRemoteAnswer,
  remoteCaps = null,
  remoteStats = null,
  onSendRemoteControl,
  nativeHwCaps = null,
  onNativeExposure,
  onNativeFocus,
  onNativeZoom,
  onSwitchNativeLens,
}) => {
  const [activeTab, setActiveTab] = useState<StudioTab>('beauty');
  const [compareSplit, setCompareSplit] = useState(false);
  const [manualAnswerInput, setManualAnswerInput] = useState('');
  const [aiStatus, setAiStatus] = useState<AICameraStatusSnapshot>(() =>
    aiCameraEngine.getStatus()
  );
  const previewBoxRef = useRef<HTMLDivElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const customBgInputRef = useRef<HTMLInputElement | null>(null);
  const avatarPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const facecamConfigRef = useRef(facecamConfig);
  facecamConfigRef.current = facecamConfig;
  const compareSplitRef = useRef(compareSplit);
  compareSplitRef.current = compareSplit;
  const isRemoteHdRef = useRef(cameraSource === 'remote');
  isRemoteHdRef.current = cameraSource === 'remote';

  const nativeCapable = isNativeCameraAvailable();
  const avatarEnabled = Boolean(facecamConfig.photoAvatar?.enabled);

  useEffect(() => {
    return aiCameraEngine.subscribeStatus(setAiStatus);
  }, []);

  // Sync native CameraX GPU beauty config when preview is open
  useEffect(() => {
    if (!open || !cameraActive || !nativeCameraActive) return;
    syncNativeBeautyConfig(facecamConfig, compareSplit);
  }, [open, cameraActive, nativeCameraActive, facecamConfig, compareSplit]);

  // Sync native CameraX TextureView rect to the studio popover preview box
  useEffect(() => {
    if (!open || !cameraActive || !nativeCameraActive) return;
    const el = previewBoxRef.current;
    if (!el) return;

    const pushRect = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 4 && r.height > 4) {
        syncNativeCameraRect({
          x: r.left,
          y: r.top,
          w: r.width,
          h: r.height,
          radius: 12,
          visible: true,
          drawBorder: false,
        });
      }
    };

    pushRect();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(pushRect) : null;
    ro?.observe(el);
    window.addEventListener('resize', pushRect);
    window.addEventListener('scroll', pushRect, true);

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', pushRect);
      window.removeEventListener('scroll', pushRect, true);
      hideNativeCameraRect();
    };
  }, [open, cameraActive, nativeCameraActive, activeTab]);

  // Live GPU-filtered, virtual-background, or 2.5D Photo Avatar preview inside the studio panel
  useEffect(() => {
    if (!open || nativeCameraActive || (!avatarEnabled && (!cameraActive || !cameraVideoEl))) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const buffers = createBeautyScratchBuffers();
    let rafId = 0;
    let lastDraw = 0;

    const loop = (now: number) => {
      if (now - lastDraw < 30) {
        rafId = window.requestAnimationFrame(loop);
        return;
      }
      lastDraw = now;

      const cfg = facecamConfigRef.current;
      const isAvatar = Boolean(cfg.photoAvatar?.enabled);
      const isTransparent = isAvatar
        ? cfg.photoAvatar.bgMode === 'transparent' ||
          (cfg.photoAvatar.bgMode === 'virtual-bg' && cfg.virtualBg.mode === 'transparent')
        : cfg.virtualBg.mode === 'transparent';

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (!isTransparent) {
        ctx.fillStyle = '#090B0E';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      const processed = aiCameraEngine.processFrame(
        cameraVideoEl,
        cfg,
        isRemoteHdRef.current
      );
      if (processed) {
        drawProcessedFacecamToContext(
          ctx,
          processed,
          { x: 0, y: 0, w: canvas.width, h: canvas.height, radius: 12 },
          {
            transparentCutout: isTransparent,
            drawFrameBorder: false,
          }
        );

        // Privacy invariant: NEVER draw raw camera A/B split while Photo Avatar mode is ON
        if (
          !isAvatar &&
          compareSplitRef.current &&
          cameraVideoEl &&
          cameraVideoEl.videoWidth > 0 &&
          cameraVideoEl.videoHeight > 0
        ) {
          const halfW = Math.round(canvas.width / 2);
          const targetRatio = canvas.width / canvas.height;
          const srcRatio = cameraVideoEl.videoWidth / cameraVideoEl.videoHeight;
          let sx = 0;
          let sy = 0;
          let sw = cameraVideoEl.videoWidth;
          let sh = cameraVideoEl.videoHeight;
          if (srcRatio > targetRatio) {
            sw = cameraVideoEl.videoHeight * targetRatio;
            sx = (cameraVideoEl.videoWidth - sw) / 2;
          } else {
            sh = cameraVideoEl.videoWidth / targetRatio;
            sy = (cameraVideoEl.videoHeight - sh) / 2;
          }

          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, halfW, canvas.height);
          ctx.clip();
          if (cfg.mirror) {
            ctx.translate(canvas.width, 0);
            ctx.scale(-1, 1);
          }
          ctx.drawImage(cameraVideoEl, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
          ctx.restore();

          ctx.save();
          ctx.strokeStyle = 'rgba(212, 168, 83, 0.9)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(halfW + 0.5, 0);
          ctx.lineTo(halfW + 0.5, canvas.height);
          ctx.stroke();
          ctx.restore();
        }
      } else if (!isAvatar && cameraVideoEl) {
        drawBeautifiedCameraFrame(
          ctx,
          cameraVideoEl,
          { x: 0, y: 0, w: canvas.width, h: canvas.height, radius: 12 },
          cfg,
          buffers,
          { drawFrameBorder: false }
        );
      }
      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [open, cameraActive, nativeCameraActive, cameraVideoEl, activeTab, avatarEnabled, facecamConfig.photoAvatar?.photoDataUrl]);

  if (!open) return null;

  const updateBeauty = (patch: Partial<CameraBeautySettings>) => {
    onChangeFacecamConfig((prev) => ({
      ...prev,
      beauty: {
        ...prev.beauty,
        ...patch,
      },
    }));
  };

  const applyPreset = (presetId: BeautyPresetId) => {
    const preset = BEAUTY_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onChangeFacecamConfig((prev) => ({
      ...prev,
      beauty: {
        presetId: preset.id,
        ...preset.settings,
      },
    }));
  };

  const setVirtualBgMode = (mode: VirtualBgMode) => {
    if (mode !== 'none') {
      aiCameraEngine.ensureSegmenterLoaded();
    }
    onChangeFacecamConfig((prev) => ({
      ...prev,
      virtualBg: {
        ...prev.virtualBg,
        mode,
      },
    }));
  };

  const selectStudioBgPreset = (presetId: StudioBgPresetId) => {
    aiCameraEngine.ensureSegmenterLoaded();
    onChangeFacecamConfig((prev) => ({
      ...prev,
      virtualBg: {
        ...prev.virtualBg,
        mode: 'preset',
        presetId,
      },
    }));
  };

  const handleCustomBgUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : null;
      if (!dataUrl) return;
      aiCameraEngine.ensureSegmenterLoaded();
      onChangeFacecamConfig((prev) => ({
        ...prev,
        virtualBg: {
          ...prev.virtualBg,
          mode: 'custom',
          customImageUrl: dataUrl,
        },
      }));
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const updatePhotoAvatar = (patch: Partial<PhotoAvatarConfig>) => {
    onChangeFacecamConfig((prev) => {
      const nextAvatar: PhotoAvatarConfig = {
        ...prev.photoAvatar,
        ...patch,
      };
      return {
        ...prev,
        enabled: patch.enabled ? true : prev.enabled,
        photoAvatar: nextAvatar,
      };
    });
  };

  const handleAvatarPhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : null;
      if (!dataUrl) return;
      const img = new Image();
      img.onload = () => {
        const maxDim = 768;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(2, Math.round((img.naturalWidth || 1) * scale));
        const h = Math.max(2, Math.round((img.naturalHeight || 1) * scale));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = c.toDataURL('image/jpeg', 0.88);
        setCompareSplit(false);
        updatePhotoAvatar({ photoDataUrl: compressed, enabled: true });
        void aiCameraEngine.preparePhotoAvatar(compressed, facecamConfig.photoAvatar.removePhotoBg);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleCaptureAvatarFromCamera = () => {
    if (!cameraVideoEl || cameraVideoEl.readyState < 2 || !cameraVideoEl.videoWidth) return;
    const maxDim = 768;
    const scale = Math.min(1, maxDim / Math.max(cameraVideoEl.videoWidth, cameraVideoEl.videoHeight));
    const w = Math.max(2, Math.round(cameraVideoEl.videoWidth * scale));
    const h = Math.max(2, Math.round(cameraVideoEl.videoHeight * scale));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    if (facecamConfig.mirror) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(cameraVideoEl, 0, 0, w, h);
    const compressed = c.toDataURL('image/jpeg', 0.88);
    setCompareSplit(false);
    updatePhotoAvatar({ photoDataUrl: compressed, enabled: true });
    void aiCameraEngine.preparePhotoAvatar(compressed, facecamConfig.photoAvatar.removePhotoBg);
  };

  const beauty = facecamConfig.beauty;
  const vbg = facecamConfig.virtualBg;
  const avatar = facecamConfig.photoAvatar;

  return (
    <div
      id="panel-camera-studio"
      className="fixed top-[58px] right-3 z-[60] w-[min(436px,calc(100vw-24px))] max-h-[calc(100dvh-74px)] rounded-2xl bg-[#11141A]/98 backdrop-blur-xl border border-white/[0.12] shadow-[0_24px_70px_rgba(0,0,0,0.78)] flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-white/[0.08] bg-[#0E1117] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#D4A853]/15 border border-[#D4A853]/30 flex items-center justify-center text-[#D4A853] shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[13px] font-semibold text-[#F1F5F9] truncate">
              Estudio de Cámara IA y Grabación
            </h3>
            <p className="text-[10px] text-[#94A3B8] truncate">
              Belleza Facial GPU · Fondos Realistas IA · Escena y Pantalla
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          aria-label="Cerrar panel de cámara"
          className="w-7 h-7 rounded-lg bg-[#181C24] hover:bg-[#222834] text-[#94A3B8] hover:text-white flex items-center justify-center shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Persistent Compact Camera Bar & Live Preview */}
      <div className="px-4 pt-3 pb-2.5 bg-[#0C0F14] border-b border-white/[0.07] space-y-2">
        {onChangeCameraSource && (
          <div className="grid grid-cols-2 gap-1 bg-[#141821] p-1 rounded-xl border border-white/[0.07]">
            <button
              id="btn-source-local"
              type="button"
              onClick={() => onChangeCameraSource('local')}
              className={`h-7 rounded-lg text-[10.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                cameraSource === 'local'
                  ? 'bg-[#D4A853]/20 text-[#F3CF86] border border-[#D4A853]/55'
                  : 'text-[#94A3B8] hover:text-white border border-transparent'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              Cámara local
            </button>
            <button
              id="btn-source-remote"
              type="button"
              onClick={() => onChangeCameraSource('remote')}
              className={`h-7 rounded-lg text-[10.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                cameraSource === 'remote'
                  ? 'bg-[#10B981]/20 text-[#6EE7B7] border border-[#10B981]/55'
                  : 'text-[#94A3B8] hover:text-white border border-transparent'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              Otro teléfono (QR)
            </button>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {cameraActive ? (
              <Camera className="w-4 h-4 text-[#D4A853] shrink-0" />
            ) : (
              <CameraOff className="w-4 h-4 text-[#64748B] shrink-0" />
            )}
            <span className="text-[11.5px] font-medium text-[#F1F5F9] truncate">
              {cameraActive
                ? cameraSource === 'remote'
                  ? 'Teléfono remoto en vivo'
                  : 'Cámara en vivo activa'
                : cameraSource === 'remote'
                  ? 'Vincular cámara de otro teléfono'
                  : 'Cámara del presentador apagada'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {cameraActive && !avatarEnabled && (
              <button
                id="btn-beauty-compare-split"
                type="button"
                onClick={() => setCompareSplit((prev) => !prev)}
                className={`h-7 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 border transition ${
                  compareSplit
                    ? 'bg-[#D4A853]/20 text-[#F3CF86] border-[#D4A853]/65'
                    : 'bg-[#181C24] text-[#E2E8F0] border-white/15 hover:border-[#D4A853]/50'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                {compareSplit ? 'A/B activo' : 'Antes / Después'}
              </button>
            )}
            {cameraSource === 'local' ? (
              <button
                id="btn-studio-toggle-camera"
                disabled={cameraLoading}
                onClick={onToggleCamera}
                className={`h-7 px-3 rounded-lg text-[11px] font-semibold border transition shrink-0 ${
                  cameraActive
                    ? 'bg-[#D4A853] text-[#090B0E] border-[#D4A853]'
                    : 'bg-[#181C24] text-[#E2E8F0] border-white/15 hover:border-[#D4A853]/60'
                }`}
              >
                {cameraLoading ? 'Iniciando...' : cameraActive ? 'Apagar' : 'Activar cámara'}
              </button>
            ) : remoteCamState?.status === 'waiting' || remoteCamState?.status === 'connected' ? (
              <button
                id="btn-studio-stop-remote"
                type="button"
                onClick={onStopRemoteCamera}
                className="h-7 px-3 rounded-lg text-[11px] font-semibold border bg-red-500/20 text-red-200 border-red-400/50 hover:bg-red-500/30 transition shrink-0"
              >
                Desconectar
              </button>
            ) : (
              <button
                id="btn-studio-start-remote"
                type="button"
                disabled={cameraLoading}
                onClick={onStartRemoteCamera}
                className="h-7 px-3 rounded-lg text-[11px] font-semibold border bg-[#10B981] text-[#051812] border-[#10B981] hover:bg-[#12CC8E] transition shrink-0"
              >
                Generar QR
              </button>
            )}
          </div>
        </div>

        {(cameraError || remoteCamState?.error) && (
          <p className="text-[10px] text-red-300 bg-red-500/10 border border-red-500/25 rounded-lg px-2.5 py-1.5">
            {cameraSource === 'remote' ? remoteCamState?.error || cameraError : cameraError}
          </p>
        )}

        {/* Remote Phone QR Pairing Card (shown until WebRTC video connects) */}
        {cameraSource === 'remote' && !cameraActive && (
          <div className="rounded-xl bg-[#11151E] border border-[#10B981]/30 p-3 space-y-2.5">
            {remoteCamState?.status === 'waiting' ? (
              <>
                <div className="flex items-start gap-3">
                  {remoteCamState.qrSvg ? (
                    <div
                      className="w-[126px] h-[126px] rounded-xl bg-white p-1.5 shrink-0 shadow-lg [&>svg]:w-full [&>svg]:h-full"
                      dangerouslySetInnerHTML={{ __html: remoteCamState.qrSvg }}
                    />
                  ) : (
                    <div className="w-[96px] h-[96px] rounded-xl bg-[#090B0E] border border-white/10 flex items-center justify-center text-[#64748B] shrink-0">
                      <QrCode className="w-8 h-8" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#34D399]">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse" />
                      Esperando otro teléfono…
                    </div>

                    {remoteCamState.mode === 'wifi-lan' && remoteCamState.ip && (
                      <div className="rounded-lg bg-[#090B0E] border border-white/10 px-2.5 py-1.5 space-y-0.5">
                        <div className="text-[9.5px] text-[#94A3B8]">IP Wi-Fi</div>
                        <div className="text-[13px] font-mono font-bold text-white tracking-wide">
                          {remoteCamState.ip}
                        </div>
                        <div className="flex items-center justify-between pt-0.5 border-t border-white/[0.07]">
                          <span className="text-[9.5px] text-[#94A3B8]">PIN</span>
                          <span className="text-[14px] font-mono font-bold text-[#D4A853] tracking-[0.18em]">
                            {remoteCamState.pin}
                          </span>
                        </div>
                      </div>
                    )}

                    {remoteCamState.mode === 'web-room' && remoteCamState.room && (
                      <div className="rounded-lg bg-[#090B0E] border border-white/10 px-2.5 py-1.5">
                        <div className="text-[9.5px] text-[#94A3B8]">Sala Web</div>
                        <div className="text-[14px] font-mono font-bold text-[#D4A853] tracking-widest">
                          {remoteCamState.room}
                        </div>
                      </div>
                    )}

                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={onStartRemoteCamera}
                        className="h-6 px-2 rounded-md bg-[#181C24] border border-white/12 text-[9.5px] font-medium text-[#CBD5E1] inline-flex items-center gap-1 hover:border-[#D4A853]/50"
                      >
                        <RefreshCw className="w-2.5 h-2.5" />
                        Nuevo QR
                      </button>
                      <button
                        type="button"
                        onClick={onStopRemoteCamera}
                        className="h-6 px-2 rounded-md bg-[#181C24] border border-white/12 text-[9.5px] font-medium text-[#94A3B8] hover:text-white"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                </div>

                <p className="text-[10px] text-[#94A3B8] leading-snug">
                  Abre LuminaSlide en el otro teléfono → toca <strong className="text-[#F3CF86]">Cám. Remota</strong> → escanea este QR o ingresa la IP y el PIN.
                </p>

                {remoteCamState.mode === 'manual' && remoteCamState.manualOffer && (
                  <div className="space-y-1.5 pt-1 border-t border-white/[0.08]">
                    <div className="text-[9.5px] text-[#94A3B8]">
                      Modo manual (sin servidor LAN/API): copia la respuesta del otro dispositivo.
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={manualAnswerInput}
                        onChange={(e) => setManualAnswerInput(e.target.value)}
                        placeholder="Pega código Answer…"
                        className="flex-1 h-7 px-2 rounded bg-[#090B0E] border border-white/15 text-[10px] text-white outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (manualAnswerInput.trim()) {
                            onApplyManualRemoteAnswer?.(manualAnswerInput.trim());
                            setManualAnswerInput('');
                          }
                        }}
                        className="h-7 px-2.5 rounded bg-[#10B981] text-[#051812] text-[10px] font-semibold"
                      >
                        Enlazar
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-[11px] font-semibold text-[#F1F5F9]">
                    Usa la cámara trasera de otro teléfono (Wi-Fi HD)
                  </div>
                  <div className="text-[9.5px] text-[#94A3B8]">
                    Emparejamiento local por QR · Sin servidores externos · Con Beauty IA y fondos
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onStartRemoteCamera}
                  className="h-8 px-3 rounded-lg bg-[#10B981] hover:bg-[#12CC8E] text-[#051812] text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  Mostrar QR
                </button>
              </div>
            )}
          </div>
        )}

        {(cameraActive || (avatarEnabled && Boolean(avatar.photoDataUrl))) && (
          <div className="space-y-1.5">
            <div
              ref={previewBoxRef}
              className="relative rounded-xl overflow-hidden bg-[#090B0E] border border-white/[0.1] aspect-[16/9]"
            >
              {!nativeCameraActive && (
                <>
                  <canvas
                    ref={previewCanvasRef}
                    width={400}
                    height={225}
                    className={`w-full h-full object-cover ${
                      avatarEnabled
                        ? avatar.bgMode === 'transparent' ||
                          (avatar.bgMode === 'virtual-bg' && vbg.mode === 'transparent')
                          ? 'transparency-grid'
                          : ''
                        : vbg.mode === 'transparent'
                          ? 'transparency-grid'
                          : ''
                    }`}
                  />
                  <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                    {avatarEnabled ? (
                      <>
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-semibold bg-[#D4A853]/25 text-[#F3CF86] border border-[#D4A853]/55 backdrop-blur-sm">
                          AVATAR 2.5D · CÁMARA OCULTA
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9px] font-semibold backdrop-blur-sm border ${
                            aiStatus.photoAvatarDemoActive
                              ? 'bg-[#A78BFA]/30 text-[#DDD6FE] border-[#A78BFA]/60'
                              : aiStatus.photoAvatarTrackingFace || aiStatus.photoAvatarVoiceLevel > 0.04
                                ? 'bg-[#10B981]/25 text-[#6EE7B7] border-[#10B981]/50'
                                : 'bg-black/70 text-[#CBD5E1] border-white/20'
                          }`}
                        >
                          {aiStatus.photoAvatarDemoActive
                            ? 'Probando boca y gestos'
                            : aiStatus.photoAvatarTrackingFace
                              ? 'Rastreando gestos + voz'
                              : aiStatus.photoAvatarVoiceLevel > 0.04
                                ? 'Boca activa por voz'
                                : aiStatus.photoAvatarStatus === 'preparing'
                                  ? 'Ajustando rostro IA…'
                                  : 'Voz y respiración activos'}
                        </span>
                      </>
                    ) : (
                      <>
                        {cameraSource === 'remote' && remoteCamState?.status === 'connected' && (
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-semibold bg-[#10B981]/25 text-[#6EE7B7] border border-[#10B981]/50 backdrop-blur-sm">
                            {remoteStats && remoteStats.width > 0
                              ? `Remota · ${remoteStats.width}×${remoteStats.height}${
                                  remoteStats.fps > 0 ? ` · ${remoteStats.fps}fps` : ''
                                }${
                                  remoteStats.bitrateMbps > 0
                                    ? ` · ${remoteStats.bitrateMbps.toFixed(1)} Mbps`
                                    : ''
                                }`
                              : 'Teléfono remoto · Wi-Fi Pro'}
                          </span>
                        )}
                        {cameraSource === 'remote' &&
                          remoteCaps &&
                          (remoteCaps.senderBeauty !== 'off' ||
                            remoteCaps.senderColorFilter !== 'none') && (
                            <span className="px-2 py-0.5 rounded-full text-[9px] font-semibold bg-[#D4A853]/25 text-[#F3CF86] border border-[#D4A853]/55 backdrop-blur-sm">
                              B612 en emisor
                            </span>
                          )}
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-semibold bg-black/70 text-[#D4A853] border border-[#D4A853]/35 backdrop-blur-sm">
                          {BEAUTY_PRESETS.find((p) => p.id === beauty.presetId)?.name || 'Personalizado'}
                        </span>
                        {vbg.mode !== 'none' && (
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-semibold bg-black/70 text-[#38BDF8] border border-[#38BDF8]/35 backdrop-blur-sm">
                            {vbg.mode === 'blur'
                              ? 'Fondo DSLR'
                              : vbg.mode === 'transparent'
                                ? 'Sin fondo (Silueta)'
                                : vbg.mode === 'custom'
                                  ? 'Fondo propio'
                                  : STUDIO_BACKGROUNDS.find((b) => b.id === vbg.presetId)?.name || 'Fondo IA'}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                  {!avatarEnabled && compareSplit && (
                    <>
                      <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded text-[9px] font-semibold bg-black/70 text-[#E2E8F0] border border-white/15 pointer-events-none">
                        Original
                      </span>
                      <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded text-[9px] font-semibold bg-black/70 text-[#D4A853] border border-[#D4A853]/35 pointer-events-none">
                        Beauty IA
                      </span>
                    </>
                  )}
                  {avatarEnabled && Boolean(avatar.photoDataUrl) && (
                    <div className="absolute bottom-2 inset-x-2 flex items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-black/65 border border-white/15 backdrop-blur-sm">
                        <Mic className="w-3 h-3 text-[#6EE7B7] shrink-0" />
                        <div className="w-14 h-1.5 rounded-full bg-white/15 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#10B981] to-[#F3CF86] transition-[width] duration-75"
                            style={{
                              width: `${Math.min(
                                100,
                                Math.round(
                                  (aiStatus.photoAvatarDemoActive
                                    ? 0.72
                                    : aiStatus.photoAvatarVoiceLevel) * 100
                                )
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                      <button
                        id="btn-avatar-preview-test"
                        type="button"
                        onClick={() => aiCameraEngine.triggerDemoSpeech(4200)}
                        className={`h-6 px-2.5 rounded-lg text-[10px] font-semibold inline-flex items-center gap-1 border backdrop-blur-sm transition ${
                          aiStatus.photoAvatarDemoActive
                            ? 'bg-[#A78BFA] text-[#090B0E] border-[#A78BFA]'
                            : 'bg-black/75 text-[#F3CF86] border-[#D4A853]/55 hover:bg-[#D4A853]/20'
                        }`}
                      >
                        <Play className="w-2.5 h-2.5" />
                        {aiStatus.photoAvatarDemoActive ? 'Detener' : 'Probar boca'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
            {nativeCameraActive && (
              <div className="flex items-center justify-between px-1 text-[9.5px] text-[#94A3B8]">
                <span className="text-[#D4A853] font-medium">
                  {BEAUTY_PRESETS.find((p) => p.id === beauty.presetId)?.name || 'Personalizado'}
                </span>
                <span>
                  {compareSplit ? 'Izq: Original · Der: Beauty GPU' : 'Vista nativa CameraX GPU'}
                </span>
              </div>
            )}
          </div>
        )}

        {/* 4 Studio Tabs */}
        <div className="grid grid-cols-4 gap-1 bg-[#141821] p-1 rounded-xl border border-white/[0.07]">
          <button
            id="tab-studio-beauty"
            onClick={() => setActiveTab('beauty')}
            className={`h-7 rounded-lg text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 transition ${
              activeTab === 'beauty'
                ? 'bg-[#D4A853] text-[#090B0E]'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Belleza</span>
          </button>
          <button
            id="tab-studio-background"
            onClick={() => setActiveTab('background')}
            className={`h-7 rounded-lg text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 transition ${
              activeTab === 'background'
                ? 'bg-[#38BDF8] text-[#090B0E]'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5 shrink-0" />
            <span>Fondos</span>
          </button>
          <button
            id="tab-studio-avatar"
            onClick={() => setActiveTab('avatar')}
            className={`h-7 rounded-lg text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 transition ${
              activeTab === 'avatar'
                ? 'bg-[#A78BFA] text-[#090B0E]'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            <UserRound className="w-3.5 h-3.5 shrink-0" />
            <span>Avatar</span>
          </button>
          <button
            id="tab-studio-record"
            onClick={() => setActiveTab('record')}
            className={`h-7 rounded-lg text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 transition ${
              activeTab === 'record'
                ? 'bg-[#10B981] text-[#090B0E]'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            <Monitor className="w-3.5 h-3.5 shrink-0" />
            <span>Grabar</span>
          </button>
        </div>
      </div>

      {/* Scrollable Tab Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
        {/* TAB 1: PRO AI BEAUTY */}
        {activeTab === 'beauty' && (
          <div className="space-y-3.5">
            <div className="rounded-xl bg-[#181C24] border border-white/[0.08] p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-2 min-w-0">
                  <Eye className="w-4 h-4 text-[#D4A853] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-[#F1F5F9]">
                      {nativeCameraActive
                        ? 'Motor Nativo CameraX + OpenGL ES 2.0'
                        : 'Motor Editorial GPU + Malla Facial 468 pts'}
                    </div>
                    <div className="text-[9.5px] text-[#94A3B8]">
                      Separación de frecuencias, anti-brillo y ojos nítidos
                    </div>
                  </div>
                </div>
                <span
                  className={`text-[9.5px] font-semibold px-2 py-0.5 rounded-full shrink-0 border ${
                    nativeCameraActive || aiStatus.faceMeshStatus === 'ready'
                      ? 'bg-[#10B981]/15 text-[#34D399] border-[#10B981]/35'
                      : aiStatus.faceMeshStatus === 'loading'
                        ? 'bg-[#D4A853]/15 text-[#F3CF86] border-[#D4A853]/35'
                        : 'bg-white/5 text-[#CBD5E1] border-white/10'
                  }`}
                >
                  {nativeCameraActive
                    ? 'CameraX GPU · Nativo'
                    : `${
                        aiStatus.faceMeshStatus === 'ready'
                          ? 'IA 468 pts'
                          : aiStatus.faceMeshStatus === 'loading'
                            ? 'Cargando IA…'
                            : 'GPU Activo'
                      } · ${aiStatus.effectiveMode === 'fluid' ? 'Fluido' : 'Ultra'}${
                        aiStatus.offlineModelsReady ? ' · Offline' : ''
                      }`}
                </span>
              </div>

              {nativeCapable && (
                <div className="grid grid-cols-2 gap-1 bg-[#10141C] p-1 rounded-lg border border-white/[0.06]">
                  {ENGINE_OPTIONS.map((opt) => {
                    const selected = facecamConfig.cameraEnginePreference === opt.id;
                    return (
                      <button
                        key={opt.id}
                        id={`btn-engine-${opt.id}`}
                        type="button"
                        onClick={() =>
                          onChangeFacecamConfig((prev) => ({
                            ...prev,
                            cameraEnginePreference: opt.id,
                          }))
                        }
                        className={`h-6 rounded-md text-[10px] font-semibold transition ${
                          selected
                            ? 'bg-[#10B981]/20 text-[#6EE7B7] border border-[#10B981]/50'
                            : 'text-[#94A3B8] hover:text-white border border-transparent'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-3 gap-1 bg-[#10141C] p-1 rounded-lg border border-white/[0.06]">
                {PERF_MODE_OPTIONS.map((opt) => {
                  const selected = facecamConfig.performanceMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      id={`btn-perf-${opt.id}`}
                      type="button"
                      onClick={() =>
                        onChangeFacecamConfig((prev) => ({
                          ...prev,
                          performanceMode: opt.id,
                        }))
                      }
                      className={`h-6 rounded-md text-[10px] font-semibold transition ${
                        selected
                          ? 'bg-[#D4A853]/22 text-[#F3CF86] border border-[#D4A853]/55'
                          : 'text-[#94A3B8] hover:text-white border border-transparent'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <button
                id="btn-toggle-auto-frame-beauty"
                type="button"
                onClick={() =>
                  onChangeFacecamConfig((prev) => ({
                    ...prev,
                    autoFrame: !prev.autoFrame,
                  }))
                }
                className={`w-full h-8 px-2.5 rounded-lg border text-[10.5px] font-semibold flex items-center justify-between transition ${
                  facecamConfig.autoFrame
                    ? 'bg-[#38BDF8]/18 border-[#38BDF8]/60 text-[#7DD3FC]'
                    : 'bg-[#10141C] border-white/[0.08] text-[#CBD5E1] hover:border-white/20'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <ScanFace className="w-3.5 h-3.5 shrink-0" />
                  Auto-encuadre IA (Center Stage)
                </span>
                <span
                  className={`text-[9.5px] px-1.5 py-0.5 rounded font-mono ${
                    facecamConfig.autoFrame
                      ? 'bg-[#38BDF8]/25 text-[#BAE6FD]'
                      : 'bg-white/5 text-[#94A3B8]'
                  }`}
                >
                  {facecamConfig.autoFrame ? 'ACTIVO' : 'OFF'}
                </span>
              </button>
            </div>

            {/* Beauty Presets */}
            <div className="grid grid-cols-2 gap-1.5">
              {BEAUTY_PRESETS.map((preset) => {
                const active = beauty.presetId === preset.id;
                const isOriginal = preset.id === 'original';
                return (
                  <button
                    key={preset.id}
                    id={`btn-beauty-preset-${preset.id}`}
                    onClick={() => applyPreset(preset.id)}
                    className={`p-2.5 rounded-xl border text-left transition ${
                      active
                        ? 'bg-[#D4A853]/16 border-[#D4A853]/65 text-white'
                        : 'bg-[#181C24] border-white/[0.08] text-[#CBD5E1] hover:border-white/20'
                    }`}
                  >
                    <div className="text-[11.5px] font-semibold leading-tight">{preset.name}</div>
                    <div className="text-[9.5px] text-[#94A3B8] leading-snug mt-0.5">
                      {preset.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Modern Color Filters (B612 / Editorial — no Cyberpunk/Retro) */}
            <div className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#F1F5F9]">
                  Filtros de color modernos (B612)
                </span>
                <span className="text-[9.5px] text-[#D4A853] font-medium">
                  {CAMERA_COLOR_FILTERS.find((f) => f.id === beauty.colorFilter)?.name || 'Original'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {CAMERA_COLOR_FILTERS.map((flt) => {
                  const active = beauty.colorFilter === flt.id;
                  return (
                    <button
                      key={flt.id}
                      id={`btn-color-filter-${flt.id}`}
                      type="button"
                      onClick={() => updateBeauty({ colorFilter: flt.id })}
                      className={`px-2 py-1.5 rounded-lg border text-left transition flex items-center gap-2 ${
                        active
                          ? 'bg-[#D4A853]/18 border-[#D4A853]/70 text-white'
                          : 'bg-[#10141C] border-white/[0.07] text-[#CBD5E1] hover:border-white/20'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-white/25 shrink-0"
                        style={{ backgroundColor: flt.swatch }}
                      />
                      <div className="min-w-0">
                        <div className="text-[10.5px] font-semibold leading-tight truncate">
                          {flt.name}
                        </div>
                        <div className="text-[8.5px] text-[#94A3B8] truncate">{flt.subtitle}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
              {beauty.colorFilter !== 'none' && (
                <SliderRow
                  label="Intensidad del filtro"
                  valueLabel={`${beauty.filterIntensity}%`}
                  min={0}
                  max={100}
                  value={beauty.filterIntensity}
                  onChange={(v) => updateBeauty({ filterIntensity: v })}
                />
              )}
            </div>

            {/* Pro Hardware Controls: Remote Phone (via RTCDataChannel) or Native CameraX */}
            {cameraSource === 'remote' &&
              cameraActive &&
              remoteCaps &&
              onSendRemoteControl && (
                <div className="rounded-xl bg-[#181C24] border border-[#10B981]/35 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#6EE7B7]">
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      Control Pro remoto (en vivo)
                    </span>
                    {remoteStats && remoteStats.width > 0 && (
                      <span className="text-[9.5px] font-mono text-[#94A3B8]">
                        {remoteStats.width}×{remoteStats.height} · {remoteStats.bitrateMbps.toFixed(1)}M
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onSendRemoteControl({
                          type: 'switchFacing',
                          facing: remoteCaps.facingMode === 'environment' ? 'user' : 'environment',
                        })
                      }
                      className="h-7 rounded-lg bg-[#10141C] border border-white/12 text-[10px] font-semibold text-[#E2E8F0] inline-flex items-center justify-center gap-1"
                    >
                      <FlipHorizontal2 className="w-3 h-3 text-[#D4A853]" />
                      {remoteCaps.facingMode === 'environment' ? 'Frontal' : 'Trasera'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onSendRemoteControl({ type: 'setQuality', hd: !remoteCaps.hd })
                      }
                      className={`h-7 rounded-lg border text-[10px] font-semibold ${
                        remoteCaps.hd
                          ? 'bg-[#D4A853]/20 border-[#D4A853]/60 text-[#F3CF86]'
                          : 'bg-[#10141C] border-white/12 text-[#CBD5E1]'
                      }`}
                    >
                      {remoteCaps.hd ? '1080p HD' : '720p'}
                    </button>
                    <button
                      type="button"
                      disabled={!remoteCaps.torchSupported}
                      onClick={() =>
                        onSendRemoteControl({ type: 'setTorch', on: !remoteCaps.torchOn })
                      }
                      className={`h-7 rounded-lg border text-[10px] font-semibold inline-flex items-center justify-center gap-1 disabled:opacity-40 ${
                        remoteCaps.torchOn
                          ? 'bg-amber-400/25 border-amber-300 text-amber-200'
                          : 'bg-[#10141C] border-white/12 text-[#CBD5E1]'
                      }`}
                    >
                      <Flashlight className="w-3 h-3" />
                      {remoteCaps.torchOn ? 'Luz ON' : 'Linterna'}
                    </button>
                    <button
                      id="btn-remote-mic-toggle"
                      type="button"
                      onClick={() =>
                        onSendRemoteControl({
                          type: 'setRemoteMic',
                          enabled: !remoteCaps.remoteMicEnabled,
                        })
                      }
                      className={`h-7 rounded-lg border text-[10px] font-semibold inline-flex items-center justify-center gap-1 ${
                        remoteCaps.remoteMicEnabled
                          ? 'bg-[#10B981]/22 border-[#10B981]/60 text-[#6EE7B7]'
                          : 'bg-[#10141C] border-white/12 text-[#CBD5E1]'
                      }`}
                    >
                      {remoteCaps.remoteMicEnabled ? (
                        <Mic className="w-3 h-3" />
                      ) : (
                        <MicOff className="w-3 h-3" />
                      )}
                      {remoteCaps.remoteMicEnabled ? 'Mic. Remoto ON' : 'Mic. Remoto'}
                    </button>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[9.5px] text-[#94A3B8]">Bitrate WebRTC Pro</span>
                    <div className="grid grid-cols-3 gap-1">
                      {REMOTE_BITRATE_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            onSendRemoteControl({ type: 'setBitrate', preset: opt.id })
                          }
                          className={`h-6 rounded-md text-[9.5px] font-semibold border ${
                            remoteCaps.bitratePreset === opt.id
                              ? 'bg-[#10B981]/20 border-[#10B981]/55 text-[#6EE7B7]'
                              : 'bg-[#10141C] border-white/10 text-[#94A3B8]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[9.5px] text-[#94A3B8]">
                      B612 en teléfono emisor
                    </span>
                    <div className="grid grid-cols-3 gap-1">
                      {REMOTE_BEAUTY_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            onSendRemoteControl({
                              type: 'setSenderBeauty',
                              mode: opt.id,
                              colorFilter:
                                opt.id === 'off' ? 'none' : beauty.colorFilter,
                            })
                          }
                          className={`h-6 rounded-md text-[9.5px] font-semibold border ${
                            remoteCaps.senderBeauty === opt.id
                              ? 'bg-[#D4A853]/22 border-[#D4A853]/60 text-[#F3CF86]'
                              : 'bg-[#10141C] border-white/10 text-[#94A3B8]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {remoteCaps.exposure.supported && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="inline-flex items-center gap-1 text-[#CBD5E1]">
                          <Sun className="w-3 h-3 text-[#D4A853]" />
                          Exposición remota (EV)
                        </span>
                        <span className="font-mono text-[#D4A853]">
                          {remoteCaps.exposure.value > 0
                            ? `+${remoteCaps.exposure.value.toFixed(1)}`
                            : remoteCaps.exposure.value.toFixed(1)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={remoteCaps.exposure.min}
                        max={remoteCaps.exposure.max}
                        step={remoteCaps.exposure.step || 0.25}
                        value={remoteCaps.exposure.value}
                        onChange={(e) =>
                          onSendRemoteControl({
                            type: 'setExposure',
                            ev: Number(e.target.value),
                          })
                        }
                        className="w-full accent-[#D4A853] h-1.5"
                      />
                    </div>
                  )}

                  {remoteCaps.zoom.supported && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="inline-flex items-center gap-1 text-[#CBD5E1]">
                          <ZoomIn className="w-3 h-3 text-[#38BDF8]" />
                          Zoom remoto
                        </span>
                        <span className="font-mono text-[#38BDF8]">
                          {remoteCaps.zoom.value.toFixed(1)}×
                        </span>
                      </div>
                      <input
                        type="range"
                        min={remoteCaps.zoom.min}
                        max={Math.min(remoteCaps.zoom.max, 6)}
                        step={remoteCaps.zoom.step || 0.1}
                        value={Math.min(remoteCaps.zoom.value, 6)}
                        onChange={(e) =>
                          onSendRemoteControl({
                            type: 'setZoom',
                            zoom: Number(e.target.value),
                          })
                        }
                        className="w-full accent-[#38BDF8] h-1.5"
                      />
                    </div>
                  )}

                  {(remoteCaps.focusModeSupported || remoteCaps.focusDistance.supported) && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1 text-[10px] text-[#CBD5E1]">
                          <Focus className="w-3 h-3 text-[#10B981]" />
                          Enfoque remoto
                        </span>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              onSendRemoteControl({ type: 'setFocus', mode: 'continuous' })
                            }
                            className={`h-6 px-2 rounded text-[9.5px] font-semibold border ${
                              remoteCaps.focusMode === 'continuous'
                                ? 'bg-[#10B981]/20 border-[#10B981]/55 text-[#6EE7B7]'
                                : 'bg-[#10141C] border-white/10 text-[#94A3B8]'
                            }`}
                          >
                            Auto AF
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onSendRemoteControl({
                                type: 'setFocus',
                                mode: 'manual',
                                distance: remoteCaps.focusDistance.value,
                              })
                            }
                            className={`h-6 px-2 rounded text-[9.5px] font-semibold border ${
                              remoteCaps.focusMode === 'manual'
                                ? 'bg-[#D4A853]/22 border-[#D4A853]/60 text-[#F3CF86]'
                                : 'bg-[#10141C] border-white/10 text-[#94A3B8]'
                            }`}
                          >
                            Manual MF
                          </button>
                        </div>
                      </div>
                      {remoteCaps.focusMode === 'manual' &&
                        remoteCaps.focusDistance.supported && (
                          <input
                            type="range"
                            min={remoteCaps.focusDistance.min}
                            max={remoteCaps.focusDistance.max}
                            step={remoteCaps.focusDistance.step || 0.05}
                            value={remoteCaps.focusDistance.value}
                            onChange={(e) =>
                              onSendRemoteControl({
                                type: 'setFocus',
                                mode: 'manual',
                                distance: Number(e.target.value),
                              })
                            }
                            className="w-full accent-[#D4A853] h-1.5"
                          />
                        )}
                    </div>
                  )}
                </div>
              )}

            {nativeCameraActive && nativeHwCaps && (
              <div className="rounded-xl bg-[#181C24] border border-[#D4A853]/30 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#F3CF86]">
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    Control CameraX Pro (Hardware)
                  </span>
                  {onSwitchNativeLens && (
                    <button
                      type="button"
                      onClick={() => onSwitchNativeLens(nativeHwCaps.lens !== 'front')}
                      className="h-6 px-2 rounded-md bg-[#10141C] border border-white/15 text-[9.5px] font-semibold text-[#E2E8F0] inline-flex items-center gap-1"
                    >
                      <FlipHorizontal2 className="w-3 h-3 text-[#D4A853]" />
                      {nativeHwCaps.lens === 'front' ? 'Trasera' : 'Frontal'}
                    </button>
                  )}
                </div>

                {nativeHwCaps.exposureSupported && onNativeExposure && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="inline-flex items-center gap-1 text-[#CBD5E1]">
                        <Sun className="w-3 h-3 text-[#D4A853]" />
                        Exposición (EV)
                      </span>
                      <span className="font-mono text-[#D4A853]">
                        {nativeHwCaps.exposureEv > 0
                          ? `+${nativeHwCaps.exposureEv.toFixed(1)}`
                          : nativeHwCaps.exposureEv.toFixed(1)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={nativeHwCaps.exposureMinEv}
                      max={nativeHwCaps.exposureMaxEv}
                      step={nativeHwCaps.exposureStepEv || 0.25}
                      value={nativeHwCaps.exposureEv}
                      onChange={(e) => onNativeExposure(Number(e.target.value))}
                      className="w-full accent-[#D4A853] h-1.5"
                    />
                  </div>
                )}

                {nativeHwCaps.zoomSupported && onNativeZoom && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="inline-flex items-center gap-1 text-[#CBD5E1]">
                        <ZoomIn className="w-3 h-3 text-[#38BDF8]" />
                        Zoom
                      </span>
                      <span className="font-mono text-[#38BDF8]">
                        {nativeHwCaps.zoomRatio.toFixed(1)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      min={nativeHwCaps.zoomMin}
                      max={Math.min(nativeHwCaps.zoomMax, 6)}
                      step={0.1}
                      value={Math.min(nativeHwCaps.zoomRatio, 6)}
                      onChange={(e) => onNativeZoom(Number(e.target.value))}
                      className="w-full accent-[#38BDF8] h-1.5"
                    />
                  </div>
                )}

                {onNativeFocus && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 text-[10px] text-[#CBD5E1]">
                        <Focus className="w-3 h-3 text-[#10B981]" />
                        Enfoque Camera2
                      </span>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => onNativeFocus(false, nativeHwCaps.focusDistance01)}
                          className={`h-6 px-2 rounded text-[9.5px] font-semibold border ${
                            nativeHwCaps.focusMode === 'continuous'
                              ? 'bg-[#10B981]/20 border-[#10B981]/55 text-[#6EE7B7]'
                              : 'bg-[#10141C] border-white/10 text-[#94A3B8]'
                          }`}
                        >
                          Auto AF
                        </button>
                        <button
                          type="button"
                          onClick={() => onNativeFocus(true, nativeHwCaps.focusDistance01)}
                          className={`h-6 px-2 rounded text-[9.5px] font-semibold border ${
                            nativeHwCaps.focusMode === 'manual'
                              ? 'bg-[#D4A853]/22 border-[#D4A853]/60 text-[#F3CF86]'
                              : 'bg-[#10141C] border-white/10 text-[#94A3B8]'
                          }`}
                        >
                          {nativeHwCaps.manualFocusSupported ? 'Manual MF' : 'Bloq. AE/AF'}
                        </button>
                      </div>
                    </div>
                    {nativeHwCaps.focusMode === 'manual' &&
                      nativeHwCaps.manualFocusSupported && (
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.02}
                          value={nativeHwCaps.focusDistance01}
                          onChange={(e) => onNativeFocus(true, Number(e.target.value))}
                          className="w-full accent-[#D4A853] h-1.5"
                        />
                      )}
                  </div>
                )}
              </div>
            )}

            {/* Precision Sliders */}
            <div className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 space-y-2.5">
              <SliderRow
                label="Suavizar piel (natural)"
                valueLabel={`${beauty.smoothness}%`}
                min={0}
                max={100}
                value={beauty.smoothness}
                onChange={(v) => updateBeauty({ smoothness: v })}
              />
              <SliderRow
                label="Textura natural de piel (DSLR)"
                valueLabel={`${beauty.skinTextureKeep}%`}
                min={0}
                max={100}
                value={beauty.skinTextureKeep}
                onChange={(v) => updateBeauty({ skinTextureKeep: v })}
              />
              <SliderRow
                label="Eliminar manchas y rojeces"
                valueLabel={`${beauty.blemishReduce}%`}
                min={0}
                max={100}
                value={beauty.blemishReduce}
                onChange={(v) => updateBeauty({ blemishReduce: v })}
              />
              <SliderRow
                label="Control anti-brillo (Matte)"
                valueLabel={`${beauty.matteControl}%`}
                min={0}
                max={100}
                value={beauty.matteControl}
                onChange={(v) => updateBeauty({ matteControl: v })}
              />
              <SliderRow
                label="Aclarar ojeras (Zona ocular IA)"
                valueLabel={`${beauty.underEyeLift}%`}
                min={0}
                max={100}
                value={beauty.underEyeLift}
                onChange={(v) => updateBeauty({ underEyeLift: v })}
              />
              <SliderRow
                label="Brillo en ojos y sonrisa (IA)"
                valueLabel={`${beauty.eyeBrighten}%`}
                min={0}
                max={100}
                value={beauty.eyeBrighten}
                onChange={(v) => updateBeauty({ eyeBrighten: v })}
              />
              <SliderRow
                label="Rubor saludable B612"
                valueLabel={`${beauty.rosyBlush}%`}
                min={0}
                max={100}
                value={beauty.rosyBlush}
                onChange={(v) => updateBeauty({ rosyBlush: v })}
              />
              <SliderRow
                label="Limpieza poca luz (Denoise)"
                valueLabel={`${beauty.lowLightDenoise}%`}
                min={0}
                max={100}
                value={beauty.lowLightDenoise}
                onChange={(v) => updateBeauty({ lowLightDenoise: v })}
              />
              <SliderRow
                label="Luminosidad de estudio (Pómulos / Nariz)"
                valueLabel={`${beauty.studioGlow}%`}
                min={0}
                max={100}
                value={beauty.studioGlow}
                onChange={(v) => updateBeauty({ studioGlow: v })}
              />
              <SliderRow
                label="Nitidez en ojos, cejas y barba"
                valueLabel={`${beauty.definition}%`}
                min={0}
                max={100}
                value={beauty.definition}
                onChange={(v) => updateBeauty({ definition: v })}
              />
              <div className="grid grid-cols-2 gap-3 pt-1 border-t border-white/[0.06]">
                <SliderRow
                  label="Luz de estudio"
                  valueLabel={
                    beauty.brightness > 0 ? `+${beauty.brightness}` : `${beauty.brightness}`
                  }
                  min={-20}
                  max={30}
                  value={beauty.brightness}
                  onChange={(v) => updateBeauty({ brightness: v })}
                />
                <SliderRow
                  label="Tono cálido"
                  valueLabel={beauty.warmth > 0 ? `+${beauty.warmth}` : `${beauty.warmth}`}
                  min={-15}
                  max={25}
                  value={beauty.warmth}
                  onChange={(v) => updateBeauty({ warmth: v })}
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: AI VIRTUAL BACKGROUNDS */}
        {activeTab === 'background' && (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#181C24] border border-white/[0.08]">
              <div className="flex items-center gap-2">
                <UserRound className="w-4 h-4 text-[#38BDF8] shrink-0" />
                <div>
                  <div className="text-[11px] font-semibold text-[#F1F5F9]">
                    Recorte Inteligente de Fondo (IA en Vivo)
                  </div>
                  <div className="text-[9.5px] text-[#94A3B8]">
                    Oculta todo detrás de ti; solo se ve tu cuerpo y rostro
                  </div>
                </div>
              </div>
              <span
                className={`text-[9.5px] font-semibold px-2 py-0.5 rounded-full shrink-0 border ${
                  aiStatus.segmenterStatus === 'ready'
                    ? 'bg-[#10B981]/15 text-[#34D399] border-[#10B981]/35'
                    : aiStatus.segmenterStatus === 'loading'
                      ? 'bg-[#38BDF8]/15 text-[#7DD3FC] border-[#38BDF8]/35'
                      : 'bg-white/5 text-[#CBD5E1] border-white/10'
                }`}
              >
                {aiStatus.segmenterStatus === 'ready'
                  ? aiStatus.offlineModelsReady
                    ? 'Recorte Offline'
                    : 'Recorte listo'
                  : aiStatus.segmenterStatus === 'loading'
                    ? 'Cargando IA…'
                    : aiStatus.offlineModelsReady
                      ? 'Modelo Offline'
                      : 'Listo al elegir'}
              </span>
            </div>

            {/* Quick Cutout Modes */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                id="btn-bg-mode-none"
                onClick={() => setVirtualBgMode('none')}
                className={`p-2 rounded-xl border text-center transition ${
                  vbg.mode === 'none'
                    ? 'bg-[#D4A853]/16 border-[#D4A853]/65 text-white'
                    : 'bg-[#181C24] border-white/[0.08] text-[#CBD5E1] hover:border-white/20'
                }`}
              >
                <div className="text-[11px] font-semibold">Fondo real</div>
                <div className="text-[9px] text-[#94A3B8]">Sin recorte</div>
              </button>

              <button
                id="btn-bg-mode-blur"
                onClick={() => setVirtualBgMode('blur')}
                className={`p-2 rounded-xl border text-center transition ${
                  vbg.mode === 'blur'
                    ? 'bg-[#38BDF8]/16 border-[#38BDF8]/65 text-white'
                    : 'bg-[#181C24] border-white/[0.08] text-[#CBD5E1] hover:border-white/20'
                }`}
              >
                <div className="text-[11px] font-semibold">Bokeh DSLR</div>
                <div className="text-[9px] text-[#94A3B8]">Desenfocar atrás</div>
              </button>

              <button
                id="btn-bg-mode-transparent"
                onClick={() => setVirtualBgMode('transparent')}
                className={`p-2 rounded-xl border text-center transition ${
                  vbg.mode === 'transparent'
                    ? 'bg-[#10B981]/16 border-[#10B981]/65 text-white'
                    : 'bg-[#181C24] border-white/[0.08] text-[#CBD5E1] hover:border-white/20'
                }`}
              >
                <div className="text-[11px] font-semibold">Solo tu silueta</div>
                <div className="text-[9px] text-[#94A3B8]">Sin fondo</div>
              </button>
            </div>

            {/* 4 Realistic Photorealistic Studio Room Presets */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  Fondos de Estudio Realistas
                </span>
                <button
                  id="btn-bg-upload-custom"
                  onClick={() => customBgInputRef.current?.click()}
                  className="text-[10.5px] font-medium text-[#38BDF8] hover:text-[#7DD3FC] inline-flex items-center gap-1"
                >
                  <Upload className="w-3 h-3" />
                  Subir mi foto
                </button>
                <input
                  ref={customBgInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleCustomBgUpload}
                  className="hidden"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                {STUDIO_BACKGROUNDS.map((bg) => {
                  const selected = vbg.mode === 'preset' && vbg.presetId === bg.id;
                  return (
                    <button
                      key={bg.id}
                      id={`btn-bg-preset-${bg.id}`}
                      onClick={() => selectStudioBgPreset(bg.id)}
                      className={`group relative rounded-xl overflow-hidden border text-left transition ${
                        selected
                          ? 'border-[#38BDF8] ring-2 ring-[#38BDF8]/35'
                          : 'border-white/[0.1] hover:border-white/30'
                      }`}
                    >
                      <div className="aspect-[16/9] w-full bg-[#090B0E] overflow-hidden">
                        <img
                          src={bg.src}
                          alt={bg.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      </div>
                      <div className="px-2.5 py-1.5 bg-[#141821]">
                        <div className="text-[11px] font-semibold text-[#F1F5F9] leading-tight">
                          {bg.name}
                        </div>
                        <div className="text-[9.5px] text-[#94A3B8] leading-tight">
                          {bg.subtitle}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {vbg.customImageUrl && (
                <button
                  onClick={() => setVirtualBgMode('custom')}
                  className={`w-full p-2 rounded-xl border flex items-center gap-2.5 transition ${
                    vbg.mode === 'custom'
                      ? 'bg-[#38BDF8]/15 border-[#38BDF8]/60 text-white'
                      : 'bg-[#181C24] border-white/[0.08] text-[#CBD5E1]'
                  }`}
                >
                  <img
                    src={vbg.customImageUrl}
                    alt="Fondo personalizado"
                    referrerPolicy="no-referrer"
                    className="w-14 h-8 rounded object-cover border border-white/10"
                  />
                  <div className="text-left">
                    <div className="text-[11px] font-semibold">Mi fondo personalizado</div>
                    <div className="text-[9.5px] text-[#94A3B8]">Imagen cargada desde tu equipo</div>
                  </div>
                </button>
              )}
            </div>

            {/* Realism Fine-Tuning Sliders */}
            {vbg.mode !== 'none' && (
              <div className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 space-y-2.5">
                {vbg.mode !== 'transparent' && (
                  <SliderRow
                    label="Desenfoque profesional del fondo (DSLR)"
                    valueLabel={`${vbg.bgBlur}%`}
                    min={0}
                    max={100}
                    value={vbg.bgBlur}
                    onChange={(val) =>
                      onChangeFacecamConfig((prev) => ({
                        ...prev,
                        virtualBg: { ...prev.virtualBg, bgBlur: val },
                      }))
                    }
                  />
                )}
                <SliderRow
                  label="Suavizado realista de bordes (cabello/hombros)"
                  valueLabel={`${vbg.edgeSoftness}%`}
                  min={0}
                  max={100}
                  value={vbg.edgeSoftness}
                  onChange={(val) =>
                    onChangeFacecamConfig((prev) => ({
                      ...prev,
                      virtualBg: { ...prev.virtualBg, edgeSoftness: val },
                    }))
                  }
                />
              </div>
            )}
          </div>
        )}

        {/* TAB 3: PHOTO AVATAR 2.5D (100% OFFLINE + PRIVACY) */}
        {activeTab === 'avatar' && (
          <div className="space-y-3.5">
            {/* Privacy callout & Primary Toggle */}
            <div className="rounded-xl bg-[#A78BFA]/10 border border-[#A78BFA]/30 p-3 space-y-2.5">
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-2 min-w-0">
                  <ScanFace className="w-4 h-4 text-[#C4B5FD] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-[11.5px] font-semibold text-[#F1F5F9]">
                      Modo Foto Avatar 2.5D en Vivo
                    </div>
                    <p className="text-[9.5px] text-[#CBD5E1] leading-snug mt-0.5">
                      Tu cámara te rastrea en segundo plano pero{' '}
                      <span className="text-[#F3CF86] font-semibold">
                        tu video real nunca sale
                      </span>{' '}
                      en pantalla ni en la grabación. Solo se mueve tu foto (100% offline).
                    </p>
                  </div>
                </div>
                <button
                  id="btn-avatar-toggle"
                  type="button"
                  onClick={() => {
                    const next = !avatar.enabled;
                    if (next) setCompareSplit(false);
                    updatePhotoAvatar({ enabled: next });
                  }}
                  className={`h-7 px-2.5 rounded-lg text-[10.5px] font-semibold border transition shrink-0 ${
                    avatar.enabled
                      ? 'bg-[#A78BFA] text-[#090B0E] border-[#A78BFA]'
                      : 'bg-[#181C24] text-[#CBD5E1] border-white/15 hover:border-[#A78BFA]/60'
                  }`}
                >
                  {avatar.enabled ? 'ACTIVO' : 'OFF'}
                </button>
              </div>

              {avatar.enabled && Boolean(avatar.photoDataUrl) && (
                <div className="flex items-center gap-1.5">
                  <button
                    id="btn-avatar-test-speech"
                    type="button"
                    onClick={() => aiCameraEngine.triggerDemoSpeech(4200)}
                    className={`flex-1 h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 border transition ${
                      aiStatus.photoAvatarDemoActive
                        ? 'bg-[#A78BFA] text-[#090B0E] border-[#A78BFA]'
                        : 'bg-[#181C24] hover:bg-[#232A38] text-[#F3CF86] border-[#D4A853]/50'
                    }`}
                  >
                    <Play className="w-3.5 h-3.5" />
                    {aiStatus.photoAvatarDemoActive ? 'Detener prueba' : 'Probar boca y gestos'}
                  </button>
                  {!cameraActive && (
                    <button
                      id="btn-avatar-start-hidden-cam"
                      type="button"
                      disabled={cameraLoading}
                      onClick={onToggleCamera}
                      className="flex-1 h-8 rounded-lg bg-[#D4A853] hover:bg-[#E3BA68] text-[#090B0E] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      {cameraLoading ? 'Iniciando...' : 'Cámara oculta'}
                    </button>
                  )}
                </div>
              )}

              {avatar.enabled && !avatar.photoDataUrl && !cameraActive && (
                <button
                  id="btn-avatar-start-hidden-cam"
                  type="button"
                  disabled={cameraLoading}
                  onClick={onToggleCamera}
                  className="w-full h-8 rounded-lg bg-[#D4A853] hover:bg-[#E3BA68] text-[#090B0E] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition"
                >
                  <Camera className="w-3.5 h-3.5" />
                  {cameraLoading
                    ? 'Iniciando seguimiento...'
                    : 'Activar cámara oculta para rastrear gestos'}
                </button>
              )}

              {avatar.enabled && (
                <p className="text-[9.5px] text-[#94A3B8] leading-snug">
                  Al hablar por el micrófono, tu Avatar mueve la boca automáticamente incluso sin cámara. Con cámara oculta también sigue cabeza y parpadeos.
                </p>
              )}
            </div>

            {/* Photo Upload / Capture / Remove */}
            <div className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-semibold text-[#F1F5F9]">
                  Tu foto de frente
                </span>
                {avatar.photoDataUrl && (
                  <button
                    id="btn-avatar-remove-photo"
                    type="button"
                    onClick={() => {
                      updatePhotoAvatar({ photoDataUrl: null, enabled: false });
                      void aiCameraEngine.preparePhotoAvatar(null, avatar.removePhotoBg);
                    }}
                    className="text-[10px] text-red-300 hover:text-red-200 font-medium"
                  >
                    Quitar
                  </button>
                )}
              </div>

              <input
                ref={avatarPhotoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleAvatarPhotoUpload}
              />

              <div className="flex items-center gap-2.5">
                <div className="w-16 h-16 rounded-xl overflow-hidden bg-[#090B0E] border border-white/[0.12] flex items-center justify-center shrink-0">
                  {avatar.photoDataUrl ? (
                    <img
                      src={avatar.photoDataUrl}
                      alt="Foto avatar"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <UserRound className="w-6 h-6 text-[#64748B]" />
                  )}
                </div>
                <div className="flex-1 flex flex-col gap-1.5 min-w-0">
                  <button
                    id="btn-avatar-upload-photo"
                    type="button"
                    onClick={() => avatarPhotoInputRef.current?.click()}
                    className="h-8 px-2.5 rounded-lg bg-[#202632] hover:bg-[#2A3241] border border-white/15 text-[11px] font-semibold text-[#F1F5F9] inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#C4B5FD]" />
                    {avatar.photoDataUrl ? 'Cambiar foto' : 'Subir foto frontal'}
                  </button>
                  <button
                    id="btn-avatar-capture-photo"
                    type="button"
                    disabled={!cameraActive || !cameraVideoEl}
                    onClick={handleCaptureAvatarFromCamera}
                    className="h-7 px-2.5 rounded-lg bg-[#141821] hover:bg-[#202632] border border-white/10 text-[10.5px] font-medium text-[#CBD5E1] inline-flex items-center justify-center gap-1.5 transition disabled:opacity-40"
                  >
                    <Camera className="w-3 h-3 text-[#D4A853]" />
                    Capturar desde cámara
                  </button>
                </div>
              </div>

              {/* Live AI Status Badges */}
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                <span
                  className={`px-2 py-0.5 rounded-full text-[9.5px] font-medium border ${
                    aiStatus.photoAvatarStatus === 'ready'
                      ? 'bg-[#10B981]/15 text-[#6EE7B7] border-[#10B981]/35'
                      : aiStatus.photoAvatarStatus === 'preparing'
                        ? 'bg-[#D4A853]/15 text-[#F3CF86] border-[#D4A853]/35'
                        : aiStatus.photoAvatarStatus === 'error'
                          ? 'bg-red-500/15 text-red-300 border-red-500/35'
                          : 'bg-white/5 text-[#94A3B8] border-white/10'
                  }`}
                >
                  {aiStatus.photoAvatarStatus === 'preparing'
                    ? 'Preparando IA…'
                    : aiStatus.photoAvatarStatus === 'ready'
                      ? 'Avatar IA listo'
                      : aiStatus.photoAvatarStatus === 'error'
                        ? 'Error al preparar'
                        : 'Sin foto'}
                </span>
                {aiStatus.photoAvatarHasFaceRig && (
                  <span className="px-2 py-0.5 rounded-full text-[9.5px] font-medium bg-[#A78BFA]/15 text-[#C4B5FD] border border-[#A78BFA]/35">
                    Malla facial 478 pts lista
                  </span>
                )}
                {aiStatus.photoAvatarHasCutout && (
                  <span className="px-2 py-0.5 rounded-full text-[9.5px] font-medium bg-[#38BDF8]/15 text-[#7DD3FC] border border-[#38BDF8]/35">
                    Recorte IA listo
                  </span>
                )}
                {avatar.enabled && aiStatus.photoAvatarTrackingFace && (
                  <span className="px-2 py-0.5 rounded-full text-[9.5px] font-medium bg-[#10B981]/15 text-[#6EE7B7] border border-[#10B981]/35">
                    Rastreando tus gestos
                  </span>
                )}
              </div>
            </div>

            {/* Cutout & Background Mode */}
            <div className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10.5px] font-semibold text-[#F1F5F9]">
                    Recortar fondo de tu foto (IA)
                  </div>
                  <div className="text-[9.5px] text-[#94A3B8]">
                    Separa tu cabeza y hombros con SelfieSegmenter offline
                  </div>
                </div>
                <button
                  id="btn-avatar-remove-bg"
                  type="button"
                  onClick={() => {
                    const next = !avatar.removePhotoBg;
                    updatePhotoAvatar({ removePhotoBg: next });
                    if (avatar.photoDataUrl) {
                      void aiCameraEngine.preparePhotoAvatar(avatar.photoDataUrl, next);
                    }
                  }}
                  className={`h-6 px-2.5 rounded-md text-[10px] font-semibold border transition ${
                    avatar.removePhotoBg
                      ? 'bg-[#38BDF8]/20 text-[#7DD3FC] border-[#38BDF8]/50'
                      : 'bg-[#141821] text-[#94A3B8] border-white/10'
                  }`}
                >
                  {avatar.removePhotoBg ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="space-y-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  Fondo del Avatar
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'studio', label: 'Estudio' },
                      { id: 'transparent', label: 'Sin fondo' },
                      { id: 'virtual-bg', label: 'Fondo IA' },
                    ] as Array<{ id: PhotoAvatarBgMode; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      id={`btn-avatar-bg-${opt.id}`}
                      type="button"
                      onClick={() => updatePhotoAvatar({ bgMode: opt.id })}
                      className={`h-7 rounded-lg text-[10.5px] font-semibold border transition ${
                        avatar.bgMode === opt.id
                          ? 'bg-[#D4A853]/20 text-[#F3CF86] border-[#D4A853]/60'
                          : 'bg-[#141821] text-[#94A3B8] border-white/10 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Motion & Expression Tuning */}
            <div className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-semibold text-[#F1F5F9]">
                  Movimiento y Expresión 2.5D
                </span>
                <button
                  id="btn-avatar-recenter"
                  type="button"
                  onClick={() => aiCameraEngine.recenterPhotoAvatar()}
                  className="h-6 px-2 rounded-md bg-[#141821] hover:bg-[#202632] border border-white/10 text-[10px] font-medium text-[#E2E8F0] inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3 text-[#D4A853]" />
                  Centrar pose
                </button>
              </div>

              <SliderRow
                label="Giro de cabeza 2.5D (máx ±24°)"
                valueLabel={`${avatar.headMobility}%`}
                min={0}
                max={100}
                value={avatar.headMobility}
                onChange={(val) => updatePhotoAvatar({ headMobility: val })}
              />
              <SliderRow
                label="Expresividad facial (ojos, cejas, boca)"
                valueLabel={`${avatar.expressionStrength}%`}
                min={0}
                max={100}
                value={avatar.expressionStrength}
                onChange={(val) => updatePhotoAvatar({ expressionStrength: val })}
              />
              <SliderRow
                label="Suavidad del movimiento"
                valueLabel={`${avatar.smoothing}%`}
                min={0}
                max={100}
                value={avatar.smoothing}
                onChange={(val) => updatePhotoAvatar({ smoothing: val })}
              />

              <div className="flex items-center justify-between gap-2 pt-1">
                <div>
                  <div className="text-[10.5px] font-medium text-[#E2E8F0]">
                    Respiración y parpadeo natural
                  </div>
                  <div className="text-[9.5px] text-[#94A3B8]">
                    Mantiene vida sutil cuando no detecta tu rostro
                  </div>
                </div>
                <button
                  id="btn-avatar-idle-alive"
                  type="button"
                  onClick={() => updatePhotoAvatar({ idleAlive: !avatar.idleAlive })}
                  className={`h-6 px-2.5 rounded-md text-[10px] font-semibold border transition ${
                    avatar.idleAlive
                      ? 'bg-[#10B981]/20 text-[#6EE7B7] border-[#10B981]/50'
                      : 'bg-[#141821] text-[#94A3B8] border-white/10'
                  }`}
                >
                  {avatar.idleAlive ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: RECORDING, MICROPHONE & CAMERA LAYOUT */}
        {activeTab === 'record' && (
          <div className="space-y-3.5">
            {/* Recording Source Mode */}
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                  ¿Qué deseas grabar?
                </span>
                {recording ? (
                  <span className="text-[10px] text-amber-300">
                    Detén la grabación para cambiar
                  </span>
                ) : (
                  <span className="text-[9px] font-semibold px-2 py-0.5 rounded-full bg-[#10B981]/15 text-[#6EE7B7] border border-[#10B981]/35">
                    MP4 Pro · 7.5 Mbps + Voz
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  id="btn-rec-mode-stage"
                  disabled={recording}
                  onClick={() => onChangeRecordingMode('stage')}
                  className={`p-2.5 rounded-xl border text-left transition ${
                    recordingMode === 'stage'
                      ? 'bg-[#D4A853]/14 border-[#D4A853]/60 text-white'
                      : 'bg-[#181C24] border-white/[0.08] text-[#CBD5E1] hover:border-white/20'
                  } disabled:opacity-50`}
                >
                  <div className="flex items-center gap-1.5 mb-1">
                    <Presentation
                      className={`w-4 h-4 ${
                        recordingMode === 'stage' ? 'text-[#D4A853]' : 'text-[#94A3B8]'
                      }`}
                    />
                    <span className="text-[11px] font-semibold">Escena 16:9 Limpia</span>
                  </div>
                  <p className="text-[10px] text-[#94A3B8] leading-snug">
                    Solo láminas, cámara con fondo virtual y voz sin mostrar tu guion.
                  </p>
                </button>

                <button
                  id="btn-rec-mode-screen"
                  disabled={recording}
                  onClick={() => onChangeRecordingMode('screen')}
                  className={`p-2.5 rounded-xl border text-left transition ${
                    recordingMode === 'screen'
                      ? 'bg-[#38BDF8]/14 border-[#38BDF8]/60 text-white'
                      : 'bg-[#181C24] border-white/[0.08] text-[#CBD5E1] hover:border-white/20'
                  } disabled:opacity-50`}
                >
                  <div className="flex items-center gap-1.5 mb-1">
                    <Monitor
                      className={`w-4 h-4 ${
                        recordingMode === 'screen' ? 'text-[#38BDF8]' : 'text-[#94A3B8]'
                      }`}
                    />
                    <span className="text-[11px] font-semibold">Pantalla / Pestaña</span>
                  </div>
                  <p className="text-[10px] text-[#94A3B8] leading-snug">
                    Captura la página completa o ventana que estás presentando.
                  </p>
                </button>
              </div>

              {onChangeRecordingAspect && (
                <div className="rounded-xl bg-[#181C24] border border-white/[0.08] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#F1F5F9] inline-flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-[#D4A853]" />
                      Formato de video (16:9 / 9:16)
                    </span>
                    <span className="text-[9.5px] font-mono text-[#94A3B8]">
                      {(() => {
                        const dims = resolveRecordingDimensions(
                          recordingAspect,
                          recordingResolution
                        );
                        return `${dims.width}×${dims.height}`;
                      })()}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      id="btn-aspect-16-9"
                      type="button"
                      disabled={recording}
                      onClick={() => onChangeRecordingAspect('16:9')}
                      className={`p-2 rounded-lg border text-left transition disabled:opacity-50 ${
                        recordingAspect === '16:9'
                          ? 'bg-[#D4A853]/15 border-[#D4A853]/60 text-white'
                          : 'bg-[#10141C] border-white/[0.08] text-[#CBD5E1] hover:border-white/20'
                      }`}
                    >
                      <div className="text-[11px] font-semibold">Horizontal 16:9</div>
                      <div className="text-[9.5px] text-[#94A3B8]">YouTube · Clases · Pro</div>
                    </button>

                    <button
                      id="btn-aspect-9-16"
                      type="button"
                      disabled={recording}
                      onClick={() => onChangeRecordingAspect('9:16')}
                      className={`p-2 rounded-lg border text-left transition disabled:opacity-50 ${
                        recordingAspect === '9:16'
                          ? 'bg-[#EC4899]/18 border-[#EC4899]/60 text-white'
                          : 'bg-[#10141C] border-white/[0.08] text-[#CBD5E1] hover:border-white/20'
                      }`}
                    >
                      <div className="text-[11px] font-semibold">Vertical 9:16</div>
                      <div className="text-[9.5px] text-[#94A3B8]">TikTok · Reels · Shorts</div>
                    </button>
                  </div>

                  {onChangeRecordingResolution && (() => {
                    const spec = resolveRecordingResolutionSpec(recordingResolution);
                    const dims = resolveRecordingDimensions(recordingAspect, recordingResolution);
                    return (
                      <div className="space-y-1.5 pt-1 border-t border-white/[0.06]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold text-[#CBD5E1]">
                            Resolución de grabación
                          </span>
                          <span className="text-[9.5px] font-mono text-[#D4A853]">
                            {spec.label} · {spec.hint}
                          </span>
                        </div>
                        <div className="grid grid-cols-5 gap-1 bg-[#10141C] p-1 rounded-lg border border-white/[0.06]">
                          {RECORDING_RESOLUTION_OPTIONS.map((opt) => (
                            <button
                              key={opt.id}
                              id={`btn-res-${opt.id}`}
                              type="button"
                              disabled={recording}
                              onClick={() => onChangeRecordingResolution(opt.id)}
                              title={`${opt.label} (${opt.hint})`}
                              className={`h-7 rounded-md text-[10px] font-semibold font-mono transition disabled:opacity-50 ${
                                recordingResolution === opt.id
                                  ? opt.id === '2160p' || opt.id === '1440p'
                                    ? 'bg-[#D4A853]/25 text-[#F3CF86] border border-[#D4A853]/60'
                                    : 'bg-[#10B981]/24 text-[#6EE7B7] border border-[#10B981]/55'
                                  : 'text-[#94A3B8] hover:text-white border border-transparent'
                              }`}
                            >
                              {opt.shortLabel}
                            </button>
                          ))}
                        </div>
                        {recordingResolution === '2160p' && (
                          <p className="text-[9.5px] text-amber-300/90 leading-snug">
                            4K Ultra HD ({dims.width}×{dims.height}) exige más GPU/RAM en dispositivos móviles; si bajan los FPS usa 2K o 1080p.
                          </p>
                        )}
                      </div>
                    );
                  })()}

                  {recordingAspect === '9:16' && onChangeVerticalLayout && (
                    <div className="space-y-1 pt-0.5">
                      <span className="text-[9.5px] text-[#94A3B8]">Diseño 9:16</span>
                      <div className="grid grid-cols-3 gap-1 bg-[#10141C] p-1 rounded-lg border border-white/[0.06]">
                        {VERTICAL_LAYOUT_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            id={`btn-vertical-layout-${opt.id}`}
                            type="button"
                            disabled={recording}
                            onClick={() => onChangeVerticalLayout(opt.id)}
                            className={`h-6 rounded-md text-[9.5px] font-semibold transition disabled:opacity-50 ${
                              verticalLayout === opt.id
                                ? 'bg-[#EC4899]/24 text-[#F9A8D4] border border-[#EC4899]/55'
                                : 'text-[#94A3B8] hover:text-white border border-transparent'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Microphone, Remote Mic Source & Live VU */}
            <section className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {includeMic ? (
                    <Mic className="w-4 h-4 text-[#10B981] shrink-0" />
                  ) : (
                    <MicOff className="w-4 h-4 text-[#64748B] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-[12px] font-medium text-[#F1F5F9]">
                      Grabar mi voz (Compresor broadcast)
                    </div>
                    <div className="text-[10px] text-[#94A3B8]">
                      {includeMic
                        ? 'Filtro 85 Hz + compresor de estudio y ganancia automática'
                        : 'Se grabará el video en silencio'}
                    </div>
                  </div>
                </div>
                <button
                  id="btn-toggle-mic"
                  disabled={recording}
                  onClick={onToggleMic}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border transition shrink-0 ${
                    includeMic
                      ? 'bg-[#10B981]/20 border-[#10B981]/50 text-[#34D399]'
                      : 'bg-[#0F131A] border-white/10 text-[#94A3B8]'
                  } disabled:opacity-50`}
                >
                  {includeMic ? 'Activo' : 'Silenciado'}
                </button>
              </div>

              {onChangeAudioSource && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[9.5px] text-[#94A3B8]">
                    <span>Fuente de voz</span>
                    {cameraSource === 'remote' && remoteCamState?.status === 'connected' && (
                      <span className={hasRemoteMicEnabled ? 'text-[#34D399]' : 'text-[#94A3B8]'}>
                        {hasRemoteMicEnabled ? 'Mic. remoto activo' : 'Mic. remoto en espera'}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-4 gap-1 bg-[#10141C] p-1 rounded-lg border border-white/[0.06]">
                    {AUDIO_SOURCE_OPTIONS.map((opt) => {
                      const currentSource: RecordingAudioSource = includeMic
                        ? (audioSource ?? 'local')
                        : 'none';
                      const selected = currentSource === opt.id;
                      const needsRemote = opt.id === 'remote' || opt.id === 'both';
                      const remoteConnected =
                        cameraSource === 'remote' && remoteCamState?.status === 'connected';
                      return (
                        <button
                          key={opt.id}
                          id={`btn-audio-source-${opt.id}`}
                          type="button"
                          disabled={recording || (needsRemote && !remoteConnected)}
                          onClick={() => {
                            onChangeAudioSource(opt.id);
                            if (needsRemote && remoteConnected && !hasRemoteMicEnabled) {
                              onSendRemoteControl?.({ type: 'setRemoteMic', enabled: true });
                            }
                          }}
                          className={`h-6 rounded-md text-[9.5px] font-semibold transition disabled:opacity-40 ${
                            selected
                              ? 'bg-[#10B981]/22 text-[#6EE7B7] border border-[#10B981]/50'
                              : 'text-[#94A3B8] hover:text-white border border-transparent'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {recording && includeMic && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-[#94A3B8]">
                    <span>{recordingPaused ? 'Grabación en pausa' : 'Nivel de voz en vivo'}</span>
                    <span className="text-[#10B981] font-mono">
                      {Math.round(audioLevel * 100)}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#090B0E] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#10B981] via-[#34D399] to-[#D4A853] transition-[width] duration-75"
                      style={{ width: `${Math.max(4, Math.round(audioLevel * 100))}%` }}
                    />
                  </div>
                </div>
              )}

              {micWarning && (
                <p className="text-[10px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5">
                  {micWarning}
                </p>
              )}
            </section>

            {/* Facecam Placement & Shape */}
            <section className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 space-y-3">
              <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[#F1F5F9]">
                <Layers className="w-3.5 h-3.5 text-[#D4A853]" />
                Encuadre de tu cámara en la escena
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <span className="text-[10px] text-[#94A3B8]">Forma</span>
                  <div className="grid grid-cols-3 gap-1">
                    {SHAPE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        onClick={() =>
                          onChangeFacecamConfig((prev) => ({ ...prev, shape: opt.id }))
                        }
                        className={`h-7 rounded-md text-[10px] font-medium border transition ${
                          facecamConfig.shape === opt.id
                            ? 'bg-[#D4A853]/20 border-[#D4A853]/60 text-[#F3CF86]'
                            : 'bg-[#0F131A] border-white/[0.08] text-[#94A3B8] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="text-[10px] text-[#94A3B8]">Posición</span>
                  <div className="grid grid-cols-2 gap-1">
                    {POSITION_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        onClick={() =>
                          onChangeFacecamConfig((prev) => ({ ...prev, position: opt.id }))
                        }
                        className={`h-6 rounded-md text-[9.5px] font-medium border transition ${
                          facecamConfig.position === opt.id
                            ? 'bg-[#D4A853]/20 border-[#D4A853]/60 text-[#F3CF86]'
                            : 'bg-[#0F131A] border-white/[0.08] text-[#94A3B8] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-[#94A3B8]">Tamaño en pantalla</span>
                    <span className="text-[#E2E8F0] font-mono">{facecamConfig.sizePct}%</span>
                  </div>
                  <input
                    type="range"
                    min={14}
                    max={34}
                    value={facecamConfig.sizePct}
                    onChange={(e) =>
                      onChangeFacecamConfig((prev) => ({
                        ...prev,
                        sizePct: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[#D4A853] h-1.5 cursor-pointer"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() =>
                      onChangeFacecamConfig((prev) => ({ ...prev, mirror: !prev.mirror }))
                    }
                    title="Efecto espejo horizontal"
                    className={`h-8 px-2.5 rounded-lg text-[10px] font-medium border inline-flex items-center justify-center gap-1 ${
                      facecamConfig.mirror
                        ? 'bg-[#D4A853]/15 border-[#D4A853]/50 text-[#F3CF86]'
                        : 'bg-[#0F131A] border-white/[0.08] text-[#94A3B8]'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    Espejo
                  </button>
                  <button
                    id="btn-toggle-auto-frame-record"
                    type="button"
                    onClick={() =>
                      onChangeFacecamConfig((prev) => ({ ...prev, autoFrame: !prev.autoFrame }))
                    }
                    title="Encuadre inteligente Center Stage con seguimiento facial"
                    className={`h-8 px-2.5 rounded-lg text-[10px] font-medium border inline-flex items-center justify-center gap-1 ${
                      facecamConfig.autoFrame
                        ? 'bg-[#38BDF8]/18 border-[#38BDF8]/55 text-[#7DD3FC]'
                        : 'bg-[#0F131A] border-white/[0.08] text-[#94A3B8]'
                    }`}
                  >
                    <ScanFace className="w-3.5 h-3.5" />
                    Auto-encuadre IA
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Footer Quick Action */}
      <div className="px-4 py-3 border-t border-white/[0.08] bg-[#0E1117] flex items-center justify-between gap-2">
        <span className="text-[10px] text-[#94A3B8] truncate">
          {recordingMode === 'screen'
            ? `Pantalla ${resolveRecordingResolutionSpec(recordingResolution).shortLabel}`
            : `${recordingAspect === '9:16' ? 'Vertical 9:16' : 'Escena 16:9'} · ${resolveRecordingResolutionSpec(recordingResolution).shortLabel}`}
          {includeMic ? ' · Con voz' : ' · Sin voz'}
          {vbg.mode !== 'none' ? ' · Fondo IA' : ''}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {recording && onTogglePauseRecording && (
            <button
              id="btn-studio-pause-now"
              type="button"
              onClick={onTogglePauseRecording}
              className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition border ${
                recordingPaused
                  ? 'bg-[#10B981]/20 border-[#10B981]/55 text-[#6EE7B7] hover:bg-[#10B981]/30'
                  : 'bg-[#181C24] border-white/15 text-[#E2E8F0] hover:border-amber-300/60'
              }`}
            >
              {recordingPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
              {recordingPaused ? 'Reanudar' : 'Pausar'}
            </button>
          )}
          <button
            id="btn-studio-record-now"
            onClick={() => {
              onStartStopRecording();
              if (!recording) onClose();
            }}
            className={`h-8 px-3.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 transition shrink-0 ${
              recording
                ? 'bg-red-500 hover:bg-red-600 text-white'
                : 'bg-[#D4A853] hover:bg-[#E3BA68] text-[#090B0E]'
            }`}
          >
            <Circle className="w-3 h-3 fill-current" />
            {recording ? 'Detener grabación' : 'Iniciar grabación'}
          </button>
        </div>
      </div>
    </div>
  );
};

const SliderRow: React.FC<{
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  value: number;
  onChange: (v: number) => void;
}> = ({ label, valueLabel, min, max, value, onChange }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[10.5px]">
      <span className="text-[#CBD5E1]">{label}</span>
      <span className="text-[#D4A853] font-mono tabular-nums">{valueLabel}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full accent-[#D4A853] h-1.5 cursor-pointer"
    />
  </div>
);
