import {
  BEAUTY_PRESETS,
  type CameraBeautySettings,
  type CameraColorFilterId,
} from '../utils/cameraBeauty';
import { WebGLBeautyRenderer } from '../utils/webglBeauty';
import {
  lanSignalRequest,
  pollWifiSignalingAnswer,
  setWifiSignalingOffer,
  startWifiSignalingHost,
  stopWifiSignalingHost,
} from '../utils/nativeBridge';
import { buildWifiPairingUri, generateQrSvg, type RemotePairingTarget } from '../utils/qrCode';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export type RemoteHostMode = 'wifi-lan' | 'web-room' | 'manual';
export type RemoteBitratePreset = 'fluid' | 'hd' | 'ultra';
export type SenderBeautyMode = 'off' | 'b612-warm' | 'b612-soft';

export interface NumericRangeCapability {
  supported: boolean;
  min: number;
  max: number;
  step: number;
  value: number;
}

export interface RemoteCameraCapabilities {
  facingMode: 'environment' | 'user';
  hd: boolean;
  bitratePreset: RemoteBitratePreset;
  torchSupported: boolean;
  torchOn: boolean;
  remoteMicEnabled: boolean;
  exposure: NumericRangeCapability;
  zoom: NumericRangeCapability;
  focusModeSupported: boolean;
  focusMode: 'continuous' | 'manual';
  focusDistance: NumericRangeCapability;
  senderBeauty: SenderBeautyMode;
  senderColorFilter: CameraColorFilterId;
}

export interface RemoteTeleprompterState {
  slideIndex: number;
  totalSlides: number;
  slideTitle: string;
  scriptParagraphs: string[];
  nextSlideTitle: string | null;
  blackout: boolean;
  recording: boolean;
  recordingPaused: boolean;
  recordingSec: number;
  elapsedSec: number;
}

export type RemoteSlideNavAction =
  | 'next'
  | 'prev'
  | 'blackout'
  | 'toggleRecord'
  | 'togglePauseRecord';

export interface RemoteStreamStats {
  width: number;
  height: number;
  fps: number;
  bitrateMbps: number;
}

export type RemoteCameraControlCommand =
  | { type: 'switchFacing'; facing: 'environment' | 'user' }
  | { type: 'setQuality'; hd: boolean }
  | { type: 'setBitrate'; preset: RemoteBitratePreset }
  | { type: 'setTorch'; on: boolean }
  | { type: 'setRemoteMic'; enabled: boolean }
  | { type: 'setExposure'; ev: number }
  | { type: 'setFocus'; mode: 'continuous' | 'manual'; distance?: number }
  | { type: 'setZoom'; zoom: number }
  | { type: 'setSenderBeauty'; mode: SenderBeautyMode; colorFilter?: CameraColorFilterId };

export interface RemoteHostSessionInfo {
  mode: RemoteHostMode;
  qrPayload: string;
  qrSvg: string;
  ip?: string;
  port?: number;
  pin?: string;
  room?: string;
  manualOffer?: string;
}

export interface RemoteCameraHostHandle {
  info: RemoteHostSessionInfo;
  applyManualAnswerCode: (code: string) => Promise<void>;
  sendControl: (cmd: RemoteCameraControlCommand) => boolean;
  syncTeleprompter: (state: RemoteTeleprompterState) => boolean;
  stop: () => void;
}

export interface RemoteCameraSenderHandle {
  stream: MediaStream;
  facingMode: 'environment' | 'user';
  hd: boolean;
  bitratePreset: RemoteBitratePreset;
  remoteMicEnabled: boolean;
  senderBeauty: SenderBeautyMode;
  senderColorFilter: CameraColorFilterId;
  getCapabilities: () => RemoteCameraCapabilities;
  switchFacingMode: (facing: 'environment' | 'user') => Promise<MediaStream>;
  setQuality: (hd: boolean) => Promise<MediaStream>;
  setBitratePreset: (preset: RemoteBitratePreset) => Promise<void>;
  setRemoteMic: (enabled: boolean) => Promise<boolean>;
  sendSlideAction: (action: RemoteSlideNavAction) => boolean;
  setExposure: (ev: number) => Promise<boolean>;
  setFocus: (mode: 'continuous' | 'manual', distance?: number) => Promise<boolean>;
  setZoom: (zoom: number) => Promise<boolean>;
  setSenderBeauty: (mode: SenderBeautyMode, colorFilter?: CameraColorFilterId) => Promise<MediaStream>;
  toggleTorch: (on: boolean) => Promise<boolean>;
  supportsTorch: () => boolean;
  stop: () => void;
}

export function resolveBitrateBps(hd: boolean, preset: RemoteBitratePreset): number {
  if (preset === 'fluid') return hd ? 3_500_000 : 2_800_000;
  if (preset === 'hd') return hd ? 5_500_000 : 4_000_000;
  return hd ? 7_500_000 : 4_800_000;
}

/**
 * Reorders codecs putting hardware-friendly H.264 first, then VP9,
 * while preserving all remaining codecs (RTX/RED/ULPFEC/VP8) in relative order.
 */
export function selectPreferredVideoCodecs<T extends { mimeType: string }>(codecs: T[]): T[] {
  const h264: T[] = [];
  const vp9: T[] = [];
  const rest: T[] = [];
  for (const codec of codecs) {
    const mime = (codec.mimeType || '').toLowerCase();
    if (mime === 'video/h264') h264.push(codec);
    else if (mime === 'video/vp9') vp9.push(codec);
    else rest.push(codec);
  }
  return [...h264, ...vp9, ...rest];
}

function encodeSdpToken(sdp: string): string {
  const bytes = new TextEncoder().encode(sdp);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function decodeSdpToken(token: string): string {
  const bin = atob(token.trim());
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

/**
 * Waits for ICE candidates briefly so completely offline Wi-Fi/Hotspot
 * connections without internet never stall on STUN timeouts.
 */
function waitForIceGathering(pc: RTCPeerConnection, maxWaitMs = 2200): Promise<void> {
  if (pc.iceGatheringState === 'complete') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let done = false;
    let firstCandidateTimer: number | null = null;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(hardTimer);
      if (firstCandidateTimer !== null) window.clearTimeout(firstCandidateTimer);
      pc.removeEventListener('icegatheringstatechange', onState);
      pc.removeEventListener('icecandidate', onCandidate);
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const onCandidate = (ev: RTCPeerConnectionIceEvent) => {
      if (!ev.candidate) {
        finish();
      } else if (firstCandidateTimer === null) {
        firstCandidateTimer = window.setTimeout(finish, 1100);
      }
    };
    const hardTimer = window.setTimeout(finish, maxWaitMs);
    pc.addEventListener('icegatheringstatechange', onState);
    pc.addEventListener('icecandidate', onCandidate);
  });
}

async function openSenderCamera(facing: 'environment' | 'user', hd: boolean): Promise<MediaStream> {
  const constraints: MediaStreamConstraints = {
    video: {
      facingMode: { ideal: facing },
      width: { ideal: hd ? 1920 : 1280 },
      height: { ideal: hd ? 1080 : 720 },
      frameRate: { ideal: 30, max: 30 },
    },
    audio: false,
  };
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia(constraints);
  } catch {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
  }
  const track = stream.getVideoTracks()[0];
  if (track && 'contentHint' in track) {
    try {
      track.contentHint = hd ? 'detail' : 'motion';
    } catch {
      // ignore unsupported contentHint
    }
  }
  return stream;
}

async function boostSenderBitrate(
  sender: RTCRtpSender,
  hd: boolean,
  preset: RemoteBitratePreset
): Promise<void> {
  try {
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}];
    }
    params.encodings[0].maxBitrate = resolveBitrateBps(hd, preset);
    params.encodings[0].maxFramerate = 30;
    const withDeg: RTCRtpSendParameters = {
      ...params,
      degradationPreference: hd ? 'maintain-resolution' : 'balanced',
    };
    try {
      await sender.setParameters(withDeg);
    } catch {
      await sender.setParameters(params);
    }
  } catch {
    // ignore unsupported bitrate hints
  }
}

function buildSenderBeautySettings(
  mode: SenderBeautyMode,
  colorFilter: CameraColorFilterId
): CameraBeautySettings {
  if (mode === 'off') {
    const orig = BEAUTY_PRESETS.find((p) => p.id === 'original') ?? BEAUTY_PRESETS[0];
    return {
      presetId: 'original',
      ...orig.settings,
      colorFilter,
      filterIntensity: colorFilter === 'none' ? 0 : 70,
    };
  }
  if (mode === 'b612-warm') {
    const warm = BEAUTY_PRESETS.find((p) => p.id === 'b612-warm') ?? BEAUTY_PRESETS[0];
    return {
      presetId: warm.id,
      ...warm.settings,
      colorFilter: colorFilter === 'none' ? warm.settings.colorFilter : colorFilter,
    };
  }
  const soft = BEAUTY_PRESETS.find((p) => p.id === 'tiktok-b612') ?? BEAUTY_PRESETS[0];
  return {
    presetId: soft.id,
    ...soft.settings,
    colorFilter: colorFilter === 'none' ? soft.settings.colorFilter : colorFilter,
  };
}

interface ExtendedTrackCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
  exposureCompensation?: { min?: number; max?: number; step?: number };
  focusMode?: string[];
  focusDistance?: { min?: number; max?: number; step?: number };
  zoom?: { min?: number; max?: number; step?: number };
}

interface ExtendedTrackSettings extends MediaTrackSettings {
  exposureCompensation?: number;
  focusMode?: string;
  focusDistance?: number;
  zoom?: number;
}

function emptyRange(): NumericRangeCapability {
  return { supported: false, min: 0, max: 0, step: 0.1, value: 0 };
}

function clampVal(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export async function startRemoteCameraHost(callbacks: {
  onStream: (stream: MediaStream) => void;
  onRemoteAudioStream?: (stream: MediaStream | null) => void;
  onStatusChange?: (status: 'waiting' | 'connected' | 'disconnected' | 'error', msg?: string) => void;
  onRemoteCapabilities?: (caps: RemoteCameraCapabilities) => void;
  onRemoteSlideAction?: (action: RemoteSlideNavAction) => void;
  onControlChannelOpen?: () => void;
  onStats?: (stats: RemoteStreamStats) => void;
}): Promise<RemoteCameraHostHandle> {
  if (typeof RTCPeerConnection === 'undefined') {
    throw new Error('Este navegador/dispositivo no soporta WebRTC.');
  }

  let closed = false;
  let pollTimer: number | null = null;
  let statsTimer: number | null = null;
  let answerApplied = false;
  let lastBytes = 0;
  let lastTs = 0;

  const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
  const transceiver = pc.addTransceiver('video', { direction: 'recvonly' });
  // Reserve audio transceiver upfront so remote mic can toggle anytime with zero renegotiation
  pc.addTransceiver('audio', { direction: 'recvonly' });

  // Prefer hardware-friendly H.264 / VP9 while preserving RTX/RED/ULPFEC/VP8
  try {
    if (
      typeof RTCRtpReceiver !== 'undefined' &&
      typeof RTCRtpReceiver.getCapabilities === 'function' &&
      typeof transceiver.setCodecPreferences === 'function'
    ) {
      const caps = RTCRtpReceiver.getCapabilities('video');
      if (caps?.codecs?.length) {
        transceiver.setCodecPreferences(selectPreferredVideoCodecs(caps.codecs));
      }
    }
  } catch {
    // ignore unsupported codec preference hints
  }

  // Must be created BEFORE createOffer() so SCTP m-line is negotiated cleanly
  const controlChannel = pc.createDataChannel('cam-control', { ordered: true });
  controlChannel.onopen = () => {
    callbacks.onControlChannelOpen?.();
  };
  controlChannel.onmessage = (ev) => {
    try {
      const msg = JSON.parse(String(ev.data)) as {
        kind?: string;
        capabilities?: RemoteCameraCapabilities;
        action?: RemoteSlideNavAction;
      };
      if (msg.kind === 'state' && msg.capabilities) {
        callbacks.onRemoteCapabilities?.(msg.capabilities);
      } else if (msg.kind === 'slideNav' && msg.action) {
        callbacks.onRemoteSlideAction?.(msg.action);
      }
    } catch {
      // ignore malformed control payloads
    }
  };

  const sendControl = (cmd: RemoteCameraControlCommand): boolean => {
    if (closed || controlChannel.readyState !== 'open') return false;
    try {
      controlChannel.send(JSON.stringify(cmd));
      return true;
    } catch {
      return false;
    }
  };

  const syncTeleprompter = (state: RemoteTeleprompterState): boolean => {
    if (closed || controlChannel.readyState !== 'open') return false;
    try {
      controlChannel.send(JSON.stringify({ type: 'teleprompterSync', payload: state }));
      return true;
    } catch {
      return false;
    }
  };

  const startStatsPolling = () => {
    if (statsTimer !== null) return;
    statsTimer = window.setInterval(() => {
      if (closed) return;
      void pc
        .getStats()
        .then((report) => {
          report.forEach((stat) => {
            if (stat.type === 'inbound-rtp' && (stat as RTCInboundRtpStreamStats).kind === 'video') {
              const s = stat as RTCInboundRtpStreamStats & {
                frameWidth?: number;
                frameHeight?: number;
                framesPerSecond?: number;
              };
              const bytes = Number(s.bytesReceived || 0);
              const ts = Number(s.timestamp || 0);
              let bitrateMbps = 0;
              if (lastTs > 0 && ts > lastTs && bytes >= lastBytes) {
                const dtSec = (ts - lastTs) / 1000;
                bitrateMbps = ((bytes - lastBytes) * 8) / dtSec / 1_000_000;
              }
              lastBytes = bytes;
              lastTs = ts;
              callbacks.onStats?.({
                width: Math.round(Number(s.frameWidth || 0)),
                height: Math.round(Number(s.frameHeight || 0)),
                fps: Math.round(Number(s.framesPerSecond || 0)),
                bitrateMbps: Math.round(bitrateMbps * 10) / 10,
              });
            }
          });
        })
        .catch(() => {
          // ignore transient stats errors
        });
    }, 1500);
  };

  pc.ontrack = (ev) => {
    if (ev.track.kind === 'audio') {
      callbacks.onRemoteAudioStream?.(new MediaStream([ev.track]));
      return;
    }
    const videoOnlyStream = new MediaStream([ev.track]);
    callbacks.onStatusChange?.('connected');
    callbacks.onStream(videoOnlyStream);
    startStatsPolling();
  };

  pc.onconnectionstatechange = () => {
    if (closed) return;
    if (pc.connectionState === 'connected') {
      callbacks.onStatusChange?.('connected');
      startStatsPolling();
    } else if (
      pc.connectionState === 'disconnected' ||
      pc.connectionState === 'failed' ||
      pc.connectionState === 'closed'
    ) {
      callbacks.onRemoteAudioStream?.(null);
      callbacks.onStatusChange?.('disconnected', 'Se perdió la conexión con el otro teléfono.');
    }
  };

  const stop = () => {
    if (closed) return;
    closed = true;
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
    if (statsTimer !== null) {
      window.clearInterval(statsTimer);
      statsTimer = null;
    }
    callbacks.onRemoteAudioStream?.(null);
    try {
      controlChannel.close();
    } catch {
      // ignore
    }
    try {
      pc.close();
    } catch {
      // ignore
    }
    stopWifiSignalingHost();
  };

  const applyAnswerSdp = async (sdp: string) => {
    if (closed || answerApplied || !sdp) return;
    answerApplied = true;
    await pc.setRemoteDescription({ type: 'answer', sdp });
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await waitForIceGathering(pc, 2200);
  const localSdp = pc.localDescription?.sdp;
  if (!localSdp) {
    stop();
    throw new Error('No se pudo generar la señal WebRTC.');
  }

  // 1) Preferred offline phone-to-phone mode inside Android APK: embedded local Wi-Fi server
  const lanInfo = startWifiSignalingHost();
  if (lanInfo?.ok && lanInfo.ip && lanInfo.pin) {
    setWifiSignalingOffer(localSdp);
    const qrPayload = buildWifiPairingUri(lanInfo.ip, lanInfo.port, lanInfo.pin);
    const qrSvg = generateQrSvg(qrPayload);

    callbacks.onStatusChange?.('waiting');
    pollTimer = window.setInterval(() => {
      if (closed || answerApplied) return;
      const ans = pollWifiSignalingAnswer();
      if (ans) {
        void applyAnswerSdp(ans).catch((err) => {
          callbacks.onStatusChange?.(
            'error',
            err instanceof Error ? err.message : 'Error al enlazar respuesta WebRTC.'
          );
        });
      }
    }, 350);

    return {
      info: {
        mode: 'wifi-lan',
        qrPayload,
        qrSvg,
        ip: lanInfo.ip,
        port: lanInfo.port,
        pin: lanInfo.pin,
      },
      applyManualAnswerCode: async (code: string) => applyAnswerSdp(decodeSdpToken(code)),
      sendControl,
      syncTeleprompter,
      stop,
    };
  }

  // 2) Web mode: try lightweight /api/rtc-signal room on server.js
  if (typeof window !== 'undefined' && /^https?:\/\//i.test(window.location.origin)) {
    const room = generateRoomCode();
    try {
      const res = await fetch(`/api/rtc-signal/${room}/offer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sdp: localSdp }),
      });
      if (res.ok) {
        const qrPayload = `${window.location.origin}${window.location.pathname}?remotecam=${room}`;
        const qrSvg = generateQrSvg(qrPayload);
        callbacks.onStatusChange?.('waiting');

        pollTimer = window.setInterval(() => {
          if (closed || answerApplied) return;
          void fetch(`/api/rtc-signal/${room}/answer`)
            .then(async (r) => {
              if (!r.ok) return;
              const data = (await r.json()) as { sdp?: string };
              if (data.sdp) await applyAnswerSdp(data.sdp);
            })
            .catch(() => {
              // keep polling
            });
        }, 700);

        return {
          info: { mode: 'web-room', qrPayload, qrSvg, room },
          applyManualAnswerCode: async (code: string) => applyAnswerSdp(decodeSdpToken(code)),
          sendControl,
          syncTeleprompter,
          stop,
        };
      }
    } catch {
      // fall through to manual mode
    }
  }

  // 3) Static web fallback: manual offer/answer copy-paste
  const manualOffer = encodeSdpToken(localSdp);
  const qrPayload = manualOffer.slice(0, 120);
  callbacks.onStatusChange?.('waiting', lanInfo?.error);
  return {
    info: {
      mode: 'manual',
      qrPayload,
      qrSvg: '',
      manualOffer,
    },
    applyManualAnswerCode: async (code: string) => applyAnswerSdp(decodeSdpToken(code)),
    sendControl,
    syncTeleprompter,
    stop,
  };
}

export async function connectRemoteCameraSender(options: {
  target: RemotePairingTarget;
  facingMode?: 'environment' | 'user';
  hd?: boolean;
  bitratePreset?: RemoteBitratePreset;
  onStatusChange?: (status: 'connecting' | 'connected' | 'disconnected' | 'error', msg?: string) => void;
  onCapabilitiesChange?: (caps: RemoteCameraCapabilities) => void;
  onTeleprompterUpdate?: (state: RemoteTeleprompterState) => void;
  onStreamUpdated?: (stream: MediaStream) => void;
  onStats?: (stats: RemoteStreamStats) => void;
}): Promise<RemoteCameraSenderHandle> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Este dispositivo no permite acceder a la cámara.');
  }
  if (typeof RTCPeerConnection === 'undefined') {
    throw new Error('Este navegador no soporta WebRTC.');
  }

  let currentFacing: 'environment' | 'user' = options.facingMode ?? 'environment';
  let currentHd = options.hd ?? true;
  let currentBitratePreset: RemoteBitratePreset = options.bitratePreset ?? 'ultra';
  let currentTorchOn = false;
  let currentRemoteMicEnabled = false;
  let currentSenderBeauty: SenderBeautyMode = 'off';
  let currentSenderFilter: CameraColorFilterId = 'none';
  let currentFocusMode: 'continuous' | 'manual' = 'continuous';
  let currentExposureEv = 0;
  let currentZoom = 1;
  let currentFocusDistance = 0.5;
  let closed = false;
  let statsTimer: number | null = null;
  let lastBytes = 0;
  let lastTs = 0;
  let controlChannel: RTCDataChannel | null = null;
  let audioSender: RTCRtpSender | null = null;
  let remoteMicStream: MediaStream | null = null;

  // Sender-side optional B612 + color filter GPU pipeline
  let beautyRenderer: WebGLBeautyRenderer | null = null;
  let beautyVideoEl: HTMLVideoElement | null = null;
  let beautyRafId = 0;
  let processedStream: MediaStream | null = null;

  options.onStatusChange?.('connecting');

  // 1) Fetch Offer SDP from host phone/tablet
  let offerSdp = '';
  if (options.target.kind === 'wifi-lan') {
    const { ip, port, pin } = options.target;
    const res = await lanSignalRequest(
      'GET',
      ip,
      port,
      `/signal/offer?pin=${encodeURIComponent(pin)}`
    );
    if (!res.ok) {
      if (res.status === 403) {
        throw new Error('Código PIN incorrecto. Verifica el PIN en la pantalla del otro dispositivo.');
      }
      throw new Error(
        res.body || 'No se pudo conectar al otro teléfono. Revisa que estén en el mismo Wi-Fi.'
      );
    }
    const parsed = JSON.parse(res.body) as { sdp?: string };
    offerSdp = parsed.sdp || '';
  } else {
    const { origin, room } = options.target;
    const res = await fetch(`${origin}/api/rtc-signal/${encodeURIComponent(room)}/offer`);
    if (!res.ok) {
      throw new Error('Sala de cámara remota no encontrada o expirada.');
    }
    const parsed = (await res.json()) as { sdp?: string };
    offerSdp = parsed.sdp || '';
  }

  if (!offerSdp) {
    throw new Error('La señal WebRTC recibida está vacía.');
  }

  // 2) Open sender camera (prefer rear camera at 1080p Full HD for maximum sharpness)
  let rawStream = await openSenderCamera(currentFacing, currentHd);
  const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

  const initialTrack = rawStream.getVideoTracks()[0];
  const sender = pc.addTrack(initialTrack, rawStream);
  await boostSenderBitrate(sender, currentHd, currentBitratePreset);

  const getRawTrack = () => rawStream.getVideoTracks()[0] ?? null;

  const getCapabilities = (): RemoteCameraCapabilities => {
    const t = getRawTrack();
    const caps = (t && typeof t.getCapabilities === 'function'
      ? t.getCapabilities()
      : {}) as ExtendedTrackCapabilities;
    const settings = (t && typeof t.getSettings === 'function'
      ? t.getSettings()
      : {}) as ExtendedTrackSettings;

    const exposure: NumericRangeCapability =
      caps.exposureCompensation &&
      typeof caps.exposureCompensation.min === 'number' &&
      typeof caps.exposureCompensation.max === 'number' &&
      caps.exposureCompensation.max > caps.exposureCompensation.min
        ? {
            supported: true,
            min: caps.exposureCompensation.min,
            max: caps.exposureCompensation.max,
            step:
              typeof caps.exposureCompensation.step === 'number' &&
              caps.exposureCompensation.step > 0
                ? caps.exposureCompensation.step
                : 0.25,
            value:
              typeof settings.exposureCompensation === 'number'
                ? settings.exposureCompensation
                : currentExposureEv,
          }
        : emptyRange();

    const zoom: NumericRangeCapability =
      caps.zoom &&
      typeof caps.zoom.min === 'number' &&
      typeof caps.zoom.max === 'number' &&
      caps.zoom.max > caps.zoom.min
        ? {
            supported: true,
            min: caps.zoom.min,
            max: caps.zoom.max,
            step:
              typeof caps.zoom.step === 'number' && caps.zoom.step > 0 ? caps.zoom.step : 0.1,
            value: typeof settings.zoom === 'number' ? settings.zoom : currentZoom,
          }
        : emptyRange();

    const focusModes = Array.isArray(caps.focusMode) ? caps.focusMode : [];
    const focusModeSupported = focusModes.includes('manual') || focusModes.includes('continuous');

    const focusDistance: NumericRangeCapability =
      caps.focusDistance &&
      typeof caps.focusDistance.min === 'number' &&
      typeof caps.focusDistance.max === 'number' &&
      caps.focusDistance.max > caps.focusDistance.min
        ? {
            supported: true,
            min: caps.focusDistance.min,
            max: caps.focusDistance.max,
            step:
              typeof caps.focusDistance.step === 'number' && caps.focusDistance.step > 0
                ? caps.focusDistance.step
                : 0.05,
            value:
              typeof settings.focusDistance === 'number'
                ? settings.focusDistance
                : currentFocusDistance,
          }
        : emptyRange();

    return {
      facingMode: currentFacing,
      hd: currentHd,
      bitratePreset: currentBitratePreset,
      torchSupported: Boolean(caps.torch && currentFacing === 'environment'),
      torchOn: currentTorchOn,
      remoteMicEnabled: currentRemoteMicEnabled,
      exposure,
      zoom,
      focusModeSupported,
      focusMode: currentFocusMode,
      focusDistance,
      senderBeauty: currentSenderBeauty,
      senderColorFilter: currentSenderFilter,
    };
  };

  const pushStateToHostAndUi = () => {
    const snap = getCapabilities();
    options.onCapabilitiesChange?.(snap);
    if (controlChannel && controlChannel.readyState === 'open') {
      try {
        controlChannel.send(JSON.stringify({ kind: 'state', capabilities: snap }));
      } catch {
        // ignore send errors
      }
    }
  };

  const stopBeautyPipeline = () => {
    if (beautyRafId) {
      window.cancelAnimationFrame(beautyRafId);
      beautyRafId = 0;
    }
    if (processedStream) {
      processedStream.getTracks().forEach((t) => t.stop());
      processedStream = null;
    }
  };

  const ensureHiddenVideo = (): HTMLVideoElement => {
    if (beautyVideoEl) return beautyVideoEl;
    const vid = document.createElement('video');
    vid.autoplay = true;
    vid.muted = true;
    vid.playsInline = true;
    vid.style.position = 'fixed';
    vid.style.left = '-9999px';
    vid.style.top = '0';
    vid.style.width = '2px';
    vid.style.height = '2px';
    vid.style.opacity = '0';
    vid.style.pointerEvents = 'none';
    document.body.appendChild(vid);
    beautyVideoEl = vid;
    return vid;
  };

  const startOrUpdateBeautyPipeline = async (): Promise<MediaStream> => {
    const isFilterActive = currentSenderBeauty !== 'off' || currentSenderFilter !== 'none';
    if (!isFilterActive) {
      stopBeautyPipeline();
      if (beautyVideoEl) {
        beautyVideoEl.srcObject = null;
      }
      const rawTrack = getRawTrack();
      if (rawTrack) {
        await sender.replaceTrack(rawTrack);
        await boostSenderBitrate(sender, currentHd, currentBitratePreset);
      }
      options.onStreamUpdated?.(rawStream);
      return rawStream;
    }

    if (!beautyRenderer) {
      beautyRenderer = new WebGLBeautyRenderer(currentHd ? 1280 : 960, currentHd ? 720 : 540);
    }
    if (!beautyRenderer.isSupported()) {
      return rawStream;
    }

    const vid = ensureHiddenVideo();
    if (vid.srcObject !== rawStream) {
      vid.srcObject = rawStream;
      await vid.play().catch(() => {});
    }

    const renderer = beautyRenderer;
    if (!beautyRafId) {
      const loop = () => {
        if (closed) return;
        const beauty = buildSenderBeautySettings(currentSenderBeauty, currentSenderFilter);
        renderer.render({
          video: vid,
          mirror: false,
          maxWidth: currentHd ? 1280 : 960,
          quality: 0,
          beauty,
          faceMaskCanvas: null,
          hasFaceMask: false,
          personMaskData: null,
          personMaskWidth: 0,
          personMaskHeight: 0,
          hasPersonMask: false,
          bgMode: 'none',
          bgImage: null,
          bgBlur: 0,
          edgeSoftness: 50,
          ambientTint: [0.85, 0.85, 0.85],
        });
        beautyRafId = window.requestAnimationFrame(loop);
      };
      beautyRafId = window.requestAnimationFrame(loop);
    }

    if (!processedStream) {
      const captureFn = (
        renderer.canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }
      ).captureStream;
      if (typeof captureFn !== 'function') {
        stopBeautyPipeline();
        return rawStream;
      }
      processedStream = captureFn.call(renderer.canvas, 30);
      const processedTrack = processedStream.getVideoTracks()[0];
      if (processedTrack) {
        await sender.replaceTrack(processedTrack);
        await boostSenderBitrate(sender, currentHd, currentBitratePreset);
      }
    }

    options.onStreamUpdated?.(processedStream);
    return processedStream;
  };

  const getActiveStream = () => processedStream ?? rawStream;

  const swapStream = async (nextFacing: 'environment' | 'user', nextHd: boolean) => {
    const nextRaw = await openSenderCamera(nextFacing, nextHd);
    const oldRaw = rawStream;
    rawStream = nextRaw;
    currentFacing = nextFacing;
    currentHd = nextHd;
    if (nextFacing === 'user') {
      currentTorchOn = false;
    }

    if (currentSenderBeauty !== 'off' || currentSenderFilter !== 'none') {
      const vid = ensureHiddenVideo();
      vid.srcObject = nextRaw;
      await vid.play().catch(() => {});
      oldRaw.getTracks().forEach((t) => t.stop());
      await boostSenderBitrate(sender, nextHd, currentBitratePreset);
      const active = getActiveStream();
      options.onStreamUpdated?.(active);
      pushStateToHostAndUi();
      return active;
    }

    const nextTrack = nextRaw.getVideoTracks()[0];
    await sender.replaceTrack(nextTrack);
    await boostSenderBitrate(sender, nextHd, currentBitratePreset);
    oldRaw.getTracks().forEach((t) => t.stop());
    options.onStreamUpdated?.(nextRaw);
    pushStateToHostAndUi();
    return nextRaw;
  };

  const setBitratePreset = async (preset: RemoteBitratePreset) => {
    currentBitratePreset = preset;
    await boostSenderBitrate(sender, currentHd, preset);
    pushStateToHostAndUi();
  };

  const setExposure = async (ev: number): Promise<boolean> => {
    const t = getRawTrack();
    if (!t) return false;
    const caps = getCapabilities().exposure;
    if (!caps.supported) return false;
    const clamped = clampVal(ev, caps.min, caps.max);
    currentExposureEv = clamped;
    try {
      try {
        await t.applyConstraints({
          advanced: [
            {
              exposureMode: 'continuous',
              exposureCompensation: clamped,
            } as MediaTrackConstraintSet,
          ],
        });
      } catch {
        await t.applyConstraints({
          advanced: [{ exposureCompensation: clamped } as MediaTrackConstraintSet],
        });
      }
      pushStateToHostAndUi();
      return true;
    } catch {
      return false;
    }
  };

  const setFocus = async (
    mode: 'continuous' | 'manual',
    distance?: number
  ): Promise<boolean> => {
    const t = getRawTrack();
    if (!t) return false;
    const distCaps = getCapabilities().focusDistance;
    currentFocusMode = mode;
    if (typeof distance === 'number' && distCaps.supported) {
      currentFocusDistance = clampVal(distance, distCaps.min, distCaps.max);
    }
    try {
      const constraint: Record<string, unknown> = { focusMode: mode };
      if (mode === 'manual' && distCaps.supported) {
        constraint.focusDistance = currentFocusDistance;
      }
      await t.applyConstraints({
        advanced: [constraint as MediaTrackConstraintSet],
      });
      pushStateToHostAndUi();
      return true;
    } catch {
      return false;
    }
  };

  const setZoom = async (zoom: number): Promise<boolean> => {
    const t = getRawTrack();
    if (!t) return false;
    const caps = getCapabilities().zoom;
    if (!caps.supported) return false;
    const clamped = clampVal(zoom, caps.min, caps.max);
    currentZoom = clamped;
    try {
      await t.applyConstraints({
        advanced: [{ zoom: clamped } as MediaTrackConstraintSet],
      });
      pushStateToHostAndUi();
      return true;
    } catch {
      return false;
    }
  };

  const setSenderBeauty = async (
    mode: SenderBeautyMode,
    colorFilter?: CameraColorFilterId
  ): Promise<MediaStream> => {
    currentSenderBeauty = mode;
    if (colorFilter !== undefined) {
      currentSenderFilter = colorFilter;
    }
    const stream = await startOrUpdateBeautyPipeline();
    pushStateToHostAndUi();
    return stream;
  };

  const supportsTorch = (): boolean => getCapabilities().torchSupported;

  const toggleTorch = async (on: boolean): Promise<boolean> => {
    const t = getRawTrack();
    if (!t) return false;
    try {
      await t.applyConstraints({
        advanced: [{ torch: on } as MediaTrackConstraintSet],
      });
      currentTorchOn = on;
      pushStateToHostAndUi();
      return true;
    } catch {
      return false;
    }
  };

  const setRemoteMic = async (enabled: boolean): Promise<boolean> => {
    if (!enabled) {
      try {
        await audioSender?.replaceTrack(null);
      } catch {
        // ignore
      }
      remoteMicStream?.getTracks().forEach((t) => t.stop());
      remoteMicStream = null;
      currentRemoteMicEnabled = false;
      pushStateToHostAndUi();
      return true;
    }

    if (!navigator.mediaDevices?.getUserMedia || !audioSender) {
      return false;
    }

    try {
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      const track = mic.getAudioTracks()[0];
      if (!track) {
        mic.getTracks().forEach((t) => t.stop());
        return false;
      }
      await audioSender.replaceTrack(track);
      remoteMicStream?.getTracks().forEach((t) => t.stop());
      remoteMicStream = mic;
      currentRemoteMicEnabled = true;
      pushStateToHostAndUi();
      return true;
    } catch {
      currentRemoteMicEnabled = false;
      pushStateToHostAndUi();
      return false;
    }
  };

  const sendSlideAction = (action: RemoteSlideNavAction): boolean => {
    if (closed || !controlChannel || controlChannel.readyState !== 'open') return false;
    try {
      controlChannel.send(JSON.stringify({ kind: 'slideNav', action }));
      return true;
    } catch {
      return false;
    }
  };

  const executeRemoteCommand = (cmd: RemoteCameraControlCommand) => {
    if (closed) return;
    switch (cmd.type) {
      case 'switchFacing':
        void swapStream(cmd.facing, currentHd).catch(() => {});
        break;
      case 'setQuality':
        void swapStream(currentFacing, Boolean(cmd.hd)).catch(() => {});
        break;
      case 'setBitrate':
        void setBitratePreset(cmd.preset);
        break;
      case 'setTorch':
        void toggleTorch(Boolean(cmd.on));
        break;
      case 'setRemoteMic':
        void setRemoteMic(Boolean(cmd.enabled));
        break;
      case 'setExposure':
        void setExposure(cmd.ev);
        break;
      case 'setFocus':
        void setFocus(cmd.mode, cmd.distance);
        break;
      case 'setZoom':
        void setZoom(cmd.zoom);
        break;
      case 'setSenderBeauty':
        void setSenderBeauty(cmd.mode, cmd.colorFilter).catch(() => {});
        break;
    }
  };

  pc.ondatachannel = (ev) => {
    if (ev.channel.label !== 'cam-control') return;
    controlChannel = ev.channel;
    ev.channel.onopen = () => {
      pushStateToHostAndUi();
    };
    ev.channel.onmessage = (msgEv) => {
      try {
        const msg = JSON.parse(String(msgEv.data)) as
          | (RemoteCameraControlCommand & { payload?: unknown })
          | { type: 'teleprompterSync'; payload: RemoteTeleprompterState };
        if (msg && msg.type === 'teleprompterSync' && 'payload' in msg && msg.payload) {
          options.onTeleprompterUpdate?.(msg.payload as RemoteTeleprompterState);
        } else if (msg && typeof msg.type === 'string') {
          executeRemoteCommand(msg as RemoteCameraControlCommand);
        }
      } catch {
        // ignore invalid remote command
      }
    };
  };

  const startSenderStats = () => {
    if (statsTimer !== null) return;
    statsTimer = window.setInterval(() => {
      if (closed) return;
      void pc
        .getStats()
        .then((report) => {
          report.forEach((stat) => {
            if (stat.type === 'outbound-rtp' && (stat as RTCOutboundRtpStreamStats).kind === 'video') {
              const s = stat as RTCOutboundRtpStreamStats & {
                frameWidth?: number;
                frameHeight?: number;
                framesPerSecond?: number;
              };
              const bytes = Number(s.bytesSent || 0);
              const ts = Number(s.timestamp || 0);
              let bitrateMbps = 0;
              if (lastTs > 0 && ts > lastTs && bytes >= lastBytes) {
                const dtSec = (ts - lastTs) / 1000;
                bitrateMbps = ((bytes - lastBytes) * 8) / dtSec / 1_000_000;
              }
              lastBytes = bytes;
              lastTs = ts;
              const rawSettings = getRawTrack()?.getSettings?.();
              options.onStats?.({
                width: Math.round(Number(s.frameWidth || rawSettings?.width || 0)),
                height: Math.round(Number(s.frameHeight || rawSettings?.height || 0)),
                fps: Math.round(Number(s.framesPerSecond || 0)),
                bitrateMbps: Math.round(bitrateMbps * 10) / 10,
              });
            }
          });
        })
        .catch(() => {
          // ignore
        });
    }, 1500);
  };

  pc.onconnectionstatechange = () => {
    if (closed) return;
    if (pc.connectionState === 'connected') {
      options.onStatusChange?.('connected');
      pushStateToHostAndUi();
      startSenderStats();
    } else if (
      pc.connectionState === 'disconnected' ||
      pc.connectionState === 'failed' ||
      pc.connectionState === 'closed'
    ) {
      options.onStatusChange?.('disconnected', 'Conexión finalizada.');
    }
  };

  await pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });
  const audioTransceiver = pc
    .getTransceivers()
    .find((t) => t.receiver.track?.kind === 'audio');
  if (audioTransceiver) {
    audioTransceiver.direction = 'sendonly';
    audioSender = audioTransceiver.sender;
  }
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  await waitForIceGathering(pc, 2200);
  const answerSdp = pc.localDescription?.sdp;
  if (!answerSdp) {
    rawStream.getTracks().forEach((t) => t.stop());
    pc.close();
    throw new Error('No se pudo crear la respuesta WebRTC.');
  }

  // 3) Send Answer SDP back to host
  if (options.target.kind === 'wifi-lan') {
    const { ip, port, pin } = options.target;
    const postRes = await lanSignalRequest(
      'POST',
      ip,
      port,
      `/signal/answer?pin=${encodeURIComponent(pin)}`,
      JSON.stringify({ sdp: answerSdp })
    );
    if (!postRes.ok) {
      rawStream.getTracks().forEach((t) => t.stop());
      pc.close();
      throw new Error('No se pudo enviar la respuesta WebRTC por Wi-Fi.');
    }
  } else {
    const { origin, room } = options.target;
    const postRes = await fetch(`${origin}/api/rtc-signal/${encodeURIComponent(room)}/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sdp: answerSdp }),
    });
    if (!postRes.ok) {
      rawStream.getTracks().forEach((t) => t.stop());
      pc.close();
      throw new Error('No se pudo registrar la respuesta WebRTC.');
    }
  }

  startSenderStats();

  return {
    get stream() {
      return getActiveStream();
    },
    get facingMode() {
      return currentFacing;
    },
    get hd() {
      return currentHd;
    },
    get bitratePreset() {
      return currentBitratePreset;
    },
    get remoteMicEnabled() {
      return currentRemoteMicEnabled;
    },
    get senderBeauty() {
      return currentSenderBeauty;
    },
    get senderColorFilter() {
      return currentSenderFilter;
    },
    getCapabilities,
    switchFacingMode: (facing) => swapStream(facing, currentHd),
    setQuality: (hd) => swapStream(currentFacing, hd),
    setBitratePreset,
    setRemoteMic,
    sendSlideAction,
    setExposure,
    setFocus,
    setZoom,
    setSenderBeauty,
    toggleTorch,
    supportsTorch,
    stop: () => {
      if (closed) return;
      closed = true;
      if (statsTimer !== null) {
        window.clearInterval(statsTimer);
        statsTimer = null;
      }
      stopBeautyPipeline();
      beautyRenderer?.dispose();
      beautyRenderer = null;
      if (beautyVideoEl) {
        beautyVideoEl.srcObject = null;
        beautyVideoEl.remove();
        beautyVideoEl = null;
      }
      remoteMicStream?.getTracks().forEach((t) => t.stop());
      remoteMicStream = null;
      rawStream.getTracks().forEach((t) => t.stop());
      try {
        controlChannel?.close();
      } catch {
        // ignore
      }
      try {
        pc.close();
      } catch {
        // ignore
      }
    },
  };
}
