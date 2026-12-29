import type { NormalizedLandmark2D } from '../utils/cameraBeauty';

export const EXTENDED_FILLER_WORDS = [
  'eh',
  'este',
  'o sea',
  'bueno',
  'digamos',
  'entonces',
  'basicamente',
  'pues',
  'tipo',
  'verdad',
  'aja',
  'mm',
];

export interface TranscriptAnalysisResult {
  wordCount: number;
  wpm: number;
  totalFillers: number;
  fillerRatePer100: number;
  fillerCounts: Array<{ word: string; count: number }>;
}

export interface VocalDynamicsSummary {
  avgRms: number;
  stdDevRms: number;
  peakRms: number;
  dynamicRangeScore: number; // 0..100
  verdict: 'sin-datos' | 'monotono' | 'equilibrado' | 'expresivo';
  speakingRatio: number; // 0..1
}

export interface EyeContactFrameResult {
  lookingAtCamera: boolean;
  yawRatio: number; // 0 = perfectly centered
  pitchRatio: number; // 0 = eye-level
  confidence: number; // 0..1
}

export interface SlideOratoryScorecard {
  slideId: string;
  slideIndex: number;
  slideTitle: string;
  score: number; // 0..100
  wpm: number;
  wordCount: number;
  totalFillers: number;
  fillerRatePer100: number;
  vocalVerdict: VocalDynamicsSummary['verdict'];
  eyeContactPct: number | null;
  tips: string[];
}

function stripAccents(input: string): string {
  return (input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/**
 * Analyzes Spanish speech transcripts for speaking pace (WPM) and 12 common filler words,
 * including multi-word fillers ("o sea") and accent-insensitive matching ("básicamente").
 */
export function analyzeOratoryTranscript(
  text: string,
  elapsedSeconds: number
): TranscriptAnalysisResult {
  const normalized = stripAccents(text);
  const cleanWords = normalized
    ? normalized
        .split(/\s+/)
        .map((w) => w.replace(/[^a-z0-9]/g, ''))
        .filter(Boolean)
    : [];
  const minutes = Math.max(0.15, (Number.isFinite(elapsedSeconds) ? elapsedSeconds : 0) / 60);
  const wpm = cleanWords.length > 0 ? Math.round(cleanWords.length / minutes) : 0;

  const padded = ` ${cleanWords.join(' ')} `;
  const fillerCounts: Array<{ word: string; count: number }> = [];
  let totalFillers = 0;

  for (const filler of EXTENDED_FILLER_WORDS) {
    const escaped = filler.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<=\\s)${escaped}(?=\\s)`, 'g');
    const matches = padded.match(re);
    if (matches && matches.length > 0) {
      fillerCounts.push({ word: filler, count: matches.length });
      totalFillers += matches.length;
    }
  }

  const fillerRatePer100 =
    cleanWords.length > 0 ? Number(((totalFillers / cleanWords.length) * 100).toFixed(1)) : 0;

  return {
    wordCount: cleanWords.length,
    wpm,
    totalFillers,
    fillerRatePer100,
    fillerCounts: fillerCounts.sort((a, b) => b.count - a.count),
  };
}

/**
 * Evaluates vocal energy variation from normalized RMS microphone samples (0..1).
 * Flags flat monotone delivery vs balanced or expressive speaking.
 */
export function computeVocalDynamics(rmsSamples: number[]): VocalDynamicsSummary {
  if (!rmsSamples || rmsSamples.length < 8) {
    return {
      avgRms: 0,
      stdDevRms: 0,
      peakRms: 0,
      dynamicRangeScore: 0,
      verdict: 'sin-datos',
      speakingRatio: 0,
    };
  }

  const activeSamples = rmsSamples.filter((s) => Number.isFinite(s) && s >= 0.045);
  const speakingRatio = Number((activeSamples.length / rmsSamples.length).toFixed(2));
  const target = activeSamples.length >= 4 ? activeSamples : rmsSamples;

  const avg = target.reduce((a, b) => a + b, 0) / target.length;
  const peak = target.reduce((m, v) => (v > m ? v : m), 0);
  const variance =
    target.reduce((sum, v) => sum + (v - avg) * (v - avg), 0) / target.length;
  const stdDev = Math.sqrt(variance);
  const coeffVar = avg > 0.01 ? stdDev / avg : 0;
  const dynamicRangeScore = Math.max(0, Math.min(100, Math.round(coeffVar * 165)));

  let verdict: VocalDynamicsSummary['verdict'] = 'equilibrado';
  if (activeSamples.length < 4) verdict = 'sin-datos';
  else if (dynamicRangeScore < 28) verdict = 'monotono';
  else if (dynamicRangeScore >= 60) verdict = 'expresivo';

  return {
    avgRms: Number(avg.toFixed(3)),
    stdDevRms: Number(stdDev.toFixed(3)),
    peakRms: Number(peak.toFixed(3)),
    dynamicRangeScore,
    verdict,
    speakingRatio,
  };
}

/**
 * Estimates whether the presenter is looking directly at the camera using canonical
 * MediaPipe 468 face landmarks (outer eye corners 33/263, nose tip 1, forehead 10, chin 152).
 */
export function evaluateEyeContactFromLandmarks(
  landmarks: NormalizedLandmark2D[] | null | undefined
): EyeContactFrameResult {
  if (!landmarks || landmarks.length < 264) {
    return { lookingAtCamera: false, yawRatio: 1, pitchRatio: 1, confidence: 0 };
  }
  const leftEye = landmarks[33];
  const rightEye = landmarks[263];
  const nose = landmarks[1];
  const forehead = landmarks[10];
  const chin = landmarks[152];
  if (!leftEye || !rightEye || !nose || !forehead || !chin) {
    return { lookingAtCamera: false, yawRatio: 1, pitchRatio: 1, confidence: 0 };
  }

  const eyeMidX = (leftEye.x + rightEye.x) / 2;
  const eyeDist = Math.max(0.04, Math.hypot(rightEye.x - leftEye.x, rightEye.y - leftEye.y));
  const yawRatio = Math.abs(nose.x - eyeMidX) / eyeDist;

  const faceHeight = Math.max(0.06, Math.hypot(chin.x - forehead.x, chin.y - forehead.y));
  const expectedNoseY = forehead.y + (chin.y - forehead.y) * 0.56;
  const pitchRatio = Math.abs(nose.y - expectedNoseY) / faceHeight;

  const lookingAtCamera = yawRatio <= 0.16 && pitchRatio <= 0.18;
  const penalty = Math.min(1, yawRatio * 2.2 + pitchRatio * 1.8);
  return {
    lookingAtCamera,
    yawRatio: Number(yawRatio.toFixed(3)),
    pitchRatio: Number(pitchRatio.toFixed(3)),
    confidence: Number(Math.max(0, 1 - penalty).toFixed(2)),
  };
}

/**
 * Generates a weighted 0–100 oratory scorecard + Spanish coaching tips for a single slide.
 */
export function computeSlideOratoryScorecard(input: {
  slideId: string;
  slideIndex: number;
  slideTitle: string;
  wpm: number;
  wordCount: number;
  totalFillers: number;
  fillerRatePer100: number;
  vocalVerdict: VocalDynamicsSummary['verdict'];
  eyeContactPct: number | null;
}): SlideOratoryScorecard {
  const tips: string[] = [];
  let score = 100;

  // Pace score (optimal 120..155 WPM)
  if (input.wordCount > 0) {
    if (input.wpm > 175) {
      score -= 18;
      tips.push('Hablas rápido: haz pausas de 1 segundo entre ideas clave.');
    } else if (input.wpm > 155) {
      score -= 8;
      tips.push('Ligera aceleración: respira más despacio en las transiciones.');
    } else if (input.wpm > 0 && input.wpm < 105) {
      score -= 12;
      tips.push('Ritmo muy pausado: imprime un poco más de agilidad para retener atención.');
    }
  } else {
    score -= 20;
    tips.push('Activa el micrófono o pega tu transcripción para medir tu ritmo real.');
  }

  // Fillers penalty
  if (input.fillerRatePer100 >= 6) {
    score -= 24;
    tips.push('Reduce muletillas sustituyéndolas por pausas silenciosas breves.');
  } else if (input.fillerRatePer100 >= 3) {
    score -= 12;
    tips.push('Se detectaron algunas muletillas; practica el arranque de cada párrafo.');
  }

  // Vocal dynamics
  if (input.vocalVerdict === 'monotono') {
    score -= 14;
    tips.push('Energía vocal plana: varía el volumen y enfatiza palabras importantes.');
  } else if (input.vocalVerdict === 'expresivo') {
    tips.push('Excelente variación de energía vocal.');
  }

  // Eye contact (if camera was active)
  if (input.eyeContactPct !== null) {
    if (input.eyeContactPct < 45) {
      score -= 18;
      tips.push('Mira más directo al lente de la cámara al pronunciar frases clave.');
    } else if (input.eyeContactPct < 70) {
      score -= 8;
      tips.push('Buen contacto visual; intenta leer menos tiempo del guion.');
    } else {
      tips.push('Contacto visual sólido con la cámara.');
    }
  }

  if (tips.length === 0) {
    tips.push('Presentación muy equilibrada. ¡Listo para salir en vivo!');
  }

  return {
    ...input,
    score: Math.max(0, Math.min(100, Math.round(score))),
    tips,
  };
}
