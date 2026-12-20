import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useWorkbenchStore } from '../../store/workbenchStore';

export const CommandPalette: React.FC = () => {
  const open = useWorkbenchStore((s) => s.commandPaletteOpen);
  const setOpen = useWorkbenchStore((s) => s.setCommandPaletteOpen);
  const setActiveView = useWorkbenchStore((s) => s.setActiveView);
  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme);
  const toggleLocale = useWorkbenchStore((s) => s.toggleLocale);
  const setImportModalOpen = useWorkbenchStore((s) => s.setImportModalOpen);
  const setExportModalOpen = useWorkbenchStore((s) => s.setExportModalOpen);
  const setAiCopilotOpen = useWorkbenchStore((s) => s.setAiCopilotOpen);
  const setAiSettingsModalOpen = useWorkbenchStore((s) => s.setAiSettingsModalOpen);
  const syncEfficiencies = useWorkbenchStore((s) => s.syncStandardCurvesToLibrary);
  const loadDemoPreset = useWorkbenchStore((s) => s.loadDemoPreset);
  const saveSnapshot = useWorkbenchStore((s) => s.saveAnalysisSnapshot);

  const [query, setQuery] = useState('');

  const commands = useMemo(
    () => [
      { id: 'v_plate', label: 'View: Plate Canvas (96/384-well)', run: () => setActiveView('plate') },
      { id: 'v_sc', label: 'View: Standard Curves & Efficiency', run: () => setActiveView('standard_curve') },
      { id: 'v_ref', label: 'View: Reference Gene Stability (geNorm/NormFinder/BestKeeper)', run: () => setActiveView('ref_genes') },
      { id: 'v_exp', label: 'View: Expression & Statistical Results', run: () => setActiveView('expression') },
      { id: 'import', label: 'Import: Open Multi-Instrument Import Wizard', run: () => setImportModalOpen(true) },
      { id: 'export', label: 'Export: Open Publication Export Center', run: () => setExportModalOpen(true) },
      { id: 'ai_chat', label: 'AI: Toggle Grounded AI Q&A Copilot (⌘J)', run: () => setAiCopilotOpen(!useWorkbenchStore.getState().aiCopilotOpen) },
      { id: 'ai_settings', label: 'AI: Open AI Provider Settings', run: () => setAiSettingsModalOpen(true) },
      { id: 'sync_eff', label: 'Action: Sync Valid Standard Curve Efficiencies to Library', run: () => syncEfficiencies() },
      { id: 'snap', label: 'Action: Save Analysis Snapshot', run: () => saveSnapshot() },
      { id: 'demo_rice', label: 'Demo [96-well]: Rice Defense Dual-Plate (Pfaffl + Std Curve)', run: () => loadDemoPreset('rice_stress') },
      { id: 'demo_ddct', label: 'Demo [96-well]: Classic 2^-ΔΔCt Time-Course (0/24/48h)', run: () => loadDemoPreset('classic_ddct') },
      { id: 'demo_384', label: 'Demo [384-well]: Pathway Screening Dual-Plate (12 Genes × 4 Groups)', run: () => loadDemoPreset('high_throughput_384') },
      { id: 'demo_quad', label: 'Demo [384-well]: 4×96 Quadrant Full Plate (0/6/12/24h)', run: () => loadDemoPreset('quadrant_384') },
      { id: 'theme', label: 'Preferences: Toggle Light / Dark Theme', run: () => toggleTheme() },
      { id: 'lang', label: 'Preferences: Toggle Chinese / English UI', run: () => toggleLocale() },
    ],
    [setActiveView, setImportModalOpen, setExportModalOpen, setAiCopilotOpen, setAiSettingsModalOpen, syncEfficiencies, saveSnapshot, loadDemoPreset, toggleTheme, toggleLocale]
  );

  if (!open) return null;

  const filtered = commands.filter((c) => c.label.toLowerCase().includes(query.toLowerCase()));

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-24 bg-black/40 p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-xl border shadow-2xl overflow-hidden"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-3 py-2.5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <Search className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command..."
            className="flex-1 bg-transparent outline-none text-sm"
          />
        </div>
        <div className="max-h-72 overflow-y-auto p-1.5">
          {filtered.map((cmd) => (
            <button
              key={cmd.id}
              type="button"
              onClick={() => {
                cmd.run();
                setOpen(false);
                setQuery('');
              }}
              className="w-full text-left px-3 py-2.5 rounded-md text-[13px] hover:opacity-90 transition-colors"
              style={{ color: 'var(--text-primary)' }}
              onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-hover)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
            >
              {cmd.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
