export type MusicTrackId =
  | 'none'
  | 'lofi-editorial'
  | 'cine-corporativo'
  | 'pulso-creativo'
  | 'ambiente-zen';

export type SoundEffectId =
  | 'applause'
  | 'whoosh'
  | 'bell'
  | 'ding'
  | 'drumroll'
  | 'sparkle';

export interface MusicTrackMeta {
  id: Exclude<MusicTrackId, 'none'>;
  name: string;
  subtitle: string;
  bpm: number;
  accentColor: string;
}

export interface SoundEffectMeta {
  id: SoundEffectId;
  label: string;
  shortLabel: string;
  color: string;
}

export interface LiveAudioState {
  trackId: MusicTrackId;
  playing: boolean;
  musicVolume: number; // 0..1
  autoDucking: boolean;
  duckingActive: boolean;
  noiseReduction: boolean;
  monitorLocally: boolean;
}

export const MUSIC_TRACKS: MusicTrackMeta[] = [
  {
    id: 'lofi-editorial',
    name: 'Lo-Fi Editorial',
    subtitle: 'Cálido · Charlas y estudio',
    bpm: 78,
    accentColor: '#D4A853',
  },
  {
    id: 'cine-corporativo',
    name: 'Cine Corporativo',
    subtitle: 'Inspirador · Keynotes',
    bpm: 92,
    accentColor: '#38BDF8',
  },
  {
    id: 'pulso-creativo',
    name: 'Pulso Creativo',
    subtitle: 'Dinámico · Demos y Reels',
    bpm: 108,
    accentColor: '#EC4899',
  },
  {
    id: 'ambiente-zen',
    name: 'Ambiente Zen',
    subtitle: 'Sereno · Reflexión y guía',
    bpm: 64,
    accentColor: '#10B981',
  },
];

export const SOUND_EFFECTS: SoundEffectMeta[] = [
  { id: 'applause', label: 'Aplausos', shortLabel: 'Aplausos', color: '#D4A853' },
  { id: 'whoosh', label: 'Transición Whoosh', shortLabel: 'Whoosh', color: '#38BDF8' },
  { id: 'bell', label: 'Campana', shortLabel: 'Campana', color: '#F59E0B' },
  { id: 'ding', label: 'Éxito / Ding', shortLabel: 'Éxito', color: '#10B981' },
  { id: 'drumroll', label: 'Redoble', shortLabel: 'Redoble', color: '#EC4899' },
  { id: 'sparkle', label: 'Destello', shortLabel: 'Destello', color: '#A78BFA' },
];

/**
 * Pure helper calculating target background-music gain under voice auto-ducking.
 */
export function computeDuckingTargetGain(
  baseVolume: number,
  speechLevel01: number,
  autoDucking: boolean,
  speechActive: boolean
): number {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(baseVolume) ? baseVolume : 0));
  if (!autoDucking || !speechActive) return clamped;
  const lvl = Math.max(0, Math.min(1, Number.isFinite(speechLevel01) ? speechLevel01 : 0));
  return Number((clamped * (lvl > 0.35 ? 0.22 : 0.28)).toFixed(4));
}

/**
 * Pure helper calculating gentle noise-gate attenuation for ambient noise reduction.
 */
export function computeNoiseGateGain(
  rmsLevel: number,
  noiseReduction: boolean,
  threshold = 0.022
): number {
  if (!noiseReduction) return 1;
  const rms = Math.max(0, Number.isFinite(rmsLevel) ? rmsLevel : 0);
  const thr = Math.max(0.001, threshold);
  if (rms >= thr) return 1;
  return Number((0.18 + 0.82 * Math.max(0, rms / thr)).toFixed(4));
}

interface TrackPattern {
  bpm: number;
  chords: number[][];
  bass: number[];
  wave: OscillatorType;
  cutoff: number;
  arpStyle: 'soft' | 'steady' | 'up' | 'drone';
}

const TRACK_PATTERNS: Record<Exclude<MusicTrackId, 'none'>, TrackPattern> = {
  'lofi-editorial': {
    bpm: 78,
    chords: [
      [220.0, 261.63, 329.63, 392.0], // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [130.81, 196.0, 246.94, 329.63], // Cmaj7
      [196.0, 246.94, 293.66, 392.0], // G6
    ],
    bass: [110.0, 87.31, 65.41, 98.0],
    wave: 'triangle',
    cutoff: 920,
    arpStyle: 'soft',
  },
  'cine-corporativo': {
    bpm: 92,
    chords: [
      [196.0, 246.94, 293.66, 369.99], // Gmaj7
      [164.81, 196.0, 246.94, 293.66], // Em7
      [130.81, 196.0, 246.94, 329.63], // Cmaj7
      [146.83, 220.0, 293.66, 369.99], // Dmaj7
    ],
    bass: [98.0, 82.41, 65.41, 73.42],
    wave: 'sine',
    cutoff: 1450,
    arpStyle: 'steady',
  },
  'pulso-creativo': {
    bpm: 108,
    chords: [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0], // Am7
      [174.61, 220.0, 261.63, 349.23], // Fmaj
      [196.0, 246.94, 293.66, 392.0], // G6
    ],
    bass: [130.81, 110.0, 87.31, 98.0],
    wave: 'triangle',
    cutoff: 1850,
    arpStyle: 'up',
  },
  'ambiente-zen': {
    bpm: 64,
    chords: [
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [146.83, 220.0, 261.63, 349.23], // Dm7
      [196.0, 246.94, 329.63, 392.0], // G6
      [130.81, 196.0, 246.94, 329.63], // Cmaj7
    ],
    bass: [87.31, 73.42, 98.0, 65.41],
    wave: 'sine',
    cutoff: 680,
    arpStyle: 'drone',
  },
};

class LiveAudioStudioEngine {
  private ctx: AudioContext | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private monitorGain: GainNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private schedulerTimer: number | null = null;
  private stepIndex = 0;
  private nextStepTime = 0;

  private state: LiveAudioState = {
    trackId: 'none',
    playing: false,
    musicVolume: 0.38,
    autoDucking: true,
    duckingActive: false,
    noiseReduction: true,
    monitorLocally: true,
  };

  private speechHoldUntilMs = 0;
  private lastSpeechLevel = 0;
  private listeners = new Set<(s: LiveAudioState) => void>();

  // Lightweight ambient mic monitor when NOT recording
  private ambientStream: MediaStream | null = null;
  private ambientCtx: AudioContext | null = null;
  private ambientTimer: number | null = null;

  private canUseAudio(): boolean {
    return typeof window !== 'undefined' && typeof AudioContext !== 'undefined';
  }

  private ensureContext(): AudioContext | null {
    if (!this.canUseAudio()) return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      const ctx = new AudioContext();
      const musicGain = ctx.createGain();
      const sfxGain = ctx.createGain();
      const monitorGain = ctx.createGain();
      const recordDest = ctx.createMediaStreamDestination();

      musicGain.gain.value = this.state.musicVolume;
      sfxGain.gain.value = 0.72;
      monitorGain.gain.value = this.state.monitorLocally ? 0.9 : 0;

      // Mix bus: both music and SFX feed local monitor AND recording destination
      musicGain.connect(monitorGain);
      sfxGain.connect(monitorGain);
      monitorGain.connect(ctx.destination);

      musicGain.connect(recordDest);
      sfxGain.connect(recordDest);

      this.ctx = ctx;
      this.musicGain = musicGain;
      this.sfxGain = sfxGain;
      this.monitorGain = monitorGain;
      this.recordDest = recordDest;
      this.noiseBuffer = this.buildNoiseBuffer(ctx, 2.0);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private buildNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  public ensureAudioBus(): MediaStream | null {
    if (!this.ensureContext()) return null;
    return this.recordDest?.stream ?? null;
  }

  public getState(): LiveAudioState {
    return { ...this.state };
  }

  public subscribe(fn: (s: LiveAudioState) => void): () => void {
    this.listeners.add(fn);
    fn(this.getState());
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    const snap = this.getState();
    this.listeners.forEach((fn) => fn(snap));
  }

  private applyMusicGainSmooth() {
    if (!this.ctx || !this.musicGain) return;
    const target = computeDuckingTargetGain(
      this.state.musicVolume,
      this.lastSpeechLevel,
      this.state.autoDucking,
      this.state.duckingActive
    );
    const tc = this.state.duckingActive ? 0.08 : 0.35;
    this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, tc);
  }

  public setMusicVolume(volume: number) {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.38));
    this.state.musicVolume = clamped;
    this.applyMusicGainSmooth();
    this.emit();
  }

  public setAutoDucking(enabled: boolean) {
    this.state.autoDucking = Boolean(enabled);
    if (!enabled) {
      this.state.duckingActive = false;
    }
    this.applyMusicGainSmooth();
    this.emit();
  }

  public setNoiseReduction(enabled: boolean) {
    this.state.noiseReduction = Boolean(enabled);
    this.emit();
  }

  public setMonitorLocally(enabled: boolean) {
    this.state.monitorLocally = Boolean(enabled);
    if (this.ctx && this.monitorGain) {
      this.monitorGain.gain.setTargetAtTime(enabled ? 0.9 : 0, this.ctx.currentTime, 0.04);
    }
    this.emit();
  }

  public setTrack(trackId: MusicTrackId) {
    if (trackId === 'none') {
      this.stopMusic();
      this.state.trackId = 'none';
      this.emit();
      return;
    }
    if (this.state.playing) {
      this.startMusic(trackId);
    } else {
      this.state.trackId = trackId;
      this.emit();
    }
  }

  public startMusic(trackId?: MusicTrackId) {
    const chosen = trackId ?? (this.state.trackId === 'none' ? 'lofi-editorial' : this.state.trackId);
    if (chosen === 'none') {
      this.stopMusic();
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.stopSchedulerOnly();
    this.state.trackId = chosen;
    this.state.playing = true;
    this.stepIndex = 0;
    this.nextStepTime = ctx.currentTime + 0.05;
    this.applyMusicGainSmooth();

    this.schedulerTimer = window.setInterval(() => this.scheduleAhead(), 120);
    this.scheduleAhead();
    this.emit();
  }

  public stopMusic() {
    this.stopSchedulerOnly();
    this.state.playing = false;
    this.state.duckingActive = false;
    this.stopAmbientDuckingMic();
    this.emit();
  }

  private stopSchedulerOnly() {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private scheduleAhead() {
    if (!this.state.playing || this.state.trackId === 'none' || !this.ctx || !this.musicGain) {
      return;
    }
    const pattern = TRACK_PATTERNS[this.state.trackId];
    const beatSec = 60 / pattern.bpm;
    const stepSec = beatSec; // quarter-note harmonic pulse
    const horizon = this.ctx.currentTime + 0.35;

    while (this.nextStepTime < horizon) {
      this.scheduleStep(this.ctx, this.musicGain, pattern, this.stepIndex, this.nextStepTime, stepSec);
      this.nextStepTime += stepSec;
      this.stepIndex = (this.stepIndex + 1) % (pattern.chords.length * 4);
    }
  }

  private scheduleStep(
    ctx: AudioContext,
    out: AudioNode,
    pattern: TrackPattern,
    step: number,
    when: number,
    stepSec: number
  ) {
    const chordIdx = Math.floor(step / 4) % pattern.chords.length;
    const beatInBar = step % 4;
    const chord = pattern.chords[chordIdx];
    const bassFreq = pattern.bass[chordIdx];

    // Pad chord on downbeat of each bar
    if (beatInBar === 0) {
      const barDur = stepSec * 4;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(pattern.cutoff, when);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, when);
      env.gain.linearRampToValueAtTime(0.11, when + Math.min(0.45, barDur * 0.2));
      env.gain.setValueAtTime(0.095, when + barDur * 0.72);
      env.gain.exponentialRampToValueAtTime(0.0001, when + barDur + 0.15);

      filter.connect(env);
      env.connect(out);

      chord.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = pattern.wave;
        osc.frequency.setValueAtTime(freq, when);
        osc.detune.setValueAtTime((idx - 1.5) * 4, when);
        osc.connect(filter);
        osc.start(when);
        osc.stop(when + barDur + 0.2);
      });

      // Warm sub-bass note
      const bassOsc = ctx.createOscillator();
      const bassEnv = ctx.createGain();
      bassOsc.type = 'sine';
      bassOsc.frequency.setValueAtTime(bassFreq, when);
      bassEnv.gain.setValueAtTime(0.0001, when);
      bassEnv.gain.linearRampToValueAtTime(0.16, when + 0.12);
      bassEnv.gain.exponentialRampToValueAtTime(0.0001, when + barDur * 0.96);
      bassOsc.connect(bassEnv);
      bassEnv.connect(out);
      bassOsc.start(when);
      bassOsc.stop(when + barDur);
    }

    // Gentle melodic arpeggio accents
    if (pattern.arpStyle !== 'drone') {
      const noteFreq =
        pattern.arpStyle === 'up'
          ? chord[beatInBar % chord.length] * 2
          : pattern.arpStyle === 'steady'
            ? chord[(beatInBar * 2) % chord.length] * (beatInBar >= 2 ? 2 : 1)
            : chord[(beatInBar + 1) % chord.length];

      if (pattern.arpStyle !== 'soft' || beatInBar === 1 || beatInBar === 3) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(pattern.cutoff * 1.4, when);
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(noteFreq, when);
        env.gain.setValueAtTime(0.0001, when);
        env.gain.linearRampToValueAtTime(pattern.arpStyle === 'up' ? 0.075 : 0.055, when + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0001, when + stepSec * 0.85);
        osc.connect(lp);
        lp.connect(env);
        env.connect(out);
        osc.start(when);
        osc.stop(when + stepSec * 0.9);
      }
    }

    // Soft rhythmic pulse for creative track
    if (pattern.arpStyle === 'up' && (beatInBar === 0 || beatInBar === 2)) {
      const kick = ctx.createOscillator();
      const kEnv = ctx.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(115, when);
      kick.frequency.exponentialRampToValueAtTime(42, when + 0.14);
      kEnv.gain.setValueAtTime(0.14, when);
      kEnv.gain.exponentialRampToValueAtTime(0.0001, when + 0.16);
      kick.connect(kEnv);
      kEnv.connect(out);
      kick.start(when);
      kick.stop(when + 0.18);
    }
  }

  public playSfx(id: SoundEffectId) {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    const out = this.sfxGain;

    if (id === 'applause' && this.noiseBuffer) {
      // Layered filtered bursts simulating warm room applause
      for (let i = 0; i < 6; i++) {
        const delay = i * 0.065;
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1100 + i * 240, now + delay);
        bp.Q.setValueAtTime(1.1, now + delay);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now + delay);
        g.gain.linearRampToValueAtTime(0.16, now + delay + 0.18);
        g.gain.setValueAtTime(0.14, now + delay + 0.72);
        g.gain.exponentialRampToValueAtTime(0.0001, now + delay + 1.45);
        src.connect(bp);
        bp.connect(g);
        g.connect(out);
        src.start(now + delay, (i * 0.21) % 1.0, 1.5);
      }
      return;
    }

    if (id === 'whoosh' && this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.setValueAtTime(2.6, now);
      bp.frequency.setValueAtTime(180, now);
      bp.frequency.exponentialRampToValueAtTime(2600, now + 0.18);
      bp.frequency.exponentialRampToValueAtTime(260, now + 0.42);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.45, now + 0.14);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);
      src.connect(bp);
      bp.connect(g);
      g.connect(out);
      src.start(now, 0.1, 0.46);
      return;
    }

    if (id === 'bell') {
      [880, 1760, 2637].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(0.28 / (i + 1), now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 1.15 - i * 0.2);
        osc.connect(g);
        g.connect(out);
        osc.start(now);
        osc.stop(now + 1.2);
      });
      return;
    }

    if (id === 'ding') {
      const notes = [1046.5, 1567.98];
      notes.forEach((freq, i) => {
        const t = now + i * 0.11;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.32, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);
        osc.connect(g);
        g.connect(out);
        osc.start(t);
        osc.stop(t + 0.52);
      });
      return;
    }

    if (id === 'drumroll' && this.noiseBuffer) {
      const hits = 14;
      for (let i = 0; i < hits; i++) {
        const t = now + i * 0.068;
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(650, t);
        const g = ctx.createGain();
        const peak = 0.08 + (i / hits) * 0.22;
        g.gain.setValueAtTime(peak, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
        src.connect(hp);
        hp.connect(g);
        g.connect(out);
        src.start(t, (i * 0.07) % 1.0, 0.06);
      }
      const boom = ctx.createOscillator();
      const bEnv = ctx.createGain();
      const end = now + hits * 0.068;
      boom.type = 'sine';
      boom.frequency.setValueAtTime(140, end);
      boom.frequency.exponentialRampToValueAtTime(52, end + 0.26);
      bEnv.gain.setValueAtTime(0.36, end);
      bEnv.gain.exponentialRampToValueAtTime(0.0001, end + 0.34);
      boom.connect(bEnv);
      bEnv.connect(out);
      boom.start(end);
      boom.stop(end + 0.36);
      return;
    }

    // sparkle
    [1046.5, 1318.5, 1568.0, 2093.0, 2637.0].forEach((freq, i) => {
      const t = now + i * 0.055;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
      osc.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + 0.45);
    });
  }

  public updateSpeechLevel(level01: number) {
    this.lastSpeechLevel = Math.max(0, Math.min(1, level01));
    const now = Date.now();
    if (this.state.autoDucking && this.lastSpeechLevel > 0.075) {
      this.speechHoldUntilMs = now + 650;
      if (!this.state.duckingActive) {
        this.state.duckingActive = true;
        this.applyMusicGainSmooth();
        this.emit();
      } else {
        this.applyMusicGainSmooth();
      }
    } else if (this.state.duckingActive && now > this.speechHoldUntilMs) {
      this.state.duckingActive = false;
      this.applyMusicGainSmooth();
      this.emit();
    }
  }

  public async startAmbientDuckingMic(): Promise<boolean> {
    if (this.ambientStream) return true;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      !this.canUseAudio()
    ) {
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      const ctx = new AudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      const data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      src.connect(analyser);

      this.ambientStream = stream;
      this.ambientCtx = ctx;
      this.ambientTimer = window.setInterval(() => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const n = (data[i] - 128) / 128;
          sum += n * n;
        }
        const rms = Math.sqrt(sum / data.length);
        this.updateSpeechLevel(Math.min(1, rms * 3.8));
      }, 65);
      return true;
    } catch {
      return false;
    }
  }

  public stopAmbientDuckingMic() {
    if (this.ambientTimer !== null) {
      window.clearInterval(this.ambientTimer);
      this.ambientTimer = null;
    }
    if (this.ambientStream) {
      this.ambientStream.getTracks().forEach((t) => t.stop());
      this.ambientStream = null;
    }
    if (this.ambientCtx && this.ambientCtx.state !== 'closed') {
      this.ambientCtx.close().catch(() => {});
    }
    this.ambientCtx = null;
  }

  public release() {
    this.stopMusic();
    this.stopAmbientDuckingMic();
    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.monitorGain = null;
    this.recordDest = null;
  }
}

export const liveAudioStudio = new LiveAudioStudioEngine();
