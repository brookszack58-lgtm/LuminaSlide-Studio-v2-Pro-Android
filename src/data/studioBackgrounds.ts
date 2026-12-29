import bgStudyLibrary from '../assets/images/bg_study_library_1798485456862.jpg';
import bgWoodStudio from '../assets/images/bg_wood_studio_1798485514650.jpg';
import bgDarkEditorial from '../assets/images/bg_dark_editorial_1798485472405.jpg';
import bgDaylightMinimal from '../assets/images/bg_daylight_minimal_1798485458271.jpg';
import type { StudioBgPresetId } from '../utils/cameraBeauty';

export interface StudioBackgroundPreset {
  id: StudioBgPresetId;
  name: string;
  subtitle: string;
  src: string;
  /** Subtle ambient light tint [R, G, B] (0..1) used for realistic edge light-wrap on shoulders/hair */
  ambientTint: [number, number, number];
}

export const STUDIO_BACKGROUNDS: StudioBackgroundPreset[] = [
  {
    id: 'study-library',
    name: 'Biblioteca Cálida',
    subtitle: 'Estudio clásico con luz ámbar',
    src: bgStudyLibrary,
    ambientTint: [0.95, 0.78, 0.56],
  },
  {
    id: 'wood-studio',
    name: 'Estudio Madera',
    subtitle: 'Panel acústico LED moderno',
    src: bgWoodStudio,
    ambientTint: [0.92, 0.76, 0.58],
  },
  {
    id: 'dark-editorial',
    name: 'Estudio Oscuro',
    subtitle: 'Obsidiana y oro editorial',
    src: bgDarkEditorial,
    ambientTint: [0.78, 0.68, 0.54],
  },
  {
    id: 'daylight-minimal',
    name: 'Luz Natural',
    subtitle: 'Sala luminosa minimalista',
    src: bgDaylightMinimal,
    ambientTint: [0.96, 0.93, 0.88],
  },
];

export function getStudioBackgroundById(id: StudioBgPresetId): StudioBackgroundPreset {
  return STUDIO_BACKGROUNDS.find((b) => b.id === id) || STUDIO_BACKGROUNDS[0];
}
