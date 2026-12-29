import { get, set } from 'idb-keyval';
import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import {
  createId,
  type AISettings,
  type ProjectData,
  type ProjectSnapshot,
} from '../types/studio';
import { saveBlobCrossPlatform } from '../utils/nativeBridge';

const PROJECT_KEY = 'luminaslide-active-project-v1';
const SNAPSHOTS_KEY = 'luminaslide-snapshots-v1';
const AI_SETTINGS_KEY = 'luminaslide-ai-config-v1';
const MAX_SNAPSHOTS = 15;

export async function loadProjectFromIDB(): Promise<ProjectData | null> {
  try {
    const data = await get<ProjectData>(PROJECT_KEY);
    if (data && Array.isArray(data.slides)) {
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveProjectToIDB(project: ProjectData): Promise<void> {
  const leanProject: ProjectData = {
    ...project,
    slides: project.slides.map((s) => ({
      ...s,
      thumbnailCache: undefined,
    })),
  };
  await set(PROJECT_KEY, leanProject);
}

export async function loadSnapshots(): Promise<ProjectSnapshot[]> {
  try {
    const list = await get<ProjectSnapshot[]>(SNAPSHOTS_KEY);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function createSnapshot(
  name: string,
  project: ProjectData
): Promise<ProjectSnapshot[]> {
  const current = await loadSnapshots();
  const clone: ProjectData = JSON.parse(
    JSON.stringify({
      ...project,
      slides: project.slides.map((s) => ({ ...s, thumbnailCache: undefined })),
    })
  );
  const snap: ProjectSnapshot = {
    id: createId('snap'),
    name: name.trim() || `Versión ${new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`,
    createdAt: Date.now(),
    slideCount: clone.slides.length,
    project: clone,
  };
  const next = [snap, ...current].slice(0, MAX_SNAPSHOTS);
  await set(SNAPSHOTS_KEY, next);
  return next;
}

export async function deleteSnapshot(id: string): Promise<ProjectSnapshot[]> {
  const current = await loadSnapshots();
  const next = current.filter((s) => s.id !== id);
  await set(SNAPSHOTS_KEY, next);
  return next;
}

export function loadAISettings(): AISettings {
  try {
    const raw = localStorage.getItem(AI_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        provider: parsed.provider || 'gemini',
        apiKey: parsed.apiKey || '',
        defaultPrompt:
          parsed.defaultPrompt ||
          'Elimina el texto dentro del área marcada y reconstruye limpiamente la textura del fondo manteniendo luz y color.',
      };
    }
  } catch {
    // ignore
  }
  return {
    provider: 'gemini',
    apiKey: '',
    defaultPrompt:
      'Elimina el texto dentro del área marcada y reconstruye limpiamente la textura del fondo manteniendo luz y color.',
  };
}

export function saveAISettings(settings: AISettings): void {
  localStorage.setItem(AI_SETTINGS_KEY, JSON.stringify(settings));
}

export function exportProjectFile(project: ProjectData): string {
  const payload = JSON.stringify({
    format: 'luminaslide',
    version: 2,
    project: {
      ...project,
      slides: project.slides.map((s) => ({ ...s, thumbnailCache: undefined })),
    },
  });
  const compressed = gzipSync(strToU8(payload), { level: 6 });
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const blob = new Blob([copy], { type: 'application/octet-stream' });
  const safeName = (project.name || 'Proyecto')
    .replace(/[^\p{L}\p{N}\-_\s]/gu, '')
    .trim()
    .replace(/\s+/g, '_');
  const fileName = `${safeName || 'LuminaSlide'}.luminaslide`;

  void saveBlobCrossPlatform(blob, fileName, false);
  return fileName;
}

export async function importProjectFile(file: File): Promise<ProjectData> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let jsonStr: string;

  if (bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    jsonStr = strFromU8(gunzipSync(bytes));
  } else {
    jsonStr = strFromU8(bytes);
  }

  const parsed = JSON.parse(jsonStr);
  const project: ProjectData = parsed.project || parsed;
  if (!project || !Array.isArray(project.slides) || project.slides.length === 0) {
    throw new Error('El archivo .luminaslide no contiene diapositivas válidas.');
  }
  return project;
}
