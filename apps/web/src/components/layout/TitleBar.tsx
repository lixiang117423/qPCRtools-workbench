import React from 'react';
import {
  Activity,
  BarChart3,
  Command,
  Compass,
  Download,
  FlaskConical,
  FolderOpen,
  Grid3X3,
  Languages,
  Moon,
  PanelLeft,
  PanelRight,
  Redo2,
  Save,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  Undo2,
  Upload,
} from 'lucide-react';
import { deserializeProject, serializeProject } from '@qpcrtools/core';
import { useWorkbenchStore, type WorkbenchView } from '../../store/workbenchStore';
import { openProjectJsonFile, saveTextFile } from '../../lib/platform';
import { t } from '../../i18n';

const VIEW_TABS: Array<{ id: WorkbenchView; key: string; Icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'plate', key: 'plate', Icon: Grid3X3 },
  { id: 'kinetics', key: 'kinetics', Icon: Activity },
  { id: 'standard_curve', key: 'standardCurve', Icon: TrendingUp },
  { id: 'ref_genes', key: 'refGenes', Icon: ShieldCheck },
  { id: 'expression', key: 'expression', Icon: BarChart3 },
  { id: 'design', key: 'design', Icon: Compass },
];

export const TitleBar: React.FC = () => {
  const project = useWorkbenchStore((s) => s.project);
  const dirty = useWorkbenchStore((s) => s.dirty);
  const activeView = useWorkbenchStore((s) => s.activeView);
  const theme = useWorkbenchStore((s) => s.theme);
  const locale = useWorkbenchStore((s) => s.locale);
  const leftOpen = useWorkbenchStore((s) => s.leftSidebarOpen);
  const rightOpen = useWorkbenchStore((s) => s.rightInspectorOpen);
  const aiCopilotOpen = useWorkbenchStore((s) => s.aiCopilotOpen);
  const aiSettings = useWorkbenchStore((s) => s.aiSettings);
  const canUndo = useWorkbenchStore((s) => s.undoStack.length > 0);
  const canRedo = useWorkbenchStore((s) => s.redoStack.length > 0);

  const setActiveView = useWorkbenchStore((s) => s.setActiveView);
  const toggleTheme = useWorkbenchStore((s) => s.toggleTheme);
  const toggleLocale = useWorkbenchStore((s) => s.toggleLocale);
  const setLeftOpen = useWorkbenchStore((s) => s.setLeftSidebarOpen);
  const setRightOpen = useWorkbenchStore((s) => s.setRightInspectorOpen);
  const setAiCopilotOpen = useWorkbenchStore((s) => s.setAiCopilotOpen);
  const setAiSettingsModalOpen = useWorkbenchStore((s) => s.setAiSettingsModalOpen);
  const setImportModalOpen = useWorkbenchStore((s) => s.setImportModalOpen);
  const setExportModalOpen = useWorkbenchStore((s) => s.setExportModalOpen);
  const setCommandPaletteOpen = useWorkbenchStore((s) => s.setCommandPaletteOpen);
  const loadProject = useWorkbenchStore((s) => s.loadProject);
  const markSaved = useWorkbenchStore((s) => s.markSaved);
  const showToast = useWorkbenchStore((s) => s.showToast);
  const undo = useWorkbenchStore((s) => s.undo);
  const redo = useWorkbenchStore((s) => s.redo);

  const handleSave = async () => {
    const safeName = project.name.replace(/[^\w.-]+/g, '_').slice(0, 48) || 'project';
    const ok = await saveTextFile(`${safeName}.qpcrproj`, serializeProject(project), 'application/json');
    if (ok) {
      markSaved();
      showToast(`Saved ${safeName}.qpcrproj`);
    }
  };

  const handleOpen = async () => {
    const file = await openProjectJsonFile();
    if (!file) return;
    try {
      const proj = deserializeProject(file.text);
      loadProject(proj);
    } catch (err) {
      showToast(`Failed to open project: ${(err as Error).message}`);
    }
  };

  return (
    <header
      className="h-12 shrink-0 flex items-center justify-between px-3 border-b select-none gap-2"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      {/* 左侧品牌与工程操作 */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={() => setLeftOpen(!leftOpen)}
          className="p-1.5 rounded-md hover:opacity-80 transition-colors"
          style={{ color: leftOpen ? 'var(--accent)' : 'var(--text-muted)' }}
          title="Toggle Sidebar"
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-1.5 pr-2 border-r" style={{ borderColor: 'var(--border-subtle)' }}>
          <span
            className="w-6 h-6 rounded-md flex items-center justify-center text-white shrink-0"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <FlaskConical className="w-3.5 h-3.5" />
          </span>
          <span className="font-semibold tracking-tight text-[15px] whitespace-nowrap">qPCRtools</span>
          <span
            className="text-xs font-medium px-1.5 py-0.5 rounded tabular-nums"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            2.5
          </span>
        </div>

        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[13px] font-medium truncate max-w-[190px]" title={project.name}>
            {project.name}
          </span>
          {dirty && (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: 'var(--warning)' }}
              title="Unsaved changes"
            />
          )}
        </div>

        <div className="flex items-center gap-0.5 ml-1">
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            className="p-1.5 rounded hover:opacity-80 disabled:opacity-30"
            title={`${t(locale, 'undo')} (⌘Z)`}
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            className="p-1.5 rounded hover:opacity-80 disabled:opacity-30"
            title={`${t(locale, 'redo')} (⇧⌘Z)`}
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 中央主视图分段切换 */}
      <nav
        className="flex items-center p-0.5 rounded-lg border"
        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        {VIEW_TABS.map(({ id, key, Icon }) => {
          const active = activeView === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveView(id)}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap"
              style={{
                backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                color: active ? 'var(--accent)' : 'var(--text-secondary)',
                boxShadow: active ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
              }}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t(locale, key)}</span>
            </button>
          );
        })}
      </nav>

      {/* 右侧快捷工具栏 */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={handleOpen}
          className="flex items-center gap-1 px-2 py-1 rounded-md text-xs border hover:opacity-90"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          title={t(locale, 'openProject')}
        >
          <FolderOpen className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleSave}
          className="flex items-center gap-1 px-2 py-1 rounded-md text-xs border hover:opacity-90"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          title={t(locale, 'saveProject')}
        >
          <Save className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setImportModalOpen(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[13px] font-medium border hover:opacity-90 whitespace-nowrap"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          <Upload className="w-3.5 h-3.5" />
          <span>{t(locale, 'importData')}</span>
        </button>
        <button
          type="button"
          onClick={() => setExportModalOpen(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[13px] font-medium text-white hover:opacity-90 whitespace-nowrap"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          <Download className="w-3.5 h-3.5" />
          <span>{t(locale, 'exportBundle')}</span>
        </button>

        <button
          type="button"
          onClick={() => setAiCopilotOpen(!aiCopilotOpen)}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border hover:opacity-90 whitespace-nowrap transition-colors"
          style={{
            backgroundColor: aiCopilotOpen ? 'var(--accent-soft)' : 'var(--bg-elevated)',
            borderColor: aiCopilotOpen ? 'var(--accent)' : 'var(--border-subtle)',
            color: aiCopilotOpen ? 'var(--accent)' : 'var(--text-primary)',
          }}
          title={`${t(locale, 'aiTitle')} (⌘J)`}
        >
          <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
          <span>{t(locale, 'aiToggleBtn')}</span>
          <span
            className="inline-block w-1.5 h-1.5 rounded-full"
            style={{
              backgroundColor: aiSettings?.configured ? 'var(--success)' : 'var(--text-muted)',
            }}
          />
        </button>

        <button
          type="button"
          onClick={() => setAiSettingsModalOpen(true)}
          className="p-1.5 rounded-md hover:opacity-80"
          style={{ color: 'var(--text-secondary)' }}
          title={t(locale, 'settingsModalTitle')}
        >
          <Settings className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="flex items-center gap-1 px-2 py-1.5 rounded-md text-xs border"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
          title="Command Palette (⌘K)"
        >
          <Command className="w-3 h-3" />
          <span>K</span>
        </button>

        <button
          type="button"
          onClick={toggleLocale}
          className="p-1.5 rounded-md hover:opacity-80"
          style={{ color: 'var(--text-secondary)' }}
          title="Switch Language (ZH/EN)"
        >
          <Languages className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          className="p-1.5 rounded-md hover:opacity-80"
          style={{ color: 'var(--text-secondary)' }}
          title="Toggle Theme"
        >
          {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => setRightOpen(!rightOpen)}
          className="p-1.5 rounded-md hover:opacity-80"
          style={{ color: rightOpen ? 'var(--accent)' : 'var(--text-muted)' }}
          title="Toggle Inspector"
        >
          <PanelRight className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
