import { create } from 'zustand';
import {
  analyzePlateKinetics,
  applyPerWellUpdates,
  calculateExpression,
  calculateStandardCurves,
  createDemoWorkbenchProject,
  DEFAULT_KINETICS_CONFIG,
  evaluateReferenceStability,
  runMiqeDiagnostics,
  type AiChatResponse,
  type AiInterpretResponse,
  type AiSettingsPublicView,
  type AiToolAction,
  type AnalysisConfig,
  type ChartStyleConfig,
  type DemoPresetId,
  type DiagnosticQuickFix,
  type ExpressionAnalysisResult,
  type KineticsConfig,
  type McmcQpcrImportedRow,
  type PlateData,
  type PlateKineticsReport,
  type QcDiagnostic,
  type QpcrProject,
  type RefStabilityReport,
  type StandardCurveConfig,
  type StandardCurveResult,
  type WellRecord,
} from '@qpcrtools/core';
import type { Locale } from '../i18n/index.js';
import {
  getAiSettingsPublicView,
  runGroundedAiBrief,
  runGroundedAiChat,
} from '../lib/aiBridge';

const AI_PANEL_LAYOUT_STORAGE_KEY = 'qpcrtools.ai.panel_layout.v1';

function readInitialAiPanelLayout(): { width: number; floating: boolean } {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(AI_PANEL_LAYOUT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { dockedWidth?: unknown; floating?: unknown };
        const w = typeof parsed.dockedWidth === 'number' && Number.isFinite(parsed.dockedWidth)
          ? Math.max(320, Math.min(960, Math.round(parsed.dockedWidth)))
          : 400;
        return { width: w, floating: Boolean(parsed.floating) };
      }
    }
  } catch {
    // 忽略隐私模式存储读取异常
  }
  return { width: 400, floating: false };
}

export interface AiChatTurnItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode?: AiChatResponse['mode'];
  providerUsed?: string;
  modelUsed?: string;
  citations?: AiChatResponse['citations'];
  suggestedQuestions?: string[];
  toolActions?: AiToolAction[];
  warning?: string | null;
}

export type WorkbenchView = 'plate' | 'kinetics' | 'standard_curve' | 'ref_genes' | 'expression' | 'design';
export type InspectorTab = 'method' | 'plot' | 'well';
export type ThemeMode = 'light' | 'dark';
export type PlateColorMode = 'cq' | 'group' | 'gene' | 'role';

export interface DerivedAnalysis {
  expressionPlate: PlateData | null;
  standardCurvePlate: PlateData | null;
  standardCurves: StandardCurveResult[];
  expressionResult: ExpressionAnalysisResult | null;
  refStability: RefStabilityReport | null;
  kineticsReport: PlateKineticsReport | null;
  diagnostics: QcDiagnostic[];
}

function computeDerived(project: QpcrProject): DerivedAnalysis {
  const expressionPlate =
    project.plates.find((p) => p.id === project.activeExpressionPlateId) ??
    project.plates.find((p) => p.kind === 'expression') ??
    null;
  const standardCurvePlate =
    project.plates.find((p) => p.id === project.activeStandardCurvePlateId) ??
    project.plates.find((p) => p.kind === 'standard_curve') ??
    null;

  const standardCurves = standardCurvePlate
    ? calculateStandardCurves(standardCurvePlate.wells, project.standardCurveConfig)
    : [];

  const allExpressionPlates = project.plates.filter((p) => p.kind === 'expression');
  const expressionResult = expressionPlate
    ? calculateExpression(expressionPlate.wells, project.analysisConfig, project.geneLibrary, {
        allExpressionPlates,
      })
    : null;

  const refStability = expressionPlate
    ? evaluateReferenceStability(expressionPlate.wells, project.geneLibrary, {
        useEfficiency: project.analysisConfig.refStabilityUseEfficiency ?? true,
      })
    : null;

  const hasRawCurves = Boolean(
    expressionPlate?.wells.some(
      (w) => (w.amplificationCurve?.cycles.length ?? 0) >= 7 || (w.meltCurve?.temperatures.length ?? 0) >= 5
    )
  );
  const kineticsReport =
    expressionPlate && hasRawCurves
      ? analyzePlateKinetics(expressionPlate.wells, project.kineticsConfig ?? DEFAULT_KINETICS_CONFIG)
      : null;

  const diagnostics = runMiqeDiagnostics({
    expressionPlate,
    standardCurvePlate,
    standardCurves,
    analysisConfig: project.analysisConfig,
    expressionResult,
  });

  return {
    expressionPlate,
    standardCurvePlate,
    standardCurves,
    expressionResult,
    refStability,
    kineticsReport,
    diagnostics,
  };
}

interface WorkbenchState {
  project: QpcrProject;
  derived: DerivedAnalysis;
  undoStack: QpcrProject[];
  redoStack: QpcrProject[];
  dirty: boolean;

  // UI 状态
  activeView: WorkbenchView;
  inspectorTab: InspectorTab;
  theme: ThemeMode;
  locale: Locale;
  leftSidebarOpen: boolean;
  rightInspectorOpen: boolean;
  diagnosticsExpanded: boolean;
  plateColorMode: PlateColorMode;
  selectedWellIds: string[];
  highlightedGene: string | null;

  // 弹窗与 AI 问答状态（严格与 QpcrProject 隔离，绝不写入 .qpcrproj）
  importModalOpen: boolean;
  exportModalOpen: boolean;
  commandPaletteOpen: boolean;
  aiCopilotOpen: boolean;
  aiPanelWidth: number;
  aiPanelFloating: boolean;
  aiSettingsModalOpen: boolean;
  aiSettings: AiSettingsPublicView | null;
  aiChatTurns: AiChatTurnItem[];
  aiChatLoading: boolean;
  aiBriefResult: AiInterpretResponse | null;
  aiBriefLoading: boolean;
  toastMessage: string | null;
  mcmcImportedRows: McmcQpcrImportedRow[];

  // Actions
  setActiveView: (view: WorkbenchView) => void;
  setInspectorTab: (tab: InspectorTab) => void;
  toggleTheme: () => void;
  toggleLocale: () => void;
  setLeftSidebarOpen: (open: boolean) => void;
  setRightInspectorOpen: (open: boolean) => void;
  setDiagnosticsExpanded: (open: boolean) => void;
  setPlateColorMode: (mode: PlateColorMode) => void;
  setSelectedWellIds: (ids: string[]) => void;
  toggleWellSelection: (id: string, multi: boolean) => void;
  setHighlightedGene: (gene: string | null) => void;
  setImportModalOpen: (open: boolean) => void;
  setExportModalOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setAiCopilotOpen: (open: boolean) => void;
  setAiPanelWidth: (width: number) => void;
  setAiPanelFloating: (floating: boolean) => void;
  setAiSettingsModalOpen: (open: boolean) => void;
  hydrateAiSettings: () => Promise<void>;
  setAiSettings: (settings: AiSettingsPublicView) => void;
  askAiQuestion: (question: string) => Promise<void>;
  refreshAiBrief: () => Promise<void>;
  clearAiChat: () => void;
  showToast: (msg: string) => void;
  setMcmcImportedRows: (rows: McmcQpcrImportedRow[]) => void;

  // 工程与数据变更（均进入 Undo 栈）
  loadProject: (project: QpcrProject) => void;
  loadDemoPreset: (preset: DemoPresetId) => void;
  renameProject: (name: string) => void;
  updateNotes: (notes: string) => void;
  setActivePlate: (plateId: string) => void;
  setPlateFormat: (plateId: string, format: 96 | 384) => void;
  addPlate: (plate: PlateData) => void;
  updateAnalysisConfig: (patch: Partial<AnalysisConfig>) => void;
  updateKineticsConfig: (patch: Partial<KineticsConfig>) => void;
  applyKineticsCqToPlate: () => void;
  syncKineticsEfficienciesToLibrary: () => void;
  updateStandardCurveConfig: (patch: Partial<StandardCurveConfig>) => void;
  updateChartStyle: (patch: Partial<ChartStyleConfig>) => void;
  updateWellsBatch: (plateId: string, wellIds: string[], patch: Partial<WellRecord>) => void;
  updateWellsIndividual: (plateId: string, updates: Record<string, Partial<WellRecord>>, toast?: string) => void;
  syncStandardCurvesToLibrary: () => void;
  saveAnalysisSnapshot: (label?: string) => void;
  restoreSnapshot: (snapshotId: string) => void;
  applyQuickFix: (fix: DiagnosticQuickFix) => void;
  markSaved: () => void;
  undo: () => void;
  redo: () => void;
}

const initialProject = createDemoWorkbenchProject('rice_stress');
const initialAiLayout = readInitialAiPanelLayout();

export const useWorkbenchStore = create<WorkbenchState>((set, get) => {
  const commitProject = (nextProject: QpcrProject, toast?: string) => {
    const prev = get().project;
    const updated: QpcrProject = { ...nextProject, updatedAt: new Date().toISOString() };
    set((s) => ({
      project: updated,
      derived: computeDerived(updated),
      undoStack: [...s.undoStack.slice(-29), prev],
      redoStack: [],
      dirty: true,
      toastMessage: toast ?? s.toastMessage,
    }));
  };

  return {
    project: initialProject,
    derived: computeDerived(initialProject),
    undoStack: [],
    redoStack: [],
    dirty: false,

    activeView: 'plate',
    inspectorTab: 'method',
    theme: 'light',
    locale: 'zh',
    leftSidebarOpen: true,
    rightInspectorOpen: true,
    diagnosticsExpanded: false,
    plateColorMode: 'cq',
    selectedWellIds: [],
    highlightedGene: null,

    importModalOpen: false,
    exportModalOpen: false,
    commandPaletteOpen: false,
    aiCopilotOpen: false,
    aiPanelWidth: initialAiLayout.width,
    aiPanelFloating: initialAiLayout.floating,
    aiSettingsModalOpen: false,
    aiSettings: null,
    aiChatTurns: [],
    aiChatLoading: false,
    aiBriefResult: null,
    aiBriefLoading: false,
    toastMessage: null,
    mcmcImportedRows: [],

    setActiveView: (activeView) => set({ activeView }),
    setInspectorTab: (inspectorTab) => set({ inspectorTab }),
    toggleTheme: () =>
      set((s) => {
        const next: ThemeMode = s.theme === 'light' ? 'dark' : 'light';
        document.documentElement.setAttribute('data-theme', next);
        return { theme: next };
      }),
    toggleLocale: () => set((s) => ({ locale: s.locale === 'zh' ? 'en' : 'zh' })),
    setLeftSidebarOpen: (leftSidebarOpen) => set({ leftSidebarOpen }),
    setRightInspectorOpen: (rightInspectorOpen) =>
      set((s) => ({
        rightInspectorOpen,
        aiCopilotOpen: rightInspectorOpen && !s.aiPanelFloating ? false : s.aiCopilotOpen,
      })),
    setAiCopilotOpen: (aiCopilotOpen) =>
      set((s) => ({
        aiCopilotOpen,
        rightInspectorOpen: aiCopilotOpen && !s.aiPanelFloating ? false : s.rightInspectorOpen,
      })),
    setAiPanelWidth: (width) =>
      set({
        aiPanelWidth: Math.max(320, Math.min(960, Math.round(width))),
      }),
    setAiPanelFloating: (aiPanelFloating) =>
      set((s) => ({
        aiPanelFloating,
        rightInspectorOpen: !aiPanelFloating && s.aiCopilotOpen ? false : s.rightInspectorOpen,
      })),
    setAiSettingsModalOpen: (aiSettingsModalOpen) => set({ aiSettingsModalOpen }),
    hydrateAiSettings: async () => {
      const view = await getAiSettingsPublicView();
      set({ aiSettings: view });
    },
    setAiSettings: (aiSettings) => set({ aiSettings }),
    clearAiChat: () => set({ aiChatTurns: [] }),
    askAiQuestion: async (question) => {
      const cleanQ = question.trim();
      if (!cleanQ || get().aiChatLoading) return;
      const { project, derived, activeView, locale, aiChatTurns } = get();
      const history = aiChatTurns.map((turn) => ({ role: turn.role, content: turn.content }));
      const userTurn: AiChatTurnItem = {
        id: `u_${Date.now()}`,
        role: 'user',
        content: cleanQ,
      };
      set((s) => ({ aiChatTurns: [...s.aiChatTurns, userTurn], aiChatLoading: true }));

      try {
        const resp = await runGroundedAiChat(
          {
            project,
            expressionPlate: derived.expressionPlate,
            standardCurvePlate: derived.standardCurvePlate,
            standardCurves: derived.standardCurves,
            expressionResult: derived.expressionResult,
            refStability: derived.refStability,
            kineticsReport: derived.kineticsReport,
            diagnostics: derived.diagnostics,
          },
          {
            question: cleanQ,
            scope: activeView,
            language: locale,
            history,
          }
        );

        const actions = get();
        if (resp.toolActions && resp.toolActions.length > 0) {
          for (const act of resp.toolActions) {
            if (act.tool === 'update_chart_style') {
              actions.updateChartStyle(act.patch);
            } else if (act.tool === 'update_analysis_config') {
              actions.updateAnalysisConfig(act.patch);
            } else if (act.tool === 'switch_view') {
              actions.setActiveView(act.view);
            }
          }
          actions.showToast(
            locale === 'en'
              ? 'Applied AI workbench adjustment (Cmd/Ctrl+Z to undo)'
              : '已应用 AI 调整指令（按 ⌘Z 可撤销）'
          );
        }

        const assistantTurn: AiChatTurnItem = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: resp.answer,
          mode: resp.mode,
          providerUsed: resp.providerUsed,
          modelUsed: resp.modelUsed,
          citations: resp.citations,
          suggestedQuestions: resp.suggestedQuestions,
          toolActions: resp.toolActions,
          warning: resp.warning,
        };
        set((s) => ({ aiChatTurns: [...s.aiChatTurns, assistantTurn], aiChatLoading: false }));
      } catch (err) {
        const errTurn: AiChatTurnItem = {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content: err instanceof Error ? err.message : String(err),
          mode: 'local_grounded_qa',
        };
        set((s) => ({ aiChatTurns: [...s.aiChatTurns, errTurn], aiChatLoading: false }));
      }
    },
    refreshAiBrief: async () => {
      if (get().aiBriefLoading) return;
      const { project, derived, activeView, locale } = get();
      set({ aiBriefLoading: true });
      try {
        const resp = await runGroundedAiBrief(
          {
            project,
            expressionPlate: derived.expressionPlate,
            standardCurvePlate: derived.standardCurvePlate,
            standardCurves: derived.standardCurves,
            expressionResult: derived.expressionResult,
            refStability: derived.refStability,
            kineticsReport: derived.kineticsReport,
            diagnostics: derived.diagnostics,
          },
          {
            scope: activeView,
            language: locale,
          }
        );
        set({ aiBriefResult: resp, aiBriefLoading: false });
      } catch {
        set({ aiBriefLoading: false });
      }
    },
    setDiagnosticsExpanded: (diagnosticsExpanded) => set({ diagnosticsExpanded }),
    setPlateColorMode: (plateColorMode) => set({ plateColorMode }),
    setSelectedWellIds: (selectedWellIds) => set({ selectedWellIds }),
    toggleWellSelection: (id, multi) =>
      set((s) => {
        if (!multi) return { selectedWellIds: [id], inspectorTab: 'well' };
        const exists = s.selectedWellIds.includes(id);
        return {
          selectedWellIds: exists
            ? s.selectedWellIds.filter((x) => x !== id)
            : [...s.selectedWellIds, id],
          inspectorTab: 'well',
        };
      }),
    setHighlightedGene: (highlightedGene) => set({ highlightedGene }),
    setImportModalOpen: (importModalOpen) => set({ importModalOpen }),
    setExportModalOpen: (exportModalOpen) => set({ exportModalOpen }),
    setMcmcImportedRows: (mcmcImportedRows) => set({ mcmcImportedRows }),
    setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
    showToast: (toastMessage) => set({ toastMessage }),

    loadProject: (project) =>
      set({
        project,
        derived: computeDerived(project),
        undoStack: [],
        redoStack: [],
        dirty: false,
        selectedWellIds: [],
        aiChatTurns: [],
        aiBriefResult: null,
        toastMessage: `Loaded project: ${project.name}`,
      }),

    loadDemoPreset: (preset) => {
      const proj = createDemoWorkbenchProject(preset);
      set({
        project: proj,
        derived: computeDerived(proj),
        undoStack: [],
        redoStack: [],
        dirty: false,
        selectedWellIds: [],
        aiChatTurns: [],
        aiBriefResult: null,
        toastMessage: `Loaded demo: ${proj.name}`,
      });
    },

    renameProject: (name) => commitProject({ ...get().project, name }),
    updateNotes: (notes) => commitProject({ ...get().project, notes }),

    setActivePlate: (plateId) => {
      const proj = get().project;
      const plate = proj.plates.find((p) => p.id === plateId);
      if (!plate) return;
      if (plate.kind === 'standard_curve') {
        commitProject({
          ...proj,
          activeStandardCurvePlateId: plate.id,
          standardCurveConfig: { ...proj.standardCurveConfig, plateId: plate.id },
        });
        set({ activeView: 'standard_curve', selectedWellIds: [] });
      } else {
        commitProject({ ...proj, activeExpressionPlateId: plate.id });
        set({ activeView: 'plate', selectedWellIds: [] });
      }
    },

    setPlateFormat: (plateId, format) => {
      const proj = get().project;
      const nextPlates = proj.plates.map((p) => (p.id === plateId ? { ...p, format } : p));
      commitProject({ ...proj, plates: nextPlates }, `Switched plate layout to ${format}-well`);
    },

    addPlate: (plate) => {
      const proj = get().project;
      const next: QpcrProject = {
        ...proj,
        plates: [...proj.plates, plate],
        activeExpressionPlateId:
          plate.kind === 'expression' ? plate.id : proj.activeExpressionPlateId,
        activeStandardCurvePlateId:
          plate.kind === 'standard_curve' ? plate.id : proj.activeStandardCurvePlateId,
        standardCurveConfig:
          plate.kind === 'standard_curve'
            ? { ...proj.standardCurveConfig, plateId: plate.id }
            : proj.standardCurveConfig,
      };
      commitProject(next, `Imported plate: ${plate.name} (${plate.wells.length} wells)`);
      set({ activeView: plate.kind === 'standard_curve' ? 'standard_curve' : 'plate' });
    },

    updateAnalysisConfig: (patch) => {
      const proj = get().project;
      commitProject({
        ...proj,
        analysisConfig: { ...proj.analysisConfig, ...patch },
      });
    },

    updateKineticsConfig: (patch) => {
      const proj = get().project;
      const cur = proj.kineticsConfig ?? DEFAULT_KINETICS_CONFIG;
      commitProject({
        ...proj,
        kineticsConfig: {
          ...cur,
          ...patch,
          limitingComponent: patch.limitingComponent
            ? { ...(cur.limitingComponent ?? DEFAULT_KINETICS_CONFIG.limitingComponent!), ...patch.limitingComponent }
            : cur.limitingComponent,
        },
      });
    },

    applyKineticsCqToPlate: () => {
      const { project, derived } = get();
      const plate = derived.expressionPlate;
      const kin = derived.kineticsReport;
      if (!plate || !kin) return;
      const useMelt = project.kineticsConfig?.enableMeltDeconvolution ?? false;
      const cqMap = new Map<string, number | null>();
      for (const kw of kin.wells) {
        const val = useMelt && kw.meltCorrectedCq !== null && kw.meltCorrectedCq !== undefined
          ? kw.meltCorrectedCq
          : kw.selectedCq;
        cqMap.set(`${kw.well}\x1f${kw.gene}`, val);
      }
      const nextPlates = project.plates.map((p) => {
        if (p.id !== plate.id) return p;
        return {
          ...p,
          wells: p.wells.map((w) => {
            const key = `${w.well}\x1f${w.gene}`;
            if (!cqMap.has(key)) return w;
            const nextCq = cqMap.get(key) ?? null;
            return { ...w, cq: nextCq, rawCqText: nextCq !== null ? nextCq.toFixed(4) : 'Undetermined' };
          }),
        };
      });
      commitProject({ ...project, plates: nextPlates }, 'Applied extracted kinetics Cq values to expression plate');
    },

    syncKineticsEfficienciesToLibrary: () => {
      const { project, derived } = get();
      const kin = derived.kineticsReport;
      if (!kin) return;
      const nextLib = { ...project.geneLibrary };
      let count = 0;
      for (const t of kin.byTarget) {
        if (t.meanEfficiency !== null && Number.isFinite(t.meanEfficiency) && t.meanEfficiency > 1) {
          nextLib[t.gene] = {
            ...(nextLib[t.gene] ?? { gene: t.gene }),
            gene: t.gene,
            amplificationFactor: t.meanEfficiency,
            efficiency: t.meanEfficiency - 1,
            source: 'imported',
            updatedAt: new Date().toISOString(),
          };
          count += 1;
        }
      }
      commitProject(
        { ...project, geneLibrary: nextLib },
        `Synced ${count} LinRegPCR target mean efficiencies to Gene Library`
      );
    },

    updateStandardCurveConfig: (patch) => {
      const proj = get().project;
      commitProject({
        ...proj,
        standardCurveConfig: { ...proj.standardCurveConfig, ...patch },
      });
    },

    updateChartStyle: (patch) => {
      const proj = get().project;
      commitProject({
        ...proj,
        chartStyle: { ...proj.chartStyle, ...patch },
      });
    },

    updateWellsBatch: (plateId, wellIds, patch) => {
      const proj = get().project;
      const idSet = new Set(wellIds);
      const nextPlates = proj.plates.map((p) => {
        if (p.id !== plateId) return p;
        return {
          ...p,
          wells: p.wells.map((w) => (idSet.has(w.well) ? { ...w, ...patch } : w)),
        };
      });
      commitProject({ ...proj, plates: nextPlates });
    },

    updateWellsIndividual: (plateId, updates, toast) => {
      const proj = get().project;
      const nextPlates = proj.plates.map((p) => {
        if (p.id !== plateId) return p;
        return {
          ...p,
          wells: applyPerWellUpdates(p.wells, updates, true),
        };
      });
      commitProject({ ...proj, plates: nextPlates }, toast);
    },

    syncStandardCurvesToLibrary: () => {
      const { project, derived } = get();
      const nextLib = { ...project.geneLibrary };
      let count = 0;
      for (const sc of derived.standardCurves) {
        if (!sc.passR2) continue;
        nextLib[sc.gene] = {
          gene: sc.gene,
          amplificationFactor: sc.amplificationFactor,
          efficiency: sc.efficiency,
          slope: sc.slope,
          intercept: sc.intercept,
          rSquared: sc.rSquared,
          pValue: sc.pValue,
          minCq: sc.minCq,
          maxCq: sc.maxCq,
          dilution: sc.dilution,
          source: 'standard_curve',
          updatedAt: new Date().toISOString(),
        };
        count += 1;
      }
      commitProject(
        { ...project, geneLibrary: nextLib },
        `Synced ${count} valid standard curve efficiencies to Gene Library`
      );
    },

    saveAnalysisSnapshot: (label) => {
      const { project, derived } = get();
      const res = derived.expressionResult;
      const sigCount = (res?.summary ?? []).filter(
        (r) => r.adjustedPValue !== null && r.adjustedPValue < project.analysisConfig.alpha
      ).length;
      const snap = {
        id: `snap_${Date.now()}`,
        createdAt: new Date().toISOString(),
        label:
          label ||
          `${project.analysisConfig.method} · ${project.analysisConfig.statMethod} (${project.analysisConfig.statScale})`,
        config: { ...project.analysisConfig },
        summaryCount: res?.summary.length ?? 0,
        significantCount: sigCount,
      };
      commitProject(
        { ...project, snapshots: [snap, ...project.snapshots].slice(0, 20) },
        `Saved snapshot: ${snap.label}`
      );
    },

    restoreSnapshot: (snapshotId) => {
      const proj = get().project;
      const snap = proj.snapshots.find((s) => s.id === snapshotId);
      if (!snap) return;
      commitProject(
        { ...proj, analysisConfig: { ...snap.config } },
        `Restored snapshot: ${snap.label}`
      );
    },

    applyQuickFix: (fix) => {
      const actions = get();
      if (fix.kind === 'exclude_wells') {
        actions.updateWellsBatch(fix.plateId, fix.wellIds, {
          excluded: true,
          excludeReason: fix.reason,
        });
        actions.showToast(`Excluded ${fix.wellIds.join(', ')}`);
      } else if (fix.kind === 'switch_method') {
        actions.updateAnalysisConfig({ method: fix.method });
        actions.showToast(`Switched method to ${fix.method}`);
      } else if (fix.kind === 'switch_stat_scale') {
        actions.updateAnalysisConfig({ statScale: fix.scale });
        actions.showToast(`Switched statistical scale to ${fix.scale}`);
      } else if (fix.kind === 'set_reference_genes') {
        actions.updateAnalysisConfig({ referenceGenes: fix.genes });
        actions.showToast(`Set reference genes: ${fix.genes.join(', ')}`);
      } else if (fix.kind === 'focus_wells') {
        set({
          activeView: 'plate',
          selectedWellIds: fix.wellIds,
          inspectorTab: 'well',
        });
      } else if (fix.kind === 'switch_undetermined_policy') {
        actions.updateAnalysisConfig({ undeterminedPolicy: fix.policy });
        actions.showToast(`Switched Undetermined policy to ${fix.policy}`);
      } else if (fix.kind === 'switch_stat_method') {
        actions.updateAnalysisConfig({ statMethod: fix.statMethod });
        actions.showToast(`Switched statistical test to ${fix.statMethod}`);
      } else if (fix.kind === 'switch_chart_style') {
        actions.updateChartStyle(fix.patch);
        actions.showToast('Updated chart style');
      } else if (fix.kind === 'switch_array_normalization') {
        actions.updateAnalysisConfig({ arrayNormalization: fix.mode });
        actions.showToast(`Switched normalization to ${fix.mode}`);
      }
    },

    markSaved: () => set({ dirty: false }),

    undo: () => {
      const { undoStack, project, redoStack } = get();
      if (undoStack.length === 0) return;
      const prev = undoStack[undoStack.length - 1];
      set({
        project: prev,
        derived: computeDerived(prev),
        undoStack: undoStack.slice(0, -1),
        redoStack: [...redoStack, project],
        dirty: true,
      });
    },

    redo: () => {
      const { redoStack, project, undoStack } = get();
      if (redoStack.length === 0) return;
      const next = redoStack[redoStack.length - 1];
      set({
        project: next,
        derived: computeDerived(next),
        redoStack: redoStack.slice(0, -1),
        undoStack: [...undoStack, project],
        dirty: true,
      });
    },
  };
});
