import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Camera,
  CameraOff,
  ChevronLeft,
  ChevronRight,
  Circle,
  Eye,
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
import { aiCameraEngine } from '../services/aiCameraEngine';
import {
  analyzeOratoryTranscript,
  computeSlideOratoryScorecard,
  computeVocalDynamics,
  evaluateEyeContactFromLandmarks,
  type SlideOratoryScorecard,
} from '../services/oratoryCoach';

interface RehearsalCoachModalProps {
  project: ProjectData;
  initialSlideIndex: number;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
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

interface PerSlideCoachData {
  transcript: string;
  elapsedSec: number;
  rmsSamples: number[];
  eyeTotalFrames: number;
  eyeLookingFrames: number;
}

function emptySlideData(): PerSlideCoachData {
  return {
    transcript: '',
    elapsedSec: 0,
    rmsSamples: [],
    eyeTotalFrames: 0,
    eyeLookingFrames: 0,
  };
}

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
  const [showScorecardView, setShowScorecardView] = useState(false);

  // Per-slide collected metrics
  const [metricsBySlide, setMetricsBySlide] = useState<Record<string, PerSlideCoachData>>({});
  const rmsSamplesRef = useRef<number[]>([]);
  const eyeTotalRef = useRef(0);
  const eyeLookingRef = useRef(0);
  const [eyeLivePct, setEyeLivePct] = useState<number | null>(null);
  const [eyeLookingNow, setEyeLookingNow] = useState<boolean | null>(null);
  const [vocalTick, setVocalTick] = useState(0);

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

  // Offline Eye-Contact Camera
  const [eyeCamActive, setEyeCamActive] = useState(false);
  const eyeVideoRef = useRef<HTMLVideoElement | null>(null);
  const eyeStreamRef = useRef<MediaStream | null>(null);
  const eyeIntervalRef = useRef<number | null>(null);

  // Video rehearsal recorder
  const [recording, setRecording] = useState(false);
  const recordingCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeRecRef = useRef<ActiveRecording | null>(null);

  const slide = project.slides[index];
  const targetSec = slide ? estimateSlideSeconds(slide.script) : 0;

  const saveCurrentSlideMetrics = () => {
    if (!slide) return;
    setMetricsBySlide((prev) => ({
      ...prev,
      [slide.id]: {
        transcript,
        elapsedSec,
        rmsSamples: rmsSamplesRef.current.slice(-400),
        eyeTotalFrames: eyeTotalRef.current,
        eyeLookingFrames: eyeLookingRef.current,
      },
    }));
  };

  const navigateSlide = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(project.slides.length - 1, nextIdx));
    if (clamped === index) return;
    saveCurrentSlideMetrics();
    const nextSlide = project.slides[clamped];
    const stored = nextSlide ? metricsBySlide[nextSlide.id] : undefined;
    setIndex(clamped);
    setTranscript(stored?.transcript ?? '');
    setElapsedSec(stored?.elapsedSec ?? 0);
    rmsSamplesRef.current = stored?.rmsSamples ? stored.rmsSamples.slice() : [];
    eyeTotalRef.current = stored?.eyeTotalFrames ?? 0;
    eyeLookingRef.current = stored?.eyeLookingFrames ?? 0;
    setEyeLivePct(
      stored && stored.eyeTotalFrames > 0
        ? Math.round((stored.eyeLookingFrames / stored.eyeTotalFrames) * 100)
        : null
    );
    setVocalTick((t) => t + 1);
  };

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

  const stopEyeCam = () => {
    setEyeCamActive(false);
    setEyeLookingNow(null);
    if (eyeIntervalRef.current !== null) {
      window.clearInterval(eyeIntervalRef.current);
      eyeIntervalRef.current = null;
    }
    eyeStreamRef.current?.getTracks().forEach((t) => t.stop());
    eyeStreamRef.current = null;
    if (eyeVideoRef.current) {
      eyeVideoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    return () => {
      stopMic();
      stopEyeCam();
      if (activeRecRef.current) {
        activeRecRef.current.stop().catch(() => {});
      }
    };
  }, []);

  const toggleEyeCamera = async () => {
    if (eyeCamActive) {
      stopEyeCam();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      onNotify('Cámara no disponible para medir contacto visual.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 360 } },
        audio: false,
      });
      eyeStreamRef.current = stream;
      setEyeCamActive(true);
      setTimerRunning(true);
      if (eyeVideoRef.current) {
        eyeVideoRef.current.srcObject = stream;
        await eyeVideoRef.current.play().catch(() => {});
      }
      eyeIntervalRef.current = window.setInterval(() => {
        const vid = eyeVideoRef.current;
        if (!vid || vid.readyState < 2) return;
        const landmarks = aiCameraEngine.detectSingleFrameFaceLandmarks(vid);
        if (!landmarks) {
          setEyeLookingNow(null);
          return;
        }
        const res = evaluateEyeContactFromLandmarks(landmarks);
        eyeTotalRef.current += 1;
        if (res.lookingAtCamera) eyeLookingRef.current += 1;
        setEyeLookingNow(res.lookingAtCamera);
        setEyeLivePct(Math.round((eyeLookingRef.current / eyeTotalRef.current) * 100));
      }, 260);
      onNotify('Medidor offline de contacto visual activado', 'info');
    } catch {
      onNotify('Permiso de cámara denegado para contacto visual.', 'error');
    }
  };

  const toggleMic = async () => {
    if (micActive) {
      stopMic();
      return;
    }

    setTimerRunning(true);

    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        let frameCount = 0;
        const tick = () => {
          analyser.getByteTimeDomainData(data);
          let sumSq = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / data.length);
          const pctLevel = Math.min(100, Math.round(rms * 380));
          setMicLevel(pctLevel);
          frameCount++;
          if (frameCount % 6 === 0) {
            rmsSamplesRef.current.push(Math.min(1, rms * 2.4));
            if (rmsSamplesRef.current.length > 480) {
              rmsSamplesRef.current.shift();
            }
            if (frameCount % 30 === 0) setVocalTick((t) => t + 1);
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        onNotify(
          'No se pudo acceder al micrófono. Puedes usar el transcribidor manual o el marcapasos.',
          'info'
        );
      }
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecInstance;
      webkitSpeechRecognition?: new () => SpeechRecInstance;
    };
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      setMicSupported(false);
      onNotify('Tu navegador no incluye dictado automático; usa el cuadro de ensayo.', 'info');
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
    rec.onerror = () => setMicActive(false);
    rec.onend = () => setMicActive(false);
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
    () => analyzeOratoryTranscript(transcript, elapsedSec),
    [transcript, elapsedSec]
  );

  const vocalDynamics = useMemo(
    () => computeVocalDynamics(rmsSamplesRef.current),
    [vocalTick, index]
  );

  const wpmZone =
    analysis.wpm === 0
      ? { label: 'En espera', color: '#94A3B8' }
      : analysis.wpm < 115
        ? { label: 'Pausado', color: '#38BDF8' }
        : analysis.wpm <= 160
          ? { label: 'Óptimo', color: '#10B981' }
          : { label: 'Rápido', color: '#F59E0B' };

  const vocalBadge =
    vocalDynamics.verdict === 'expresivo'
      ? { label: 'Expresivo', color: '#10B981' }
      : vocalDynamics.verdict === 'equilibrado'
        ? { label: 'Equilibrado', color: '#38BDF8' }
        : vocalDynamics.verdict === 'monotono'
          ? { label: 'Monótono', color: '#F59E0B' }
          : { label: 'Sin voz', color: '#64748B' };

  const scorecards: SlideOratoryScorecard[] = useMemo(() => {
    return project.slides.map((s, idx) => {
      const data: PerSlideCoachData =
        s.id === slide?.id
          ? {
              transcript,
              elapsedSec,
              rmsSamples: rmsSamplesRef.current,
              eyeTotalFrames: eyeTotalRef.current,
              eyeLookingFrames: eyeLookingRef.current,
            }
          : metricsBySlide[s.id] ?? emptySlideData();
      const ta = analyzeOratoryTranscript(data.transcript, data.elapsedSec);
      const vd = computeVocalDynamics(data.rmsSamples);
      const eyePct =
        data.eyeTotalFrames > 0
          ? Math.round((data.eyeLookingFrames / data.eyeTotalFrames) * 100)
          : null;
      return computeSlideOratoryScorecard({
        slideId: s.id,
        slideIndex: idx,
        slideTitle: s.title,
        wpm: ta.wpm,
        wordCount: ta.wordCount,
        totalFillers: ta.totalFillers,
        fillerRatePer100: ta.fillerRatePer100,
        vocalVerdict: vd.verdict,
        eyeContactPct: eyePct,
      });
    });
  }, [project.slides, slide?.id, transcript, elapsedSec, vocalTick, eyeLivePct, metricsBySlide]);

  const activeScorecard = scorecards[index];
  const globalScore = useMemo(() => {
    const active = scorecards.filter((sc) => sc.wordCount > 0 || sc.eyeContactPct !== null);
    const list = active.length > 0 ? active : scorecards;
    if (!list.length) return 0;
    return Math.round(list.reduce((sum, s) => sum + s.score, 0) / list.length);
  }, [scorecards]);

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
      <div className="h-[54px] shrink-0 px-3 sm:px-4 bg-[#11141A] border-b border-white/[0.08] flex items-center justify-between gap-2 overflow-x-auto">
        <div className="flex items-center gap-2.5 min-w-0 shrink-0">
          <span className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-[#D4A853] bg-[#D4A853]/12 border border-[#D4A853]/35 px-2.5 py-1 rounded-full shrink-0">
            <Gauge className="w-3.5 h-3.5" />
            COACH IA PRO
          </span>
          <span className="text-[12px] text-[#E2E8F0] truncate hidden md:inline max-w-[200px]">
            {index + 1}/{project.slides.length} · {slide.title}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-1 bg-[#090B0E] border border-white/[0.08] rounded-lg px-2 py-1">
            <span className="text-[12px] font-mono font-semibold tabular-nums text-[#D4A853]">
              {formatDuration(elapsedSec)}
            </span>
            <span className="text-[10px] text-[#64748B] tabular-nums hidden sm:inline">
              /{formatDuration(targetSec)}
            </span>
            <button onClick={() => setTimerRunning((v) => !v)} className="p-0.5 text-[#94A3B8] hover:text-white">
              {timerRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            </button>
            <button
              onClick={() => {
                setElapsedSec(0);
                setTranscript('');
                rmsSamplesRef.current = [];
                eyeTotalRef.current = 0;
                eyeLookingRef.current = 0;
                setEyeLivePct(null);
                setVocalTick((t) => t + 1);
              }}
              className="p-0.5 text-[#94A3B8] hover:text-white"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>

          <button
            id="btn-coach-eye-camera"
            onClick={() => void toggleEyeCamera()}
            className={`h-8 px-2.5 rounded-md text-[11px] font-medium border inline-flex items-center gap-1.5 transition ${
              eyeCamActive
                ? 'bg-[#38BDF8]/20 border-[#38BDF8] text-[#7DD3FC]'
                : 'bg-[#181C24] border-white/[0.08] text-[#CBD5E1] hover:text-white'
            }`}
            title="Medir contacto visual con la cámara offline (MediaPipe)"
          >
            {eyeCamActive ? <Camera className="w-3.5 h-3.5" /> : <CameraOff className="w-3.5 h-3.5" />}
            <span className="hidden lg:inline">Mirada</span>
          </button>

          <button
            onClick={() => void toggleMic()}
            className={`h-8 px-2.5 rounded-md text-[11px] font-medium border inline-flex items-center gap-1.5 transition ${
              micActive
                ? 'bg-[#10B981]/20 border-[#10B981] text-[#34D399]'
                : 'bg-[#181C24] border-white/[0.08] text-[#CBD5E1] hover:text-white'
            }`}
          >
            {micActive ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{micActive ? 'Escuchando' : 'Micrófono'}</span>
          </button>

          <button
            id="btn-coach-scorecard"
            onClick={() => {
              saveCurrentSlideMetrics();
              setShowScorecardView((v) => !v);
            }}
            className={`h-8 px-2.5 rounded-md text-[11px] font-semibold border inline-flex items-center gap-1.5 transition ${
              showScorecardView
                ? 'bg-[#D4A853] text-[#090B0E] border-[#D4A853]'
                : 'bg-[#181C24] border-[#D4A853]/35 text-[#F3CF86]'
            }`}
          >
            <Award className="w-3.5 h-3.5" />
            <span>Reporte ({globalScore})</span>
          </button>

          <button
            onClick={() => void toggleRecording()}
            className={`h-8 px-2.5 rounded-md text-[11px] font-medium border inline-flex items-center gap-1 transition ${
              recording
                ? 'bg-red-500/25 border-red-400 text-red-200'
                : 'bg-[#181C24] border-white/[0.08] text-[#CBD5E1] hover:text-white'
            }`}
          >
            {recording ? <Square className="w-3 h-3 fill-current" /> : <Circle className="w-3 h-3 text-red-400 fill-red-400" />}
            <span className="hidden xl:inline">{recording ? 'Detener' : 'Grabar'}</span>
          </button>

          <button
            onClick={() => {
              stopMic();
              stopEyeCam();
              onClose();
            }}
            className="h-8 px-2.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#F1F5F9] inline-flex items-center gap-1"
          >
            <X className="w-3.5 h-3.5" />
            Salir
          </button>
        </div>
      </div>

      {/* Metrics Bar (5 cards incl. Vocal Energy & Eye Contact) */}
      <div className="px-4 py-2 bg-[#0E1117] border-b border-white/[0.06] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        <div className="rounded-lg bg-[#151921] border border-white/[0.06] px-3 py-1.5 flex items-center justify-between">
          <div>
            <div className="text-[9.5px] uppercase tracking-wider text-[#64748B]">Ritmo (PPM)</div>
            <div className="text-base font-bold tabular-nums text-[#F1F5F9]">{analysis.wpm}</div>
          </div>
          <span style={{ color: wpmZone.color }} className="text-[10px] font-semibold bg-white/[0.05] px-2 py-0.5 rounded-full">
            {wpmZone.label}
          </span>
        </div>

        <div className="rounded-lg bg-[#151921] border border-white/[0.06] px-3 py-1.5 flex items-center justify-between">
          <div>
            <div className="text-[9.5px] uppercase tracking-wider text-[#64748B]">Muletillas (12)</div>
            <div className="text-base font-bold tabular-nums text-[#F1F5F9]">
              {analysis.totalFillers}{' '}
              <span className="text-[10px] font-normal text-[#94A3B8]">({analysis.fillerRatePer100}%)</span>
            </div>
          </div>
          <MessageSquareWarning className={`w-4 h-4 ${analysis.totalFillers > 0 ? 'text-[#F59E0B]' : 'text-[#10B981]'}`} />
        </div>

        <div className="rounded-lg bg-[#151921] border border-white/[0.06] px-3 py-1.5 flex items-center justify-between">
          <div>
            <div className="text-[9.5px] uppercase tracking-wider text-[#64748B]">Energía vocal</div>
            <div className="text-base font-bold tabular-nums text-[#F1F5F9]">
              {vocalDynamics.dynamicRangeScore}
              <span className="text-[10px] font-normal text-[#94A3B8]">/100</span>
            </div>
          </div>
          <span style={{ color: vocalBadge.color }} className="text-[10px] font-semibold bg-white/[0.05] px-2 py-0.5 rounded-full">
            {vocalBadge.label}
          </span>
        </div>

        <div className="rounded-lg bg-[#151921] border border-white/[0.06] px-3 py-1.5 flex items-center justify-between">
          <div>
            <div className="text-[9.5px] uppercase tracking-wider text-[#64748B]">Contacto visual</div>
            <div className="text-base font-bold tabular-nums text-[#F1F5F9]">
              {eyeLivePct !== null ? `${eyeLivePct}%` : '—'}
            </div>
          </div>
          <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${
            eyeLookingNow === true
              ? 'text-[#34D399] bg-[#10B981]/15'
              : eyeLookingNow === false
                ? 'text-amber-300 bg-amber-500/15'
                : 'text-[#64748B] bg-white/[0.05]'
          }`}>
            <Eye className="w-3 h-3" />
            {eyeLookingNow === true ? 'Lente' : eyeLookingNow === false ? 'Desvío' : 'Off'}
          </span>
        </div>

        <div className="rounded-lg bg-[#151921] border border-white/[0.06] px-3 py-1.5 flex items-center justify-between gap-2 col-span-2 sm:col-span-1">
          <div className="flex-1 min-w-0">
            <div className="flex justify-between text-[9.5px] uppercase tracking-wider text-[#64748B]">
              <span>Voz / Pacer</span>
              <span className="text-[#D4A853] tabular-nums">{micLevel}% · {pacerWpm}</span>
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
            className={`h-7 px-2 rounded text-[10px] font-semibold shrink-0 ${
              pacerRunning ? 'bg-[#D4A853] text-[#090B0E]' : 'bg-[#1F2633] text-[#E2E8F0]'
            }`}
          >
            {pacerRunning ? 'Stop' : 'Scroll'}
          </button>
        </div>
      </div>

      {/* Main Content: Scorecard Report OR Live Practice Split View */}
      {showScorecardView ? (
        <div id="view-coach-scorecard" className="flex-1 overflow-y-auto p-5 bg-[#090B0E]">
          <div className="max-w-5xl mx-auto space-y-4">
            <div className="rounded-2xl bg-[#11141A] border border-[#D4A853]/35 p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-[17px] font-semibold text-white">
                  Reporte de Oratoria por Lámina
                </h2>
                <p className="text-[12px] text-[#94A3B8]">
                  Evaluación offline de ritmo, muletillas, energía vocal y contacto visual.
                </p>
              </div>
              <div className="px-5 py-2.5 rounded-xl bg-[#D4A853]/15 border border-[#D4A853]/45 text-center">
                <div className="text-[10px] uppercase tracking-wider text-[#F3CF86]">
                  Puntaje global
                </div>
                <div className="text-3xl font-bold font-mono text-white">{globalScore}/100</div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {scorecards.map((sc) => (
                <div
                  key={sc.slideId}
                  onClick={() => {
                    navigateSlide(sc.slideIndex);
                    setShowScorecardView(false);
                  }}
                  className="rounded-xl bg-[#11141A] hover:bg-[#161B25] border border-white/[0.08] p-4 space-y-2.5 cursor-pointer transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[10px] font-mono text-[#D4A853]">
                        Lámina {String(sc.slideIndex + 1).padStart(2, '0')}
                      </span>
                      <h3 className="text-[13px] font-semibold text-white truncate">
                        {sc.slideTitle}
                      </h3>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-lg font-mono text-[14px] font-bold border ${
                        sc.score >= 80
                          ? 'bg-[#10B981]/18 border-[#10B981]/45 text-[#6EE7B7]'
                          : sc.score >= 60
                            ? 'bg-amber-500/18 border-amber-400/45 text-amber-200'
                            : 'bg-red-500/18 border-red-400/45 text-red-200'
                      }`}
                    >
                      {sc.score}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 text-center font-mono text-[10px]">
                    <div className="rounded bg-[#090B0E] py-1">
                      <div className="text-white">{sc.wpm}</div>
                      <div className="text-[#64748B] text-[8.5px]">PPM</div>
                    </div>
                    <div className="rounded bg-[#090B0E] py-1">
                      <div className="text-white">{sc.totalFillers}</div>
                      <div className="text-[#64748B] text-[8.5px]">muletillas</div>
                    </div>
                    <div className="rounded bg-[#090B0E] py-1">
                      <div className="text-white capitalize text-[9.5px]">{sc.vocalVerdict}</div>
                      <div className="text-[#64748B] text-[8.5px]">energía</div>
                    </div>
                    <div className="rounded bg-[#090B0E] py-1">
                      <div className="text-white">{sc.eyeContactPct !== null ? `${sc.eyeContactPct}%` : '—'}</div>
                      <div className="text-[#64748B] text-[8.5px]">mirada</div>
                    </div>
                  </div>
                  <ul className="space-y-1 text-[10.5px] text-[#CBD5E1] list-disc list-inside">
                    {sc.tips.map((tip, i) => (
                      <li key={i}>{tip}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-[1.1fr_1fr] gap-4 p-4 min-h-0 overflow-hidden bg-[#090B0E]">
          {/* Left: Slide + Optional Eye Contact PiP + Live Transcript */}
          <div className="flex flex-col gap-3 min-h-0">
            <div className="relative aspect-video w-full rounded-xl overflow-hidden border border-white/[0.1] bg-black">
              {slidePreview && (
                <img src={slidePreview} alt={slide.title} className="w-full h-full object-contain" />
              )}
              <video
                ref={eyeVideoRef}
                muted
                playsInline
                className={`absolute right-2.5 bottom-2.5 w-28 sm:w-36 aspect-video object-cover rounded-lg border-2 shadow-xl transition ${
                  !eyeCamActive
                    ? 'hidden'
                    : eyeLookingNow === true
                      ? 'border-[#10B981]'
                      : eyeLookingNow === false
                        ? 'border-amber-400'
                        : 'border-white/30'
                }`}
                style={{ transform: 'scaleX(-1)' }}
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                onClick={() => navigateSlide(index - 1)}
                disabled={index === 0}
                className="studio-btn h-9 px-3.5 rounded-lg bg-[#181C24] border border-white/[0.08] text-[12px] text-white inline-flex items-center gap-1 disabled:opacity-30"
              >
                <ChevronLeft className="w-4 h-4" />
                Anterior
              </button>
              <span className="text-[11px] text-[#94A3B8] tabular-nums truncate">
                {activeScorecard ? `Puntaje lámina: ${activeScorecard.score}/100 · ` : ''}
                {analysis.fillerCounts.length > 0
                  ? analysis.fillerCounts
                      .slice(0, 3)
                      .map((f) => `"${f.word}" (${f.count})`)
                      .join(', ')
                  : 'Sin muletillas'}
              </span>
              <button
                onClick={() => navigateSlide(index + 1)}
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
                  Habla o pega tu práctica para medir PPM y 12 muletillas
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

          {/* Right: Teleprompter Script */}
          <div className="rounded-xl bg-[#11141A] border border-white/[0.08] flex flex-col min-h-0 overflow-hidden">
            <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#0E1117]/80 flex items-center justify-between">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#D4A853]">
                  Teleprompter Sincronizado
                </div>
                <div className="text-[13px] font-semibold text-[#F1F5F9]">{slide.title}</div>
              </div>
              <span className="text-[11px] text-[#94A3B8]">Óptimo: 120–155 PPM</span>
            </div>

            <div ref={scriptScrollRef} className="flex-1 overflow-y-auto p-5 space-y-4">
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
      )}
    </div>
  );
};
