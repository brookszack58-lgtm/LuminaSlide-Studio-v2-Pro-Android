export const CANVAS_WIDTH = 1920;
export const CANVAS_HEIGHT = 1080;

export type ActiveTool =
  | 'select'
  | 'smart-patch-rect'
  | 'smart-patch-brush'
  | 'clone-stamp'
  | 'eyedropper'
  | 'pan-crop'
  | 'camera-waypoint';

export type BlendMode =
  | 'source-over'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'soft-light'
  | 'color-dodge'
  | 'difference';

export const BLEND_MODE_OPTIONS: Array<{ value: BlendMode; label: string }> = [
  { value: 'source-over', label: 'Normal' },
  { value: 'multiply', label: 'Multiplicar' },
  { value: 'screen', label: 'Trama (Screen)' },
  { value: 'overlay', label: 'Superponer (Overlay)' },
  { value: 'soft-light', label: 'Luz Suave' },
  { value: 'color-dodge', label: 'Sobreexponer' },
  { value: 'difference', label: 'Diferencia' },
];

export type PresetId =
  | 'none'
  | 'obsidiana-oro'
  | 'museo-calido'
  | 'cine-nocturno'
  | 'editorial-minimal'
  | 'alto-contraste'
  | 'esmeralda-ejecutivo'
  | 'marfil-revista'
  | 'zafiro-conferencia'
  | 'terracota-calida'
  | 'plata-monocromo'
  | 'atardecer-ambar'
  | 'grafito-tech'
  | 'bosque-sereno'
  | 'carmesi-escena'
  | 'luz-dia-nitida';

export type ScrimDirection = 'none' | 'left' | 'bottom' | 'top' | 'radial' | 'full';
export type ScrimTone = 'dark' | 'light';
export type TransitionType =
  | 'cut'
  | 'crossfade'
  | 'fade-black'
  | 'fade-white'
  | 'ken-burns'
  | 'slide-left'
  | 'slide-up'
  | 'slide-down'
  | 'push-left'
  | 'cover-left'
  | 'zoom-in'
  | 'zoom-out'
  | 'swirl-zoom'
  | 'blur-dissolve'
  | 'curtain-wipe'
  | 'diagonal-wipe'
  | 'blinds-vertical'
  | 'iris-circle'
  | 'door-open'
  | 'flip-3d'
  | 'cube-3d';

export const TRANSITION_OPTIONS: Array<{
  value: TransitionType;
  label: string;
  shortLabel: string;
}> = [
  { value: 'cut', label: 'Corte seco', shortLabel: 'Corte seco' },
  { value: 'crossfade', label: 'Fundido cinematográfico', shortLabel: 'Fundido' },
  { value: 'fade-black', label: 'Fundido a negro', shortLabel: 'Fundido a negro' },
  { value: 'fade-white', label: 'Destello blanco (Flash)', shortLabel: 'Destello' },
  { value: 'ken-burns', label: 'Efecto Ken Burns', shortLabel: 'Ken Burns' },
  { value: 'slide-left', label: 'Deslizar lateral', shortLabel: 'Deslizar lateral' },
  { value: 'slide-up', label: 'Elevación suave', shortLabel: 'Elevación suave' },
  { value: 'slide-down', label: 'Descenso suave', shortLabel: 'Descenso' },
  { value: 'push-left', label: 'Empuje continuo (Push)', shortLabel: 'Empuje' },
  { value: 'cover-left', label: 'Superposición lateral', shortLabel: 'Superponer' },
  { value: 'zoom-in', label: 'Zoom cinematográfico', shortLabel: 'Zoom entrada' },
  { value: 'zoom-out', label: 'Alejamiento editorial', shortLabel: 'Zoom salida' },
  { value: 'swirl-zoom', label: 'Giro dinámico (Whirl)', shortLabel: 'Giro zoom' },
  { value: 'blur-dissolve', label: 'Enfoque suave (Blur)', shortLabel: 'Enfoque (Blur)' },
  { value: 'curtain-wipe', label: 'Cortina horizontal', shortLabel: 'Cortina' },
  { value: 'diagonal-wipe', label: 'Barrido diagonal', shortLabel: 'Diagonal' },
  { value: 'blinds-vertical', label: 'Persiana de estudio', shortLabel: 'Persiana' },
  { value: 'iris-circle', label: 'Iris circular (Lente)', shortLabel: 'Iris' },
  { value: 'door-open', label: 'Apertura teatral (Puertas)', shortLabel: 'Puertas' },
  { value: 'flip-3d', label: 'Giro 3D', shortLabel: 'Giro 3D' },
  { value: 'cube-3d', label: 'Cubo 3D panorámico', shortLabel: 'Cubo 3D' },
];

export type TextRole =
  | 'title'
  | 'subtitle'
  | 'giant-anchor'
  | 'quote'
  | 'paragraph-num'
  | 'kicker'
  | 'kpi-stat'
  | 'callout'
  | 'lower-third'
  | 'signature'
  | 'chapter-tag'
  | 'minimal-quote'
  | 'bullet-list'
  | 'impact-banner'
  | 'body';

export interface SmartPatchRectOp {
  id: string;
  kind: 'smart-patch-rect';
  x: number;
  y: number;
  width: number;
  height: number;
  feather: number;
}

export interface SmartPatchBrushOp {
  id: string;
  kind: 'smart-patch-brush';
  points: number[];
  radius: number;
}

export interface CloneStampOp {
  id: string;
  kind: 'clone-stamp';
  sourceX: number;
  sourceY: number;
  points: number[];
  radius: number;
  hardness: number;
  opacity: number;
}

export interface AIInpaintOp {
  id: string;
  kind: 'ai-inpaint';
  x: number;
  y: number;
  width: number;
  height: number;
  patchDataUrl: string;
  prompt: string;
}

export interface SmartPatchMultiRectOp {
  id: string;
  kind: 'smart-patch-multi-rect';
  rects: Array<{ x: number; y: number; width: number; height: number }>;
}

export type RetouchOperation =
  | SmartPatchRectOp
  | SmartPatchMultiRectOp
  | SmartPatchBrushOp
  | CloneStampOp
  | AIInpaintOp;

export interface ImageAdjustments {
  brightness: number; // -100..100
  contrast: number; // -100..100
  saturation: number; // -100..100
  temperature: number; // -100..100
  sharpness: number; // 0..100
  vignette: number; // 0..100
  grain: number; // 0..100
  presetId: PresetId;
  panX: number;
  panY: number;
  zoom: number;
  fitMode: 'cover' | 'contain';
}

export interface ScrimConfig {
  direction: ScrimDirection;
  tone: ScrimTone;
  intensity: number; // 0..100
}

export interface CameraWaypoint {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextLayer {
  id: string;
  type: 'text';
  role: TextRole;
  name: string;
  text: string;
  x: number;
  y: number;
  width: number;
  rotation: number;
  opacity: number; // 0..1
  locked: boolean;
  visible: boolean;
  blendMode?: BlendMode;
  buildStep?: number; // 0 = on entry, 1..9 = progressive click reveal
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  fontStyle: 'normal' | 'italic';
  uppercase: boolean;
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  letterSpacing: number;
  color: string;
  shadowEnabled: boolean;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  outlineEnabled: boolean;
  outlineColor: string;
  outlineWidth: number;
  bgEnabled: boolean;
  bgColor: string;
  bgOpacity: number; // 0..1
  bgRadius: number;
  bgPadding: number;
  bgBorderColor: string;
  bgBorderWidth: number;
  badgeNumber?: number;
}

export type ShapeKind =
  | 'divider'
  | 'rect'
  | 'circle'
  | 'highlighter'
  | 'pill'
  | 'glass-card'
  | 'accent-bar'
  | 'frame'
  | 'arrow-right'
  | 'arrow-up'
  | 'triangle'
  | 'diamond'
  | 'hexagon'
  | 'star'
  | 'callout-bubble';

export interface ShapeLayer {
  id: string;
  type: 'shape';
  shapeKind: ShapeKind;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  locked: boolean;
  visible: boolean;
  blendMode?: BlendMode;
  buildStep?: number;
  fill: string;
  fillOpacity: number;
  stroke: string;
  strokeWidth: number;
  cornerRadius: number;
}

export interface ImageOverlayLayer {
  id: string;
  type: 'image';
  name: string;
  src: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  locked: boolean;
  visible: boolean;
  blendMode?: BlendMode;
  buildStep?: number;
  shadowEnabled: boolean;
}

export type AnimatedBackdropId =
  | 'none'
  | 'aurora-gold'
  | 'nebula-blue'
  | 'bokeh-studio'
  | 'editorial-waves'
  | 'grid-horizon'
  | 'silk-warm'
  | 'emerald-flow'
  | 'spotlight-dust';

export interface AnimatedBackdropConfig {
  id: AnimatedBackdropId;
  speed: number; // 0.3..2.0
  intensity: number; // 0..100
}

export interface VideoOverlayLayer {
  id: string;
  type: 'video';
  name: string;
  assetKey: string; // idb-video://<id>
  posterSrc: string;
  durationSec: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  locked: boolean;
  visible: boolean;
  blendMode?: BlendMode;
  buildStep?: number;
  shadowEnabled: boolean;
  cornerRadius: number;
  loop: boolean;
  muted: boolean;
  volume: number; // 0..1
  playbackRate: number; // 0.5..2
  fitMode: 'cover' | 'contain';
}

export type SlideLayer = TextLayer | ShapeLayer | ImageOverlayLayer | VideoOverlayLayer;

export interface ScriptParagraph {
  id: string;
  text: string;
}

export interface SlideVoiceoverMeta {
  assetKey: string; // idb-audio://<id>
  durationSec: number;
  recordedAt: number;
  mimeType: string;
}

export type SafeZoneGuideMode = 'none' | 'reels-9-16' | 'youtube-16-9';

export interface Slide {
  id: string;
  title: string;
  backgroundColor: string;
  baseImageSrc: string | null;
  naturalWidth: number;
  naturalHeight: number;
  adjustments: ImageAdjustments;
  scrim: ScrimConfig;
  retouchOps: RetouchOperation[];
  layers: SlideLayer[];
  script: ScriptParagraph[];
  transitionOverride?: TransitionType;
  animatedBackdrop?: AnimatedBackdropConfig;
  voiceover?: SlideVoiceoverMeta;
  cameraWaypoints?: CameraWaypoint[];
  extractedPalette?: string[];
  thumbnailCache?: string;
}

export interface ProjectData {
  id: string;
  name: string;
  updatedAt: number;
  defaultTransition: TransitionType;
  showThirdsGrid: boolean;
  snapToGuides: boolean;
  safeZoneGuide?: SafeZoneGuideMode;
  slides: Slide[];
}

export interface ProjectSnapshot {
  id: string;
  name: string;
  createdAt: number;
  slideCount: number;
  project: ProjectData;
}

export type OcrBlockAction = 'to-layer' | 'to-script' | 'erase-only' | 'ignore';

export interface DetectedOcrBlock {
  id: string;
  text: string;
  originalText?: string;
  confidence: number;
  x: number;
  y: number;
  width: number;
  height: number;
  estimatedFontSize: number;
  sampledColor: string;
  action: OcrBlockAction;
  lineBoxes?: Array<{ x: number; y: number; width: number; height: number }>;
}

export interface BrushSettings {
  radius: number;
  hardness: number;
  opacity: number;
  feather?: number;
}

export interface AISettings {
  provider: 'gemini' | 'openai' | 'stability';
  apiKey: string;
  defaultPrompt: string;
}

export interface StylePreset {
  id: PresetId;
  name: string;
  subtitle: string;
  swatch: string;
  adjustments: Partial<ImageAdjustments>;
  scrim?: Partial<ScrimConfig>;
}

export type FontGroup = 'serif' | 'display' | 'sans' | 'script';

export const FONT_OPTIONS: Array<{
  label: string;
  value: string;
  category: string;
  group: FontGroup;
}> = [
  { label: 'Inter', value: 'Inter', category: 'Sans moderna', group: 'sans' },
  { label: 'Playfair Display', value: 'Playfair Display', category: 'Editorial serif', group: 'serif' },
  { label: 'Cinzel', value: 'Cinzel', category: 'Monumental', group: 'display' },
  { label: 'Montserrat', value: 'Montserrat', category: 'Geométrica', group: 'sans' },
  { label: 'Cormorant Garamond', value: 'Cormorant Garamond', category: 'Clásica fina', group: 'serif' },
  { label: 'Space Grotesk', value: 'Space Grotesk', category: 'Contemporánea', group: 'sans' },
  { label: 'Roboto', value: 'Roboto', category: 'Neutra clara', group: 'sans' },
  { label: 'JetBrains Mono', value: 'JetBrains Mono', category: 'Monoespaciada', group: 'sans' },
  { label: 'Bebas Neue', value: 'Bebas Neue', category: 'Titular póster', group: 'display' },
  { label: 'Oswald', value: 'Oswald', category: 'Condensada impacto', group: 'display' },
  { label: 'Abril Fatface', value: 'Abril Fatface', category: 'Display revista', group: 'display' },
  { label: 'DM Serif Display', value: 'DM Serif Display', category: 'Editorial lujo', group: 'serif' },
  { label: 'Lora', value: 'Lora', category: 'Narrativa serif', group: 'serif' },
  { label: 'Poppins', value: 'Poppins', category: 'Geométrica amable', group: 'sans' },
  { label: 'Plus Jakarta Sans', value: 'Plus Jakarta Sans', category: 'Moderna presentación', group: 'sans' },
  { label: 'Caveat', value: 'Caveat', category: 'Manuscrita acento', group: 'script' },
  { label: 'Bodoni Moda', value: 'Bodoni Moda', category: 'Alta costura serif', group: 'serif' },
  { label: 'Fraunces', value: 'Fraunces', category: 'Editorial expresiva', group: 'serif' },
  { label: 'Merriweather', value: 'Merriweather', category: 'Lectura profunda', group: 'serif' },
  { label: 'Libre Baskerville', value: 'Libre Baskerville', category: 'Libro clásico', group: 'serif' },
  { label: 'Prata', value: 'Prata', category: 'Serif elegante', group: 'serif' },
  { label: 'Italiana', value: 'Italiana', category: 'Lujo minimal', group: 'display' },
  { label: 'Yeseva One', value: 'Yeseva One', category: 'Titular revista', group: 'display' },
  { label: 'Syne', value: 'Syne', category: 'Vanguardia creativa', group: 'display' },
  { label: 'Anton', value: 'Anton', category: 'Impacto titular', group: 'display' },
  { label: 'Outfit', value: 'Outfit', category: 'Sans geométrica', group: 'sans' },
  { label: 'Raleway', value: 'Raleway', category: 'Fina arquitectónica', group: 'sans' },
  { label: 'Great Vibes', value: 'Great Vibes', category: 'Caligrafía firma', group: 'script' },
  { label: 'Dancing Script', value: 'Dancing Script', category: 'Manuscrita elegante', group: 'script' },
];

export const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  sharpness: 0,
  vignette: 0,
  grain: 0,
  presetId: 'none',
  panX: 0,
  panY: 0,
  zoom: 1,
  fitMode: 'cover',
};

export const DEFAULT_SCRIM: ScrimConfig = {
  direction: 'none',
  tone: 'dark',
  intensity: 55,
};

export const SCRIPT_CUES = [
  { tag: '[Pausa 2s]', color: '#D4A853', bg: 'rgba(212, 168, 83, 0.16)' },
  { tag: '[Pregunta a la sala]', color: '#38BDF8', bg: 'rgba(56, 189, 248, 0.16)' },
  { tag: '[Señala pantalla]', color: '#10B981', bg: 'rgba(16, 185, 129, 0.16)' },
  { tag: '[Énfasis]', color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.18)' },
];

export function createId(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;
}

export function estimateSlideSeconds(script: ScriptParagraph[]): number {
  const joined = script.map((p) => p.text).join(' ');
  const pauses = (joined.match(/\[Pausa\s*2s\]/gi) || []).length * 2;
  const questions = (joined.match(/\[Pregunta a la sala\]/gi) || []).length * 6;
  const cleanWords = joined
    .replace(/\[[^\]]+\]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  if (cleanWords === 0 && pauses === 0 && questions === 0) return 0;
  return Math.max(5, Math.round((cleanWords / 135) * 60 + pauses + questions));
}

export function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
