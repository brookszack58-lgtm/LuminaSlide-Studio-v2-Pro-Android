import React, { useState } from 'react';
import { KeyRound, ShieldCheck, Wand2, X } from 'lucide-react';
import type { AISettings } from '../types/studio';

interface AISettingsModalProps {
  settings: AISettings;
  onSave: (next: AISettings) => void;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export const AISettingsModal: React.FC<AISettingsModalProps> = ({
  settings,
  onSave,
  onClose,
  onNotify,
}) => {
  const [draft, setDraft] = useState<AISettings>(settings);

  const handleSave = () => {
    onSave(draft);
    onNotify('Configuración de Borrado IA guardada localmente', 'success');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#11141A] border border-white/[0.12] rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wand2 className="w-4 h-4 text-[#D4A853]" />
            <h2 className="text-[15px] font-semibold text-[#F1F5F9]">
              Borrado Mágico con IA (Opcional)
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/[0.08] text-[#94A3B8] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-lg bg-[#181C24] border border-white/[0.08] p-3 flex items-start gap-2.5 text-[11px] text-[#CBD5E1]">
            <ShieldCheck className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Las herramientas <strong>Parche Inteligente</strong> y <strong>Tampón Clonador</strong> funcionan 100% gratis sin API Key. Solo necesitas esta configuración si deseas usar reconstrucción IA en fondos complejos. Tu clave se guarda únicamente en tu navegador.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Proveedor
            </label>
            <select
              value={draft.provider}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  provider: e.target.value as AISettings['provider'],
                }))
              }
              className="studio-select w-full h-9 rounded-lg px-3 text-[12px] outline-none"
            >
              <option value="gemini">Google Gemini (Imagen Edit)</option>
              <option value="openai">OpenAI (gpt-image-1)</option>
              <option value="stability">Stability AI (Inpaint)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] flex items-center gap-1.5">
              <KeyRound className="w-3 h-3" />
              API Key
            </label>
            <input
              type="password"
              value={draft.apiKey}
              onChange={(e) => setDraft((p) => ({ ...p, apiKey: e.target.value }))}
              placeholder="Pega tu clave aquí (opcional)"
              className="w-full h-9 rounded-lg bg-[#181C24] border border-white/[0.08] focus:border-[#D4A853]/60 px-3 text-[12px] text-[#F1F5F9] outline-none select-text"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Instrucción predeterminada
            </label>
            <textarea
              value={draft.defaultPrompt}
              onChange={(e) =>
                setDraft((p) => ({ ...p, defaultPrompt: e.target.value }))
              }
              rows={3}
              className="w-full rounded-lg bg-[#181C24] border border-white/[0.08] focus:border-[#D4A853]/60 p-2.5 text-[12px] text-[#F1F5F9] outline-none select-text resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              onClick={onClose}
              className="h-9 px-4 rounded-lg bg-[#181C24] hover:bg-[#202632] text-[12px] text-[#CBD5E1]"
            >
              Cancelar
            </button>
            <button
              onClick={handleSave}
              className="h-9 px-4 rounded-lg bg-[#D4A853] hover:bg-[#E3BA68] text-[12px] font-semibold text-[#090B0E]"
            >
              Guardar configuración
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
