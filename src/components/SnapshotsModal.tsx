import React, { useEffect, useState } from 'react';
import { Clock, History, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type { ProjectData, ProjectSnapshot } from '../types/studio';
import {
  createSnapshot,
  deleteSnapshot,
  loadSnapshots,
} from '../services/storage';

interface SnapshotsModalProps {
  project: ProjectData;
  onRestore: (project: ProjectData) => void;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const SnapshotsModal: React.FC<SnapshotsModalProps> = ({
  project,
  onRestore,
  onClose,
  onNotify,
}) => {
  const [snapshots, setSnapshots] = useState<ProjectSnapshot[]>([]);
  const [nameDraft, setNameDraft] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadSnapshots().then(setSnapshots).catch(() => {});
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const next = await createSnapshot(
        nameDraft.trim() || `Versión ${snapshots.length + 1}`,
        project
      );
      setSnapshots(next);
      setNameDraft('');
      onNotify('Versión guardada localmente', 'success');
    } catch {
      onNotify('No se pudo guardar la versión.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    const next = await deleteSnapshot(id);
    setSnapshots(next);
  };

  const handleRestore = (snap: ProjectSnapshot) => {
    onRestore(JSON.parse(JSON.stringify(snap.project)));
    onNotify(`Versión restaurada: ${snap.name}`, 'success');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#11141A] border border-white/[0.12] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#D4A853]" />
            <div>
              <h2 className="text-[15px] font-semibold text-[#F1F5F9]">
                Historial de Versiones (Snapshots)
              </h2>
              <p className="text-[11px] text-[#94A3B8]">
                Puntos de restauración locales guardados dentro de tu navegador
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/[0.08] text-[#94A3B8] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 border-b border-white/[0.08] bg-[#0E1117]/70 flex items-center gap-2">
          <input
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSave();
            }}
            placeholder="Nombre de versión (ej. Antes de cirugía OCR)"
            className="flex-1 h-9 rounded-lg bg-[#181C24] border border-white/[0.08] focus:border-[#D4A853]/60 px-3 text-[12px] text-[#F1F5F9] outline-none select-text"
          />
          <button
            id="btn-create-snapshot"
            onClick={handleSave}
            disabled={saving}
            className="studio-btn h-9 px-3.5 rounded-lg bg-[#D4A853] hover:bg-[#E3BA68] text-[12px] font-semibold text-[#090B0E] inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Guardar
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {snapshots.length === 0 ? (
            <div className="text-center py-8 text-[#64748B] text-[12px]">
              Aún no hay versiones guardadas. Crea un snapshot antes de hacer cambios importantes.
            </div>
          ) : (
            snapshots.map((snap) => (
              <div
                key={snap.id}
                className="rounded-xl bg-[#181C24] border border-white/[0.08] px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-[#F1F5F9] truncate">
                    {snap.name}
                  </div>
                  <div className="text-[10px] text-[#94A3B8] flex items-center gap-2 mt-0.5 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-2.5 h-2.5" />
                      {new Date(snap.createdAt).toLocaleString('es-ES', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <span>· {snap.slideCount} láminas</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => handleRestore(snap)}
                    className="studio-btn h-7 px-2.5 rounded-md bg-[#D4A853]/15 hover:bg-[#D4A853]/25 border border-[#D4A853]/40 text-[11px] font-medium text-[#E3BA68] inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Restaurar
                  </button>
                  <button
                    onClick={() => handleDelete(snap.id)}
                    className="p-1.5 rounded-md hover:bg-red-500/20 text-[#64748B] hover:text-red-400"
                    title="Eliminar snapshot"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
