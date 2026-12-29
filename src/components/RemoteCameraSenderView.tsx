import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Flashlight,
  FlipHorizontal2,
  Loader2,
  QrCode,
  Radio,
  RefreshCw,
  Smartphone,
  StopCircle,
  Wifi,
  X,
} from 'lucide-react';
import {
  connectRemoteCameraSender,
  type RemoteCameraSenderHandle,
} from '../services/remoteCameraRtc';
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

export const RemoteCameraSenderView: React.FC<RemoteCameraSenderViewProps> = ({
  initialRoom,
  onClose,
}) => {
  const [status, setStatus] = useState<SenderStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [hd, setHd] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [resLabel, setResLabel] = useState('');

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
    setResLabel('');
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
        });
        senderHandleRef.current = handle;
        attachPreviewStream(handle.stream);
        setTorchSupported(handle.supportsTorch());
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
    [attachPreviewStream, facing, hd, stopScanner]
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
      const nextStream = await handle.switchFacingMode(next);
      setFacing(next);
      setTorchOn(false);
      setTorchSupported(handle.supportsTorch());
      attachPreviewStream(nextStream);
    } catch {
      setError('No se pudo cambiar entre cámara trasera y frontal.');
    }
  };

  const handleToggleQuality = async () => {
    const handle = senderHandleRef.current;
    if (!handle) return;
    const nextHd = !hd;
    try {
      const nextStream = await handle.setQuality(nextHd);
      setHd(nextHd);
      attachPreviewStream(nextStream);
    } catch {
      setError('No se pudo cambiar la resolución.');
    }
  };

  const handleToggleTorch = async () => {
    const handle = senderHandleRef.current;
    if (!handle) return;
    const next = !torchOn;
    const ok = await handle.toggleTorch(next);
    if (ok) setTorchOn(next);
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
      ? { label: 'EN VIVO · Wi-Fi P2P', cls: 'bg-[#10B981]/20 text-[#34D399] border-[#10B981]/45' }
      : status === 'connecting'
        ? { label: 'Conectando…', cls: 'bg-[#D4A853]/20 text-[#F3CF86] border-[#D4A853]/45' }
        : status === 'scanning'
          ? { label: 'Escaneando QR', cls: 'bg-[#38BDF8]/20 text-[#7DD3FC] border-[#38BDF8]/45' }
          : { label: 'Desconectado', cls: 'bg-white/5 text-[#94A3B8] border-white/10' };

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
              Modo Cámara Remota HD
            </h1>
            <p className="text-[10px] text-[#94A3B8] truncate">
              Usa este teléfono como cámara inalámbrica para tu tablet u otro teléfono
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

          <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5">
            <span className="px-2.5 py-1 rounded-full bg-black/70 border border-[#10B981]/50 text-[#34D399] text-[10.5px] font-semibold inline-flex items-center gap-1.5 backdrop-blur-md">
              <Radio className="w-3.5 h-3.5 animate-pulse" />
              EN VIVO{resLabel ? ` · ${resLabel}` : ''} · {facing === 'environment' ? 'Trasera' : 'Frontal'}
            </span>
          </div>

          <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/90 via-black/60 to-transparent flex flex-col gap-3">
            {error && (
              <div className="px-3 py-1.5 rounded-lg bg-red-500/20 border border-red-400/40 text-red-200 text-[11px] text-center">
                {error}
              </div>
            )}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={handleSwitchCamera}
                className="h-11 rounded-xl bg-[#181C24]/90 border border-white/15 text-[#F1F5F9] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 backdrop-blur-md"
              >
                <FlipHorizontal2 className="w-4 h-4 text-[#D4A853]" />
                {facing === 'environment' ? 'Frontal' : 'Trasera'}
              </button>

              <button
                type="button"
                onClick={handleToggleQuality}
                className={`h-11 rounded-xl border text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 backdrop-blur-md ${
                  hd
                    ? 'bg-[#D4A853]/25 border-[#D4A853]/70 text-[#F3CF86]'
                    : 'bg-[#181C24]/90 border-white/15 text-[#F1F5F9]'
                }`}
              >
                <Camera className="w-4 h-4" />
                {hd ? '1080p HD' : '720p Fluido'}
              </button>

              {torchSupported && facing === 'environment' ? (
                <button
                  type="button"
                  onClick={handleToggleTorch}
                  className={`h-11 rounded-xl border text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 backdrop-blur-md ${
                    torchOn
                      ? 'bg-amber-400/25 border-amber-300 text-amber-200'
                      : 'bg-[#181C24]/90 border-white/15 text-[#F1F5F9]'
                  }`}
                >
                  <Flashlight className="w-4 h-4" />
                  {torchOn ? 'Luz ON' : 'Linterna'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopStreaming}
                  className="h-11 rounded-xl bg-red-600/90 hover:bg-red-500 border border-red-400/40 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <StopCircle className="w-4 h-4" />
                  Detener
                </button>
              )}
            </div>

            {torchSupported && facing === 'environment' && (
              <button
                type="button"
                onClick={stopStreaming}
                className="h-10 w-full rounded-xl bg-red-600/90 hover:bg-red-500 border border-red-400/40 text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <StopCircle className="w-4 h-4" />
                Detener transmisión
              </button>
            )}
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
                    Transmitir cámara a tu tablet u otro teléfono
                  </h2>
                  <p className="text-[11px] text-[#94A3B8]">
                    Sin servidores externos · Directo por tu Wi-Fi o Zona Wi-Fi (Hotspot)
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
                    Enlazando cámara trasera por Wi-Fi P2P…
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
                Consejo de calidad
              </div>
              <p>
                Por defecto se abre la <strong className="text-[#CBD5E1]">cámara trasera</strong> para
                mayor nitidez. En la tablet/teléfono principal se aplican Beauty IA, TikTok / B612 Pro,
                fondos virtuales y grabación 16:9.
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
