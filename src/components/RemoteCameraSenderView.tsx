import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  EyeOff,
  FileText,
  Flashlight,
  FlipHorizontal2,
  Focus,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  QrCode,
  Radio,
  RefreshCw,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  StopCircle,
  Sun,
  Wifi,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  connectRemoteCameraSender,
  type RemoteBitratePreset,
  type RemoteCameraCapabilities,
  type RemoteCameraSenderHandle,
  type RemoteSlideNavAction,
  type RemoteStreamStats,
  type RemoteTeleprompterState,
  type SenderBeautyMode,
} from '../services/remoteCameraRtc';
import { SCRIPT_CUES, formatDuration } from '../types/studio';
import {
  CAMERA_COLOR_FILTERS,
  type CameraColorFilterId,
} from '../utils/cameraBeauty';
import {
  decodeNativeQrFromJpegBase64,
  setNativeKeepScreenOn,
} from '../utils/nativeBridge';
import {
  parseRemoteCameraPairingPayload,
  type RemotePairingTarget,
} from '../utils/qrCode';

interface RemoteCameraSenderViewProps {
  initialRoom?: string;
  onClose?: () => void;
}

type SenderStatus = 'idle' | 'scanning' | 'connecting' | 'connected' | 'error';
type SenderDrawer = 'none' | 'pro' | 'filters';

const BITRATE_OPTIONS: Array<{ id: RemoteBitratePreset; label: string }> = [
  { id: 'fluid', label: '3.5M' },
  { id: 'hd', label: '5.5M' },
  { id: 'ultra', label: '7.5M' },
];

const SENDER_BEAUTY_OPTIONS: Array<{ id: SenderBeautyMode; label: string }> = [
  { id: 'off', label: 'Original' },
  { id: 'b612-warm', label: 'B612 Cálido' },
  { id: 'b612-soft', label: 'B612 Suave' },
];

const TeleprompterTextLine: React.FC<{ text: string; fontSize: number }> = ({
  text,
  fontSize,
}) => {
  const parts = text.split(/(\[[^\]]+\])/g);
  return (
    <p className="leading-snug text-[#F8FAFC] select-none" style={{ fontSize: `${fontSize}px` }}>
      {parts.map((part, i) => {
        if (part.startsWith('[') && part.endsWith(']')) {
          const match = SCRIPT_CUES.find((c) => c.tag.toLowerCase() === part.toLowerCase());
          return (
            <span
              key={i}
              style={{
                color: match?.color || '#D4A853',
                backgroundColor: match?.bg || 'rgba(212, 168, 83, 0.2)',
                fontSize: `${Math.max(10, fontSize - 4)}px`,
              }}
              className="inline-block align-middle mx-0.5 px-1.5 py-0.5 rounded-full font-semibold border border-white/10"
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

export const RemoteCameraSenderView: React.FC<RemoteCameraSenderViewProps> = ({
  initialRoom,
  onClose,
}) => {
  const [status, setStatus] = useState<SenderStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [hd, setHd] = useState(true);
  const [bitratePreset, setBitratePreset] = useState<RemoteBitratePreset>('ultra');
  const [remoteMicEnabled, setRemoteMicEnabled] = useState(false);
  const [senderBeauty, setSenderBeauty] = useState<SenderBeautyMode>('off');
  const [senderFilter, setSenderFilter] = useState<CameraColorFilterId>('none');
  const [caps, setCaps] = useState<RemoteCameraCapabilities | null>(null);
  const [stats, setStats] = useState<RemoteStreamStats | null>(null);
  const [teleprompter, setTeleprompter] = useState<RemoteTeleprompterState | null>(null);
  const [showTeleprompter, setShowTeleprompter] = useState(true);
  const [promptFontSize, setPromptFontSize] = useState(18);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [resLabel, setResLabel] = useState('');
  const [drawer, setDrawer] = useState<SenderDrawer>('none');

  const [ipInput, setIpInput] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [portInput, setPortInput] = useState('18765');

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const scannerVideoRef = useRef<HTMLVideoElement | null>(null);
  const scannerStreamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const senderHandleRef = useRef<RemoteCameraSenderHandle | null>(null);
  const autoConnectRanRef = useRef(false);

  const stopScanner = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    scannerStreamRef.current?.getTracks().forEach((t) => t.stop());
    scannerStreamRef.current = null;
    if (scannerVideoRef.current) {
      scannerVideoRef.current.srcObject = null;
    }
  }, []);

  const stopStreaming = useCallback(() => {
    stopScanner();
    senderHandleRef.current?.stop();
    senderHandleRef.current = null;
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
    setRemoteMicEnabled(false);
    setCaps(null);
    setStats(null);
    setTeleprompter(null);
    setDrawer('none');
    setResLabel('');
    setSenderBeauty('off');
    setSenderFilter('none');
    setNativeKeepScreenOn(false);
    setStatus('idle');
  }, [stopScanner]);

  const attachPreviewStream = useCallback((stream: MediaStream) => {
    const vid = previewVideoRef.current;
    if (vid) {
      vid.srcObject = stream;
      void vid.play().catch(() => {});
    }
    const track = stream.getVideoTracks()[0];
    const s = track?.getSettings?.();
    if (s?.width && s?.height) {
      setResLabel(`${s.width}×${s.height}`);
    }
  }, []);

  const syncFromCapabilities = useCallback((next: RemoteCameraCapabilities) => {
    setCaps(next);
    setFacing(next.facingMode);
    setHd(next.hd);
    setBitratePreset(next.bitratePreset);
    setRemoteMicEnabled(next.remoteMicEnabled);
    setTorchSupported(next.torchSupported);
    setTorchOn(next.torchOn);
    setSenderBeauty(next.senderBeauty);
    setSenderFilter(next.senderColorFilter);
  }, []);

  const connectToTarget = useCallback(
    async (target: RemotePairingTarget) => {
      stopScanner();
      senderHandleRef.current?.stop();
      senderHandleRef.current = null;
      setError(null);
      setStatus('connecting');
      setNativeKeepScreenOn(true);

      try {
        const handle = await connectRemoteCameraSender({
          target,
          facingMode: facing,
          hd,
          bitratePreset,
          onStatusChange: (st, msg) => {
            if (st === 'connected') {
              setStatus('connected');
              setError(null);
            } else if (st === 'disconnected') {
              setStatus('idle');
              setNativeKeepScreenOn(false);
              if (msg) setError(msg);
            } else if (st === 'error') {
              setStatus('error');
              setNativeKeepScreenOn(false);
              setError(msg || 'Error de conexión WebRTC.');
            }
          },
          onCapabilitiesChange: syncFromCapabilities,
          onTeleprompterUpdate: (tp) => {
            setTeleprompter(tp);
          },
          onStreamUpdated: attachPreviewStream,
          onStats: setStats,
        });
        senderHandleRef.current = handle;
        attachPreviewStream(handle.stream);
        syncFromCapabilities(handle.getCapabilities());
        setStatus('connected');
      } catch (err) {
        setNativeKeepScreenOn(false);
        setStatus('error');
        setError(
          err instanceof Error
            ? err.message
            : 'No se pudo conectar la cámara remota.'
        );
      }
    },
    [attachPreviewStream, bitratePreset, facing, hd, stopScanner, syncFromCapabilities]
  );

  const startQrScanner = useCallback(async () => {
    stopStreaming();
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Este dispositivo no permite abrir la cámara para escanear QR.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      scannerStreamRef.current = stream;
      setStatus('scanning');

      window.requestAnimationFrame(() => {
        const vid = scannerVideoRef.current;
        if (vid) {
          vid.srcObject = stream;
          void vid.play().catch(() => {});
        }
      });

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const BarcodeDet = (
        window as unknown as {
          BarcodeDetector?: new (opts?: { formats: string[] }) => {
            detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
          };
        }
      ).BarcodeDetector;
      const detector = BarcodeDet ? new BarcodeDet({ formats: ['qr_code'] }) : null;
      let busy = false;

      scanTimerRef.current = window.setInterval(async () => {
        if (busy) return;
        const vid = scannerVideoRef.current;
        if (!vid || vid.readyState < 2 || !vid.videoWidth) return;
        busy = true;
        try {
          let decoded = '';
          if (detector) {
            try {
              const found = await detector.detect(vid);
              decoded = found[0]?.rawValue || '';
            } catch {
              decoded = '';
            }
          }
          if (!decoded && ctx) {
            const targetW = Math.min(640, vid.videoWidth);
            const targetH = Math.round((targetW * vid.videoHeight) / vid.videoWidth);
            canvas.width = targetW;
            canvas.height = targetH;
            ctx.drawImage(vid, 0, 0, targetW, targetH);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.75);
            decoded = decodeNativeQrFromJpegBase64(dataUrl);
          }

          if (decoded) {
            const target = parseRemoteCameraPairingPayload(decoded);
            if (target) {
              stopScanner();
              void connectToTarget(target);
            }
          }
        } finally {
          busy = false;
        }
      }, 350);
    } catch {
      setStatus('error');
      setError('Permiso de cámara denegado o no disponible para escanear QR.');
    }
  }, [connectToTarget, stopScanner, stopStreaming]);

  const handleManualConnect = (e: React.FormEvent) => {
    e.preventDefault();
    const ip = ipInput.trim();
    const pin = pinInput.trim();
    const port = Number(portInput.trim() || '18765');
    const parsed = parseRemoteCameraPairingPayload(`${ip}:${port} ${pin}`);
    if (!parsed) {
      setError('Ingresa una IP Wi-Fi válida (ej. 192.168.1.42) y el PIN de 4 dígitos.');
      return;
    }
    void connectToTarget(parsed);
  };

  const handleSwitchCamera = async () => {
    const handle = senderHandleRef.current;
    if (!handle) return;
    const next = facing === 'environment' ? 'user' : 'environment';
    try {
      await handle.switchFacingMode(next);
    } catch {
      setError('No se pudo cambiar entre cámara trasera y frontal.');
    }
  };

  const handleToggleQuality = async () => {
    const handle = senderHandleRef.current;
    if (!handle) return;
    try {
      await handle.setQuality(!hd);
    } catch {
      setError('No se pudo cambiar la resolución.');
    }
  };

  const handleToggleTorch = async () => {
    const handle = senderHandleRef.current;
    if (!handle) return;
    await handle.toggleTorch(!torchOn);
  };

  const handleToggleRemoteMic = async () => {
    const handle = senderHandleRef.current;
    if (!handle) return;
    const ok = await handle.setRemoteMic(!remoteMicEnabled);
    if (!ok && !remoteMicEnabled) {
      setError('Permiso de micrófono denegado o no disponible en este teléfono.');
    } else {
      setError(null);
    }
  };

  const handleSlideAction = (action: RemoteSlideNavAction) => {
    senderHandleRef.current?.sendSlideAction(action);
  };

  const handleSelectBitrate = async (preset: RemoteBitratePreset) => {
    const handle = senderHandleRef.current;
    if (!handle) return;
    await handle.setBitratePreset(preset);
  };

  const handleSelectSenderBeauty = async (mode: SenderBeautyMode) => {
    const handle = senderHandleRef.current;
    if (!handle) return;
    await handle.setSenderBeauty(mode, senderFilter);
  };

  const handleSelectSenderFilter = async (filterId: CameraColorFilterId) => {
    const handle = senderHandleRef.current;
    if (!handle) return;
    await handle.setSenderBeauty(senderBeauty, filterId);
  };

  // Auto-connect when opened via ?remotecam=ROOM URL
  useEffect(() => {
    if (!initialRoom || autoConnectRanRef.current) return;
    autoConnectRanRef.current = true;
    const origin = window.location.origin;
    void connectToTarget({ kind: 'web-room', origin, room: initialRoom.toUpperCase() });
  }, [initialRoom, connectToTarget]);

  // Ensure streams & screen wake lock release cleanly on unmount
  useEffect(() => {
    return () => {
      stopStreaming();
    };
  }, [stopStreaming]);

  const statusBadge =
    status === 'connected'
      ? { label: 'EN VIVO · Pro 1080p', cls: 'bg-[#10B981]/20 text-[#34D399] border-[#10B981]/45' }
      : status === 'connecting'
        ? { label: 'Conectando…', cls: 'bg-[#D4A853]/20 text-[#F3CF86] border-[#D4A853]/45' }
        : status === 'scanning'
          ? { label: 'Escaneando QR', cls: 'bg-[#38BDF8]/20 text-[#7DD3FC] border-[#38BDF8]/45' }
          : { label: 'Desconectado', cls: 'bg-white/5 text-[#94A3B8] border-white/10' };

  const liveResText =
    stats && stats.width > 0 && stats.height > 0
      ? `${stats.width}×${stats.height}`
      : resLabel;
  const senderFilterActive = senderBeauty !== 'off' || senderFilter !== 'none';

  return (
    <div className="fixed inset-0 z-[90] h-[100dvh] bg-[#090B0E] text-[#F1F5F9] flex flex-col select-none">
      {/* Header */}
      <header className="h-14 shrink-0 px-3 sm:px-4 bg-[#11141A] border-b border-white/[0.08] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#D4A853]/15 border border-[#D4A853]/35 flex items-center justify-center text-[#D4A853] shrink-0">
            <Smartphone className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-[13px] font-semibold leading-tight truncate">
              Cámara Remota Pro + Teleprompter
            </h1>
            <p className="text-[10px] text-[#94A3B8] truncate">
              1080p · Mic. inalámbrico · Guion junto al lente y control de láminas
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap ${statusBadge.cls}`}
          >
            {statusBadge.label}
          </span>
          {onClose && (
            <button
              type="button"
              onClick={() => {
                stopStreaming();
                onClose();
              }}
              className="h-8 px-2.5 rounded-lg bg-[#181C24] hover:bg-[#232936] border border-white/10 text-[11px] font-medium text-[#E2E8F0] inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      {status === 'connected' ? (
        <div className="flex-1 min-h-0 relative bg-black flex flex-col">
          <video
            ref={previewVideoRef}
            autoPlay
            muted
            playsInline
            className={`w-full h-full object-cover ${facing === 'user' ? '-scale-x-100' : ''}`}
          />

          {/* Top Telemetry + Lens-Aligned Teleprompter Overlay */}
          <div className="absolute inset-x-0 top-0 p-3 flex flex-col gap-2 pointer-events-none max-h-[54%]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="px-2.5 py-1 rounded-full bg-black/75 border border-[#10B981]/50 text-[#34D399] text-[10.5px] font-semibold inline-flex items-center gap-1.5 backdrop-blur-md">
                <Radio className="w-3.5 h-3.5 animate-pulse" />
                EN VIVO{liveResText ? ` · ${liveResText}` : ''}
                {stats && stats.fps > 0 ? ` · ${stats.fps}fps` : ''}
                {stats && stats.bitrateMbps > 0 ? ` · ${stats.bitrateMbps.toFixed(1)} Mbps` : ''}
                {' · '}
                {facing === 'environment' ? 'Trasera' : 'Frontal'}
              </span>
              {remoteMicEnabled && (
                <span className="px-2 py-1 rounded-full bg-[#10B981]/25 border border-[#10B981]/55 text-[#A7F3D0] text-[10px] font-semibold inline-flex items-center gap-1 backdrop-blur-md">
                  <Mic className="w-3 h-3" />
                  Mic. activo
                </span>
              )}
              {senderFilterActive && (
                <span className="px-2 py-1 rounded-full bg-[#D4A853]/25 border border-[#D4A853]/55 text-[#F3CF86] text-[10px] font-semibold backdrop-blur-md">
                  {senderBeauty === 'b612-warm'
                    ? 'B612 Cálido'
                    : senderBeauty === 'b612-soft'
                      ? 'B612 Suave'
                      : CAMERA_COLOR_FILTERS.find((f) => f.id === senderFilter)?.name || 'Filtro'}
                </span>
              )}
            </div>

            {showTeleprompter && teleprompter && (
              <div className="pointer-events-auto rounded-2xl bg-black/78 border border-white/15 backdrop-blur-xl shadow-2xl flex flex-col overflow-hidden max-h-[42dvh]">
                <div className="px-3 py-1.5 border-b border-white/10 bg-[#0E1117]/80 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-[#D4A853]/20 text-[#F3CF86] text-[9.5px] font-bold font-mono shrink-0">
                      {teleprompter.slideIndex + 1}/{teleprompter.totalSlides}
                    </span>
                    <span className="text-[11px] font-semibold text-white truncate">
                      {teleprompter.slideTitle || 'Sin título'}
                    </span>
                    {teleprompter.recording && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold font-mono shrink-0 ${
                          teleprompter.recordingPaused
                            ? 'bg-amber-500/25 text-amber-200'
                            : 'bg-red-500/30 text-red-200'
                        }`}
                      >
                        {teleprompter.recordingPaused ? 'PAUSA' : 'REC'}{' '}
                        {formatDuration(teleprompter.recordingSec)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPromptFontSize((s) => Math.max(14, s - 2))}
                      className="h-6 px-1.5 rounded bg-white/10 text-[10px] font-bold text-white"
                      aria-label="Reducir texto"
                    >
                      A-
                    </button>
                    <button
                      type="button"
                      onClick={() => setPromptFontSize((s) => Math.min(28, s + 2))}
                      className="h-6 px-1.5 rounded bg-white/10 text-[10px] font-bold text-white"
                      aria-label="Aumentar texto"
                    >
                      A+
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowTeleprompter(false)}
                      className="h-6 w-6 rounded bg-white/10 text-[#CBD5E1] flex items-center justify-center"
                      aria-label="Ocultar guion"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="px-3.5 py-2.5 overflow-y-auto space-y-2">
                  {teleprompter.scriptParagraphs.length === 0 ? (
                    <p className="text-[12px] text-[#94A3B8] italic">
                      Esta lámina no tiene guion escrito.
                    </p>
                  ) : (
                    teleprompter.scriptParagraphs.map((line, idx) => (
                      <TeleprompterTextLine key={idx} text={line} fontSize={promptFontSize} />
                    ))
                  )}
                  {teleprompter.nextSlideTitle && (
                    <div className="pt-1.5 border-t border-white/10 text-[10px] text-[#94A3B8] truncate">
                      Siguiente: <span className="text-[#CBD5E1]">{teleprompter.nextSlideTitle}</span>
                    </div>
                  )}
                </div>

                <div className="px-2.5 py-1.5 border-t border-white/10 bg-[#0E1117]/80 grid grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    disabled={teleprompter.slideIndex <= 0}
                    onClick={() => handleSlideAction('prev')}
                    className="h-8 rounded-lg bg-[#181C24] border border-white/12 text-[10.5px] font-semibold text-white inline-flex items-center justify-center gap-0.5 disabled:opacity-35"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Ant.
                  </button>
                  <button
                    type="button"
                    disabled={teleprompter.slideIndex + 1 >= teleprompter.totalSlides}
                    onClick={() => handleSlideAction('next')}
                    className="h-8 rounded-lg bg-[#D4A853] text-[#090B0E] text-[10.5px] font-bold inline-flex items-center justify-center gap-0.5 disabled:opacity-35"
                  >
                    Sig.
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSlideAction('blackout')}
                    className={`h-8 rounded-lg border text-[10px] font-semibold inline-flex items-center justify-center gap-1 ${
                      teleprompter.blackout
                        ? 'bg-[#D4A853]/25 border-[#D4A853]/65 text-[#F3CF86]'
                        : 'bg-[#181C24] border-white/12 text-[#CBD5E1]'
                    }`}
                  >
                    <EyeOff className="w-3 h-3" />
                    Negro
                  </button>
                  {teleprompter.recording ? (
                    <button
                      type="button"
                      onClick={() => handleSlideAction('togglePauseRecord')}
                      className={`h-8 rounded-lg border text-[10px] font-semibold inline-flex items-center justify-center gap-1 ${
                        teleprompter.recordingPaused
                          ? 'bg-[#10B981]/25 border-[#10B981]/60 text-[#6EE7B7]'
                          : 'bg-amber-500/25 border-amber-400/60 text-amber-200'
                      }`}
                    >
                      {teleprompter.recordingPaused ? (
                        <Play className="w-3 h-3" />
                      ) : (
                        <Pause className="w-3 h-3" />
                      )}
                      {teleprompter.recordingPaused ? 'Seguir' : 'Pausa'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSlideAction('toggleRecord')}
                      className="h-8 rounded-lg bg-red-600/85 border border-red-400/50 text-white text-[10px] font-semibold inline-flex items-center justify-center gap-1"
                    >
                      <Circle className="w-2.5 h-2.5 fill-current" />
                      Grabar
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="absolute inset-x-0 bottom-0 p-3.5 bg-gradient-to-t from-black/95 via-black/75 to-transparent flex flex-col gap-2.5">
            {error && (
              <div className="px-3 py-1.5 rounded-lg bg-red-500/20 border border-red-400/40 text-red-200 text-[11px] text-center">
                {error}
              </div>
            )}

            {/* Toggleable Pro Drawer (EV / Focus / Zoom / Bitrate) */}
            {drawer === 'pro' && (
              <div className="rounded-xl bg-[#11141A]/95 border border-white/15 p-3 space-y-2.5 backdrop-blur-xl">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-semibold text-[#F1F5F9]">
                    Calidad WebRTC Pro
                  </span>
                  <div className="flex items-center gap-1">
                    {BITRATE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => void handleSelectBitrate(opt.id)}
                        className={`h-6 px-2 rounded-md text-[10px] font-semibold border transition ${
                          bitratePreset === opt.id
                            ? 'bg-[#10B981]/25 text-[#6EE7B7] border-[#10B981]/60'
                            : 'bg-[#181C24] text-[#94A3B8] border-white/10'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {caps?.exposure.supported && (
                  <label className="block space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="inline-flex items-center gap-1 text-[#CBD5E1]">
                        <Sun className="w-3 h-3 text-[#D4A853]" />
                        Exposición (EV)
                      </span>
                      <span className="font-mono text-[#D4A853]">
                        {caps.exposure.value > 0
                          ? `+${caps.exposure.value.toFixed(1)}`
                          : caps.exposure.value.toFixed(1)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={caps.exposure.min}
                      max={caps.exposure.max}
                      step={caps.exposure.step || 0.25}
                      value={caps.exposure.value}
                      onChange={(e) => {
                        void senderHandleRef.current?.setExposure(Number(e.target.value));
                      }}
                      className="w-full accent-[#D4A853] h-1.5"
                    />
                  </label>
                )}

                {caps?.zoom.supported && (
                  <label className="block space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="inline-flex items-center gap-1 text-[#CBD5E1]">
                        <ZoomIn className="w-3 h-3 text-[#38BDF8]" />
                        Zoom óptico / digital
                      </span>
                      <span className="font-mono text-[#38BDF8]">
                        {caps.zoom.value.toFixed(1)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      min={caps.zoom.min}
                      max={Math.min(caps.zoom.max, 6)}
                      step={caps.zoom.step || 0.1}
                      value={Math.min(caps.zoom.value, 6)}
                      onChange={(e) => {
                        void senderHandleRef.current?.setZoom(Number(e.target.value));
                      }}
                      className="w-full accent-[#38BDF8] h-1.5"
                    />
                  </label>
                )}

                {(caps?.focusModeSupported || caps?.focusDistance.supported) && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 text-[10px] text-[#CBD5E1]">
                        <Focus className="w-3 h-3 text-[#10B981]" />
                        Enfoque
                      </span>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => void senderHandleRef.current?.setFocus('continuous')}
                          className={`h-6 px-2 rounded text-[10px] font-semibold border ${
                            caps.focusMode === 'continuous'
                              ? 'bg-[#10B981]/25 text-[#6EE7B7] border-[#10B981]/60'
                              : 'bg-[#181C24] text-[#94A3B8] border-white/10'
                          }`}
                        >
                          Auto AF
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void senderHandleRef.current?.setFocus(
                              'manual',
                              caps.focusDistance.value
                            )
                          }
                          className={`h-6 px-2 rounded text-[10px] font-semibold border ${
                            caps.focusMode === 'manual'
                              ? 'bg-[#D4A853]/25 text-[#F3CF86] border-[#D4A853]/60'
                              : 'bg-[#181C24] text-[#94A3B8] border-white/10'
                          }`}
                        >
                          Manual MF
                        </button>
                      </div>
                    </div>
                    {caps.focusMode === 'manual' && caps.focusDistance.supported && (
                      <input
                        type="range"
                        min={caps.focusDistance.min}
                        max={caps.focusDistance.max}
                        step={caps.focusDistance.step || 0.05}
                        value={caps.focusDistance.value}
                        onChange={(e) => {
                          void senderHandleRef.current?.setFocus('manual', Number(e.target.value));
                        }}
                        className="w-full accent-[#D4A853] h-1.5"
                      />
                    )}
                  </div>
                )}

                {caps &&
                  !caps.exposure.supported &&
                  !caps.zoom.supported &&
                  !caps.focusModeSupported &&
                  !caps.focusDistance.supported && (
                    <p className="text-[10px] text-[#94A3B8]">
                      Este lente solo reporta control de bitrate y calidad en el navegador Android.
                      Puedes ajustar luz y color desde la tablet.
                    </p>
                  )}
              </div>
            )}

            {/* Toggleable B612 & Modern Color Filters Drawer */}
            {drawer === 'filters' && (
              <div className="rounded-xl bg-[#11141A]/95 border border-white/15 p-3 space-y-2.5 backdrop-blur-xl">
                <div className="grid grid-cols-3 gap-1.5">
                  {SENDER_BEAUTY_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void handleSelectSenderBeauty(opt.id)}
                      className={`h-8 rounded-lg text-[10.5px] font-semibold border transition ${
                        senderBeauty === opt.id
                          ? 'bg-[#D4A853]/25 border-[#D4A853]/70 text-[#F3CF86]'
                          : 'bg-[#181C24] border-white/10 text-[#CBD5E1]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                  {CAMERA_COLOR_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => void handleSelectSenderFilter(f.id)}
                      className={`px-2.5 h-7 rounded-full border text-[10px] font-semibold inline-flex items-center gap-1.5 shrink-0 transition ${
                        senderFilter === f.id
                          ? 'bg-[#D4A853]/22 border-[#D4A853]/70 text-white'
                          : 'bg-[#181C24] border-white/12 text-[#CBD5E1]'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/30"
                        style={{ backgroundColor: f.swatch }}
                      />
                      {f.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Compact Control Bar */}
            <div className="grid grid-cols-5 gap-1.5">
              <button
                type="button"
                onClick={handleSwitchCamera}
                className="h-11 rounded-xl bg-[#181C24]/90 border border-white/15 text-[#F1F5F9] text-[10px] font-semibold inline-flex flex-col items-center justify-center gap-0.5 backdrop-blur-md"
              >
                <FlipHorizontal2 className="w-4 h-4 text-[#D4A853]" />
                {facing === 'environment' ? 'Frontal' : 'Trasera'}
              </button>

              <button
                type="button"
                onClick={handleToggleQuality}
                className={`h-11 rounded-xl border text-[10px] font-semibold inline-flex flex-col items-center justify-center gap-0.5 backdrop-blur-md ${
                  hd
                    ? 'bg-[#D4A853]/25 border-[#D4A853]/70 text-[#F3CF86]'
                    : 'bg-[#181C24]/90 border-white/15 text-[#F1F5F9]'
                }`}
              >
                <Camera className="w-4 h-4" />
                {hd ? '1080p' : '720p'}
              </button>

              <button
                type="button"
                onClick={() => void handleToggleRemoteMic()}
                className={`h-11 rounded-xl border text-[10px] font-semibold inline-flex flex-col items-center justify-center gap-0.5 backdrop-blur-md ${
                  remoteMicEnabled
                    ? 'bg-[#10B981]/25 border-[#10B981]/70 text-[#A7F3D0]'
                    : 'bg-[#181C24]/90 border-white/15 text-[#F1F5F9]'
                }`}
              >
                {remoteMicEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                {remoteMicEnabled ? 'Mic ON' : 'Mic Off'}
              </button>

              <button
                type="button"
                onClick={() => setDrawer((d) => (d === 'pro' ? 'none' : 'pro'))}
                className={`h-11 rounded-xl border text-[10px] font-semibold inline-flex flex-col items-center justify-center gap-0.5 backdrop-blur-md ${
                  drawer === 'pro'
                    ? 'bg-[#38BDF8]/25 border-[#38BDF8]/70 text-[#BAE6FD]'
                    : 'bg-[#181C24]/90 border-white/15 text-[#F1F5F9]'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
                EV/AF
              </button>

              <button
                type="button"
                onClick={() => setDrawer((d) => (d === 'filters' ? 'none' : 'filters'))}
                className={`h-11 rounded-xl border text-[10px] font-semibold inline-flex flex-col items-center justify-center gap-0.5 backdrop-blur-md ${
                  drawer === 'filters' || senderFilterActive
                    ? 'bg-[#D4A853]/25 border-[#D4A853]/70 text-[#F3CF86]'
                    : 'bg-[#181C24]/90 border-white/15 text-[#F1F5F9]'
                }`}
              >
                <Sparkles className="w-4 h-4" />
                B612
              </button>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowTeleprompter((v) => !v)}
                className={`h-10 px-3 rounded-xl border text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 backdrop-blur-md shrink-0 ${
                  showTeleprompter
                    ? 'bg-[#D4A853]/22 border-[#D4A853]/60 text-[#F3CF86]'
                    : 'bg-[#181C24]/90 border-white/15 text-[#CBD5E1]'
                }`}
              >
                <FileText className="w-4 h-4" />
                Guion
              </button>
              {torchSupported && facing === 'environment' && (
                <button
                  type="button"
                  onClick={handleToggleTorch}
                  className={`h-10 px-3.5 rounded-xl border text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 backdrop-blur-md shrink-0 ${
                    torchOn
                      ? 'bg-amber-400/25 border-amber-300 text-amber-200'
                      : 'bg-[#181C24]/90 border-white/15 text-[#F1F5F9]'
                  }`}
                >
                  <Flashlight className="w-4 h-4" />
                  {torchOn ? 'Luz ON' : 'Luz'}
                </button>
              )}
              <button
                type="button"
                onClick={stopStreaming}
                className="flex-1 h-10 rounded-xl bg-red-600/90 hover:bg-red-500 border border-red-400/40 text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <StopCircle className="w-4 h-4" />
                Detener
              </button>
            </div>
          </div>
        </div>
      ) : status === 'scanning' ? (
        <div className="flex-1 min-h-0 relative bg-black flex flex-col items-center justify-center">
          <video
            ref={scannerVideoRef}
            autoPlay
            muted
            playsInline
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <div className="w-60 h-60 relative">
              <div className="absolute top-0 left-0 w-9 h-9 border-t-4 border-l-4 border-[#D4A853] rounded-tl-xl" />
              <div className="absolute top-0 right-0 w-9 h-9 border-t-4 border-r-4 border-[#D4A853] rounded-tr-xl" />
              <div className="absolute bottom-0 left-0 w-9 h-9 border-b-4 border-l-4 border-[#D4A853] rounded-bl-xl" />
              <div className="absolute bottom-0 right-0 w-9 h-9 border-b-4 border-r-4 border-[#D4A853] rounded-br-xl" />
            </div>
            <p className="mt-4 px-4 py-1.5 rounded-full bg-black/75 text-[#F1F5F9] text-[11.5px] font-medium border border-white/15">
              Apunta al código QR del dispositivo principal
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopScanner();
              setStatus('idle');
            }}
            className="absolute bottom-6 h-10 px-5 rounded-xl bg-[#181C24]/95 border border-white/20 text-white text-[12px] font-semibold"
          >
            Cancelar escaneo
          </button>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 flex flex-col items-center justify-center">
          <div className="w-full max-w-md space-y-4">
            <div className="rounded-2xl bg-[#11141A] border border-white/[0.1] p-5 space-y-4 shadow-2xl">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-[#D4A853]/15 border border-[#D4A853]/35 flex items-center justify-center text-[#D4A853] shrink-0">
                  <QrCode className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-[14px] font-semibold text-[#F1F5F9]">
                    Transmitir cámara y guion desde este teléfono
                  </h2>
                  <p className="text-[11px] text-[#94A3B8]">
                    Wi-Fi local sin internet · 1080p, micrófono remoto y Teleprompter
                  </p>
                </div>
              </div>

              {error && (
                <div className="rounded-xl bg-red-500/12 border border-red-500/30 px-3 py-2 text-[11px] text-red-200">
                  {error}
                </div>
              )}

              {status === 'connecting' ? (
                <div className="py-6 flex flex-col items-center justify-center gap-2.5 text-[#D4A853]">
                  <Loader2 className="w-7 h-7 animate-spin" />
                  <span className="text-[12px] font-medium">
                    Enlazando cámara trasera 1080p por Wi-Fi P2P…
                  </span>
                </div>
              ) : (
                <>
                  <button
                    id="btn-sender-scan-qr"
                    type="button"
                    onClick={startQrScanner}
                    className="w-full h-12 rounded-xl bg-[#D4A853] hover:bg-[#E3BA68] text-[#090B0E] text-[13px] font-bold inline-flex items-center justify-center gap-2 shadow-lg transition"
                  >
                    <QrCode className="w-5 h-5" />
                    Escanear QR del otro dispositivo
                  </button>

                  <div className="flex items-center gap-2 text-[10px] text-[#64748B] uppercase tracking-wider">
                    <span className="flex-1 h-px bg-white/[0.08]" />
                    <span>o conecta con IP y PIN</span>
                    <span className="flex-1 h-px bg-white/[0.08]" />
                  </div>

                  <form onSubmit={handleManualConnect} className="space-y-2.5">
                    <div className="grid grid-cols-[1fr_92px] gap-2">
                      <label className="space-y-1">
                        <span className="text-[10px] text-[#94A3B8]">IP Wi-Fi</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={ipInput}
                          onChange={(e) => setIpInput(e.target.value)}
                          placeholder="192.168.1.42"
                          className="w-full h-10 px-3 rounded-lg bg-[#090B0E] border border-white/15 text-[12.5px] text-white placeholder-[#475569] outline-none focus:border-[#D4A853]"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[10px] text-[#94A3B8]">Código PIN</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={pinInput}
                          onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                          placeholder="4829"
                          className="w-full h-10 px-3 rounded-lg bg-[#090B0E] border border-white/15 text-[12.5px] font-mono tracking-widest text-white placeholder-[#475569] outline-none focus:border-[#D4A853]"
                        />
                      </label>
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="w-28 space-y-1">
                        <span className="text-[10px] text-[#94A3B8]">Puerto (opc.)</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={portInput}
                          onChange={(e) => setPortInput(e.target.value.replace(/\D/g, ''))}
                          className="w-full h-9 px-2.5 rounded-lg bg-[#090B0E] border border-white/12 text-[11.5px] font-mono text-[#CBD5E1] outline-none focus:border-[#D4A853]"
                        />
                      </label>
                      <button
                        id="btn-sender-manual-connect"
                        type="submit"
                        className="flex-1 h-9 mt-4 rounded-lg bg-[#10B981]/20 hover:bg-[#10B981]/30 border border-[#10B981]/50 text-[#34D399] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <Wifi className="w-4 h-4" />
                        Conectar por Wi-Fi
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>

            <div className="rounded-xl bg-[#11141A]/70 border border-white/[0.06] px-4 py-3 text-[11px] text-[#94A3B8] space-y-1">
              <div className="flex items-center gap-1.5 text-[#E2E8F0] font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" />
                LuminaSlide v2.3.0
              </div>
              <p>
                Coloca este teléfono frente a ti: podrás leer tu{' '}
                <strong className="text-[#CBD5E1]">guion justo al lado del lente</strong>, pasar
                láminas a distancia y enviar tu voz por el micrófono más cercano.
              </p>
              {status === 'error' && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStatus('idle');
                  }}
                  className="mt-1 inline-flex items-center gap-1 text-[#D4A853] font-medium"
                >
                  <RefreshCw className="w-3 h-3" />
                  Intentar de nuevo
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
