import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Circle,
  Gauge,
  MessageSquareWarning,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Square,
  X,
} from 'lucide-react';
import {
  estimateSlideSeconds,
  formatDuration,
  type ProjectData,
} from '../types/studio';
import { renderFullSlideToCanvas } from '../services/exporters';
import {
  downloadVideoBlob,
  startCanvasVoiceRecording,
  type ActiveRecording,
} from '../services/videoRecorder';

interface RehearsalCoachModalProps {
  project: ProjectData;
  initialSlideIndex: number;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const FILLER_WORDS = [
  'eh',
  'este',
  'o sea',
  'bueno',
  'digamos',
  'entonces',
  'básicamente',
  'pues',
  'tipo',
];

function analyzeTranscript(text: string, elapsedSeconds: number) {
  const normalized = text.toLowerCase().trim();
  const words = normalized
    ? normalized.split(/\s+/).filter((w) => w.replace(/[^a-záéíóúüñ]/gi, '').length > 0)
    : [];
  const minutes = Math.max(0.15, elapsedSeconds / 60);
  const wpm = words.length > 0 ? Math.round(words.length / minutes) : 0;

  const fillerCounts: Array<{ word: string; count: number }> = [];
  let totalFillers = 0;

  for (const filler of FILLER_WORDS) {
    const escaped = filler.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escaped}\\b`, 'gi');
    const matches = normalized.match(re);
    if (matches && matches.length > 0) {
      fillerCounts.push({ word: filler, count: matches.length });
      totalFillers += matches.length;
    }
  }

  return {
    wordCount: words.length,
    wpm,
    totalFillers,
    fillerCounts: fillerCounts.sort((a, b) => b.count - a.count),
  };
}

type SpeechRecInstance = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export const RehearsalCoachModal: React.FC<RehearsalCoachModalProps> = ({
  project,
  initialSlideIndex,
  onClose,
  onNotify,
}) => {
  const [index, setIndex] = useState(initialSlideIndex);
  const [slidePreview, setSlidePreview] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);

  // Teleprompter auto-pacer
  const [pacerRunning, setPacerRunning] = useState(false);
  const [pacerWpm, setPacerWpm] = useState(135);
  const scriptScrollRef = useRef<HTMLDivElement>(null);

  // Mic & Speech Recognition
  const [micActive, setMicActive] = useState(false);
  const [micSupported, setMicSupported] = useState(true);
  const [micLevel, setMicLevel] = useState(0);
  const [transcript, setTranscript] = useState('');
  const recRef = useRef<SpeechRecInstance | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Video rehearsal recorder
  const [recording, setRecording] = useState(false);
  const recordingCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeRecRef = useRef<ActiveRecording | null>(null);

  const slide = project.slides[index];
  const targetSec = slide ? estimateSlideSeconds(slide.script) : 0;

  useEffect(() => {
    if (!slide) return;
    let alive = true;
    renderFullSlideToCanvas(slide).then((c) => {
      if (!alive) return;
      recordingCanvasRef.current = c;
      setSlidePreview(c.toDataURL('image/jpeg', 0.88));
    });
    return () => {
      alive = false;
    };
  }, [slide]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  // Smooth teleprompter auto-scroll
  useEffect(() => {
    if (!pacerRunning) return;
    const el = scriptScrollRef.current;
    if (!el) return;
    const pxPerSec = (pacerWpm / 135) * 28;
    const id = window.setInterval(() => {
      el.scrollTop += pxPerSec * 0.05;
    }, 50);
    return () => window.clearInterval(id);
  }, [pacerRunning, pacerWpm]);

  const stopMic = () => {
    setMicActive(false);
    setMicLevel(0);
    try {
      recRef.current?.stop();
    } catch {
      // ignore
    }
    recRef.current = null;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    audioCtxRef.current?.close?.().catch(() => {});
    audioCtxRef.current = null;
  };

  useEffect(() => {
    return () => {
      stopMic();
      if (activeRecRef.current) {
        activeRecRef.current.stop().catch(() => {});
      }
    };
  }, []);

  const toggleMic = async () => {
    if (micActive) {
      stopMic();
      return;
    }

    setTimerRunning(true);

    // Web Audio level meter
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteFrequencyData(data);
          const avg = data.reduce((a, b) => a + b, 0) / data.length;
          setMicLevel(Math.min(100, Math.round((avg / 120) * 100)));
          rafRef.current = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        onNotify('No se pudo acceder al micrófono. Puedes usar el transcribidor manual o el marcapasos.', 'info');
      }
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecInstance;
      webkitSpeechRecognition?: new () => SpeechRecInstance;
    };
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      setMicSupported(false);
      onNotify('Tu navegador no incluye dictado de voz automático; usa el cuadro de ensayo.', 'info');
      return;
    }

    const rec = new SR();
    rec.lang = 'es-ES';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (ev) => {
      let full = '';
      for (let i = 0; i < ev.results.length; i++) {
        full += ev.results[i][0].transcript + ' ';
      }
      setTranscript(full.trim());
    };
    rec.onerror = () => {
      setMicActive(false);
    };
    rec.onend = () => {
      setMicActive(false);
    };
    try {
      rec.start();
      recRef.current = rec;
      setMicActive(true);
    } catch {
      setMicActive(false);
    }
  };

  const toggleRecording = async () => {
    if (recording && activeRecRef.current) {
      const blob = await activeRecRef.current.stop();
      activeRecRef.current = null;
      setRecording(false);
      const name = `Ensayo_${project.name.replace(/\s+/g, '_')}.webm`;
      downloadVideoBlob(blob, name);
      onNotify(`Ensayo guardado: ${name}`, 'success');
      return;
    }

    if (!recordingCanvasRef.current) return;
    try {
      const rec = await startCanvasVoiceRecording(() => recordingCanvasRef.current, true);
      activeRecRef.current = rec;
      setRecording(true);
      setTimerRunning(true);
      onNotify(
        rec.hasMicAudio
          ? 'Grabando ensayo con video y voz...'
          : 'Grabando video del ensayo (sin micrófono detectado)',
        'info'
      );
    } catch {
      onNotify('No se pudo iniciar la grabación de ensayo.', 'error');
    }
  };

  const analysis = useMemo(
    () => analyzeTranscript(transcript, elapsedSec),
    [transcript, elapsedSec]
  );

  const wpmZone =
    analysis.wpm === 0
      ? { label: 'En espera', color: '#94A3B8' }
      : analysis.wpm < 115
        ? { label: 'Pausado', color: '#38BDF8' }
        : analysis.wpm <= 160
          ? { label: 'Ritmo óptimo', color: '#10B981' }
          : { label: 'Muy rápido', color: '#F59E0B' };

  const activeParagraphIdx = useMemo(() => {
    if (!slide || slide.script.length === 0 || analysis.wordCount === 0) return 0;
    let acc = 0;
    for (let i = 0; i < slide.script.length; i++) {
      const wc = slide.script[i].text
        .replace(/\[[^\]]+\]/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean).length;
      acc += Math.max(1, wc);
      if (analysis.wordCount <= acc) return i;
    }
    return slide.script.length - 1;
  }, [slide, analysis.wordCount]);

  if (!slide) return null;

  return (
    <div className="fixed inset-0 z-50 bg-[#07090D] flex flex-col select-none">
      {/* Header */}
      <div className="h-[54px] shrink-0 px-4 bg-[#11141A] border-b border-white/[0.08] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#D4A853] bg-[#D4A853]/12 border border-[#D4A853]/35 px-2.5 py-1 rounded-full shrink-0">
            <Gauge className="w-3.5 h-3.5" />
            MODO ENSAYO & COACH
          </span>
          <span className="text-[12px] text-[#E2E8F0] truncate">
            Lámina {index + 1} / {project.slides.length} · {slide.title}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 bg-[#090B0E] border border-white/[0.08] rounded-lg px-2.5 py-1">
            <span className="text-[13px] font-mono font-semibold tabular-nums text-[#D4A853]">
              {formatDuration(elapsedSec)}
            </span>
            <span className="text-[10px] text-[#64748B] tabular-nums">
              / {formatDuration(targetSec)}
            </span>
            <button
              onClick={() => setTimerRunning((v) => !v)}
              className="p-0.5 text-[#94A3B8] hover:text-white"
            >
              {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={() => {
                setElapsedSec(0);
                setTranscript('');
              }}
              className="p-0.5 text-[#94A3B8] hover:text-white"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={toggleMic}
            className={`h-8 px-3 rounded-md text-[11px] font-medium border inline-flex items-center gap-1.5 transition ${
              micActive
                ? 'bg-[#10B981]/20 border-[#10B981] text-[#34D399]'
                : 'bg-[#181C24] border-white/[0.08] text-[#CBD5E1] hover:text-white'
            }`}
          >
            {micActive ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
            <span>{micActive ? 'Escuchando...' : 'Activar Micrófono'}</span>
          </button>

          <button
            onClick={toggleRecording}
            className={`h-8 px-3 rounded-md text-[11px] font-medium border inline-flex items-center gap-1.5 transition ${
              recording
                ? 'bg-red-500/25 border-red-400 text-red-200'
                : 'bg-[#181C24] border-white/[0.08] text-[#CBD5E1] hover:text-white'
            }`}
          >
            {recording ? (
              <>
                <Square className="w-3 h-3 fill-current" />
                Detener Video
              </>
            ) : (
              <>
                <Circle className="w-3 h-3 text-red-400 fill-red-400" />
                Grabar Ensayo
              </>
            )}
          </button>

          <button
            onClick={() => {
              stopMic();
              onClose();
            }}
            className="h-8 px-3 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#F1F5F9] inline-flex items-center gap-1"
          >
            <X className="w-3.5 h-3.5" />
            Salir
          </button>
        </div>
      </div>

      {/* Metrics Bar */}
      <div className="px-4 py-2.5 bg-[#0E1117] border-b border-white/[0.06] grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-lg bg-[#151921] border border-white/[0.06] px-3 py-2 flex items-center justify-between">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#64748B]">
              Ritmo (PPM)
            </div>
            <div className="text-lg font-bold tabular-nums text-[#F1F5F9]">
              {analysis.wpm} <span className="text-[11px] font-normal text-[#94A3B8]">ppm</span>
            </div>
          </div>
          <span
            style={{ color: wpmZone.color }}
            className="text-[11px] font-semibold bg-white/[0.05] px-2 py-0.5 rounded-full"
          >
            {wpmZone.label}
          </span>
        </div>

        <div className="rounded-lg bg-[#151921] border border-white/[0.06] px-3 py-2 flex items-center justify-between">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#64748B]">
              Muletillas detectadas
            </div>
            <div className="text-lg font-bold tabular-nums text-[#F1F5F9]">
              {analysis.totalFillers}
            </div>
          </div>
          <MessageSquareWarning
            className={`w-5 h-5 ${analysis.totalFillers > 0 ? 'text-[#F59E0B]' : 'text-[#10B981]'}`}
          />
        </div>

        <div className="rounded-lg bg-[#151921] border border-white/[0.06] px-3 py-2 flex flex-col justify-center">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#64748B]">
            <span>Nivel de voz</span>
            <span className="tabular-nums text-[#CBD5E1]">{micLevel}%</span>
          </div>
          <div className="mt-1.5 h-2 rounded-full bg-white/[0.08] overflow-hidden">
            <div
              className="h-full bg-[#10B981] transition-all duration-75"
              style={{ width: `${micLevel}%` }}
            />
          </div>
        </div>

        <div className="rounded-lg bg-[#151921] border border-white/[0.06] px-3 py-2 flex items-center justify-between gap-2">
          <div className="flex-1">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#64748B]">
              <span>Marcapasos</span>
              <span className="tabular-nums text-[#D4A853]">{pacerWpm} ppm</span>
            </div>
            <input
              type="range"
              min={90}
              max={190}
              value={pacerWpm}
              onChange={(e) => setPacerWpm(Number(e.target.value))}
              className="studio-slider mt-1"
            />
          </div>
          <button
            onClick={() => {
              setPacerRunning((v) => !v);
              if (!timerRunning) setTimerRunning(true);
            }}
            className={`h-8 px-2.5 rounded-md text-[10px] font-semibold ${
              pacerRunning
                ? 'bg-[#D4A853] text-[#090B0E]'
                : 'bg-[#1F2633] text-[#E2E8F0]'
            }`}
          >
            {pacerRunning ? 'Pausar' : 'Scroll'}
          </button>
        </div>
      </div>

      {/* Main Split View */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[1.1fr_1fr] gap-4 p-4 min-h-0 overflow-hidden bg-[#090B0E]">
        {/* Left: Slide + Live Transcript Analysis Input */}
        <div className="flex flex-col gap-3 min-h-0">
          <div className="relative aspect-video w-full rounded-xl overflow-hidden border border-white/[0.1] bg-black">
            {slidePreview && (
              <img
                src={slidePreview}
                alt={slide.title}
                className="w-full h-full object-contain"
              />
            )}
          </div>

          <div className="flex items-center justify-between">
            <button
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
              disabled={index === 0}
              className="studio-btn h-9 px-3.5 rounded-lg bg-[#181C24] border border-white/[0.08] text-[12px] text-white inline-flex items-center gap-1 disabled:opacity-30"
            >
              <ChevronLeft className="w-4 h-4" />
              Anterior
            </button>
            <span className="text-[11px] text-[#94A3B8] tabular-nums">
              {analysis.wordCount} palabras ·{' '}
              {analysis.fillerCounts.length > 0
                ? analysis.fillerCounts
                    .slice(0, 3)
                    .map((f) => `"${f.word}" (${f.count})`)
                    .join(', ')
                : 'Sin muletillas'}
            </span>
            <button
              onClick={() => setIndex((i) => Math.min(project.slides.length - 1, i + 1))}
              disabled={index === project.slides.length - 1}
              className="studio-btn h-9 px-3.5 rounded-lg bg-[#D4A853] text-[12px] font-semibold text-[#090B0E] inline-flex items-center gap-1 disabled:opacity-30"
            >
              Siguiente
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 min-h-0 flex flex-col bg-[#11141A] border border-white/[0.08] rounded-xl p-3">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                Transcripción en vivo {!micSupported && '(modo manual)'}
              </span>
              <span className="text-[10px] text-[#64748B]">
                Habla con el micrófono o pega/escribe tu práctica para medir PPM y muletillas
              </span>
            </div>
            <textarea
              id="coach-transcript-input"
              value={transcript}
              onChange={(e) => {
                setTranscript(e.target.value);
                if (!timerRunning && e.target.value.trim().length > 0) {
                  setElapsedSec((s) => Math.max(15, s));
                  setTimerRunning(true);
                }
              }}
              placeholder="Ej: Buenos días a todos eh bueno hoy veremos o sea la importancia de simplificar cada lámina..."
              className="flex-1 w-full bg-[#0B0E14] border border-white/[0.06] focus:border-[#D4A853]/50 rounded-lg p-2.5 text-[12px] text-[#E2E8F0] outline-none resize-none select-text"
            />
          </div>
        </div>

        {/* Right: Auto-scrolling Teleprompter Script */}
        <div className="rounded-xl bg-[#11141A] border border-white/[0.08] flex flex-col min-h-0 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#0E1117]/80 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#D4A853]">
                Teleprompter Sincronizado
              </div>
              <div className="text-[13px] font-semibold text-[#F1F5F9]">
                {slide.title}
              </div>
            </div>
            <span className="text-[11px] text-[#94A3B8]">
              Óptimo: 120–155 PPM
            </span>
          </div>

          <div
            ref={scriptScrollRef}
            className="flex-1 overflow-y-auto p-5 space-y-4"
          >
            {slide.script.map((p, idx) => {
              const isCurrent = idx === activeParagraphIdx;
              const isDone = analysis.wordCount > 0 && idx < activeParagraphIdx;
              return (
                <div
                  key={p.id}
                  className={`rounded-xl p-4 border transition ${
                    isCurrent
                      ? 'bg-[#1D2330] border-[#D4A853]/70'
                      : isDone
                        ? 'bg-[#141821]/60 border-white/[0.04] opacity-55'
                        : 'bg-[#181C24] border-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1.5">
                    <span
                      className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center ${
                        isCurrent
                          ? 'bg-[#D4A853] text-[#090B0E]'
                          : 'bg-white/[0.08] text-[#CBD5E1]'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#D4A853]">
                      Párrafo {idx + 1} {isDone ? '· Leído' : isCurrent ? '· En curso' : ''}
                    </span>
                  </div>
                  <p className="text-[19px] leading-relaxed text-[#F1F5F9] select-text">
                    {p.text}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
