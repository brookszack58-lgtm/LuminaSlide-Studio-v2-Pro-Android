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
  'fade-white': {
    id: 'fade-white',
    enterClass: 'animate-fade-white',
    exitClass: '',
    durationMs: 740,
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
  'slide-down': {
    id: 'slide-down',
    enterClass: 'animate-slide-down',
    exitClass: 'animate-slide-down-out',
    durationMs: 640,
    keepPreviousUnderneath: true,
    needsPerspective: false,
  },
  'push-left': {
    id: 'push-left',
    enterClass: 'animate-push-left',
    exitClass: 'animate-push-left-out',
    durationMs: 640,
    keepPreviousUnderneath: true,
    needsPerspective: false,
  },
  'cover-left': {
    id: 'cover-left',
    enterClass: 'animate-cover-left',
    exitClass: 'animate-cover-left-out',
    durationMs: 650,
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
  'swirl-zoom': {
    id: 'swirl-zoom',
    enterClass: 'animate-swirl-zoom',
    exitClass: 'animate-swirl-zoom-out',
    durationMs: 740,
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
  'diagonal-wipe': {
    id: 'diagonal-wipe',
    enterClass: 'animate-diagonal-wipe',
    exitClass: '',
    durationMs: 720,
    keepPreviousUnderneath: true,
    needsPerspective: false,
  },
  'blinds-vertical': {
    id: 'blinds-vertical',
    enterClass: 'animate-blinds-vertical',
    exitClass: '',
    durationMs: 740,
    keepPreviousUnderneath: true,
    needsPerspective: false,
  },
  'iris-circle': {
    id: 'iris-circle',
    enterClass: 'animate-iris-circle',
    exitClass: '',
    durationMs: 760,
    keepPreviousUnderneath: true,
    needsPerspective: false,
  },
  'door-open': {
    id: 'door-open',
    enterClass: 'animate-door-open',
    exitClass: 'animate-door-open-out',
    durationMs: 800,
    keepPreviousUnderneath: true,
    needsPerspective: true,
  },
  'flip-3d': {
    id: 'flip-3d',
    enterClass: 'animate-flip-3d',
    exitClass: 'animate-flip-3d-out',
    durationMs: 760,
    keepPreviousUnderneath: true,
    needsPerspective: true,
  },
  'cube-3d': {
    id: 'cube-3d',
    enterClass: 'animate-cube-3d',
    exitClass: 'animate-cube-3d-out',
    durationMs: 820,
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

  // Reverse directional transitions smoothly when navigating backward
  if (options?.direction === 'backward') {
    if (id === 'slide-left') {
      return { ...base, enterClass: 'animate-slide-right', exitClass: 'animate-slide-right-out' };
    }
    if (id === 'push-left') {
      return { ...base, enterClass: 'animate-push-right', exitClass: 'animate-push-right-out' };
    }
    if (id === 'cover-left') {
      return { ...base, enterClass: 'animate-cover-right', exitClass: 'animate-cover-right-out' };
    }
    if (id === 'cube-3d') {
      return { ...base, enterClass: 'animate-cube-3d-back', exitClass: 'animate-cube-3d-back-out' };
    }
    if (id === 'curtain-wipe') {
      return { ...base, enterClass: 'animate-curtain-wipe-back' };
    }
    if (id === 'diagonal-wipe') {
      return { ...base, enterClass: 'animate-diagonal-wipe-back' };
    }
  }

  return base;
}

export function getTransitionLabel(transition: TransitionType): string {
  return TRANSITION_OPTIONS.find((t) => t.value === transition)?.label || 'Fundido cinematográfico';
}
