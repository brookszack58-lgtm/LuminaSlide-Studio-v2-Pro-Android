export type VoiceTeleprompterMode = 'idle' | 'asr' | 'acoustic-offline' | 'error';

export interface ScriptWordToken {
  index: number;
  raw: string;
  normalized: string;
  isCue: boolean;
  paragraphIndex: number;
}

export interface VoiceTeleprompterSnapshot {
  active: boolean;
  mode: VoiceTeleprompterMode;
  currentWordIndex: number;
  totalWords: number;
  adLibbing: boolean;
  speaking: boolean;
  voiceLevel: number;
  lastTranscript: string;
  reachedEnd: boolean;
  wpm: number;
  errorMessage: string | null;
}

export interface MatchResult {
  nextWordIndex: number;
  matched: boolean;
  adLibbing: boolean;
  reachedEnd: boolean;
}

/**
 * Strips Spanish accents/diacritics and punctuation for robust ASR word alignment.
 */
export function normalizeSpanishWord(word: string): string {
  return (word || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

/**
 * Fast bounded Levenshtein distance check: returns true iff edit distance <= 1.
 */
export function levenshteinWithinOne(a: string, b: string): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  if (la === 0 || lb === 0) return true;

  let i = 0;
  let j = 0;
  let diffs = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      diffs++;
      if (diffs > 1) return false;
      if (la > lb) i++;
      else if (lb > la) j++;
      else {
        i++;
        j++;
      }
    }
  }
  if (i < la || j < lb) diffs++;
  return diffs <= 1;
}

/**
 * Tokenizes a presenter script into word tokens while marking stage cues like [PAUSA] or [SONRÍE].
 */
export function tokenizeSlideScript(script: string): ScriptWordToken[] {
  const source = (script || '').trim();
  if (!source) return [];

  const tokens: ScriptWordToken[] = [];
  const paragraphs = source.split(/\n+/);
  let wordIndex = 0;

  for (let p = 0; p < paragraphs.length; p++) {
    const line = paragraphs[p].trim();
    if (!line) continue;

    // Split keeping bracketed cues intact as single tokens
    const parts = line.match(/\[[^\]]+\]|\S+/g) || [];
    for (const raw of parts) {
      const isCue = raw.startsWith('[') && raw.endsWith(']');
      const normalized = isCue ? '' : normalizeSpanishWord(raw);
      tokens.push({
        index: wordIndex++,
        raw,
        normalized,
        isCue,
        paragraphIndex: p,
      });
    }
  }

  return tokens;
}

function wordsMatch(spoken: string, target: string): boolean {
  if (!spoken || !target) return false;
  if (spoken === target) return true;
  if (spoken.length >= 4 && target.length >= 4) {
    return levenshteinWithinOne(spoken, target);
  }
  return false;
}

function findNextSpeakableIndex(tokens: ScriptWordToken[], fromIndex: number): number {
  let idx = Math.max(0, fromIndex);
  while (idx < tokens.length && (tokens[idx].isCue || !tokens[idx].normalized)) {
    idx++;
  }
  return idx;
}

/**
 * Aligns the trailing spoken transcript against a bounded lookahead window in the script.
 * Guards jumps > 3 words with either a bigram match or a >= 4-char word match to avoid false skips.
 */
export function matchSpokenTranscriptToWords(
  tokens: ScriptWordToken[],
  currentWordIndex: number,
  transcript: string,
  lookahead = 18
): MatchResult {
  const total = tokens.length;
  if (total === 0) {
    return { nextWordIndex: 0, matched: false, adLibbing: false, reachedEnd: false };
  }

  const spokenWords = (transcript || '')
    .split(/\s+/)
    .map(normalizeSpanishWord)
    .filter(Boolean)
    .slice(-6);

  if (spokenWords.length === 0) {
    return {
      nextWordIndex: currentWordIndex,
      matched: false,
      adLibbing: false,
      reachedEnd: currentWordIndex >= total - 1,
    };
  }

  const startSearch = findNextSpeakableIndex(tokens, currentWordIndex);
  if (startSearch >= total) {
    return { nextWordIndex: total - 1, matched: false, adLibbing: false, reachedEnd: true };
  }

  const endSearch = Math.min(total - 1, startSearch + Math.max(4, lookahead));
  let bestIdx = -1;
  let bestScore = 0;

  const lastSpoken = spokenWords[spokenWords.length - 1];
  const prevSpoken = spokenWords.length >= 2 ? spokenWords[spokenWords.length - 2] : '';

  for (let i = startSearch; i <= endSearch; i++) {
    const tok = tokens[i];
    if (tok.isCue || !tok.normalized) continue;

    if (!wordsMatch(lastSpoken, tok.normalized)) continue;

    const jumpDist = i - startSearch;
    let bigramBonus = 0;
    if (prevSpoken) {
      let prevIdx = i - 1;
      while (prevIdx >= 0 && (tokens[prevIdx].isCue || !tokens[prevIdx].normalized)) {
        prevIdx--;
      }
      if (prevIdx >= 0 && wordsMatch(prevSpoken, tokens[prevIdx].normalized)) {
        bigramBonus = 10;
      }
    }

    // Prevent tiny stopwords ("de", "la", "y") from jumping far ahead
    if (jumpDist > 3 && bigramBonus === 0 && lastSpoken.length < 4) {
      continue;
    }

    const score = 10 + bigramBonus - jumpDist * 0.45 + (lastSpoken.length >= 5 ? 2 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  if (bestIdx >= 0) {
    // Advance one notch past trailing cue tokens so the highlight sits on the next phrase
    const endPos = findNextSpeakableIndex(tokens, bestIdx + 1);
    const reachedEnd = bestIdx >= total - 1 || endPos >= total;
    return {
      nextWordIndex: Math.min(total - 1, bestIdx),
      matched: true,
      adLibbing: false,
      reachedEnd,
    };
  }

  // No match inside lookahead window -> speaker is likely ad-libbing / improvising
  return {
    nextWordIndex: currentWordIndex,
    matched: false,
    adLibbing: spokenWords.length >= 2,
    reachedEnd: false,
  };
}

/**
 * Pure offline WPM word-advance helper for acoustic fallback mode.
 * Only advances while the speaker is actively speaking above the voice threshold.
 */
export function computeAcousticWordAdvance(
  currentFloatIndex: number,
  totalWords: number,
  voiceLevel01: number,
  dtSec: number,
  wpm: number,
  threshold = 0.08
): { nextFloatIndex: number; wordIndex: number; speaking: boolean; reachedEnd: boolean } {
  const safeTotal = Math.max(0, totalWords);
  if (safeTotal === 0) {
    return { nextFloatIndex: 0, wordIndex: 0, speaking: false, reachedEnd: false };
  }
  const speaking = voiceLevel01 >= threshold;
  const clampedWpm = Math.max(60, Math.min(260, Number.isFinite(wpm) ? wpm : 140));
  const deltaWords = speaking ? (clampedWpm / 60) * Math.max(0, Math.min(0.5, dtSec)) : 0;
  const nextFloatIndex = Math.min(safeTotal - 1, Math.max(0, currentFloatIndex + deltaWords));
  const wordIndex = Math.min(safeTotal - 1, Math.floor(nextFloatIndex));
  return {
    nextFloatIndex,
    wordIndex,
    speaking,
    reachedEnd: nextFloatIndex >= safeTotal - 1,
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

/**
 * Hybrid Voice-Follow Teleprompter controller:
 * - Tries SpeechRecognition (es-ES, continuous + interim) for real-time word alignment
 * - Automatically falls back to offline acoustic voice-activity tracking ('acoustic-offline')
 * - Accepts external voice level from the active recorder to avoid dual-microphone contention
 */
export class VoiceTeleprompterController {
  private tokens: ScriptWordToken[] = [];
  private active = false;
  private mode: VoiceTeleprompterMode = 'idle';
  private currentWordIndex = 0;
  private floatWordIndex = 0;
  private wpm = 140;
  private speaking = false;
  private adLibbing = false;
  private voiceLevel = 0;
  private lastTranscript = '';
  private reachedEnd = false;
  private errorMessage: string | null = null;

  private recognition: SpeechRecognitionLike | null = null;
  private externalFeedActiveUntilMs = 0;
  private lastVoiceMs = 0;
  private acousticTimer: number | null = null;
  private lastTickMs = 0;
  private micStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserData: Uint8Array<ArrayBuffer> | null = null;
  private listeners = new Set<(snap: VoiceTeleprompterSnapshot) => void>();

  subscribe(listener: (snap: VoiceTeleprompterSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): VoiceTeleprompterSnapshot {
    return {
      active: this.active,
      mode: this.mode,
      currentWordIndex: this.currentWordIndex,
      totalWords: this.tokens.length,
      adLibbing: this.adLibbing,
      speaking: this.speaking,
      voiceLevel: this.voiceLevel,
      lastTranscript: this.lastTranscript,
      reachedEnd: this.reachedEnd,
      wpm: this.wpm,
      errorMessage: this.errorMessage,
    };
  }

  getTokens(): ScriptWordToken[] {
    return this.tokens;
  }

  setScript(script: string, resetPosition = true): ScriptWordToken[] {
    this.tokens = tokenizeSlideScript(script);
    if (resetPosition) {
      this.currentWordIndex = findNextSpeakableIndex(this.tokens, 0);
      if (this.currentWordIndex >= this.tokens.length) this.currentWordIndex = 0;
      this.floatWordIndex = this.currentWordIndex;
      this.reachedEnd = false;
      this.adLibbing = false;
      this.lastTranscript = '';
    } else if (this.currentWordIndex >= this.tokens.length) {
      this.currentWordIndex = Math.max(0, this.tokens.length - 1);
      this.floatWordIndex = this.currentWordIndex;
    }
    this.emit();
    return this.tokens;
  }

  setWpm(wpm: number): void {
    this.wpm = Math.max(80, Math.min(240, Math.round(wpm || 140)));
    this.emit();
  }

  jumpToWord(index: number): void {
    if (this.tokens.length === 0) return;
    const clamped = Math.max(0, Math.min(this.tokens.length - 1, Math.round(index)));
    this.currentWordIndex = clamped;
    this.floatWordIndex = clamped;
    this.reachedEnd = clamped >= this.tokens.length - 1;
    this.adLibbing = false;
    this.emit();
  }

  reset(): void {
    this.jumpToWord(findNextSpeakableIndex(this.tokens, 0));
    this.lastTranscript = '';
    this.emit();
  }

  /**
   * Feeds live voice RMS level (0..1) from videoRecorder so we avoid opening a second microphone.
   */
  feedExternalVoiceLevel(level01: number): void {
    const level = Math.max(0, Math.min(1, Number.isFinite(level01) ? level01 : 0));
    this.externalFeedActiveUntilMs = Date.now() + 500;
    this.voiceLevel = level;
    if (level >= 0.08) {
      this.lastVoiceMs = Date.now();
    }
    this.speaking = level >= 0.08 || Date.now() - this.lastVoiceMs < 350;
  }

  async start(): Promise<void> {
    if (this.active) return;
    this.active = true;
    this.errorMessage = null;
    this.adLibbing = false;
    this.lastTickMs = Date.now();

    const SpeechCtor = getSpeechRecognitionCtor();
    if (SpeechCtor) {
      try {
        this.mode = 'asr';
        const rec = new SpeechCtor();
        rec.lang = 'es-ES';
        rec.continuous = true;
        rec.interimResults = true;
        rec.onresult = (ev) => {
          if (!this.active) return;
          let recent = '';
          for (let i = Math.max(0, ev.resultIndex - 1); i < ev.results.length; i++) {
            const alt = ev.results[i]?.[0]?.transcript;
            if (alt) recent += ` ${alt}`;
          }
          const trimmed = recent.trim();
          if (!trimmed) return;
          this.lastTranscript = trimmed.slice(-90);
          this.speaking = true;
          this.lastVoiceMs = Date.now();
          const res = matchSpokenTranscriptToWords(this.tokens, this.currentWordIndex, trimmed);
          if (res.matched) {
            this.currentWordIndex = res.nextWordIndex;
            this.floatWordIndex = res.nextWordIndex;
            this.adLibbing = false;
            this.reachedEnd = res.reachedEnd;
          } else {
            this.adLibbing = res.adLibbing;
          }
          this.emit();
        };
        rec.onerror = (ev) => {
          if (!this.active) return;
          const code = ev?.error || '';
          if (code === 'no-speech' || code === 'aborted') return;
          // Network/service/unsupported error -> seamlessly fall back to offline acoustic mode
          this.teardownRecognition();
          this.startAcousticFallback(
            code === 'not-allowed'
              ? 'Permiso de micrófono denegado.'
              : 'ASR no disponible sin conexión; usando seguimiento acústico offline.'
          );
        };
        rec.onend = () => {
          if (!this.active || this.mode !== 'asr') return;
          try {
            rec.start();
          } catch {
            this.teardownRecognition();
            this.startAcousticFallback('Reconocimiento de voz reiniciado en modo acústico.');
          }
        };
        this.recognition = rec;
        rec.start();
        this.startAcousticMonitorLoop();
        this.emit();
        return;
      } catch {
        this.teardownRecognition();
      }
    }

    await this.startAcousticFallback(
      SpeechCtor
        ? 'Seguimiento acústico offline activo.'
        : 'Modo acústico offline (sin SpeechRecognition).'
    );
  }

  private async startAcousticFallback(reason?: string): Promise<void> {
    if (!this.active) return;
    this.mode = 'acoustic-offline';
    this.errorMessage = reason || null;
    this.lastTickMs = Date.now();

    // Only open a lightweight mic stream when no external voice feed is running (i.e., not recording)
    const externalActive = Date.now() < this.externalFeedActiveUntilMs;
    if (
      !externalActive &&
      !this.micStream &&
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices?.getUserMedia &&
      typeof AudioContext !== 'undefined'
    ) {
      try {
        this.micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        this.audioCtx = new AudioContext();
        if (this.audioCtx.state === 'suspended') {
          await this.audioCtx.resume().catch(() => {});
        }
        const src = this.audioCtx.createMediaStreamSource(this.micStream);
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 256;
        this.analyser.smoothingTimeConstant = 0.65;
        this.analyserData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
        src.connect(this.analyser);
      } catch {
        // Still keep loop alive in case external feed arrives when recording starts
        this.errorMessage = 'Activa el micrófono o inicia la grabación para seguir tu voz.';
      }
    }

    this.startAcousticMonitorLoop();
    this.emit();
  }

  private startAcousticMonitorLoop(): void {
    if (this.acousticTimer !== null || typeof window === 'undefined') return;
    this.lastTickMs = Date.now();
    this.acousticTimer = window.setInterval(() => {
      if (!this.active) return;
      const now = Date.now();
      const dtSec = Math.min(0.25, Math.max(0.02, (now - this.lastTickMs) / 1000));
      this.lastTickMs = now;

      // Read local mic analyser if external recorder feed isn't active
      if (now >= this.externalFeedActiveUntilMs && this.analyser && this.analyserData) {
        this.analyser.getByteTimeDomainData(this.analyserData);
        let sumSq = 0;
        for (let i = 0; i < this.analyserData.length; i++) {
          const v = (this.analyserData[i] - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / this.analyserData.length);
        this.voiceLevel = Math.min(1, rms * 3.8);
        if (this.voiceLevel >= 0.08) this.lastVoiceMs = now;
        this.speaking = this.voiceLevel >= 0.08 || now - this.lastVoiceMs < 350;
      } else if (now >= this.externalFeedActiveUntilMs && this.mode === 'asr') {
        this.speaking = now - this.lastVoiceMs < 600;
      }

      if (this.mode === 'acoustic-offline' && this.tokens.length > 0 && !this.reachedEnd) {
        const res = computeAcousticWordAdvance(
          this.floatWordIndex,
          this.tokens.length,
          this.voiceLevel,
          dtSec,
          this.wpm
        );
        this.floatWordIndex = res.nextFloatIndex;
        this.currentWordIndex = res.wordIndex;
        this.speaking = res.speaking;
        this.reachedEnd = res.reachedEnd;
      }

      this.emit();
    }, 90);
  }

  private teardownRecognition(): void {
    if (this.recognition) {
      try {
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.stop();
      } catch {
        // ignore
      }
      this.recognition = null;
    }
  }

  stop(): void {
    this.active = false;
    this.mode = 'idle';
    this.speaking = false;
    this.adLibbing = false;
    this.voiceLevel = 0;
    this.teardownRecognition();
    if (this.acousticTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.acousticTimer);
      this.acousticTimer = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.audioCtx && this.audioCtx.state !== 'closed') {
      this.audioCtx.close().catch(() => {});
    }
    this.audioCtx = null;
    this.analyser = null;
    this.analyserData = null;
    this.emit();
  }

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }
}

export const voiceTeleprompter = new VoiceTeleprompterController();
