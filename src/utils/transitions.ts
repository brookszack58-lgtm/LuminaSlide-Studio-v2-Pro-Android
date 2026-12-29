import { TRANSITION_OPTIONS, type TransitionType } from '../types/studio';

export interface TransitionPresentationConfig {
  id: TransitionType;
  enterClass: string;
  exitClass: string;
  durationMs: number;
  keepPreviousUnderneath: boolean;
  needsPerspective: boolean;
}

const TRANSITION_MAP: Record<TransitionType, TransitionPresentationConfig> = {
  cut: {
    id: 'cut',
    enterClass: '',
    exitClass: '',
    durationMs: 0,
    keepPreviousUnderneath: false,
    needsPerspective: false,
  },
  crossfade: {
    id: 'crossfade',
    enterClass: 'animate-crossfade',
    exitClass: '',
    durationMs: 650,
    keepPreviousUnderneath: true,
    needsPerspective: false,
  },
  'fade-black': {
    id: 'fade-black',
    enterClass: 'animate-fade-black',
    exitClass: '',
    durationMs: 780,
    keepPreviousUnderneath: false,
    needsPerspective: false,
  },
  'ken-burns': {
    id: 'ken-burns',
    enterClass: 'animate-ken-burns-enter',
    exitClass: '',
    durationMs: 700,
    keepPreviousUnderneath: true,
    needsPerspective: false,
  },
  'slide-left': {
    id: 'slide-left',
    enterClass: 'animate-slide-left',
    exitClass: 'animate-slide-left-out',
    durationMs: 620,
    keepPreviousUnderneath: true,
    needsPerspective: false,
  },
  'slide-up': {
    id: 'slide-up',
    enterClass: 'animate-slide-up',
    exitClass: 'animate-slide-up-out',
    durationMs: 640,
    keepPreviousUnderneath: true,
    needsPerspective: false,
  },
  'zoom-in': {
    id: 'zoom-in',
    enterClass: 'animate-zoom-in',
    exitClass: 'animate-zoom-in-out',
    durationMs: 660,
    keepPreviousUnderneath: true,
    needsPerspective: false,
  },
  'zoom-out': {
    id: 'zoom-out',
    enterClass: 'animate-zoom-out',
    exitClass: 'animate-zoom-out-out',
    durationMs: 660,
    keepPreviousUnderneath: true,
    needsPerspective: false,
  },
  'blur-dissolve': {
    id: 'blur-dissolve',
    enterClass: 'animate-blur-dissolve',
    exitClass: 'animate-blur-dissolve-out',
    durationMs: 700,
    keepPreviousUnderneath: true,
    needsPerspective: false,
  },
  'curtain-wipe': {
    id: 'curtain-wipe',
    enterClass: 'animate-curtain-wipe',
    exitClass: '',
    durationMs: 720,
    keepPreviousUnderneath: true,
    needsPerspective: false,
  },
  'flip-3d': {
    id: 'flip-3d',
    enterClass: 'animate-flip-3d',
    exitClass: 'animate-flip-3d-out',
    durationMs: 760,
    keepPreviousUnderneath: true,
    needsPerspective: true,
  },
};

export function normalizeTransition(value: string | undefined | null): TransitionType {
  if (value && value in TRANSITION_MAP) {
    return value as TransitionType;
  }
  return 'crossfade';
}

export function getTransitionConfig(
  transition: TransitionType | undefined | null,
  options?: { isCameraZoomed?: boolean; direction?: 'forward' | 'backward' }
): TransitionPresentationConfig {
  const id = normalizeTransition(transition);
  const base = TRANSITION_MAP[id];

  // When 2.5D camera zoom is active, avoid conflicting Ken Burns transform loop
  if (options?.isCameraZoomed && id === 'ken-burns') {
    return TRANSITION_MAP.crossfade;
  }

  // Reverse directional slide smoothly when navigating backward
  if (options?.direction === 'backward' && id === 'slide-left') {
    return {
      ...base,
      enterClass: 'animate-slide-right',
      exitClass: 'animate-slide-right-out',
    };
  }

  return base;
}

export function getTransitionLabel(transition: TransitionType): string {
  return TRANSITION_OPTIONS.find((t) => t.value === transition)?.label || 'Fundido cinematográfico';
}
