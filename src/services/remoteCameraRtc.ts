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
  stop: () => void;
}

export interface RemoteCameraSenderHandle {
  stream: MediaStream;
  facingMode: 'environment' | 'user';
  hd: boolean;
  switchFacingMode: (facing: 'environment' | 'user') => Promise<MediaStream>;
  setQuality: (hd: boolean) => Promise<MediaStream>;
  toggleTorch: (on: boolean) => Promise<boolean>;
  supportsTorch: () => boolean;
  stop: () => void;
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
  try {
    return await navigator.mediaDevices.getUserMedia(constraints);
  } catch {
    return navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
  }
}

async function boostSenderBitrate(sender: RTCRtpSender, hd: boolean): Promise<void> {
  try {
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}];
    }
    params.encodings[0].maxBitrate = hd ? 4_000_000 : 2_500_000;
    params.encodings[0].maxFramerate = 30;
    await sender.setParameters(params);
  } catch {
    // ignore unsupported bitrate hints
  }
}

export async function startRemoteCameraHost(callbacks: {
  onStream: (stream: MediaStream) => void;
  onStatusChange?: (status: 'waiting' | 'connected' | 'disconnected' | 'error', msg?: string) => void;
}): Promise<RemoteCameraHostHandle> {
  if (typeof RTCPeerConnection === 'undefined') {
    throw new Error('Este navegador/dispositivo no soporta WebRTC.');
  }

  let closed = false;
  let pollTimer: number | null = null;
  let answerApplied = false;

  const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
  pc.addTransceiver('video', { direction: 'recvonly' });

  pc.ontrack = (ev) => {
    const stream = ev.streams?.[0] ?? new MediaStream([ev.track]);
    callbacks.onStatusChange?.('connected');
    callbacks.onStream(stream);
  };

  pc.onconnectionstatechange = () => {
    if (closed) return;
    if (pc.connectionState === 'connected') {
      callbacks.onStatusChange?.('connected');
    } else if (
      pc.connectionState === 'disconnected' ||
      pc.connectionState === 'failed' ||
      pc.connectionState === 'closed'
    ) {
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
    stop,
  };
}

export async function connectRemoteCameraSender(options: {
  target: RemotePairingTarget;
  facingMode?: 'environment' | 'user';
  hd?: boolean;
  onStatusChange?: (status: 'connecting' | 'connected' | 'disconnected' | 'error', msg?: string) => void;
}): Promise<RemoteCameraSenderHandle> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Este dispositivo no permite acceder a la cámara.');
  }
  if (typeof RTCPeerConnection === 'undefined') {
    throw new Error('Este navegador no soporta WebRTC.');
  }

  let currentFacing: 'environment' | 'user' = options.facingMode ?? 'environment';
  let currentHd = Boolean(options.hd);
  let closed = false;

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

  // 2) Open sender camera (prefer rear camera for maximum sharpness!)
  let stream = await openSenderCamera(currentFacing, currentHd);
  const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

  const videoTrack = stream.getVideoTracks()[0];
  const sender = pc.addTrack(videoTrack, stream);
  await boostSenderBitrate(sender, currentHd);

  pc.onconnectionstatechange = () => {
    if (closed) return;
    if (pc.connectionState === 'connected') {
      options.onStatusChange?.('connected');
    } else if (
      pc.connectionState === 'disconnected' ||
      pc.connectionState === 'failed' ||
      pc.connectionState === 'closed'
    ) {
      options.onStatusChange?.('disconnected', 'Conexión finalizada.');
    }
  };

  await pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  await waitForIceGathering(pc, 2200);
  const answerSdp = pc.localDescription?.sdp;
  if (!answerSdp) {
    stream.getTracks().forEach((t) => t.stop());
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
      stream.getTracks().forEach((t) => t.stop());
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
      stream.getTracks().forEach((t) => t.stop());
      pc.close();
      throw new Error('No se pudo registrar la respuesta WebRTC.');
    }
  }

  const swapStream = async (nextFacing: 'environment' | 'user', nextHd: boolean) => {
    const nextStream = await openSenderCamera(nextFacing, nextHd);
    const nextTrack = nextStream.getVideoTracks()[0];
    await sender.replaceTrack(nextTrack);
    await boostSenderBitrate(sender, nextHd);
    stream.getTracks().forEach((t) => t.stop());
    stream = nextStream;
    currentFacing = nextFacing;
    currentHd = nextHd;
    return nextStream;
  };

  const supportsTorch = (): boolean => {
    const t = stream.getVideoTracks()[0];
    if (!t || typeof t.getCapabilities !== 'function') return false;
    const caps = t.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
    return Boolean(caps?.torch);
  };

  const toggleTorch = async (on: boolean): Promise<boolean> => {
    const t = stream.getVideoTracks()[0];
    if (!t) return false;
    try {
      await t.applyConstraints({
        advanced: [{ torch: on } as MediaTrackConstraintSet],
      });
      return true;
    } catch {
      return false;
    }
  };

  return {
    get stream() {
      return stream;
    },
    get facingMode() {
      return currentFacing;
    },
    get hd() {
      return currentHd;
    },
    switchFacingMode: (facing) => swapStream(facing, currentHd),
    setQuality: (hd) => swapStream(currentFacing, hd),
    toggleTorch,
    supportsTorch,
    stop: () => {
      if (closed) return;
      closed = true;
      stream.getTracks().forEach((t) => t.stop());
      try {
        pc.close();
      } catch {
        // ignore
      }
    },
  };
}
