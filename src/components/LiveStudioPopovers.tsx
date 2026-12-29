import React, { useMemo, useState } from 'react';
import {
  BatteryCharging,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileDown,
  Hand,
  Headphones,
  MessageSquare,
  Monitor,
  Music2,
  Pause,
  Pin,
  Play,
  QrCode,
  Radio,
  ShieldCheck,
  Sparkles,
  Square,
  Timer,
  Trash2,
  Tv2,
  Upload,
  Volume2,
  Wifi,
  X,
  Zap,
  Plus,
} from 'lucide-react';
import {
  MUSIC_TRACKS,
  SOUND_EFFECTS,
  type LiveAudioState,
  type MusicTrackId,
  type SoundEffectId,
} from '../services/liveAudioStudio';
import {
  POLL_PRESETS,
  computePollPercentages,
  type AudienceHubSnapshot,
  type AudiencePollState,
  type ExternalDisplayStatus,
} from '../services/audienceHub';
import {
  RTMP_PLATFORMS,
  RTMP_QUALITY_PRESETS,
  maskStreamKey,
  resolveRtmpDimensions,
  type RtmpLiveStatus,
  type RtmpPlatformId,
  type RtmpQualityPresetId,
  type RtmpStreamSettings,
} from '../services/rtmpLiveService';
import {
  BROADCAST_THEMES,
  formatCountdownClock,
  type BroadcastOverlayState,
  type BroadcastThemeId,
  type LowerThirdItem,
} from '../services/broadcastOverlay';
import { ANIMATED_BACKDROPS } from '../services/animatedBackdrops';
import type { AnimatedBackdropId } from '../types/studio';
import { generateQrSvg } from '../utils/qrCode';
import { generateNativeQrSvg, isAndroidNativeApp } from '../utils/nativeBridge';

function makeQrSvg(url: string): string {
  if (!url) return '';
  return generateNativeQrSvg(url) || generateQrSvg(url);
}

// ============================================================================
// 1. Live Audio Studio Popover (Music + Auto-Ducking, 6 SFX, Noise Reduction)
// ============================================================================

interface LiveAudioPopoverProps {
  open: boolean;
  onClose: () => void;
  audioState: LiveAudioState;
  recording: boolean;
  onSelectTrack: (trackId: MusicTrackId) => void;
  onTogglePlayMusic: () => void;
  onChangeVolume: (v: number) => void;
  onToggleAutoDucking: () => void;
  onToggleMonitorLocally: () => void;
  onToggleNoiseReduction: () => void;
  onPlaySfx: (id: SoundEffectId) => void;
}

export const LiveAudioPopover: React.FC<LiveAudioPopoverProps> = ({
  open,
  onClose,
  audioState,
  recording,
  onSelectTrack,
  onTogglePlayMusic,
  onChangeVolume,
  onToggleAutoDucking,
  onToggleMonitorLocally,
  onToggleNoiseReduction,
  onPlaySfx,
}) => {
  if (!open) return null;

  return (
    <div
      id="popover-live-audio"
      className="fixed top-[58px] right-2 sm:right-4 z-[65] w-[calc(100vw-16px)] sm:w-[368px] max-h-[calc(100dvh-74px)] rounded-2xl bg-[#11141A]/98 backdrop-blur-xl border border-white/[0.12] shadow-2xl flex flex-col overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-white/[0.08] bg-[#0E1117] flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <Music2 className="w-4 h-4 text-[#D4A853] shrink-0" />
          <div className="min-w-0">
            <h3 className="text-[12.5px] font-semibold text-white truncate">
              Estudio de Audio en Vivo
            </h3>
            <p className="text-[10px] text-[#94A3B8] truncate">
              Música con auto-ducking, efectos SFX y reducción de ruido
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="w-7 h-7 rounded-lg bg-[#181C24] hover:bg-[#222834] text-[#94A3B8] hover:text-white flex items-center justify-center shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
        {/* Background Music */}
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[#F1F5F9]">Música de fondo (Offline)</span>
            {audioState.duckingActive && audioState.playing && (
              <span className="px-2 py-0.5 rounded-full bg-[#10B981]/18 border border-[#10B981]/40 text-[9.5px] font-semibold text-[#34D399]">
                Auto-ducking activo
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {MUSIC_TRACKS.map((track) => {
              const selected = audioState.trackId === track.id;
              const isPlaying = selected && audioState.playing;
              return (
                <button
                  key={track.id}
                  id={`btn-music-track-${track.id}`}
                  type="button"
                  onClick={() => onSelectTrack(track.id)}
                  className={`p-2 rounded-xl border text-left transition ${
                    selected
                      ? 'bg-[#1C222D] border-[#D4A853]/70 text-white'
                      : 'bg-[#181C24] border-white/[0.08] text-[#CBD5E1] hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold truncate">{track.name}</span>
                    {isPlaying ? (
                      <Pause className="w-3 h-3 shrink-0" style={{ color: track.accentColor }} />
                    ) : (
                      <Play className="w-3 h-3 shrink-0 opacity-60" style={{ color: track.accentColor }} />
                    )}
                  </div>
                  <div className="text-[9.5px] text-[#94A3B8] truncate mt-0.5">
                    {track.subtitle}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="rounded-xl bg-[#181C24] border border-white/[0.08] p-2.5 space-y-2.5">
            <div className="flex items-center gap-2">
              <button
                id="btn-music-play-stop"
                type="button"
                onClick={onTogglePlayMusic}
                className={`h-8 px-3 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 transition ${
                  audioState.playing
                    ? 'bg-red-500/20 border border-red-400/50 text-red-200'
                    : 'bg-[#D4A853] text-[#090B0E]'
                }`}
              >
                {audioState.playing ? (
                  <>
                    <Square className="w-3 h-3 fill-current" />
                    Detener
                  </>
                ) : (
                  <>
                    <Play className="w-3 h-3 fill-current" />
                    Reproducir
                  </>
                )}
              </button>
              <div className="flex-1 space-y-1">
                <div className="flex items-center justify-between text-[10px] text-[#94A3B8]">
                  <span className="inline-flex items-center gap-1">
                    <Volume2 className="w-3 h-3" /> Volumen
                  </span>
                  <span className="font-mono text-[#E2E8F0]">
                    {Math.round(audioState.musicVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(audioState.musicVolume * 100)}
                  onChange={(e) => onChangeVolume(Number(e.target.value) / 100)}
                  className="w-full accent-[#D4A853] h-1.5 cursor-pointer"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                id="btn-toggle-autoducking"
                type="button"
                onClick={onToggleAutoDucking}
                className={`h-7 px-2 rounded-lg text-[10px] font-semibold border transition ${
                  audioState.autoDucking
                    ? 'bg-[#10B981]/18 border-[#10B981]/50 text-[#6EE7B7]'
                    : 'bg-[#0F131A] border-white/[0.08] text-[#94A3B8]'
                }`}
              >
                Auto-ducking: {audioState.autoDucking ? 'ON' : 'OFF'}
              </button>
              <button
                id="btn-toggle-monitor-audio"
                type="button"
                onClick={onToggleMonitorLocally}
                className={`h-7 px-2 rounded-lg text-[10px] font-semibold border transition ${
                  audioState.monitorLocally
                    ? 'bg-[#38BDF8]/18 border-[#38BDF8]/50 text-[#7DD3FC]'
                    : 'bg-[#0F131A] border-white/[0.08] text-[#94A3B8]'
                }`}
              >
                Escuchar aquí: {audioState.monitorLocally ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
        </section>

        {/* Voice Noise Reduction */}
        <section className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 flex items-center justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <ShieldCheck
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                audioState.noiseReduction ? 'text-[#10B981]' : 'text-[#64748B]'
              }`}
            />
            <div className="min-w-0">
              <div className="text-[11.5px] font-semibold text-[#F1F5F9]">
                Reducción de ruido ambiental
              </div>
              <div className="text-[9.5px] text-[#94A3B8] leading-snug">
                Filtro 125 Hz + EQ anti-eco + puerta suave de voz
                {recording ? ' (aplicado en vivo)' : ''}
              </div>
            </div>
          </div>
          <button
            id="btn-toggle-noise-reduction"
            type="button"
            onClick={onToggleNoiseReduction}
            className={`h-7 px-2.5 rounded-lg text-[10.5px] font-semibold border shrink-0 transition ${
              audioState.noiseReduction
                ? 'bg-[#10B981]/20 border-[#10B981]/50 text-[#34D399]'
                : 'bg-[#0F131A] border-white/[0.08] text-[#94A3B8]'
            }`}
          >
            {audioState.noiseReduction ? 'ON' : 'OFF'}
          </button>
        </section>

        {/* Live Soundboard (6 SFX) */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[#F1F5F9] inline-flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5 text-[#D4A853]" />
              Botonera de efectos en vivo (SFX)
            </span>
            <span className="text-[9.5px] text-[#64748B]">Se graba en el video</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {SOUND_EFFECTS.map((sfx) => (
              <button
                key={sfx.id}
                id={`btn-sfx-${sfx.id}`}
                type="button"
                onClick={() => onPlaySfx(sfx.id)}
                className="h-12 rounded-xl bg-[#181C24] hover:bg-[#222834] active:scale-95 border border-white/[0.08] hover:border-white/25 px-1.5 flex flex-col items-center justify-center gap-0.5 transition"
              >
                <Zap className="w-3.5 h-3.5" style={{ color: sfx.color }} />
                <span className="text-[10px] font-semibold text-[#F1F5F9] truncate max-w-full">
                  {sfx.shortLabel}
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};

// ============================================================================
// 2. External Stage & Interactive Audience QR Hub Popover
// ============================================================================

interface LiveAudiencePopoverProps {
  open: boolean;
  onClose: () => void;
  externalDisplay: ExternalDisplayStatus;
  hubSnapshot: AudienceHubSnapshot | null;
  hubActive: boolean;
  onToggleExternalDisplay: () => void;
  onOpenAudienceWindow: () => void;
  onToggleAudienceHub: () => void;
  onLaunchPoll: (question: string, options: string[]) => void;
  onTogglePollShowOnStage: () => void;
  onTogglePollOpen: () => void;
  onClearPoll: () => void;
  onQuestionAction: (id: string, action: 'pin' | 'unpin' | 'answered' | 'delete' | 'clear') => void;
  onExportHandoutLocal: () => void;
  onNotify: (msg: string, tone?: 'info' | 'warn' | 'error') => void;
}

export const LiveAudiencePopover: React.FC<LiveAudiencePopoverProps> = ({
  open,
  onClose,
  externalDisplay,
  hubSnapshot,
  hubActive,
  onToggleExternalDisplay,
  onOpenAudienceWindow,
  onToggleAudienceHub,
  onLaunchPoll,
  onTogglePollShowOnStage,
  onTogglePollOpen,
  onClearPoll,
  onQuestionAction,
  onExportHandoutLocal,
  onNotify,
}) => {
  const [customQuestion, setCustomQuestion] = useState('');
  const [customOptions, setCustomOptions] = useState('Opción A, Opción B, Opción C');
  const [copiedKey, setCopiedKey] = useState<'stage' | 'audience' | null>(null);
  const [showStageQr, setShowStageQr] = useState(false);

  const audienceQrSvg = useMemo(
    () => (hubSnapshot?.audienceUrl ? makeQrSvg(hubSnapshot.audienceUrl) : ''),
    [hubSnapshot?.audienceUrl]
  );
  const stageQrSvg = useMemo(
    () => (hubSnapshot?.stageUrl ? makeQrSvg(hubSnapshot.stageUrl) : ''),
    [hubSnapshot?.stageUrl]
  );

  if (!open) return null;

  const copyUrl = async (url: string, key: 'stage' | 'audience') => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
      onNotify('Enlace copiado al portapapeles', 'info');
    } catch {
      onNotify(url, 'info');
    }
  };

  const poll: AudiencePollState | null = hubSnapshot?.poll ?? null;
  const pollStats = poll ? computePollPercentages(poll.counts) : null;

  return (
    <div
      id="popover-live-audience"
      className="fixed top-[58px] right-2 sm:right-4 z-[65] w-[calc(100vw-16px)] sm:w-[392px] max-h-[calc(100dvh-74px)] rounded-2xl bg-[#11141A]/98 backdrop-blur-xl border border-white/[0.12] shadow-2xl flex flex-col overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-white/[0.08] bg-[#0E1117] flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <Radio className="w-4 h-4 text-[#38BDF8] shrink-0" />
          <div className="min-w-0">
            <h3 className="text-[12.5px] font-semibold text-white truncate">
              Escenario Externo & Público QR
            </h3>
            <p className="text-[10px] text-[#94A3B8] truncate">
              Proyector HDMI/Wi-Fi, encuestas, preguntas y resumen PDF
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="w-7 h-7 rounded-lg bg-[#181C24] hover:bg-[#222834] text-[#94A3B8] hover:text-white flex items-center justify-center shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
        {/* Clean External Display (HDMI / Miracast / Web Window) */}
        <section className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Monitor className="w-4 h-4 text-[#D4A853] shrink-0" />
              <div className="min-w-0">
                <div className="text-[11.5px] font-semibold text-white">
                  Salida limpia (HDMI / Chromecast)
                </div>
                <div className="text-[9.5px] text-[#94A3B8] truncate">
                  {externalDisplay.available
                    ? `${externalDisplay.displayName || 'Pantalla externa'} detectada`
                    : 'Sin cable HDMI · Usa Proyector Wi-Fi o Ventana'}
                </div>
              </div>
            </div>
            <button
              id="btn-toggle-hdmi-stage"
              type="button"
              onClick={onToggleExternalDisplay}
              className={`h-7 px-2.5 rounded-lg text-[10.5px] font-semibold border shrink-0 transition ${
                externalDisplay.active
                  ? 'bg-[#10B981]/20 border-[#10B981]/50 text-[#34D399]'
                  : 'bg-[#0F131A] border-white/[0.1] text-[#CBD5E1] hover:text-white'
              }`}
            >
              {externalDisplay.active ? 'Activa' : 'Activar'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onOpenAudienceWindow}
              className="h-7 px-2 rounded-lg bg-[#0F131A] hover:bg-[#222834] border border-white/[0.08] text-[10px] font-semibold text-[#7DD3FC] inline-flex items-center justify-center gap-1"
            >
              <ExternalLink className="w-3 h-3" />
              Ventana Público
            </button>
            <button
              id="btn-toggle-stage-qr"
              type="button"
              disabled={!hubActive}
              onClick={() => setShowStageQr((v) => !v)}
              className="h-7 px-2 rounded-lg bg-[#0F131A] hover:bg-[#222834] border border-white/[0.08] text-[10px] font-semibold text-[#F3CF86] inline-flex items-center justify-center gap-1 disabled:opacity-40"
            >
              <Wifi className="w-3 h-3" />
              {showStageQr ? 'Ocultar QR TV' : 'QR Proyector TV'}
            </button>
          </div>

          {hubActive && showStageQr && hubSnapshot?.stageUrl && (
            <div className="rounded-lg bg-[#090B0E] border border-[#D4A853]/30 p-2.5 flex items-center gap-3">
              {stageQrSvg && (
                <div
                  className="w-20 h-20 rounded-md overflow-hidden bg-white p-1 shrink-0 [&>svg]:w-full [&>svg]:h-full"
                  dangerouslySetInnerHTML={{ __html: stageQrSvg }}
                />
              )}
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="text-[10.5px] font-semibold text-[#F3CF86]">
                  Proyector limpio por Wi-Fi
                </div>
                <div className="text-[9.5px] text-[#94A3B8] break-all font-mono">
                  {hubSnapshot.stageUrl}
                </div>
                <button
                  type="button"
                  onClick={() => void copyUrl(hubSnapshot.stageUrl, 'stage')}
                  className="h-6 px-2 rounded bg-[#181C24] border border-white/[0.1] text-[9.5px] font-medium text-white inline-flex items-center gap-1"
                >
                  {copiedKey === 'stage' ? <Check className="w-3 h-3 text-[#10B981]" /> : <Copy className="w-3 h-3" />}
                  Copiar enlace TV
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Interactive Audience QR Hub */}
        <section className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <QrCode className="w-4 h-4 text-[#38BDF8] shrink-0" />
              <div className="min-w-0">
                <div className="text-[11.5px] font-semibold text-white">
                  QR interactivo para audiencia
                </div>
                <div className="text-[9.5px] text-[#94A3B8]">
                  Misma red Wi-Fi · Sin internet ni registro
                </div>
              </div>
            </div>
            <button
              id="btn-toggle-audience-hub"
              type="button"
              onClick={onToggleAudienceHub}
              className={`h-7 px-2.5 rounded-lg text-[10.5px] font-semibold border shrink-0 transition ${
                hubActive
                  ? 'bg-[#38BDF8]/20 border-[#38BDF8]/55 text-[#7DD3FC]'
                  : 'bg-[#D4A853] border-[#D4A853] text-[#090B0E]'
              }`}
            >
              {hubActive ? 'Detener' : 'Iniciar QR'}
            </button>
          </div>

          {hubActive && hubSnapshot?.audienceUrl && (
            <div className="rounded-lg bg-[#090B0E] border border-[#38BDF8]/30 p-2.5 flex items-center gap-3">
              {audienceQrSvg && (
                <div
                  className="w-24 h-24 rounded-md overflow-hidden bg-white p-1 shrink-0 [&>svg]:w-full [&>svg]:h-full"
                  dangerouslySetInnerHTML={{ __html: audienceQrSvg }}
                />
              )}
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="text-[10.5px] font-semibold text-white">
                  Escanea para votar y preguntar
                </div>
                <div className="text-[9.5px] text-[#94A3B8] break-all font-mono">
                  {hubSnapshot.audienceUrl}
                </div>
                <button
                  type="button"
                  onClick={() => void copyUrl(hubSnapshot.audienceUrl, 'audience')}
                  className="h-6 px-2 rounded bg-[#181C24] border border-white/[0.1] text-[9.5px] font-medium text-white inline-flex items-center gap-1"
                >
                  {copiedKey === 'audience' ? <Check className="w-3 h-3 text-[#10B981]" /> : <Copy className="w-3 h-3" />}
                  Copiar enlace
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Live Polls */}
        <section className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold text-white inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#D4A853]" />
              Encuesta en vivo
            </span>
            {poll && (
              <span className="text-[10px] font-mono text-[#34D399]">
                {pollStats?.total ?? 0} votos
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-1">
            {POLL_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => onLaunchPoll(preset.question, preset.options)}
                className="h-6 px-2 rounded-md bg-[#0F131A] hover:bg-[#D4A853]/20 border border-white/[0.08] hover:border-[#D4A853]/45 text-[9.5px] font-medium text-[#CBD5E1] hover:text-[#F3CF86]"
              >
                + {preset.label}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <input
              value={customQuestion}
              onChange={(e) => setCustomQuestion(e.target.value)}
              placeholder="Pregunta personalizada..."
              className="w-full h-8 rounded-lg bg-[#090B0E] border border-white/[0.1] px-2.5 text-[11px] text-white outline-none"
            />
            <div className="flex gap-1.5">
              <input
                value={customOptions}
                onChange={(e) => setCustomOptions(e.target.value)}
                placeholder="Opciones separadas por coma"
                className="flex-1 h-8 rounded-lg bg-[#090B0E] border border-white/[0.1] px-2.5 text-[10.5px] text-[#CBD5E1] outline-none"
              />
              <button
                id="btn-launch-custom-poll"
                type="button"
                onClick={() => {
                  const opts = customOptions.split(',').map((s) => s.trim()).filter(Boolean);
                  if (!customQuestion.trim() || opts.length < 2) {
                    onNotify('Escribe una pregunta y al menos 2 opciones.', 'warn');
                    return;
                  }
                  onLaunchPoll(customQuestion.trim(), opts);
                  setCustomQuestion('');
                }}
                className="h-8 px-2.5 rounded-lg bg-[#D4A853] text-[#090B0E] text-[10.5px] font-semibold shrink-0"
              >
                Lanzar
              </button>
            </div>
          </div>

          {poll && pollStats && (
            <div className="rounded-lg bg-[#090B0E] border border-white/[0.08] p-2.5 space-y-2">
              <div className="text-[11px] font-semibold text-white">{poll.question}</div>
              <div className="space-y-1.5">
                {poll.options.map((opt, idx) => (
                  <div key={idx} className="space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#CBD5E1]">
                      <span className="truncate">{opt}</span>
                      <span className="font-mono text-[#F3CF86] shrink-0 ml-2">
                        {pollStats.percentages[idx]}% ({poll.counts[idx] || 0})
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#1E293B] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#D4A853] to-[#10B981] transition-[width]"
                        style={{ width: `${pollStats.percentages[idx]}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-1 pt-0.5">
                <button
                  type="button"
                  onClick={onTogglePollShowOnStage}
                  className={`h-6 rounded text-[9.5px] font-semibold border ${
                    poll.showOnStage
                      ? 'bg-[#D4A853]/20 border-[#D4A853]/50 text-[#F3CF86]'
                      : 'bg-[#181C24] border-white/[0.08] text-[#94A3B8]'
                  }`}
                >
                  {poll.showOnStage ? 'En lámina' : 'Oculta'}
                </button>
                <button
                  type="button"
                  onClick={onTogglePollOpen}
                  className="h-6 rounded text-[9.5px] font-semibold bg-[#181C24] border border-white/[0.08] text-[#CBD5E1]"
                >
                  {poll.open ? 'Cerrar votos' : 'Reabrir'}
                </button>
                <button
                  type="button"
                  onClick={onClearPoll}
                  className="h-6 rounded text-[9.5px] font-semibold bg-red-500/15 border border-red-500/35 text-red-200"
                >
                  Quitar
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Live Q&A Inbox */}
        <section className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] font-semibold text-white inline-flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-[#38BDF8]" />
              Preguntas del público ({hubSnapshot?.questions.length ?? 0})
            </span>
            {(hubSnapshot?.questions.length ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => onQuestionAction('', 'clear')}
                className="text-[9.5px] text-[#94A3B8] hover:text-red-300"
              >
                Vaciar
              </button>
            )}
          </div>
          {!hubSnapshot?.questions.length ? (
            <p className="text-[10.5px] text-[#64748B] italic">
              Las preguntas enviadas por QR aparecerán aquí en tiempo real.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-[180px] overflow-y-auto pr-0.5">
              {hubSnapshot.questions.map((q) => (
                <div
                  key={q.id}
                  className={`rounded-lg border p-2 space-y-1 ${
                    q.pinned
                      ? 'bg-[#38BDF8]/12 border-[#38BDF8]/50'
                      : q.answered
                        ? 'bg-[#0F131A] border-white/[0.05] opacity-60'
                        : 'bg-[#090B0E] border-white/[0.08]'
                  }`}
                >
                  <div className="flex items-center justify-between text-[9.5px] text-[#7DD3FC]">
                    <span className="font-semibold truncate">{q.author}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        title="Fijar en lámina"
                        onClick={() => onQuestionAction(q.id, 'pin')}
                        className={`p-1 rounded ${
                          q.pinned ? 'bg-[#38BDF8] text-[#090B0E]' : 'text-[#94A3B8] hover:text-white'
                        }`}
                      >
                        <Pin className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title="Marcar respondida"
                        onClick={() => onQuestionAction(q.id, 'answered')}
                        className="p-1 rounded text-[#94A3B8] hover:text-[#34D399]"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title="Eliminar"
                        onClick={() => onQuestionAction(q.id, 'delete')}
                        className="p-1 rounded text-[#94A3B8] hover:text-red-300"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] text-[#E2E8F0] leading-snug">{q.text}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* PDF Handout Action */}
        <button
          id="btn-export-handout-pdf"
          type="button"
          onClick={onExportHandoutLocal}
          className="w-full h-9 rounded-xl bg-[#0F131A] hover:bg-[#1E2530] border border-[#D4A853]/40 text-[11.5px] font-semibold text-[#F3CF86] inline-flex items-center justify-center gap-2"
        >
          <FileDown className="w-4 h-4" />
          Guardar resumen PDF para audiencia
        </button>
      </div>
    </div>
  );
};

// ============================================================================
// 3. Hands-Free Control, Pacing & Battery Saver Popover
// ============================================================================

interface LiveHandsFreePopoverProps {
  open: boolean;
  onClose: () => void;
  handGesturesEnabled: boolean;
  onToggleHandGestures: () => void;
  lastGestureLabel: string | null;
  cameraActive: boolean;
  bluetoothKeysEnabled: boolean;
  onToggleBluetoothKeys: () => void;
  batterySaverMode: boolean;
  onToggleBatterySaver: () => void;
  showPaceBar: boolean;
  onTogglePaceBar: () => void;
  defaultSlideTargetSec: number;
  onChangeDefaultSlideTargetSec: (sec: number) => void;
}

export const LiveHandsFreePopover: React.FC<LiveHandsFreePopoverProps> = ({
  open,
  onClose,
  handGesturesEnabled,
  onToggleHandGestures,
  lastGestureLabel,
  cameraActive,
  bluetoothKeysEnabled,
  onToggleBluetoothKeys,
  batterySaverMode,
  onToggleBatterySaver,
  showPaceBar,
  onTogglePaceBar,
  defaultSlideTargetSec,
  onChangeDefaultSlideTargetSec,
}) => {
  if (!open) return null;

  return (
    <div
      id="popover-live-handsfree"
      className="fixed top-[58px] right-2 sm:right-4 z-[65] w-[calc(100vw-16px)] sm:w-[356px] max-h-[calc(100dvh-74px)] rounded-2xl bg-[#11141A]/98 backdrop-blur-xl border border-white/[0.12] shadow-2xl flex flex-col overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-white/[0.08] bg-[#0E1117] flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <Hand className="w-4 h-4 text-[#10B981] shrink-0" />
          <div className="min-w-0">
            <h3 className="text-[12.5px] font-semibold text-white truncate">
              Manos Libres, Ritmo & Batería
            </h3>
            <p className="text-[10px] text-[#94A3B8] truncate">
              Gestos en cámara, botones Bluetooth y ahorro de energía
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="w-7 h-7 rounded-lg bg-[#181C24] hover:bg-[#222834] text-[#94A3B8] hover:text-white flex items-center justify-center shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {/* Hand Gestures */}
        <section className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Hand className={`w-4 h-4 shrink-0 ${handGesturesEnabled ? 'text-[#10B981]' : 'text-[#64748B]'}`} />
              <div className="min-w-0">
                <div className="text-[11.5px] font-semibold text-white">
                  Gestos de mano en cámara
                </div>
                <div className="text-[9.5px] text-[#94A3B8]">
                  {cameraActive ? 'Sensor óptico liviano activo' : 'Al activar se encenderá la cámara'}
                </div>
              </div>
            </div>
            <button
              id="btn-toggle-hand-gestures"
              type="button"
              onClick={onToggleHandGestures}
              className={`h-7 px-2.5 rounded-lg text-[10.5px] font-semibold border shrink-0 transition ${
                handGesturesEnabled
                  ? 'bg-[#10B981]/20 border-[#10B981]/50 text-[#34D399]'
                  : 'bg-[#0F131A] border-white/[0.08] text-[#94A3B8]'
              }`}
            >
              {handGesturesEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-center text-[9.5px]">
            <div className="rounded-lg bg-[#090B0E] border border-white/[0.06] p-2">
              <div className="font-semibold text-[#F3CF86]">← Izquierda</div>
              <div className="text-[#94A3B8]">Anterior</div>
            </div>
            <div className="rounded-lg bg-[#090B0E] border border-white/[0.06] p-2">
              <div className="font-semibold text-[#7DD3FC]">↑ Arriba</div>
              <div className="text-[#94A3B8]">Pausar/Seguir</div>
            </div>
            <div className="rounded-lg bg-[#090B0E] border border-white/[0.06] p-2">
              <div className="font-semibold text-[#34D399]">Derecha →</div>
              <div className="text-[#94A3B8]">Siguiente</div>
            </div>
          </div>

          {lastGestureLabel && (
            <div className="text-[10px] font-mono text-[#34D399] bg-[#10B981]/12 border border-[#10B981]/30 rounded-lg px-2 py-1 text-center">
              Último gesto: {lastGestureLabel}
            </div>
          )}
        </section>

        {/* Bluetooth / Volume / Clicker Keys */}
        <section className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 flex items-center justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <Headphones className={`w-4 h-4 shrink-0 mt-0.5 ${bluetoothKeysEnabled ? 'text-[#38BDF8]' : 'text-[#64748B]'}`} />
            <div className="min-w-0">
              <div className="text-[11.5px] font-semibold text-white">
                Control Bluetooth / Volumen
              </div>
              <div className="text-[9.5px] text-[#94A3B8] leading-snug">
                Vol− / RePág = Siguiente · Vol+ = Anterior · Play/Pause = Pausar grabación
              </div>
            </div>
          </div>
          <button
            id="btn-toggle-bt-keys"
            type="button"
            onClick={onToggleBluetoothKeys}
            className={`h-7 px-2.5 rounded-lg text-[10.5px] font-semibold border shrink-0 transition ${
              bluetoothKeysEnabled
                ? 'bg-[#38BDF8]/20 border-[#38BDF8]/50 text-[#7DD3FC]'
                : 'bg-[#0F131A] border-white/[0.08] text-[#94A3B8]'
            }`}
          >
            {bluetoothKeysEnabled ? 'ON' : 'OFF'}
          </button>
        </section>

        {/* Battery Saver Mode */}
        <section className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 flex items-center justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <BatteryCharging className={`w-4 h-4 shrink-0 mt-0.5 ${batterySaverMode ? 'text-[#D4A853]' : 'text-[#64748B]'}`} />
            <div className="min-w-0">
              <div className="text-[11.5px] font-semibold text-white">
                Modo ahorro de batería
              </div>
              <div className="text-[9.5px] text-[#94A3B8] leading-snug">
                Cámara IA a 18 FPS en perfil fluido + brillo tenue automático
              </div>
            </div>
          </div>
          <button
            id="btn-toggle-battery-saver"
            type="button"
            onClick={onToggleBatterySaver}
            className={`h-7 px-2.5 rounded-lg text-[10.5px] font-semibold border shrink-0 transition ${
              batterySaverMode
                ? 'bg-[#D4A853]/22 border-[#D4A853]/55 text-[#F3CF86]'
                : 'bg-[#0F131A] border-white/[0.08] text-[#94A3B8]'
            }`}
          >
            {batterySaverMode ? 'ON' : 'OFF'}
          </button>
        </section>

        {/* Visual Slide Pacing Timer */}
        <section className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Timer className={`w-4 h-4 shrink-0 ${showPaceBar ? 'text-[#D4A853]' : 'text-[#64748B]'}`} />
              <span className="text-[11.5px] font-semibold text-white">
                Barra visual de ritmo por lámina
              </span>
            </div>
            <button
              id="btn-toggle-pace-bar"
              type="button"
              onClick={onTogglePaceBar}
              className={`h-7 px-2.5 rounded-lg text-[10.5px] font-semibold border shrink-0 transition ${
                showPaceBar
                  ? 'bg-[#D4A853]/22 border-[#D4A853]/55 text-[#F3CF86]'
                  : 'bg-[#0F131A] border-white/[0.08] text-[#94A3B8]'
              }`}
            >
              {showPaceBar ? 'Visible' : 'Oculta'}
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 text-[10px] text-[#94A3B8]">
            <span>Meta sin guion:</span>
            <div className="inline-flex gap-1">
              {[30, 45, 60, 90].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onChangeDefaultSlideTargetSec(sec)}
                  className={`h-6 px-2 rounded text-[10px] font-mono border ${
                    defaultSlideTargetSec === sec
                      ? 'bg-[#D4A853]/20 border-[#D4A853]/50 text-[#F3CF86]'
                      : 'bg-[#0F131A] border-white/[0.08] text-[#94A3B8]'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

// ============================================================================
// 4. Direct Live Streaming Popover (YouTube / Facebook RTMPS / Twitch / Custom)
// ============================================================================

interface LiveRtmpPopoverProps {
  open: boolean;
  onClose: () => void;
  settings: RtmpStreamSettings;
  onChangeSettings: (next: RtmpStreamSettings) => void;
  status: RtmpLiveStatus;
  onStartStream: () => void;
  onStopStream: () => void;
  validationError?: string | null;
}

function formatStreamDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const LiveRtmpPopover: React.FC<LiveRtmpPopoverProps> = ({
  open,
  onClose,
  settings,
  onChangeSettings,
  status,
  onStartStream,
  onStopStream,
  validationError,
}) => {
  const [showKey, setShowKey] = useState(false);
  if (!open) return null;

  const isAndroid = isAndroidNativeApp();
  const isLive = status.status === 'live';
  const isConnecting = status.status === 'connecting';
  const isBusy = isLive || isConnecting;
  const activePlatform = RTMP_PLATFORMS[settings.platformId];
  const dims = resolveRtmpDimensions(settings.aspect);
  const sentMb = status.bytesSent > 0 ? (status.bytesSent / (1024 * 1024)).toFixed(1) : '0.0';

  return (
    <div
      id="popover-live-rtmp"
      className="fixed top-[58px] right-2 sm:right-4 z-[65] w-[calc(100vw-16px)] sm:w-[372px] max-h-[calc(100dvh-74px)] rounded-2xl bg-[#11141A]/98 backdrop-blur-xl border border-white/[0.12] shadow-2xl flex flex-col overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-white/[0.08] bg-[#0E1117] flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <Radio className={`w-4 h-4 shrink-0 ${isLive ? 'text-red-400 animate-pulse' : 'text-red-300'}`} />
          <div className="min-w-0">
            <h3 className="text-[12.5px] font-semibold text-white truncate">
              Transmisión en Vivo (RTMP / RTMPS)
            </h3>
            <p className="text-[10px] text-[#94A3B8] truncate">
              Directo a YouTube, Facebook Live, Twitch o servidor propio
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="w-7 h-7 rounded-lg bg-[#181C24] hover:bg-[#222834] text-[#94A3B8] hover:text-white flex items-center justify-center shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {!isAndroid && (
          <div className="rounded-xl bg-amber-500/12 border border-amber-500/35 px-3 py-2 text-[10.5px] text-amber-200 leading-snug">
            La emisión RTMP/RTMPS directa por hardware (H.264/AAC) requiere la app APK de Android. Aquí puedes dejar preconfigurados tus datos.
          </div>
        )}

        {/* Platform presets */}
        <section className="space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
            Plataforma
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(RTMP_PLATFORMS) as RtmpPlatformId[]).map((pid) => {
              const p = RTMP_PLATFORMS[pid];
              const active = settings.platformId === pid;
              return (
                <button
                  key={pid}
                  type="button"
                  disabled={isBusy}
                  onClick={() =>
                    onChangeSettings({
                      ...settings,
                      platformId: pid,
                      serverUrl: pid === 'custom' ? settings.serverUrl : p.defaultUrl,
                    })
                  }
                  className={`h-8 px-2.5 rounded-lg text-[11px] font-medium border flex items-center justify-between transition disabled:opacity-50 ${
                    active
                      ? 'bg-red-500/18 border-red-400/60 text-white'
                      : 'bg-[#181C24] border-white/[0.08] text-[#CBD5E1] hover:border-white/[0.2]'
                  }`}
                >
                  <span className="truncate">{p.label}</span>
                  {p.secure && (
                    <span className="text-[8.5px] font-mono text-[#34D399] ml-1 shrink-0">TLS</span>
                  )}
                </button>
              );
            })}
          </div>
          <p className="text-[9.5px] text-[#94A3B8]">{activePlatform.hint}</p>
        </section>

        {/* URL & Masked Stream Key */}
        <section className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 space-y-2.5">
          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              URL del servidor RTMP / RTMPS
            </span>
            <input
              type="text"
              disabled={isBusy}
              value={settings.serverUrl}
              onChange={(e) => onChangeSettings({ ...settings, serverUrl: e.target.value })}
              placeholder="rtmps://live-api-s.facebook.com:443/rtmp/"
              className="w-full h-8 px-2.5 rounded-lg bg-[#090B0E] border border-white/[0.1] text-[11px] font-mono text-[#E2E8F0] outline-none focus:border-red-400/60 disabled:opacity-50"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                Clave de transmisión (Stream Key)
              </span>
              {!showKey && settings.streamKey && (
                <span className="text-[9px] font-mono text-[#64748B]">
                  {maskStreamKey(settings.streamKey)}
                </span>
              )}
            </div>
            <div className="relative flex items-center">
              <input
                type={showKey ? 'text' : 'password'}
                disabled={isBusy}
                value={settings.streamKey}
                onChange={(e) => onChangeSettings({ ...settings, streamKey: e.target.value })}
                placeholder="Pega tu clave secreta aquí"
                className="w-full h-8 pl-2.5 pr-9 rounded-lg bg-[#090B0E] border border-white/[0.1] text-[11px] font-mono text-[#E2E8F0] outline-none focus:border-red-400/60 disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-1.5 w-6 h-6 rounded flex items-center justify-center text-[#94A3B8] hover:text-white"
                title={showKey ? 'Ocultar clave' : 'Mostrar clave'}
              >
                {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </label>

          <label className="flex items-center justify-between gap-2 text-[10.5px] text-[#CBD5E1] cursor-pointer">
            <span>Recordar clave en este dispositivo</span>
            <input
              type="checkbox"
              disabled={isBusy}
              checked={settings.rememberKey}
              onChange={(e) =>
                onChangeSettings({ ...settings, rememberKey: e.target.checked })
              }
              className="accent-red-500"
            />
          </label>
        </section>

        {/* Quality, Aspect & Audio */}
        <section className="rounded-xl bg-[#181C24] border border-white/[0.08] p-3 space-y-2.5">
          <div className="grid grid-cols-3 gap-1">
            {(Object.keys(RTMP_QUALITY_PRESETS) as RtmpQualityPresetId[]).map((qid) => {
              const q = RTMP_QUALITY_PRESETS[qid];
              const active = settings.qualityId === qid;
              return (
                <button
                  key={qid}
                  type="button"
                  disabled={isBusy}
                  onClick={() => onChangeSettings({ ...settings, qualityId: qid })}
                  className={`py-1.5 px-1.5 rounded-lg text-[9.5px] font-semibold border transition disabled:opacity-50 ${
                    active
                      ? 'bg-[#D4A853]/20 border-[#D4A853] text-[#F3CF86]'
                      : 'bg-[#090B0E] border-white/[0.08] text-[#94A3B8]'
                  }`}
                >
                  {q.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded-lg bg-[#090B0E] border border-white/[0.08] p-0.5">
              {(['16:9', '9:16'] as const).map((asp) => (
                <button
                  key={asp}
                  type="button"
                  disabled={isBusy}
                  onClick={() => onChangeSettings({ ...settings, aspect: asp })}
                  className={`h-6 px-2.5 rounded text-[10px] font-mono font-semibold disabled:opacity-50 ${
                    settings.aspect === asp
                      ? 'bg-[#38BDF8]/25 text-[#7DD3FC]'
                      : 'text-[#94A3B8]'
                  }`}
                >
                  {asp}
                </button>
              ))}
            </div>
            <span className="text-[10px] font-mono text-[#64748B]">
              {dims.width}×{dims.height}
            </span>
            <label className="inline-flex items-center gap-1.5 text-[10.5px] text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                disabled={isBusy}
                checked={settings.includeAudio}
                onChange={(e) =>
                  onChangeSettings({ ...settings, includeAudio: e.target.checked })
                }
                className="accent-[#10B981]"
              />
              <span>Audio AAC</span>
            </label>
          </div>
        </section>

        {/* Live Telemetry */}
        <section className="rounded-xl bg-[#090B0E] border border-white/[0.08] p-3 space-y-2">
          <div className="flex items-center justify-between text-[10.5px]">
            <span className="font-semibold text-[#CBD5E1]">Estado de emisión</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[9.5px] font-semibold border ${
                isLive
                  ? 'bg-red-500/20 border-red-400/55 text-red-300'
                  : isConnecting
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                    : status.status === 'error'
                      ? 'bg-red-500/15 border-red-500/40 text-red-300'
                      : 'bg-white/[0.05] border-white/[0.1] text-[#94A3B8]'
              }`}
            >
              {isLive
                ? 'EN VIVO'
                : isConnecting
                  ? 'Conectando…'
                  : status.status === 'error'
                    ? 'Error'
                    : status.status === 'stopped'
                      ? 'Detenido'
                      : 'Listo'}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1.5 text-center font-mono">
            <div className="rounded-lg bg-[#181C24] border border-white/[0.06] py-1.5 px-1">
              <div className="text-[11px] font-semibold text-[#F3CF86]">{status.bitrateKbps}</div>
              <div className="text-[8.5px] text-[#64748B]">kbps</div>
            </div>
            <div className="rounded-lg bg-[#181C24] border border-white/[0.06] py-1.5 px-1">
              <div className="text-[11px] font-semibold text-[#34D399]">{status.fps.toFixed(1)}</div>
              <div className="text-[8.5px] text-[#64748B]">FPS</div>
            </div>
            <div className="rounded-lg bg-[#181C24] border border-white/[0.06] py-1.5 px-1">
              <div className="text-[11px] font-semibold text-[#7DD3FC]">{status.droppedFrames}</div>
              <div className="text-[8.5px] text-[#64748B]">drop</div>
            </div>
            <div className="rounded-lg bg-[#181C24] border border-white/[0.06] py-1.5 px-1">
              <div className="text-[11px] font-semibold text-white">
                {formatStreamDuration(status.elapsedSec)}
              </div>
              <div className="text-[8.5px] text-[#64748B]">{sentMb} MB</div>
            </div>
          </div>

          {(validationError || status.error) && (
            <div className="text-[10px] text-red-300 bg-red-500/12 border border-red-500/30 rounded-lg px-2.5 py-1.5 leading-snug">
              {validationError || status.error}
            </div>
          )}
        </section>

        <button
          id="btn-rtmp-toggle-live"
          type="button"
          onClick={isBusy ? onStopStream : onStartStream}
          className={`w-full h-10 rounded-xl text-[12px] font-semibold inline-flex items-center justify-center gap-2 transition ${
            isBusy
              ? 'bg-red-600 hover:bg-red-500 text-white'
              : 'bg-gradient-to-r from-red-600 to-rose-500 hover:from-red-500 hover:to-rose-400 text-white'
          }`}
        >
          {isBusy ? (
            <>
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>{isConnecting ? 'Cancelar conexión' : 'Detener transmisión'}</span>
            </>
          ) : (
            <>
              <Radio className="w-4 h-4" />
              <span>Iniciar transmisión en vivo</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};

interface LiveBroadcastPopoverProps {
  open: boolean;
  onClose: () => void;
  state: BroadcastOverlayState;
  onChangeState: (next: BroadcastOverlayState) => void;
  onNotify?: (msg: string, tone?: 'info' | 'warn' | 'error') => void;
}

const COUNTDOWN_PRESETS = [
  { sec: 30, label: '0:30' },
  { sec: 60, label: '1:00' },
  { sec: 180, label: '3:00' },
  { sec: 300, label: '5:00' },
];

export const LiveBroadcastPopover: React.FC<LiveBroadcastPopoverProps> = ({
  open,
  onClose,
  state,
  onChangeState,
  onNotify,
}) => {
  const [newLtKicker, setNewLtKicker] = useState('INVITADO');
  const [newLtName, setNewLtName] = useState('');
  const [newLtRole, setNewLtRole] = useState('');

  if (!open) return null;

  const updateCountdown = (patch: Partial<BroadcastOverlayState['countdown']>) => {
    onChangeState({ ...state, countdown: { ...state.countdown, ...patch } });
  };

  const updateTicker = (patch: Partial<BroadcastOverlayState['ticker']>) => {
    onChangeState({ ...state, ticker: { ...state.ticker, ...patch } });
  };

  const updateCornerLogo = (patch: Partial<BroadcastOverlayState['cornerLogo']>) => {
    onChangeState({ ...state, cornerLogo: { ...state.cornerLogo, ...patch } });
  };

  const handleToggleCountdown = () => {
    const nextActive = !state.countdown.active;
    updateCountdown({
      active: nextActive,
      remainingSec: nextActive
        ? state.countdown.remainingSec > 0
          ? state.countdown.remainingSec
          : state.countdown.totalSec
        : state.countdown.totalSec,
    });
  };

  const handleToggleLowerThird = (id: string) => {
    if (state.activeLowerThirdId === id) {
      onChangeState({ ...state, activeLowerThirdId: null });
    } else {
      onChangeState({ ...state, activeLowerThirdId: id, lowerThirdShownAtMs: Date.now() });
    }
  };

  const handleUpdateLowerThird = (id: string, patch: Partial<LowerThirdItem>) => {
    onChangeState({
      ...state,
      lowerThirds: state.lowerThirds.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    });
  };

  const handleAddLowerThird = () => {
    const name = newLtName.trim();
    if (!name) return;
    const item: LowerThirdItem = {
      id: `lt_${Date.now().toString(36)}`,
      kicker: newLtKicker.trim() || 'EN VIVO',
      name,
      role: newLtRole.trim(),
    };
    onChangeState({
      ...state,
      lowerThirds: [...state.lowerThirds, item],
      activeLowerThirdId: item.id,
      lowerThirdShownAtMs: Date.now(),
    });
    setNewLtName('');
    setNewLtRole('');
    onNotify?.('Rótulo añadido y mostrado en pantalla', 'info');
  };

  const handleDeleteLowerThird = (id: string) => {
    onChangeState({
      ...state,
      lowerThirds: state.lowerThirds.filter((item) => item.id !== id),
      activeLowerThirdId: state.activeLowerThirdId === id ? null : state.activeLowerThirdId,
    });
  };

  const handleUploadLogo = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateCornerLogo({ dataUrl: reader.result, enabled: true });
        onNotify?.('Logo de esquina cargado y activado', 'info');
      }
    };
    reader.readAsDataURL(file);
  };

  const themeIds = Object.keys(BROADCAST_THEMES) as BroadcastThemeId[];

  return (
    <div
      id="popover-live-broadcast"
      className="fixed top-[58px] right-3 z-[65] w-[min(370px,calc(100vw-24px))] max-h-[calc(100dvh-76px)] overflow-y-auto rounded-2xl bg-[#11141A]/98 border border-white/[0.12] shadow-2xl backdrop-blur-xl text-[#E2E8F0]"
    >
      <div className="sticky top-0 z-10 px-4 py-3 bg-[#0E1117]/95 border-b border-white/[0.08] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-[#D4A853]/20 border border-[#D4A853]/40 flex items-center justify-center text-[#F3CF86]">
            <Tv2 className="w-3.5 h-3.5" />
          </span>
          <div>
            <h3 className="text-[12.5px] font-semibold text-white leading-tight">
              Paquete Broadcast
            </h3>
            <p className="text-[10px] text-[#94A3B8]">
              Temas TV, cuenta regresiva, rótulos, ticker y mosca
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-7 h-7 rounded-lg bg-[#181C24] hover:bg-[#222834] text-[#94A3B8] hover:text-white flex items-center justify-center"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-3.5 space-y-3.5">
        {/* 1) Broadcast Themes */}
        <section className="rounded-xl bg-[#0B0E14] border border-white/[0.07] p-3 space-y-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            Tema visual Broadcast
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {themeIds.map((id) => {
              const t = BROADCAST_THEMES[id];
              const active = state.themeId === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChangeState({ ...state, themeId: id })}
                  className={`px-2.5 py-2 rounded-lg border text-left flex items-center gap-2 transition ${
                    active
                      ? 'bg-white/[0.08] border-[#D4A853]/70 text-white'
                      : 'bg-[#141821] border-white/[0.06] text-[#94A3B8] hover:text-white'
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-full shrink-0 border border-white/25"
                    style={{ backgroundColor: t.accent }}
                  />
                  <span className="text-[10.5px] font-medium truncate">{t.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 2) Pre-show Countdown */}
        <section className="rounded-xl bg-[#0B0E14] border border-white/[0.07] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              <Timer className="w-3.5 h-3.5 text-[#D4A853]" />
              <span>Cuenta regresiva pre-show</span>
            </div>
            <span className="font-mono text-[11px] font-bold text-[#F3CF86]">
              {formatCountdownClock(state.countdown.remainingSec)}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {COUNTDOWN_PRESETS.map((p) => (
              <button
                key={p.sec}
                type="button"
                onClick={() =>
                  updateCountdown({ totalSec: p.sec, remainingSec: p.sec })
                }
                className={`h-7 rounded-md border text-[10.5px] font-mono transition ${
                  state.countdown.totalSec === p.sec
                    ? 'bg-[#D4A853]/20 border-[#D4A853]/60 text-[#F3CF86]'
                    : 'bg-[#141821] border-white/[0.06] text-[#CBD5E1] hover:border-white/20'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-1.5">
            <input
              type="text"
              value={state.countdown.title}
              onChange={(e) => updateCountdown({ title: e.target.value })}
              placeholder="Título (ej. Empezamos en breve)"
              className="h-8 px-2.5 rounded-lg bg-[#141821] border border-white/[0.08] text-[11px] text-white outline-none focus:border-[#D4A853]/60"
            />
            <input
              type="text"
              value={state.countdown.subtitle}
              onChange={(e) => updateCountdown({ subtitle: e.target.value })}
              placeholder="Subtítulo del evento"
              className="h-8 px-2.5 rounded-lg bg-[#141821] border border-white/[0.08] text-[11px] text-white outline-none focus:border-[#D4A853]/60"
            />
            <select
              value={state.countdown.backdropId}
              onChange={(e) =>
                updateCountdown({ backdropId: e.target.value as AnimatedBackdropId })
              }
              className="studio-select h-8 rounded-lg px-2 text-[11px] outline-none"
            >
              {ANIMATED_BACKDROPS.map((b) => (
                <option key={b.id} value={b.id}>
                  Fondo: {b.name}
                </option>
              ))}
            </select>
          </div>

          <button
            id="btn-broadcast-countdown-toggle"
            type="button"
            onClick={handleToggleCountdown}
            className={`w-full h-8 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition ${
              state.countdown.active
                ? 'bg-red-600 hover:bg-red-500 text-white'
                : 'bg-[#D4A853] hover:bg-[#E3BA68] text-[#090B0E]'
            }`}
          >
            {state.countdown.active ? (
              <>
                <Square className="w-3 h-3 fill-current" />
                <span>Ocultar cuenta regresiva</span>
              </>
            ) : (
              <>
                <Play className="w-3 h-3 fill-current" />
                <span>Mostrar pantalla pre-show</span>
              </>
            )}
          </button>
        </section>

        {/* 3) Animated Lower-Thirds */}
        <section className="rounded-xl bg-[#0B0E14] border border-white/[0.07] p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Rótulos inferiores (Lower-Thirds)
            </span>
            {state.activeLowerThirdId && (
              <button
                type="button"
                onClick={() => onChangeState({ ...state, activeLowerThirdId: null })}
                className="text-[9.5px] text-amber-300 hover:text-amber-200 font-medium"
              >
                Ocultar
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            {state.lowerThirds.map((item) => {
              const isShown = state.activeLowerThirdId === item.id;
              return (
                <div
                  key={item.id}
                  className={`rounded-lg border p-2 space-y-1.5 transition ${
                    isShown
                      ? 'bg-[#D4A853]/12 border-[#D4A853]/55'
                      : 'bg-[#141821] border-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleLowerThird(item.id)}
                      className={`h-6 px-2 rounded text-[10px] font-semibold inline-flex items-center gap-1 shrink-0 ${
                        isShown
                          ? 'bg-[#D4A853] text-[#090B0E]'
                          : 'bg-white/[0.07] text-[#E2E8F0] hover:bg-white/[0.14]'
                      }`}
                    >
                      {isShown ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                      <span>{isShown ? 'En aire' : 'Mostrar'}</span>
                    </button>
                    <input
                      type="text"
                      value={item.kicker}
                      onChange={(e) => handleUpdateLowerThird(item.id, { kicker: e.target.value })}
                      className="w-24 h-6 px-1.5 rounded bg-[#090B0E] border border-white/[0.07] text-[9.5px] font-bold uppercase text-[#F3CF86] outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleDeleteLowerThird(item.id)}
                      title="Eliminar rótulo"
                      className="w-6 h-6 rounded bg-[#090B0E] hover:bg-red-500/20 text-[#64748B] hover:text-red-300 flex items-center justify-center shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={item.name}
                      onChange={(e) => handleUpdateLowerThird(item.id, { name: e.target.value })}
                      placeholder="Nombre / Título"
                      className="h-6 px-2 rounded bg-[#090B0E] border border-white/[0.07] text-[10.5px] text-white outline-none"
                    />
                    <input
                      type="text"
                      value={item.role}
                      onChange={(e) => handleUpdateLowerThird(item.id, { role: e.target.value })}
                      placeholder="Cargo / Subtítulo"
                      className="h-6 px-2 rounded bg-[#090B0E] border border-white/[0.07] text-[10.5px] text-[#CBD5E1] outline-none"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-1 border-t border-white/[0.06] space-y-1.5">
            <div className="grid grid-cols-3 gap-1">
              <input
                type="text"
                value={newLtKicker}
                onChange={(e) => setNewLtKicker(e.target.value)}
                placeholder="Etiqueta"
                className="h-7 px-2 rounded bg-[#141821] border border-white/[0.08] text-[10px] text-white outline-none"
              />
              <input
                type="text"
                value={newLtName}
                onChange={(e) => setNewLtName(e.target.value)}
                placeholder="Nombre"
                className="h-7 px-2 rounded bg-[#141821] border border-white/[0.08] text-[10px] text-white outline-none"
              />
              <input
                type="text"
                value={newLtRole}
                onChange={(e) => setNewLtRole(e.target.value)}
                placeholder="Subtítulo"
                className="h-7 px-2 rounded bg-[#141821] border border-white/[0.08] text-[10px] text-white outline-none"
              />
            </div>
            <button
              type="button"
              onClick={handleAddLowerThird}
              disabled={!newLtName.trim()}
              className="w-full h-7 rounded-lg bg-[#181C24] hover:bg-[#222834] border border-white/[0.08] text-[10.5px] font-medium text-[#E2E8F0] inline-flex items-center justify-center gap-1 disabled:opacity-40"
            >
              <Plus className="w-3 h-3 text-[#D4A853]" />
              <span>Añadir y mostrar rótulo</span>
            </button>
          </div>
        </section>

        {/* 4) Scrolling News Ticker */}
        <section className="rounded-xl bg-[#0B0E14] border border-white/[0.07] p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Ticker de noticias (cintillo)
            </span>
            <button
              type="button"
              onClick={() =>
                updateTicker({
                  enabled: !state.ticker.enabled,
                  startedAtMs: !state.ticker.enabled ? Date.now() : state.ticker.startedAtMs,
                })
              }
              className={`h-6 px-2.5 rounded-full text-[10px] font-semibold border transition ${
                state.ticker.enabled
                  ? 'bg-[#10B981]/20 border-[#10B981]/50 text-[#6EE7B7]'
                  : 'bg-[#141821] border-white/[0.08] text-[#94A3B8]'
              }`}
            >
              {state.ticker.enabled ? 'Activo' : 'Inactivo'}
            </button>
          </div>

          <div className="grid grid-cols-[100px_1fr] gap-1.5">
            <input
              type="text"
              value={state.ticker.badge}
              onChange={(e) => updateTicker({ badge: e.target.value })}
              placeholder="EN VIVO"
              className="h-7 px-2 rounded bg-[#141821] border border-white/[0.08] text-[10.5px] font-bold uppercase text-[#F3CF86] outline-none"
            />
            <input
              type="text"
              value={state.ticker.text}
              onChange={(e) => updateTicker({ text: e.target.value })}
              placeholder="Texto desplazable en el borde inferior..."
              className="h-7 px-2 rounded bg-[#141821] border border-white/[0.08] text-[10.5px] text-white outline-none"
            />
          </div>

          <label className="block space-y-1 text-[10px] text-[#94A3B8]">
            <div className="flex justify-between">
              <span>Velocidad</span>
              <span className="font-mono text-[#CBD5E1]">{state.ticker.speedPxPerSec} px/s</span>
            </div>
            <input
              type="range"
              min={40}
              max={220}
              step={5}
              value={state.ticker.speedPxPerSec}
              onChange={(e) => updateTicker({ speedPxPerSec: Number(e.target.value) })}
              className="w-full accent-[#D4A853] h-1.5 cursor-pointer"
            />
          </label>
        </section>

        {/* 5) Corner Logo / Watermark Bug */}
        <section className="rounded-xl bg-[#0B0E14] border border-white/[0.07] p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Logo / Mosca de esquina
            </span>
            <button
              type="button"
              onClick={() => updateCornerLogo({ enabled: !state.cornerLogo.enabled })}
              className={`h-6 px-2.5 rounded-full text-[10px] font-semibold border transition ${
                state.cornerLogo.enabled
                  ? 'bg-[#38BDF8]/20 border-[#38BDF8]/50 text-[#7DD3FC]'
                  : 'bg-[#141821] border-white/[0.08] text-[#94A3B8]'
              }`}
            >
              {state.cornerLogo.enabled ? 'Visible' : 'Oculto'}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <label className="flex-1 h-8 rounded-lg bg-[#181C24] hover:bg-[#222834] border border-white/[0.08] text-[10.5px] font-medium text-[#E2E8F0] inline-flex items-center justify-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span>{state.cornerLogo.dataUrl ? 'Cambiar imagen' : 'Subir PNG/logo'}</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleUploadLogo(e.target.files?.[0] ?? null)}
              />
            </label>
            {state.cornerLogo.dataUrl && (
              <button
                type="button"
                onClick={() => updateCornerLogo({ dataUrl: null })}
                title="Usar texto en lugar de imagen"
                className="h-8 px-2.5 rounded-lg bg-[#181C24] hover:bg-red-500/20 border border-white/[0.08] text-[10px] text-[#94A3B8] hover:text-red-300"
              >
                Quitar
              </button>
            )}
          </div>

          {!state.cornerLogo.dataUrl && (
            <input
              type="text"
              value={state.cornerLogo.textLabel}
              onChange={(e) => updateCornerLogo({ textLabel: e.target.value })}
              placeholder="Texto de insignia (ej. EN VIVO)"
              className="w-full h-7 px-2 rounded bg-[#141821] border border-white/[0.08] text-[10.5px] text-white outline-none"
            />
          )}

          <div className="grid grid-cols-2 gap-1">
            {(
              [
                ['top-left', 'Arriba izq.'],
                ['top-right', 'Arriba der.'],
                ['bottom-left', 'Abajo izq.'],
                ['bottom-right', 'Abajo der.'],
              ] as const
            ).map(([pos, label]) => (
              <button
                key={pos}
                type="button"
                onClick={() => updateCornerLogo({ position: pos })}
                className={`h-6 rounded border text-[9.5px] font-medium ${
                  state.cornerLogo.position === pos
                    ? 'bg-[#38BDF8]/20 border-[#38BDF8]/55 text-[#7DD3FC]'
                    : 'bg-[#141821] border-white/[0.06] text-[#94A3B8]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 text-[10px] text-[#94A3B8]">
            <label className="space-y-0.5">
              <div className="flex justify-between">
                <span>Tamaño</span>
                <span className="font-mono text-[#CBD5E1]">{state.cornerLogo.sizePct}%</span>
              </div>
              <input
                type="range"
                min={6}
                max={20}
                step={1}
                value={state.cornerLogo.sizePct}
                onChange={(e) => updateCornerLogo({ sizePct: Number(e.target.value) })}
                className="w-full accent-[#38BDF8] h-1.5 cursor-pointer"
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex justify-between">
                <span>Opacidad</span>
                <span className="font-mono text-[#CBD5E1]">
                  {Math.round(state.cornerLogo.opacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                value={state.cornerLogo.opacity}
                onChange={(e) => updateCornerLogo({ opacity: Number(e.target.value) })}
                className="w-full accent-[#D4A853] h-1.5 cursor-pointer"
              />
            </label>
          </div>
        </section>
      </div>
    </div>
  );
};


