import React, { useEffect } from 'react';
import { TitleBar } from './components/layout/TitleBar';
import { LeftSidebarRail } from './components/layout/LeftSidebarRail';
import { PlateView } from './components/plate/PlateView';
import { KineticsView } from './components/views/KineticsView';
import { StandardCurveView } from './components/views/StandardCurveView';
import { RefStabilityView } from './components/views/RefStabilityView';
import { ExpressionView } from './components/views/ExpressionView';
import { DesignBridgeView } from './components/views/DesignBridgeView';
import { RightInspectorPanel } from './components/inspector/RightInspectorPanel';
import { AiCopilotPanel } from './components/ai/AiCopilotPanel';
import { AiSettingsModal } from './components/ai/AiSettingsModal';
import { DiagnosticsBar } from './components/diagnostics/DiagnosticsBar';
import { ImportWizardModal } from './components/import/ImportWizardModal';
import { ExportBundleModal } from './components/export/ExportBundleModal';
import { CommandPalette } from './components/command/CommandPalette';
import { useWorkbenchStore } from './store/workbenchStore';

export const App: React.FC = () => {
  const activeView = useWorkbenchStore((s) => s.activeView);
  const leftOpen = useWorkbenchStore((s) => s.leftSidebarOpen);
  const rightOpen = useWorkbenchStore((s) => s.rightInspectorOpen);
  const aiCopilotOpen = useWorkbenchStore((s) => s.aiCopilotOpen);
  const aiPanelWidth = useWorkbenchStore((s) => s.aiPanelWidth);
  const aiPanelFloating = useWorkbenchStore((s) => s.aiPanelFloating);
  const toastMessage = useWorkbenchStore((s) => s.toastMessage);
  const showToast = useWorkbenchStore((s) => s.showToast);
  const setCommandPaletteOpen = useWorkbenchStore((s) => s.setCommandPaletteOpen);
  const setAiCopilotOpen = useWorkbenchStore((s) => s.setAiCopilotOpen);
  const setAiSettingsModalOpen = useWorkbenchStore((s) => s.setAiSettingsModalOpen);
  const hydrateAiSettings = useWorkbenchStore((s) => s.hydrateAiSettings);
  const undo = useWorkbenchStore((s) => s.undo);
  const redo = useWorkbenchStore((s) => s.redo);

  useEffect(() => {
    void hydrateAiSettings();
  }, [hydrateAiSettings]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(true);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setAiCopilotOpen(!useWorkbenchStore.getState().aiCopilotOpen);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) redo();
        else undo();
      } else if (e.key === 'Escape') {
        setCommandPaletteOpen(false);
        setAiSettingsModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCommandPaletteOpen, setAiCopilotOpen, setAiSettingsModalOpen, undo, redo]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => showToast(''), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage, showToast]);

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden">
      <TitleBar />
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {leftOpen && <LeftSidebarRail />}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {activeView === 'plate' && <PlateView />}
          {activeView === 'kinetics' && <KineticsView />}
          {activeView === 'standard_curve' && <StandardCurveView />}
          {activeView === 'ref_genes' && <RefStabilityView />}
          {activeView === 'expression' && <ExpressionView />}
          {activeView === 'design' && <DesignBridgeView />}
        </main>
        {rightOpen && <RightInspectorPanel />}
        {aiCopilotOpen && <AiCopilotPanel />}
      </div>
      <DiagnosticsBar />

      <ImportWizardModal />
      <ExportBundleModal />
      <CommandPalette />
      <AiSettingsModal />

      {toastMessage && (
        <div
          className="fixed bottom-11 z-50 px-3 py-2 rounded-lg text-xs font-medium text-white shadow-lg pointer-events-none"
          style={{
            backgroundColor: 'var(--accent)',
            right: aiCopilotOpen && !aiPanelFloating ? `${aiPanelWidth + 16}px` : '16px',
          }}
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
};
