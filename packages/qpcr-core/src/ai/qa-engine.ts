import type {
  AnalysisConfig,
  ChartStyleConfig,
  ChartType,
  ColorPaletteId,
  ErrorBarType,
  PAdjustMethod,
  QuantMethod,
  SignificanceDisplay,
  StatScale,
  StatTestMethod,
} from '../types/index.js';
import {
  AiLlmClient,
  assertNoRawTracesOrSecrets,
  extractJsonObject,
  stripThinkingTags,
} from './client.js';
import { providerHasCredentials } from './providers.js';
import type {
  AiChatRequest,
  AiChatResponse,
  AiGroundedContext,
  AiHttpTransport,
  AiInterpretRequest,
  AiInterpretResponse,
  AiLanguage,
  AiPriorityGeneItem,
  AiPrivacyPolicy,
  AiProviderConfig,
  AiToolAction,
  AiWorkbenchViewScope,
  EvidenceCitation,
  QpcrAiWorkspaceInput,
} from './types.js';

function round(v: number | null | undefined, digits = 4): number | null {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  const p = 10 ** digits;
  return Math.round(v * p) / p;
}

function fmtNum(v: number | null | undefined, digits = 3): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'N/A';
  return v.toFixed(digits);
}

function fmtP(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'N/A';
  if (v < 0.0001) return v.toExponential(2);
  return v.toFixed(4);
}

const VALID_CHART_TYPES = new Set<ChartType>([
  'bar_points',
  'box_points',
  'violin_points',
  'heatmap_log2fc',
  'superplot',
  'violin_superplot',
  'volcano',
  'ref_transparency',
]);

const VALID_PALETTES = new Set<ColorPaletteId>([
  'okabe_ito',
  'hundred',
  'fifty',
  'twenty',
  'five',
  'one',
  'nature',
]);

const VALID_Y_SCALES = new Set<ChartStyleConfig['yScale']>(['linear', 'log2', 'log10']);
const VALID_ERROR_BARS = new Set<ErrorBarType>(['sd', 'se', 'ci95', 'none']);
const VALID_SIG_DISPLAY = new Set<SignificanceDisplay>(['stars', 'exact_p', 'letters', 'none']);

const VALID_QUANT_METHODS = new Set<QuantMethod>([
  'delta_ct',
  'delta_delta_ct',
  'pfaffl',
  'qbase_cnrq',
  'common_base_wdct',
  'rqpcr',
  'standard_curve_abs',
]);

const VALID_STAT_METHODS = new Set<StatTestMethod>([
  'welch_t',
  'student_t',
  'paired_t',
  'wilcoxon',
  'anova_tukey',
  'anova_dunnett',
  'kruskal_dunn',
  'ancova',
]);

const VALID_STAT_SCALES = new Set<StatScale>(['linear', 'log2_dct']);
const VALID_P_ADJUST = new Set<PAdjustMethod>(['holm', 'bh', 'bonferroni', 'none']);
const VALID_VIEWS = new Set<
  'plate' | 'kinetics' | 'standard_curve' | 'ref_genes' | 'expression' | 'design'
>(['plate', 'kinetics', 'standard_curve', 'ref_genes', 'expression', 'design']);

/** 校验并白名单过滤图表样式补丁 */
export function sanitizeChartPatch(raw: unknown): Partial<ChartStyleConfig> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const patch: Partial<ChartStyleConfig> = {};

  if (typeof obj.chartType === 'string' && VALID_CHART_TYPES.has(obj.chartType as ChartType)) {
    patch.chartType = obj.chartType as ChartType;
  }
  if (typeof obj.palette === 'string' && VALID_PALETTES.has(obj.palette as ColorPaletteId)) {
    patch.palette = obj.palette as ColorPaletteId;
  }
  if (
    typeof obj.yScale === 'string' &&
    VALID_Y_SCALES.has(obj.yScale as ChartStyleConfig['yScale'])
  ) {
    patch.yScale = obj.yScale as ChartStyleConfig['yScale'];
  }
  if (typeof obj.errorBar === 'string' && VALID_ERROR_BARS.has(obj.errorBar as ErrorBarType)) {
    patch.errorBar = obj.errorBar as ErrorBarType;
  }
  if (
    typeof obj.significanceDisplay === 'string' &&
    VALID_SIG_DISPLAY.has(obj.significanceDisplay as SignificanceDisplay)
  ) {
    patch.significanceDisplay = obj.significanceDisplay as SignificanceDisplay;
  }
  if (typeof obj.showPoints === 'boolean') {
    patch.showPoints = obj.showPoints;
  }
  if (
    typeof obj.legendPosition === 'string' &&
    ['top', 'right', 'bottom', 'none'].includes(obj.legendPosition)
  ) {
    patch.legendPosition = obj.legendPosition as ChartStyleConfig['legendPosition'];
  }
  return patch;
}

/** 校验并白名单过滤分析参数补丁 */
export function sanitizeAnalysisPatch(
  raw: unknown,
  allowedGenes?: Set<string>
): Partial<AnalysisConfig> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const patch: Partial<AnalysisConfig> = {};

  if (typeof obj.method === 'string' && VALID_QUANT_METHODS.has(obj.method as QuantMethod)) {
    patch.method = obj.method as QuantMethod;
  }
  if (
    typeof obj.statMethod === 'string' &&
    VALID_STAT_METHODS.has(obj.statMethod as StatTestMethod)
  ) {
    patch.statMethod = obj.statMethod as StatTestMethod;
  }
  if (typeof obj.statScale === 'string' && VALID_STAT_SCALES.has(obj.statScale as StatScale)) {
    patch.statScale = obj.statScale as StatScale;
  }
  if (
    typeof obj.pAdjustMethod === 'string' &&
    VALID_P_ADJUST.has(obj.pAdjustMethod as PAdjustMethod)
  ) {
    patch.pAdjustMethod = obj.pAdjustMethod as PAdjustMethod;
  }
  if (typeof obj.removeOutliers === 'boolean') {
    patch.removeOutliers = obj.removeOutliers;
  }
  if (Array.isArray(obj.referenceGenes)) {
    const cleanGenes = obj.referenceGenes
      .map((g) => String(g).trim())
      .filter((g) => g.length > 0 && (!allowedGenes || allowedGenes.has(g)));
    if (cleanGenes.length > 0) {
      patch.referenceGenes = cleanGenes;
    }
  }
  return patch;
}

function collectAllGeneNames(input: QpcrAiWorkspaceInput): string[] {
  const seen = new Set<string>();
  const add = (g?: string | null) => {
    const clean = (g ?? '').trim();
    if (clean) seen.add(clean);
  };
  for (const w of input.expressionPlate?.wells ?? []) add(w.gene);
  for (const sc of input.standardCurves) add(sc.gene);
  for (const row of input.expressionResult?.summary ?? []) add(row.gene);
  for (const ref of input.refStability?.genes ?? []) add(ref.gene);
  return Array.from(seen);
}

function collectAllGroupNames(input: QpcrAiWorkspaceInput): string[] {
  const seen = new Set<string>();
  for (const w of input.expressionPlate?.wells ?? []) {
    if (!w.excluded && w.role === 'unknown' && w.group.trim()) {
      seen.add(w.group.trim());
    }
  }
  for (const row of input.expressionResult?.summary ?? []) {
    if (row.group.trim()) seen.add(row.group.trim());
  }
  return Array.from(seen);
}

/** 组装完整项目结构化档案（严禁包含原始扩增/熔解荧光向量与 API 密钥） */
export function buildProjectDossier(
  input: QpcrAiWorkspaceInput,
  privacyPolicy: AiPrivacyPolicy = 'strict_summary'
): Record<string, unknown> {
  const {
    project,
    expressionPlate,
    standardCurvePlate,
    standardCurves,
    expressionResult,
    refStability,
    kineticsReport,
    diagnostics,
  } = input;

  const wells = expressionPlate?.wells ?? [];
  const roleCounts: Record<string, number> = {};
  let excludedCount = 0;
  let undeterminedCount = 0;
  const factor2Set = new Set<string>();
  const blockSet = new Set<string>();
  const excludedReasons: Record<string, number> = {};

  for (const w of wells) {
    roleCounts[w.role] = (roleCounts[w.role] ?? 0) + 1;
    if (w.excluded) {
      excludedCount += 1;
      const reason = (w.excludeReason || 'manual').trim();
      excludedReasons[reason] = (excludedReasons[reason] ?? 0) + 1;
    }
    if (w.cq === null && w.role === 'unknown' && !w.excluded) {
      undeterminedCount += 1;
    }
    if (w.factor2?.trim()) factor2Set.add(w.factor2.trim());
    if (w.blockId?.trim()) blockSet.add(w.blockId.trim());
  }

  const allGenes = collectAllGeneNames(input);
  const allGroups = collectAllGroupNames(input);

  const summaryRows = (expressionResult?.summary ?? []).map((r) => ({
    gene: r.gene,
    group: r.group,
    n: r.n,
    mean: round(r.mean, 4),
    sd: round(r.sd, 4),
    se: round(r.se, 4),
    median: round(r.median, 4),
    meanLog2: round(r.meanLog2, 4),
    rawPValue: round(r.rawPValue, 6),
    adjustedPValue: round(r.adjustedPValue, 6),
    significance: r.significance,
    letterGroup: r.letterGroup,
    effectSize: round(r.effectSize, 4),
  }));

  const alpha = project.analysisConfig.alpha;
  const controlGroup = expressionResult?.controlGroupUsed || project.analysisConfig.controlGroup;
  const nonControlRows = summaryRows.filter((r) => r.group !== controlGroup);
  const significantHits = nonControlRows.filter(
    (r) => r.adjustedPValue !== null && r.adjustedPValue < alpha
  );

  const topUpregulated = [...nonControlRows]
    .filter((r) => r.mean !== null)
    .sort((a, b) => (b.mean ?? 0) - (a.mean ?? 0))
    .slice(0, 8);

  const topDownregulated = [...nonControlRows]
    .filter((r) => r.mean !== null && (r.mean ?? 1) < 1)
    .sort((a, b) => (a.mean ?? 1) - (b.mean ?? 1))
    .slice(0, 8);

  const dossier: Record<string, unknown> = {
    project: {
      id: project.id,
      name: privacyPolicy === 'strict_summary' ? project.name : project.name,
      schemaVersion: project.schemaVersion,
      plateCount: project.plates.length,
      ...(privacyPolicy === 'standard_metadata' && project.notes.trim()
        ? { notesPreview: project.notes.trim().slice(0, 400) }
        : {}),
    },
    plateSummary: expressionPlate
      ? {
          name: expressionPlate.name,
          format: expressionPlate.format,
          instrument: expressionPlate.instrument,
          totalWells: wells.length,
          roleCounts,
          excludedCount,
          excludedReasons,
          undeterminedUnknownCount: undeterminedCount,
          genes: allGenes,
          groups: allGroups,
          factor2Levels: Array.from(factor2Set),
          blockCount: blockSet.size,
        }
      : null,
    standardCurvePlateSummary: standardCurvePlate
      ? {
          name: standardCurvePlate.name,
          format: standardCurvePlate.format,
          totalWells: standardCurvePlate.wells.length,
        }
      : null,
    analysisConfig: {
      method: project.analysisConfig.method,
      referenceGenes: project.analysisConfig.referenceGenes,
      controlGroup: project.analysisConfig.controlGroup,
      statMethod: project.analysisConfig.statMethod,
      statScale: project.analysisConfig.statScale,
      pAdjustMethod: project.analysisConfig.pAdjustMethod,
      alpha: project.analysisConfig.alpha,
      removeOutliers: project.analysisConfig.removeOutliers,
      techRepAggregation: project.analysisConfig.techRepAggregation,
      techRepSdThreshold: project.analysisConfig.techRepSdThreshold,
      undeterminedPolicy: project.analysisConfig.undeterminedPolicy,
      arrayNormalization: project.analysisConfig.arrayNormalization ?? 'reference_genes',
      enableIrcCalibration: Boolean(project.analysisConfig.enableIrcCalibration),
    },
    chartStyle: {
      chartType: project.chartStyle.chartType,
      yScale: project.chartStyle.yScale,
      errorBar: project.chartStyle.errorBar,
      palette: project.chartStyle.palette,
      significanceDisplay: project.chartStyle.significanceDisplay,
    },
    geneLibrary: Object.values(project.geneLibrary).map((g) => ({
      gene: g.gene,
      efficiencyPct: round(g.efficiency * 100, 2),
      amplificationFactor: round(g.amplificationFactor, 4),
      rSquared: round(g.rSquared, 4),
      source: g.source,
    })),
    standardCurves: standardCurves.map((sc) => ({
      gene: sc.gene,
      slope: round(sc.slope, 4),
      intercept: round(sc.intercept, 4),
      rSquared: round(sc.rSquared, 5),
      efficiencyPct: round(sc.efficiency * 100, 2),
      amplificationFactor: round(sc.amplificationFactor, 4),
      minCq: round(sc.minCq, 2),
      maxCq: round(sc.maxCq, 2),
      dilution: sc.dilution,
      passEfficiency: sc.passEfficiency,
      passR2: sc.passR2,
      regressionMode: sc.regressionMode ?? 'ols',
      quadraticPValue: round(sc.quadraticPValue, 5),
      lod: round(sc.lod, 4),
      loqLow: round(sc.loqLow, 4),
      loqHigh: round(sc.loqHigh, 4),
      dynamicRangeLogs: round(sc.dynamicRangeLogs, 2),
    })),
    refStability: refStability
      ? {
          efficiencyAware: refStability.efficiencyAware,
          recommendedPair: refStability.recommendedPair,
          normFinderBestSingle: refStability.normFinderBestSingle,
          normFinderBestPair: refStability.normFinderBestPair,
          normFinderBestPairStability: round(refStability.normFinderBestPairStability, 4),
          genes: refStability.genes.map((g) => ({
            gene: g.gene,
            comprehensiveRank: g.comprehensiveRank,
            comprehensiveGeoMeanRank: round(g.comprehensiveGeoMeanRank, 3),
            geNormM: round(g.geNormM, 4),
            geNormRank: g.geNormRank,
            normFinderStability: round(g.normFinderStability, 4),
            normFinderRank: g.normFinderRank,
            bestKeeperSd: round(g.bestKeeperSd, 4),
            bestKeeperCv: round(g.bestKeeperCv, 3),
            bestKeeperR: round(g.bestKeeperR, 4),
            deltaCtMeanSd: round(g.deltaCtMeanSd, 4),
          })),
        }
      : null,
    kineticsSummary: kineticsReport
      ? {
          hasNegativeRawSignal: kineticsReport.hasNegativeRawSignal,
          warnings: kineticsReport.warnings,
          byTarget: kineticsReport.byTarget.map((t) => ({
            gene: t.gene,
            nTotal: t.nTotal,
            nPositive: t.nPositive,
            nHook: t.nHook,
            nOutliers: t.nOutliers,
            meanEfficiency: round(t.meanEfficiency, 4),
            sdEfficiency: round(t.sdEfficiency, 4),
            cvEfficiency: round(t.cvEfficiency, 4),
            meanTm: round(t.meanTm, 2),
          })),
          flaggedWells: kineticsReport.wells
            .filter(
              (w) =>
                w.isHookEffect ||
                w.isKineticOutlier ||
                w.ampStatus !== 'positive' ||
                (w.meltPeaks && w.meltPeaks.length > 1)
            )
            .slice(0, 40)
            .map((w) => ({
              well: w.well,
              gene: w.gene,
              group: w.group,
              ampStatus: w.ampStatus,
              selectedCq: round(w.selectedCq, 3),
              isHookEffect: w.isHookEffect,
              isKineticOutlier: w.isKineticOutlier,
              meltPeakTms: (w.meltPeaks ?? []).map((p) => round(p.tm, 2)),
            })),
        }
      : null,
    expression: expressionResult
      ? {
          method: expressionResult.method,
          statMethod: expressionResult.statMethod,
          statScale: expressionResult.statScale,
          pAdjustMethod: expressionResult.pAdjustMethod,
          referenceGenesUsed: expressionResult.referenceGenesUsed,
          controlGroupUsed: expressionResult.controlGroupUsed,
          efficienciesUsed: expressionResult.efficienciesUsed,
          excludedWellsCount: expressionResult.excludedWellsCount,
          imputedWellsCount: expressionResult.imputedWellsCount ?? 0,
          warnings: expressionResult.warnings,
          summaryRowCount: summaryRows.length,
          significantHitCount: significantHits.length,
          summaryRows: summaryRows.slice(0, 120),
          topUpregulated,
          topDownregulated,
          pairwiseStats: expressionResult.pairwiseStats.slice(0, 120).map((p) => ({
            gene: p.gene,
            group1: p.group1,
            group2: p.group2,
            testName: p.testName,
            statScale: p.statScale,
            statistic: round(p.statistic, 4),
            df: round(p.df, 2),
            rawPValue: round(p.rawPValue, 6),
            adjustedPValue: round(p.adjustedPValue, 6),
            significance: p.significance,
            effectSize: round(p.effectSize, 4),
          })),
          anovaOverall: Object.fromEntries(
            Object.entries(expressionResult.anovaOverall).map(([gene, a]) => [
              gene,
              {
                F: round(a.statistic, 4),
                df1: a.df1,
                df2: a.df2,
                pValue: round(a.pValue, 6),
              },
            ])
          ),
          assumptionChecks: expressionResult.assumptionChecks
            ? Object.fromEntries(
                Object.entries(expressionResult.assumptionChecks).map(([gene, c]) => [
                  gene,
                  {
                    allNormal: c.allNormal,
                    equalVariance: c.equalVariance,
                    levenePValue: round(c.levenePValue, 5),
                    recommendedMethod: c.recommendedMethod,
                    rationale: c.rationale,
                  },
                ])
              )
            : undefined,
          twoWayAnova: expressionResult.twoWayAnova
            ? Object.fromEntries(
                Object.entries(expressionResult.twoWayAnova).map(([gene, tw]) => [
                  gene,
                  {
                    factor1Name: tw.factor1Name,
                    factor2Name: tw.factor2Name,
                    pFactor1: round(tw.pFactor1, 6),
                    pFactor2: round(tw.pFactor2, 6),
                    pInteraction: round(tw.pInteraction, 6),
                    rSquared: round(tw.rSquared, 4),
                  },
                ])
              )
            : undefined,
          lmmResults: expressionResult.lmmResults
            ? Object.fromEntries(
                Object.entries(expressionResult.lmmResults).map(([gene, lm]) => [
                  gene,
                  {
                    controlGroup: lm.controlGroup,
                    icc: round(lm.icc, 4),
                    nBlocks: lm.nBlocks,
                    nObs: lm.nObs,
                    converged: lm.converged,
                    fixedEffects: lm.fixedEffects.map((fe) => ({
                      group: fe.group,
                      estimate: round(fe.estimate, 4),
                      se: round(fe.se, 4),
                      pValue: round(fe.pValue, 6),
                    })),
                  },
                ])
              )
            : undefined,
          ...(privacyPolicy === 'standard_metadata'
            ? {
                bioRepSampleCount: expressionResult.bioReps.length,
                outlierBioReps: expressionResult.bioReps
                  .filter((b) => b.isOutlier)
                  .map((b) => ({
                    gene: b.gene,
                    group: b.group,
                    bioRep: b.bioRep,
                    meanCq: round(b.meanCq, 3),
                    expression: round(b.expression, 4),
                  })),
              }
            : {}),
        }
      : null,
    diagnostics: diagnostics.map((d) => ({
      code: d.code,
      severity: d.severity,
      title: d.title,
      message: d.message,
      affectedGenes: d.affectedGenes ?? [],
      affectedWellCount: d.affectedWellIds?.length ?? 0,
      quickFixLabel: d.quickFix?.label ?? null,
    })),
  };

  assertNoRawTracesOrSecrets(dossier);
  return dossier;
}

/** 组装发给 AI 的零幻觉事实上下文（含关键统计锚点与 MIQE 护栏预警） */
export function assembleGroundedContext(
  input: QpcrAiWorkspaceInput,
  scope: AiWorkbenchViewScope = 'global',
  privacyPolicy: AiPrivacyPolicy = 'strict_summary'
): AiGroundedContext {
  const citations: EvidenceCitation[] = [];
  const addCit = (
    refId: string,
    module: string,
    label: string,
    value: string | number | boolean
  ) => {
    if (!citations.some((c) => c.refId === refId)) {
      citations.push({ refId, module, label, value });
    }
  };

  const allGenes = collectAllGeneNames(input);
  const allGroups = collectAllGroupNames(input);
  const wellCount = input.expressionPlate?.wells.length ?? 0;

  addCit('plate.genes', 'plate', 'Genes', allGenes.length);
  addCit('plate.groups', 'plate', 'Groups', allGroups.length);
  addCit('plate.wells', 'plate', 'Wells', wellCount);

  if (input.expressionResult) {
    const exp = input.expressionResult;
    const sigCount = exp.summary.filter(
      (r) =>
        r.group !== exp.controlGroupUsed &&
        r.adjustedPValue !== null &&
        r.adjustedPValue < input.project.analysisConfig.alpha
    ).length;
    addCit('exp.method', 'expression', 'Method', exp.method);
    addCit('exp.sig_hits', 'expression', 'Significant hits', sigCount);
  }

  if (input.refStability?.recommendedPair.length) {
    addCit(
      'ref.pair',
      'ref_genes',
      'Recommended Ref',
      input.refStability.recommendedPair.join(' + ')
    );
  }

  if (input.standardCurves.length > 0) {
    const passed = input.standardCurves.filter((s) => s.passEfficiency && s.passR2).length;
    addCit(
      'sc.pass',
      'standard_curve',
      'Std Curve Pass',
      `${passed}/${input.standardCurves.length}`
    );
  }

  const errWarn = input.diagnostics.filter((d) => d.severity === 'error' || d.severity === 'warning');
  addCit('qc.alerts', 'diagnostics', 'MIQE Alerts', errWarn.length);

  const facts: Record<string, unknown> = {
    geneCount: allGenes.length,
    genes: allGenes,
    groupCount: allGroups.length,
    groups: allGroups,
    plateFormat: input.expressionPlate?.format ?? null,
    quantMethod: input.project.analysisConfig.method,
    statMethod: input.project.analysisConfig.statMethod,
    statScale: input.project.analysisConfig.statScale,
    pAdjustMethod: input.project.analysisConfig.pAdjustMethod,
    referenceGenes: input.project.analysisConfig.referenceGenes,
    controlGroup: input.project.analysisConfig.controlGroup,
    standardCurveCount: input.standardCurves.length,
    recommendedRefPair: input.refStability?.recommendedPair ?? [],
    kineticsAvailable: Boolean(input.kineticsReport),
    diagnosticErrors: input.diagnostics.filter((d) => d.severity === 'error').length,
    diagnosticWarnings: input.diagnostics.filter((d) => d.severity === 'warning').length,
  };

  return {
    projectId: input.project.id,
    projectName: input.project.name,
    scope,
    privacyPolicy,
    facts,
    citations,
    guardrailWarnings: errWarn.map((d) => `[${d.severity.toUpperCase()}] ${d.title}: ${d.message}`),
    generatedAt: new Date().toISOString(),
  };
}

type QaIntent =
  | 'overview'
  | 'expression'
  | 'gene_detail'
  | 'well_detail'
  | 'ref_stability'
  | 'standard_curve'
  | 'qc_miqe'
  | 'stats_method'
  | 'kinetics_melt'
  | 'action';

export interface RetrievedEvidenceBundle {
  intents: QaIntent[];
  mentionedGenes: string[];
  mentionedGroups: string[];
  mentionedWells: string[];
  matchedGenes: Array<Record<string, unknown>>;
  citations: EvidenceCitation[];
  evidence: Record<string, unknown>;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findMentionedGenes(question: string, allGenes: string[]): string[] {
  const matched: string[] = [];
  const qLower = question.toLowerCase();
  // 先长后短匹配，避免子串误判
  const sorted = [...allGenes].sort((a, b) => b.length - a.length);
  for (const gene of sorted) {
    const gLower = gene.toLowerCase();
    if (!gLower) continue;
    const re = new RegExp(`(?:^|[^a-z0-9_])${escapeRegex(gLower)}(?:$|[^a-z0-9_])`, 'i');
    if (re.test(question) || (gLower.length >= 4 && qLower.includes(gLower))) {
      matched.push(gene);
    }
  }
  return matched;
}

function findMentionedWells(question: string): string[] {
  const matches = question.match(/\b([A-P])(0?[1-9]|1[0-9]|2[0-4])\b/gi) ?? [];
  const norm = new Set<string>();
  for (const m of matches) {
    const row = m[0].toUpperCase();
    const col = Number.parseInt(m.slice(1), 10);
    if (Number.isFinite(col) && col >= 1 && col <= 24) {
      norm.add(`${row}${String(col).padStart(2, '0')}`);
    }
  }
  return Array.from(norm);
}

function detectIntents(
  question: string,
  mentionedGenes: string[],
  mentionedWells: string[]
): QaIntent[] {
  const q = question.toLowerCase();
  const intents: QaIntent[] = [];

  if (mentionedGenes.length > 0) intents.push('gene_detail');
  if (mentionedWells.length > 0) intents.push('well_detail');

  if (
    /(显著|上调|下调|倍数|表达量|表达变化|最高|最低|fold|upregulat|downregulat|expression|significant|top\s*gene|differential|p\s*值|pvalue|p-value)/i.test(
      q
    )
  ) {
    intents.push('expression');
  }
  if (/(内参|稳定|genorm|normfinder|bestkeeper|reference\s*gene|housekeeping|ref\s*gene)/i.test(q)) {
    intents.push('ref_stability');
  }
  if (
    /(标准曲线|标曲|扩增效率|效率|斜率|slope|r2|r²|r\^2|efficiency|lod|loq|standard\s*curve|linearity|非线性)/i.test(
      q
    )
  ) {
    intents.push('standard_curve');
  }
  if (
    /(质控|miqe|预警|警告|报错|异常|ntc|污染|离群|outlier|排除|undetermined|未检出|重复sd|tech\s*rep|diagnostic|warning|error)/i.test(
      q
    )
  ) {
    intents.push('qc_miqe');
  }
  if (
    /(统计|检验|正态|方差齐|statistical|assumption|normalit|homoscedast|variance|shapiro|levene|anova|welch|wilcoxon|kruskal|ancova|lmm|混合模型|双因素|校正|holm|bh|fdr|bonferroni|log2|尺度|scale|method|算法|pfaffl|ddct|qbase)/i.test(
      q
    )
  ) {
    intents.push('stats_method');
  }
  if (/(荧光|动力学|熔解|tm|melt|linreg|hook|richard|cy0|kinetics|扩增曲线)/i.test(q)) {
    intents.push('kinetics_melt');
  }
  if (
    /(一共|总共|多少|概览|总结|汇总|几个基因|几组|几孔|overview|summary|how many|total|list all)/i.test(
      q
    )
  ) {
    intents.push('overview');
  }

  if (intents.length === 0) intents.push('overview');
  return Array.from(new Set(intents));
}

/** 从自然语言指令中推断安全的 Workbench 控图/切方法操作 */
export function inferWorkbenchActions(
  question: string,
  input: QpcrAiWorkspaceInput
): AiToolAction[] {
  const q = question.toLowerCase();
  const hasActionVerb =
    /(切换|改用|改为|换成|改成|设为|使用|采用|调整|打开|跳转|显示为|变成|switch|change|use|set|apply|show|plot as|convert to)/i.test(
      q
    );
  if (!hasActionVerb) return [];

  const actions: AiToolAction[] = [];
  const chartPatch: Partial<ChartStyleConfig> = {};
  const analysisPatch: Partial<AnalysisConfig> = {};

  // 图表类型
  if (/violin\s*superplot|小提琴.*superplot/i.test(q)) {
    chartPatch.chartType = 'violin_superplot';
  } else if (/superplot|超级图/i.test(q)) {
    chartPatch.chartType = 'superplot';
  } else if (/violin|小提琴/i.test(q)) {
    chartPatch.chartType = 'violin_points';
  } else if (/box\s*plot|箱线图|箱型图/i.test(q)) {
    chartPatch.chartType = 'box_points';
  } else if (/bar\s*plot|柱状图/i.test(q)) {
    chartPatch.chartType = 'bar_points';
  } else if (/volcano|火山图/i.test(q)) {
    chartPatch.chartType = 'volcano';
  } else if (/heatmap|热图/i.test(q)) {
    chartPatch.chartType = 'heatmap_log2fc';
  } else if (/ref.*transparen|内参透明/i.test(q)) {
    chartPatch.chartType = 'ref_transparency';
  }

  // 配色
  if (/nature\s*配色|nature\s*palette|自然配色|换成\s*nature|用\s*nature/i.test(q)) {
    chartPatch.palette = 'nature';
  } else if (/okabe[\s-]*ito|色盲友好/i.test(q)) {
    chartPatch.palette = 'okabe_ito';
  } else if (/fifty|绿色配色|plant.*green/i.test(q)) {
    chartPatch.palette = 'fifty';
  } else if (/hundred|红色配色/i.test(q)) {
    chartPatch.palette = 'hundred';
  }

  // 坐标轴尺度
  if (/(log2|对数)\s*(纵轴|y轴|y-axis|scale)/i.test(q) || /(纵轴|y轴|y-axis).*(log2|对数)/i.test(q)) {
    chartPatch.yScale = 'log2';
  } else if (/(log10)\s*(纵轴|y轴|y-axis|scale)/i.test(q) || /(纵轴|y轴|y-axis).*(log10)/i.test(q)) {
    chartPatch.yScale = 'log10';
  } else if (/(线性|linear)\s*(纵轴|y轴|y-axis|scale)/i.test(q)) {
    chartPatch.yScale = 'linear';
  }

  // 显著性标注
  if (/字母标注|cld|compact\s*letter|letters/i.test(q)) {
    chartPatch.significanceDisplay = 'letters';
  } else if (/精确\s*p|exact\s*p/i.test(q)) {
    chartPatch.significanceDisplay = 'exact_p';
  } else if (/星号|stars/i.test(q)) {
    chartPatch.significanceDisplay = 'stars';
  }

  // 误差棒
  if (/95%\s*ci|ci95|置信区间/i.test(q)) {
    chartPatch.errorBar = 'ci95';
  } else if (/\bsem\b|\bse\b|标准误/i.test(q)) {
    chartPatch.errorBar = 'se';
  } else if (/\bsd\b|标准差/i.test(q)) {
    chartPatch.errorBar = 'sd';
  }

  // 定量方法
  if (/\bpfaffl\b/i.test(q)) {
    analysisPatch.method = 'pfaffl';
  } else if (/\bqbase\b|\bcnrq\b/i.test(q)) {
    analysisPatch.method = 'qbase_cnrq';
  } else if (/common\s*base|wdct/i.test(q)) {
    analysisPatch.method = 'common_base_wdct';
  } else if (/\brqpcr\b/i.test(q)) {
    analysisPatch.method = 'rqpcr';
  } else if (/2\^-?ddct|ΔΔct|ddct/i.test(q)) {
    analysisPatch.method = 'delta_delta_ct';
  }

  // 统计检验与校正
  if (/wilcoxon|mann[\s-]*whitney/i.test(q)) {
    analysisPatch.statMethod = 'wilcoxon';
  } else if (/kruskal|dunn/i.test(q)) {
    analysisPatch.statMethod = 'kruskal_dunn';
  } else if (/dunnett/i.test(q)) {
    analysisPatch.statMethod = 'anova_dunnett';
  } else if (/tukey/i.test(q)) {
    analysisPatch.statMethod = 'anova_tukey';
  } else if (/welch/i.test(q)) {
    analysisPatch.statMethod = 'welch_t';
  } else if (/ancova/i.test(q)) {
    analysisPatch.statMethod = 'ancova';
  }

  if (/\bfdr\b|\bbh\b|benjamini/i.test(q)) {
    analysisPatch.pAdjustMethod = 'bh';
  } else if (/bonferroni/i.test(q)) {
    analysisPatch.pAdjustMethod = 'bonferroni';
  } else if (/holm/i.test(q)) {
    analysisPatch.pAdjustMethod = 'holm';
  }

  if (/log2_dct|log2\s*检验尺度|对数尺度检验/i.test(q)) {
    analysisPatch.statScale = 'log2_dct';
  }

  // 采用推荐内参
  if (
    /(采用|使用|应用|设为|切换).*(推荐内参|最佳内参|recommended\s*ref)/i.test(q) &&
    input.refStability?.recommendedPair.length
  ) {
    analysisPatch.referenceGenes = [...input.refStability.recommendedPair];
  }

  if (Object.keys(chartPatch).length > 0) {
    actions.push({ tool: 'update_chart_style', patch: chartPatch });
  }
  if (Object.keys(analysisPatch).length > 0) {
    actions.push({ tool: 'update_analysis_config', patch: analysisPatch });
  }
  return actions;
}

/** 面向当前问题定向检索基因、孔位、检验与质控证据 */
export function buildRetrievedEvidence(
  question: string,
  input: QpcrAiWorkspaceInput,
  context: AiGroundedContext
): RetrievedEvidenceBundle {
  const allGenes = collectAllGeneNames(input);
  const allGroups = collectAllGroupNames(input);
  const mentionedGenes = findMentionedGenes(question, allGenes);
  const mentionedGroups = allGroups.filter((g) => question.toLowerCase().includes(g.toLowerCase()));
  const mentionedWells = findMentionedWells(question);
  const intents = detectIntents(question, mentionedGenes, mentionedWells);

  const citations: EvidenceCitation[] = [...context.citations.slice(0, 3)];
  const addCit = (
    refId: string,
    module: string,
    label: string,
    value: string | number | boolean
  ) => {
    if (!citations.some((c) => c.refId === refId)) {
      citations.push({ refId, module, label, value });
    }
  };

  const matchedGenes: Array<Record<string, unknown>> = [];
  for (const gene of mentionedGenes.slice(0, 8)) {
    const sc = input.standardCurves.find((s) => s.gene === gene);
    const ref = input.refStability?.genes.find((r) => r.gene === gene);
    const expRows = (input.expressionResult?.summary ?? []).filter((r) => r.gene === gene);
    const pairs = (input.expressionResult?.pairwiseStats ?? []).filter((p) => p.gene === gene);
    const lib = input.project.geneLibrary[gene];
    const assumption = input.expressionResult?.assumptionChecks?.[gene];
    const geneWells = (input.expressionPlate?.wells ?? []).filter(
      (w) => w.gene === gene && !w.excluded && w.cq !== null
    );
    const meanCq =
      geneWells.length > 0
        ? geneWells.reduce((acc, w) => acc + (w.cq ?? 0), 0) / geneWells.length
        : null;

    matchedGenes.push({
      gene,
      wellCount: geneWells.length,
      meanCq: round(meanCq, 3),
      efficiencyPct: sc
        ? round(sc.efficiency * 100, 2)
        : lib
          ? round(lib.efficiency * 100, 2)
          : 100,
      standardCurveR2: sc ? round(sc.rSquared, 5) : null,
      refStability: ref
        ? {
            comprehensiveRank: ref.comprehensiveRank,
            geNormM: round(ref.geNormM, 4),
            normFinderStability: round(ref.normFinderStability, 4),
            bestKeeperSd: round(ref.bestKeeperSd, 4),
          }
        : null,
      groupSummary: expRows.map((r) => ({
        group: r.group,
        n: r.n,
        mean: round(r.mean, 4),
        sd: round(r.sd, 4),
        adjustedPValue: round(r.adjustedPValue, 6),
        significance: r.significance,
        letterGroup: r.letterGroup,
      })),
      pairwiseCount: pairs.length,
      assumptionCheck: assumption
        ? {
            allNormal: assumption.allNormal,
            equalVariance: assumption.equalVariance,
            recommendedMethod: assumption.recommendedMethod,
          }
        : null,
    });
    if (expRows.length > 0) {
      const top = [...expRows].sort((a, b) => b.mean - a.mean)[0];
      addCit(`gene.${gene}.peak`, 'expression', `${gene} (${top.group})`, `${fmtNum(top.mean, 2)}x`);
    }
  }

  const matchedWells: Array<Record<string, unknown>> = [];
  if (mentionedWells.length > 0 && input.expressionPlate) {
    const wellSet = new Set(mentionedWells);
    for (const w of input.expressionPlate.wells) {
      if (wellSet.has(w.well.toUpperCase())) {
        matchedWells.push({
          well: w.well,
          gene: w.gene,
          group: w.group,
          bioRep: w.bioRep,
          techRep: w.techRep,
          role: w.role,
          cq: round(w.cq, 3),
          excluded: Boolean(w.excluded),
          excludeReason: w.excludeReason ?? null,
        });
        addCit(`well.${w.well}`, 'plate', `${w.well} (${w.gene})`, w.cq !== null ? `Cq ${fmtNum(w.cq, 2)}` : 'Undet.');
      }
    }
  }

  if (intents.includes('ref_stability') && input.refStability?.genes.length) {
    const best = input.refStability.genes[0];
    addCit('ref.best', 'ref_genes', `Best Ref (${best.gene})`, `M=${fmtNum(best.geNormM, 3)}`);
  }
  if (intents.includes('standard_curve') && input.standardCurves.length) {
    const effs = input.standardCurves.map((s) => s.efficiency * 100);
    addCit(
      'sc.eff_range',
      'standard_curve',
      'Efficiency Range',
      `${Math.min(...effs).toFixed(1)}%–${Math.max(...effs).toFixed(1)}%`
    );
  }
  if (intents.includes('expression') && input.expressionResult) {
    const ctrl = input.expressionResult.controlGroupUsed;
    const nonCtrl = input.expressionResult.summary.filter((r) => r.group !== ctrl);
    if (nonCtrl.length > 0) {
      const top = [...nonCtrl].sort((a, b) => b.mean - a.mean)[0];
      addCit(
        'exp.top_up',
        'expression',
        `Top (${top.gene}/${top.group})`,
        `${fmtNum(top.mean, 2)}x (${top.significance || 'ns'})`
      );
    }
  }

  return {
    intents,
    mentionedGenes,
    mentionedGroups,
    mentionedWells,
    matchedGenes,
    citations: citations.slice(0, 8),
    evidence: {
      intents,
      mentionedGenes,
      mentionedGroups,
      matchedGenes,
      matchedWells,
    },
  };
}

/** 生成贴合当前工程真实基因/分组的双语起始推荐问题 */
export function buildSuggestedQuestions(
  input: QpcrAiWorkspaceInput,
  language: AiLanguage = 'zh'
): string[] {
  const exp = input.expressionResult;
  const ctrl = exp?.controlGroupUsed || input.project.analysisConfig.controlGroup;
  const targetGenes = collectAllGeneNames(input).filter(
    (g) => !input.project.analysisConfig.referenceGenes.includes(g)
  );
  const sampleGene = targetGenes[0] || collectAllGeneNames(input)[0] || 'Target';

  if (language === 'en') {
    const qs: string[] = [
      'Which genes show the strongest significant expression changes?',
      input.refStability?.genes.length
        ? 'Which reference gene pair is most stable and what are the geNorm M values?'
        : `Summarize the expression and statistics for ${sampleGene}.`,
      input.standardCurves.length > 0
        ? 'Do all standard curves pass MIQE 2.0 efficiency (90–110%) and R² ≥ 0.98?'
        : `How are ${sampleGene} expression levels compared against ${ctrl || 'control'}?`,
      'Are there any MIQE 2.0 QC warnings or statistical assumption violations?',
    ];
    return qs.slice(0, 4);
  }

  return [
    '本次分析哪些基因表达变化最显著？给出折叠倍数和校正 P 值。',
    input.refStability?.genes.length
      ? '推荐哪组内参基因？各候选内参的 geNorm M 和 NormFinder 稳定度是多少？'
      : `请详细汇总基因 ${sampleGene} 在各处理组的表达量和统计检验结果。`,
    input.standardCurves.length > 0
      ? '所有基因的标准曲线扩增效率和 R² 是否全部符合 MIQE 2.0 规范？'
      : `请对比 ${sampleGene} 与对照组（${ctrl || 'Control'}）的表达差异。`,
    '当前数据存在哪些 MIQE 2.0 质控预警，当前统计检验方法是否合适？',
  ];
}

/** 离线零幻觉确定性问答引擎（严格基于内存真实计算结果生成 Markdown 回答） */
export function answerLocalGroundedQuestion(
  question: string,
  input: QpcrAiWorkspaceInput,
  context: AiGroundedContext,
  retrieved: RetrievedEvidenceBundle,
  language: AiLanguage = 'zh'
): string {
  const isEn = language === 'en';
  const sections: string[] = [];
  const exp = input.expressionResult;
  const alpha = input.project.analysisConfig.alpha;

  // 1. 特定孔位查询
  if (retrieved.intents.includes('well_detail') && input.expressionPlate) {
    const wellSet = new Set(retrieved.mentionedWells);
    const hits = input.expressionPlate.wells.filter((w) => wellSet.has(w.well.toUpperCase()));
    if (hits.length > 0) {
      const header = isEn
        ? '### Well Inspection\n| Well | Gene | Group | BioRep/TechRep | Role | Cq | Status |\n| --- | --- | --- | --- | --- | --- | --- |'
        : '### 孔位明细查询\n| 孔位 | 基因 | 分组 | 重复(Bio/Tech) | 角色 | Cq | 状态 |\n| --- | --- | --- | --- | --- | --- | --- |';
      const rows = hits.map(
        (w) =>
          `| \`${w.well}\` | *${w.gene || '-'}* | ${w.group || '-'} | ${w.bioRep}/${w.techRep} | ${w.role} | ${w.cq !== null ? fmtNum(w.cq, 3) : 'Undetermined'} | ${w.excluded ? `Excluded (${w.excludeReason || 'manual'})` : 'Active'} |`
      );
      sections.push([header, ...rows].join('\n'));
    }
  }

  // 2. 特定基因详情
  if (retrieved.intents.includes('gene_detail') && retrieved.matchedGenes.length > 0) {
    for (const gInfo of retrieved.matchedGenes.slice(0, 3)) {
      const gene = String(gInfo.gene);
      const eff = gInfo.efficiencyPct;
      const r2 = gInfo.standardCurveR2;
      const meanCq = gInfo.meanCq;
      const groupRows = (gInfo.groupSummary as Array<Record<string, unknown>>) ?? [];
      const lines: string[] = [];
      lines.push(
        isEn
          ? `### Gene Profile: *${gene}*\n- **Mean Cq**: ${meanCq ?? 'N/A'} | **Amplification Efficiency**: ${eff}%${r2 !== null ? ` ($R^2$ = ${r2})` : ''}`
          : `### 基因档案：*${gene}*\n- **平均 Cq**：${meanCq ?? 'N/A'} ｜ **扩增效率**：${eff}%${r2 !== null ? `（R² = ${r2}）` : ''}`
      );
      if (groupRows.length > 0) {
        lines.push(
          isEn
            ? '| Group | n | Mean ± SD | Adj. P | Sig | CLD |\n| --- | --- | --- | --- | --- | --- |'
            : '| 分组 | n | 均值 ± SD | 校正 P 值 | 显著性 | 字母组 |\n| --- | --- | --- | --- | --- | --- |'
        );
        for (const r of groupRows) {
          lines.push(
            `| ${String(r.group)} | ${String(r.n)} | ${fmtNum(r.mean as number, 3)} ± ${fmtNum(r.sd as number, 3)} | ${fmtP(r.adjustedPValue as number | null)} | ${String(r.significance || 'ns')} | ${String(r.letterGroup || '-')} |`
          );
        }
      }
      sections.push(lines.join('\n'));
    }
  }

  // 3. 内参基因稳定性评估
  if (retrieved.intents.includes('ref_stability')) {
    if (input.refStability && input.refStability.genes.length > 0) {
      const rs = input.refStability;
      const lines: string[] = [];
      lines.push(
        isEn
          ? `### Reference Gene Stability\n- **Recommended pair**: **${rs.recommendedPair.join(' + ')}**${rs.normFinderBestSingle ? ` | **NormFinder best single**: *${rs.normFinderBestSingle}*` : ''}\n- **Efficiency-aware mode**: ${rs.efficiencyAware ? 'Enabled' : 'Off'}`
          : `### 内参基因稳定性评估\n- **综合推荐内参组合**：**${rs.recommendedPair.join(' + ')}**${rs.normFinderBestSingle ? ` ｜ **NormFinder 最佳单内参**：*${rs.normFinderBestSingle}*` : ''}\n- **效率校正模式**：${rs.efficiencyAware ? '已开启' : '未开启'}`
      );
      lines.push(
        isEn
          ? '| Rank | Gene | geNorm M | NormFinder | BestKeeper SD | ΔCt SD |\n| --- | --- | --- | --- | --- | --- |'
          : '| 综合排名 | 基因 | geNorm M | NormFinder | BestKeeper SD | ΔCt SD |\n| --- | --- | --- | --- | --- | --- |'
      );
      for (const g of rs.genes.slice(0, 10)) {
        lines.push(
          `| ${g.comprehensiveRank} | *${g.gene}* | ${fmtNum(g.geNormM, 4)} | ${fmtNum(g.normFinderStability, 4)} | ${fmtNum(g.bestKeeperSd, 4)} | ${fmtNum(g.deltaCtMeanSd, 4)} |`
        );
      }
      sections.push(lines.join('\n'));
    } else {
      sections.push(
        isEn
          ? 'No multi-gene reference stability report is available yet (requires at least 2 candidate genes with valid Cq values).'
          : '当前工程尚无可用的多内参稳定性评估结果（需要至少 2 个具备有效 Cq 值的候选基因）。'
      );
    }
  }

  // 4. 标准曲线与扩增效率
  if (retrieved.intents.includes('standard_curve')) {
    if (input.standardCurves.length > 0) {
      const passed = input.standardCurves.filter((s) => s.passEfficiency && s.passR2).length;
      const lines: string[] = [
        isEn
          ? `### Standard Curves & Amplification Efficiency\n- **MIQE 2.0 compliance (90–110% & R² ≥ 0.98)**: **${passed}/${input.standardCurves.length}** genes passed.`
          : `### 标准曲线与扩增效率检验\n- **MIQE 2.0 合格率（90–110% 且 R² ≥ 0.98）**：**${passed}/${input.standardCurves.length}** 个基因达标。`,
        isEn
          ? '| Gene | Efficiency | Amp Factor | Slope | R² | MIQE Status |\n| --- | --- | --- | --- | --- | --- |'
          : '| 基因 | 扩增效率 | 扩增因子 | 斜率 | R² | MIQE 状态 |\n| --- | --- | --- | --- | --- | --- |',
      ];
      for (const sc of input.standardCurves) {
        const ok = sc.passEfficiency && sc.passR2;
        lines.push(
          `| *${sc.gene}* | ${(sc.efficiency * 100).toFixed(2)}% | ${fmtNum(sc.amplificationFactor, 4)} | ${fmtNum(sc.slope, 3)} | ${fmtNum(sc.rSquared, 4)} | ${ok ? 'Pass' : 'Review'} |`
        );
      }
      sections.push(lines.join('\n'));
    } else {
      sections.push(
        isEn
          ? 'No standard curve plate is loaded in this project. All genes currently fall back to gene-library or default 100% efficiency (factor 2.0).'
          : '当前工程未导入标准曲线孔板，分析默认使用基因库已录效率或 100% 理论效率（扩增因子 2.0）。'
      );
    }
  }

  // 5. 表达量与差异显著性
  if (retrieved.intents.includes('expression') && exp) {
    const ctrl = exp.controlGroupUsed;
    const nonCtrl = exp.summary.filter((r) => r.group !== ctrl);
    const sigRows = nonCtrl
      .filter((r) => r.adjustedPValue !== null && r.adjustedPValue < alpha)
      .sort((a, b) => (a.adjustedPValue ?? 1) - (b.adjustedPValue ?? 1));
    const displayRows = (sigRows.length > 0 ? sigRows : [...nonCtrl].sort((a, b) => b.mean - a.mean)).slice(0, 12);

    const lines: string[] = [
      isEn
        ? `### Differential Expression Summary (\`${exp.method}\` · \`${exp.statMethod}\` · \`${exp.pAdjustMethod}\`)\n- **Control group**: \`${ctrl || 'N/A'}\` | **Reference gene(s)**: ${exp.referenceGenesUsed.join(', ') || 'None'} | **Significant gene-group hits** (adj. *P* < ${alpha}): **${sigRows.length}/${nonCtrl.length}**`
        : `### 相对表达量与差异显著性汇总（\`${exp.method}\` · \`${exp.statMethod}\` · \`${exp.pAdjustMethod}\`）\n- **对照组**：\`${ctrl || '无'}\` ｜ **内参基因**：${exp.referenceGenesUsed.join('、') || '无'} ｜ **显著差异条目**（校正 *P* < ${alpha}）：**${sigRows.length}/${nonCtrl.length}**`,
      isEn
        ? '| Gene | Group | Mean ± SD | Log2FC | Adj. P | Sig |\n| --- | --- | --- | --- | --- | --- |'
        : '| 基因 | 分组 | 均值 ± SD | Log2 表达 | 校正 P 值 | 显著性 |\n| --- | --- | --- | --- | --- | --- |',
    ];
    for (const r of displayRows) {
      lines.push(
        `| *${r.gene}* | ${r.group} | ${fmtNum(r.mean, 3)} ± ${fmtNum(r.sd, 3)} | ${fmtNum(r.meanLog2, 2)} | ${fmtP(r.adjustedPValue)} | ${r.significance || 'ns'} |`
      );
    }
    sections.push(lines.join('\n'));
  }

  // 6. MIQE 2.0 质控诊断
  if (retrieved.intents.includes('qc_miqe')) {
    const errors = input.diagnostics.filter((d) => d.severity === 'error');
    const warnings = input.diagnostics.filter((d) => d.severity === 'warning');
    if (errors.length === 0 && warnings.length === 0) {
      sections.push(
        isEn
          ? '### MIQE 2.0 QC Diagnostics\nAll MIQE 2.0 automated checks passed with **0 errors** and **0 warnings**.'
          : '### MIQE 2.0 质控诊断\n所有 MIQE 2.0 自动质控规则均已通过（**0 错误 / 0 警告**）。'
      );
    } else {
      const lines: string[] = [
        isEn
          ? `### MIQE 2.0 QC Diagnostics\nDetected **${errors.length} error(s)** and **${warnings.length} warning(s)**:`
          : `### MIQE 2.0 质控诊断\n共检测到 **${errors.length} 项错误** 与 **${warnings.length} 项警告**：`,
      ];
      for (const d of [...errors, ...warnings].slice(0, 10)) {
        lines.push(`- **[${d.severity.toUpperCase()} · ${d.code}]** ${d.title} — ${d.message}`);
      }
      sections.push(lines.join('\n'));
    }
  }

  // 7. 统计方法与假设检验诊断
  if (retrieved.intents.includes('stats_method') && exp) {
    const checks = Object.values(exp.assumptionChecks ?? {});
    const violated = checks.filter((c) => !c.allNormal || !c.equalVariance);
    const lines: string[] = [
      isEn
        ? `### Statistical Method & Assumption Check\n- **Active configuration**: \`${exp.method}\` + \`${exp.statMethod}\` on \`${exp.statScale}\` scale with \`${exp.pAdjustMethod}\` multiple-testing adjustment ($\\alpha = ${alpha}$).`
        : `### 统计方法与前提假设检验\n- **当前配置**：定量方法 \`${exp.method}\`，检验方法 \`${exp.statMethod}\`，检验尺度 \`${exp.statScale}\`，多重校正 \`${exp.pAdjustMethod}\`（α = ${alpha}）。`,
    ];
    if (checks.length > 0) {
      lines.push(
        isEn
          ? `- **Shapiro-Wilk & Levene screening**: **${checks.length - violated.length}/${checks.length}** genes satisfy normality & homoscedasticity.${violated.length > 0 ? ` Violated in: ${violated.map((v) => `*${v.gene}* (recommended: \`${v.recommendedMethod}\`)`).join(', ')}.` : ''}`
          : `- **正态性（Shapiro-Wilk）与方差齐性（Levene）筛查**：**${checks.length - violated.length}/${checks.length}** 个基因满足参数检验前提。${violated.length > 0 ? `存在偏离的基因：${violated.map((v) => `*${v.gene}*（建议 \`${v.recommendedMethod}\`）`).join('、')}。` : ''}`
      );
    }
    if (exp.twoWayAnova && Object.keys(exp.twoWayAnova).length > 0) {
      lines.push(
        isEn
          ? `- **2-Way Factorial ANOVA**: Computed for ${Object.keys(exp.twoWayAnova).length} gene(s).`
          : `- **双因素方差分析（2-Way ANOVA）**：已完成 ${Object.keys(exp.twoWayAnova).length} 个基因的主效应与交互效应计算。`
      );
    }
    if (exp.lmmResults && Object.keys(exp.lmmResults).length > 0) {
      lines.push(
        isEn
          ? `- **REML Random-Intercept LMM**: Fitted for ${Object.keys(exp.lmmResults).length} gene(s).`
          : `- **REML 随机截距混合效应模型（LMM）**：已完成 ${Object.keys(exp.lmmResults).length} 个基因的区组随机效应拟合。`
      );
    }
    sections.push(lines.join('\n'));
  }

  // 8. 原始扩增动力学与熔解曲线
  if (retrieved.intents.includes('kinetics_melt')) {
    if (input.kineticsReport) {
      const kr = input.kineticsReport;
      const lines: string[] = [
        isEn
          ? '### Raw Kinetics & Melt Curve Summary\n| Gene | Positive/Total | Mean Eff. | Hook | Outliers | Mean Tm (°C) |\n| --- | --- | --- | --- | --- | --- |'
          : '### 原始扩增动力学与熔解曲线汇总\n| 基因 | 阳性/总孔 | 平均效率 | Hook 效应 | 动力学离群 | 平均 Tm (°C) |\n| --- | --- | --- | --- | --- | --- |',
      ];
      for (const t of kr.byTarget) {
        lines.push(
          `| *${t.gene}* | ${t.nPositive}/${t.nTotal} | ${fmtNum(t.meanEfficiency, 3)} | ${t.nHook} | ${t.nOutliers} | ${fmtNum(t.meanTm, 2)} |`
        );
      }
      sections.push(lines.join('\n'));
    } else {
      sections.push(
        isEn
          ? 'This project contains Cq-level data without raw cycle-by-cycle fluorescence or melt curves. Import an RDML v1.3 or RDES file to unlock LinRegPCR / Richards 5P / melt deconvolution.'
          : '当前工程仅含 Cq 汇总数据，未包含原始逐循环荧光曲线或熔解曲线。导入 RDML v1.3 或 RDES 文件后即可自动运行 LinRegPCR / Richards 5P 与熔解解卷积。'
      );
    }
  }

  // 9. 默认工程概览兜底
  if (sections.length === 0 || retrieved.intents.includes('overview')) {
    const genes = collectAllGeneNames(input);
    const groups = collectAllGroupNames(input);
    const errCount = input.diagnostics.filter((d) => d.severity === 'error').length;
    const warnCount = input.diagnostics.filter((d) => d.severity === 'warning').length;
    const sigCount = exp
      ? exp.summary.filter(
          (r) =>
            r.group !== exp.controlGroupUsed &&
            r.adjustedPValue !== null &&
            r.adjustedPValue < alpha
        ).length
      : 0;
    const overviewBlock = isEn
      ? `### Project Overview: ${context.projectName}\n- **Plate**: ${input.expressionPlate?.format ?? 'N/A'}-well (${input.expressionPlate?.wells.length ?? 0} wells), **${genes.length} gene(s)** (${genes.slice(0, 8).join(', ')}${genes.length > 8 ? '…' : ''}), **${groups.length} group(s)** (${groups.join(', ')}).\n- **Quantification & Stats**: \`${input.project.analysisConfig.method}\` | Ref: ${input.project.analysisConfig.referenceGenes.join(', ') || 'None'} | Control: \`${input.project.analysisConfig.controlGroup || 'N/A'}\` | Test: \`${input.project.analysisConfig.statMethod}\` (\`${input.project.analysisConfig.pAdjustMethod}\`).\n- **Key Counts**: **${sigCount}** significant gene-group hit(s) (adj. *P* < ${alpha}), **${input.standardCurves.length}** standard curve(s), **${errCount}** MIQE error(s) and **${warnCount}** warning(s).`
      : `### 当前工程核心概览：${context.projectName}\n- **孔板规模**：${input.expressionPlate?.format ?? 'N/A'} 孔板（共 ${input.expressionPlate?.wells.length ?? 0} 孔），包含 **${genes.length} 个基因**（${genes.slice(0, 8).join('、')}${genes.length > 8 ? ' 等' : ''}）与 **${groups.length} 个实验分组**（${groups.join('、')}）。\n- **分析口径**：定量方法 \`${input.project.analysisConfig.method}\` ｜ 内参：${input.project.analysisConfig.referenceGenes.join('、') || '未设'} ｜ 对照组：\`${input.project.analysisConfig.controlGroup || '未设'}\` ｜ 统计检验：\`${input.project.analysisConfig.statMethod}\`（\`${input.project.analysisConfig.pAdjustMethod}\` 校正）。\n- **核心产出**：显著差异基因-分组条目 **${sigCount}** 个（校正 *P* < ${alpha}），标准曲线 **${input.standardCurves.length}** 条，MIQE 2.0 质控 **${errCount}** 项错误 / **${warnCount}** 项警告。`;
    sections.unshift(overviewBlock);
  }

  return sections.join('\n\n').trim() || (isEn ? `Question received: ${question}` : `已收到问题：${question}`);
}

function mergeWorkbenchActions(
  inferred: AiToolAction[],
  llmRaw: Record<string, unknown>,
  allowedGenes: Set<string>
): AiToolAction[] {
  let chartPatch: Partial<ChartStyleConfig> = {};
  let analysisPatch: Partial<AnalysisConfig> = {};
  let switchView: AiToolAction | null = null;

  for (const act of inferred) {
    if (act.tool === 'update_chart_style') chartPatch = { ...chartPatch, ...act.patch };
    else if (act.tool === 'update_analysis_config') analysisPatch = { ...analysisPatch, ...act.patch };
    else if (act.tool === 'switch_view') switchView = act;
  }

  if (llmRaw.chartStyle) {
    chartPatch = { ...chartPatch, ...sanitizeChartPatch(llmRaw.chartStyle) };
  }
  if (llmRaw.analysisConfig) {
    analysisPatch = { ...analysisPatch, ...sanitizeAnalysisPatch(llmRaw.analysisConfig, allowedGenes) };
  }
  if (typeof llmRaw.switchView === 'string' && VALID_VIEWS.has(llmRaw.switchView as 'plate')) {
    switchView = { tool: 'switch_view', view: llmRaw.switchView as 'plate' };
  }

  const out: AiToolAction[] = [];
  if (Object.keys(chartPatch).length > 0) {
    out.push({ tool: 'update_chart_style', patch: chartPatch });
  }
  if (Object.keys(analysisPatch).length > 0) {
    out.push({ tool: 'update_analysis_config', patch: analysisPatch });
  }
  if (switchView) out.push(switchView);
  return out;
}

/** 结合全项目结构化 qPCR 结果与 MIQE 2.0 诊断回答用户自然语言问题（Live LLM 优先，离线精准回退） */
export async function askAiQuestion(
  input: QpcrAiWorkspaceInput,
  request: AiChatRequest,
  effectiveProvider: AiProviderConfig | null,
  transport: AiHttpTransport
): Promise<AiChatResponse> {
  const language: AiLanguage = request.language ?? 'zh';
  const scope: AiWorkbenchViewScope = request.scope ?? 'global';
  const policy: AiPrivacyPolicy = effectiveProvider?.privacyPolicy ?? 'strict_summary';

  const context = assembleGroundedContext(input, scope, policy);
  const retrieved = buildRetrievedEvidence(request.question, input, context);
  const dossier = buildProjectDossier(input, policy);
  let toolActions = inferWorkbenchActions(request.question, input);
  const suggestions = buildSuggestedQuestions(input, language);
  const allowedGenes = new Set(collectAllGeneNames(input));

  if (!providerHasCredentials(effectiveProvider)) {
    let ans = answerLocalGroundedQuestion(request.question, input, context, retrieved, language);
    if (toolActions.length > 0) {
      const prefix =
        language === 'en'
          ? 'Applied your requested workbench adjustment (press `Cmd/Ctrl+Z` to undo).\n\n'
          : '已执行你的自然语言调整指令并实时更新结果（可按 `⌘Z / Ctrl+Z` 一键撤销）。\n\n';
      ans = prefix + ans;
    }
    return {
      answer: ans,
      mode: 'local_grounded_qa',
      providerUsed: 'local_deterministic',
      modelUsed: 'grounded-qpcr-engine',
      citations: retrieved.citations,
      matchedGenes: retrieved.matchedGenes,
      suggestedQuestions: suggestions,
      toolActions,
    };
  }

  const provider = effectiveProvider!;
  const langLabel = language === 'zh' ? 'Simplified Chinese (简体中文)' : 'English';
  const systemPrompt = [
    "You are qPCRtools Workbench's zero-hallucination MIQE 2.0 RT-qPCR research assistant.",
    `Answer directly, accurately, and concisely in ${langLabel} using clean Markdown based STRICTLY on the provided \`project_dossier\`, \`grounded_context\`, and \`retrieved_evidence\` JSON.`,
    'HARD RULES:',
    '1. Every Cq value, fold change, log2 expression, amplification efficiency, R², slope, geNorm M, NormFinder stability, BestKeeper SD, P-value, adjusted P-value, well ID, gene name, group name, and MIQE diagnostic MUST come verbatim from the provided JSON. Never invent or guess numbers.',
    '2. Answer the user question directly in the first sentence. When comparing genes, groups, efficiencies, or reference stability, use a compact Markdown table or bullet list followed by concise biological/statistical interpretation.',
    '3. Check `standardCurves`, `refStability`, `expression`, `kineticsSummary`, and `diagnostics` thoroughly before stating anything is absent. If raw fluorescence curves or standard curves were not loaded, clearly state that.',
    '4. Output clean Markdown directly (do NOT wrap your entire reply in JSON). ONLY if the user explicitly asks to change a chart style, quantification method, statistical test, or view, append one fenced block at the very end:',
    '```workbench_action',
    '{"chartStyle":{"chartType":"superplot","palette":"nature","yScale":"log2"},"analysisConfig":{"method":"pfaffl","statMethod":"wilcoxon","pAdjustMethod":"bh"}}',
    '```',
    '(Allowed chartType: bar_points|box_points|violin_points|heatmap_log2fc|superplot|violin_superplot|volcano|ref_transparency; palette: okabe_ito|hundred|fifty|twenty|five|one|nature; yScale: linear|log2|log10; errorBar: sd|se|ci95|none; significanceDisplay: stars|exact_p|letters|none; method: delta_ct|delta_delta_ct|pfaffl|qbase_cnrq|common_base_wdct|rqpcr|standard_curve_abs; statMethod: welch_t|student_t|paired_t|wilcoxon|anova_tukey|anova_dunnett|kruskal_dunn|ancova; statScale: linear|log2_dct; pAdjustMethod: holm|bh|bonferroni|none).',
  ].join('\n');

  const contextPayload = {
    project_dossier: dossier,
    grounded_context: context,
    retrieved_evidence: retrieved.evidence,
  };
  assertNoRawTracesOrSecrets(contextPayload);

  const history = (request.history ?? []).slice(-6).filter((m) => m.content.trim().length > 0);
  const messages = [
    {
      role: 'user' as const,
      content: `[PROJECT_ANALYSIS_EVIDENCE_JSON]\n${JSON.stringify(contextPayload)}`,
    },
    {
      role: 'assistant' as const,
      content:
        'Understood. I will answer strictly in clean Markdown using the verified qPCRtools Workbench analysis results above.',
    },
    ...history.map((m) => ({ role: m.role, content: m.content.trim() })),
    { role: 'user' as const, content: request.question.trim() },
  ];

  const client = new AiLlmClient(provider, transport);
  try {
    let rawReply = await client.chatText(systemPrompt, messages, { expectJson: false });
    let answerText = stripThinkingTags(rawReply);
    if (!answerText) {
      // 思考模型首次返回空 content 时自动重试一次
      rawReply = await client.chatText(systemPrompt, messages, { expectJson: false });
      answerText = stripThinkingTags(rawReply);
    }

    // 提取末尾可选的 ```workbench_action ... ``` 控制块并从正文剥离
    const actionMatch = answerText.match(/```workbench_action\s*(\{[\s\S]*?\})\s*```/);
    if (actionMatch) {
      try {
        const parsedAction = JSON.parse(actionMatch[1]) as Record<string, unknown>;
        toolActions = mergeWorkbenchActions(toolActions, parsedAction, allowedGenes);
      } catch {
        // 忽略非法 JSON 控制块
      }
      answerText = (
        answerText.slice(0, actionMatch.index ?? 0) +
        answerText.slice((actionMatch.index ?? 0) + actionMatch[0].length)
      ).trim();
    }

    // 兼容个别模型意外返回 {"answer": "..."} JSON 包装
    const trimmed = answerText.trimStart();
    if (trimmed.startsWith('{') || trimmed.startsWith('```json')) {
      try {
        const parsed = extractJsonObject(answerText);
        if (typeof parsed.answer === 'string' && parsed.answer.trim()) {
          answerText = parsed.answer.trim();
        }
        if (parsed.workbench_action && typeof parsed.workbench_action === 'object') {
          toolActions = mergeWorkbenchActions(
            toolActions,
            parsed.workbench_action as Record<string, unknown>,
            allowedGenes
          );
        }
      } catch {
        // 非 JSON 包装则保留原始 Markdown
      }
    }

    if (!answerText) {
      throw new Error('Empty content returned by live LLM');
    }

    return {
      answer: answerText,
      mode: 'live_llm',
      providerUsed: provider.providerName,
      modelUsed: provider.model,
      citations: retrieved.citations,
      matchedGenes: retrieved.matchedGenes,
      suggestedQuestions: suggestions,
      toolActions,
    };
  } catch (err) {
    const fallbackAns = answerLocalGroundedQuestion(
      request.question,
      input,
      context,
      retrieved,
      language
    );
    const errMsg = err instanceof Error ? err.message.slice(0, 140) : String(err).slice(0, 140);
    const warning =
      language === 'en'
        ? `Live LLM (${provider.providerName}/${provider.model}) request failed (${errMsg}); answered via local grounded engine.`
        : `云端模型（${provider.providerName} / ${provider.model}）调用失败（${errMsg}），已自动回退本地零幻觉结果引擎作答，请在「AI 设置」中检查密钥与网络。`;

    return {
      answer: fallbackAns,
      mode: 'local_grounded_qa',
      providerUsed: 'local_deterministic',
      modelUsed: 'grounded-qpcr-engine',
      citations: retrieved.citations,
      matchedGenes: retrieved.matchedGenes,
      suggestedQuestions: suggestions,
      toolActions,
      warning,
    };
  }
}

/** 离线确定性模块深度解读（对应 AI Copilot 第二页签「模块解读」） */
export function buildOfflineModuleBrief(
  input: QpcrAiWorkspaceInput,
  scope: AiWorkbenchViewScope = 'global',
  language: AiLanguage = 'zh'
): AiInterpretResponse {
  const isEn = language === 'en';
  const context = assembleGroundedContext(input, scope, 'strict_summary');
  const exp = input.expressionResult;
  const alpha = input.project.analysisConfig.alpha;

  const keyFindings: string[] = [];
  const priorityGenes: AiPriorityGeneItem[] = [];
  const limitations: string[] = [];

  const genes = collectAllGeneNames(input);
  const groups = collectAllGroupNames(input);
  const errDiags = input.diagnostics.filter((d) => d.severity === 'error');
  const warnDiags = input.diagnostics.filter((d) => d.severity === 'warning');

  let summary = '';
  if (scope === 'standard_curve') {
    const passed = input.standardCurves.filter((s) => s.passEfficiency && s.passR2).length;
    summary = isEn
      ? `Evaluated ${input.standardCurves.length} standard curve(s): ${passed}/${input.standardCurves.length} meet MIQE 2.0 efficiency (90–110%) and linearity (R² ≥ 0.98) criteria.`
      : `共拟合 ${input.standardCurves.length} 条标准曲线，其中 ${passed}/${input.standardCurves.length} 条满足 MIQE 2.0 扩增效率（90–110%）与线性度（R² ≥ 0.98）要求。`;
    for (const sc of input.standardCurves) {
      keyFindings.push(
        `${sc.gene}: E = ${(sc.efficiency * 100).toFixed(2)}% (factor ${fmtNum(sc.amplificationFactor, 3)}), slope = ${fmtNum(sc.slope, 3)}, R² = ${fmtNum(sc.rSquared, 4)}.`
      );
      if (!sc.passEfficiency || !sc.passR2) {
        priorityGenes.push({
          gene: sc.gene,
          reason: isEn
            ? `Efficiency ${(sc.efficiency * 100).toFixed(1)}% or R² ${fmtNum(sc.rSquared, 4)} outside MIQE 2.0 window; verify dilution series or primer specificity.`
            : `扩增效率 ${(sc.efficiency * 100).toFixed(1)}% 或 R² ${fmtNum(sc.rSquared, 4)} 超出 MIQE 2.0 建议区间，建议复核稀释梯度或引物特异性。`,
        });
      }
    }
  } else if (scope === 'ref_genes') {
    const rs = input.refStability;
    summary = rs?.recommendedPair.length
      ? isEn
        ? `Multi-algorithm stability evaluation recommends ${rs.recommendedPair.join(' + ')} as the optimal reference gene combination (efficiency-aware: ${rs.efficiencyAware ? 'ON' : 'OFF'}).`
        : `多算法综合稳定性评估推荐使用 ${rs.recommendedPair.join(' + ')} 作为最佳内参组合（效率校正：${rs.efficiencyAware ? '开启' : '关闭'}）。`
      : isEn
        ? 'Reference gene stability has not been evaluated yet (need ≥2 genes).'
        : '当前尚未生成多基因内参稳定性报告（至少需 2 个基因）。';
    for (const g of rs?.genes.slice(0, 5) ?? []) {
      keyFindings.push(
        `#${g.comprehensiveRank} ${g.gene}: geNorm M = ${fmtNum(g.geNormM, 4)}, NormFinder = ${fmtNum(g.normFinderStability, 4)}, BestKeeper SD = ${fmtNum(g.bestKeeperSd, 4)}.`
      );
    }
    if (rs?.recommendedPair.length) {
      for (const rg of rs.recommendedPair) {
        const entry = rs.genes.find((x) => x.gene === rg);
        priorityGenes.push({
          gene: rg,
          reason: isEn
            ? `Top-ranked reference candidate (geNorm M = ${fmtNum(entry?.geNormM, 4)}, NormFinder = ${fmtNum(entry?.normFinderStability, 4)}).`
            : `综合排名靠前的稳定内参（geNorm M = ${fmtNum(entry?.geNormM, 4)}，NormFinder = ${fmtNum(entry?.normFinderStability, 4)}）。`,
        });
      }
    }
  } else if (scope === 'kinetics') {
    const kr = input.kineticsReport;
    summary = kr
      ? isEn
        ? `Raw fluorescence kinetics analyzed across ${kr.byTarget.length} target(s) (${kr.wells.length} wells), reporting LinRegPCR efficiencies, hook-effect screening, and melt-curve Tm profiles.`
        : `已完成 ${kr.byTarget.length} 个靶基因（${kr.wells.length} 孔）的原始荧光动力学与熔解曲线解卷积分析。`
      : isEn
        ? 'No raw cycle-by-cycle fluorescence curves are loaded in the active expression plate.'
        : '当前表达量孔板未包含逐循环原始荧光曲线，暂无法执行动力学拟合。';
    for (const t of kr?.byTarget ?? []) {
      keyFindings.push(
        `${t.gene}: ${t.nPositive}/${t.nTotal} positive, mean E = ${fmtNum(t.meanEfficiency, 3)}, hook = ${t.nHook}, outliers = ${t.nOutliers}, mean Tm = ${fmtNum(t.meanTm, 2)} °C.`
      );
    }
  } else {
    const ctrl = exp?.controlGroupUsed || input.project.analysisConfig.controlGroup;
    const nonCtrl = (exp?.summary ?? []).filter((r) => r.group !== ctrl);
    const sigRows = nonCtrl
      .filter((r) => r.adjustedPValue !== null && r.adjustedPValue < alpha)
      .sort((a, b) => (a.adjustedPValue ?? 1) - (b.adjustedPValue ?? 1));

    summary = isEn
      ? `Analyzed ${genes.length} gene(s) across ${groups.length} group(s) via ${input.project.analysisConfig.method} (${input.project.analysisConfig.statMethod}, ${input.project.analysisConfig.pAdjustMethod}), identifying ${sigRows.length}/${nonCtrl.length} statistically significant gene-group comparisons (adj. P < ${alpha}).`
      : `采用 ${input.project.analysisConfig.method}（${input.project.analysisConfig.statMethod} + ${input.project.analysisConfig.pAdjustMethod} 校正）完成 ${genes.length} 个基因 × ${groups.length} 个分组的定量统计，检出 ${sigRows.length}/${nonCtrl.length} 个显著差异基因-分组条目（校正 P < ${alpha}）。`;

    for (const r of sigRows.slice(0, 6)) {
      keyFindings.push(
        `${r.gene} (${r.group} vs ${ctrl}): mean = ${fmtNum(r.mean, 3)} ± ${fmtNum(r.sd, 3)}, adj. P = ${fmtP(r.adjustedPValue)} (${r.significance}).`
      );
      if (!priorityGenes.some((p) => p.gene === r.gene) && priorityGenes.length < 4) {
        priorityGenes.push({
          gene: r.gene,
          reason: isEn
            ? `Significant change in ${r.group} (${fmtNum(r.mean, 2)}×, adj. P = ${fmtP(r.adjustedPValue)}, ${r.significance}).`
            : `在 ${r.group} 组中显著变化（${fmtNum(r.mean, 2)} 倍，校正 P = ${fmtP(r.adjustedPValue)}，${r.significance}）。`,
        });
      }
    }
    if (keyFindings.length === 0 && nonCtrl.length > 0) {
      keyFindings.push(
        isEn
          ? `No gene-group comparison crossed adj. P < ${alpha}; largest fold-change observed was ${nonCtrl[0].gene} (${nonCtrl[0].group}: ${fmtNum(nonCtrl[0].mean, 3)}×).`
          : `暂无条目低于校正 P < ${alpha} 阈值；可重点检查生物重复样本量与组内变异。`
      );
    }
  }

  for (const d of [...errDiags, ...warnDiags].slice(0, 4)) {
    limitations.push(`[${d.severity.toUpperCase()} · ${d.code}] ${d.title}: ${d.message}`);
  }
  if (input.standardCurves.length === 0) {
    limitations.push(
      isEn
        ? 'No empirical standard curve loaded; amplification efficiency relies on gene-library or default 100% assumption.'
        : '未载入实测标准曲线，扩增效率依赖基因库录入值或 100% 理论假设。'
    );
  }
  if (limitations.length === 0) {
    limitations.push(
      isEn
        ? 'All automated MIQE 2.0 checks passed; confirm biological conclusions with independent replication when n is small.'
        : '所有自动化 MIQE 2.0 质控项均通过；若每组生物重复数较少（如 n = 3），仍建议结合效应量与独立重复验证。'
    );
  }

  return {
    scope,
    mode: 'offline_deterministic_fallback',
    summary,
    keyFindings,
    priorityGenes,
    limitations,
    citations: context.citations,
    toolActions: [],
  };
}

/** 结构化模块深度科研解读（Live LLM 优先，自动降级离线确定性简报） */
export async function interpretModuleWithAi(
  input: QpcrAiWorkspaceInput,
  request: AiInterpretRequest,
  effectiveProvider: AiProviderConfig | null,
  transport: AiHttpTransport
): Promise<AiInterpretResponse> {
  const language: AiLanguage = request.language ?? 'zh';
  const scope: AiWorkbenchViewScope = request.scope ?? 'global';
  const offline = buildOfflineModuleBrief(input, scope, language);

  if (!providerHasCredentials(effectiveProvider)) {
    return offline;
  }

  const provider = effectiveProvider!;
  const policy: AiPrivacyPolicy = provider.privacyPolicy ?? 'strict_summary';
  const context = assembleGroundedContext(input, scope, policy);
  const dossier = buildProjectDossier(input, policy);
  const langLabel = language === 'zh' ? 'Simplified Chinese (简体中文)' : 'English';

  const systemPrompt = [
    'You are a MIQE 2.0 RT-qPCR scientific reviewer generating a concise, zero-hallucination structured module brief.',
    `Respond in ${langLabel} with a single JSON object matching this exact schema:`,
    '{"summary":"string","keyFindings":["string"],"priorityGenes":[{"gene":"string","reason":"string"}],"limitations":["string"]}',
    'All numbers, gene names, efficiencies, geNorm M values, and P-values MUST come verbatim from the provided JSON.',
  ].join('\n');

  const payload = { scope, project_dossier: dossier, grounded_context: context };
  assertNoRawTracesOrSecrets(payload);

  const client = new AiLlmClient(provider, transport);
  try {
    const parsed = await client.chatJson(
      systemPrompt,
      `Analyze scope "${scope}" strictly from this verified qPCRtools JSON:\n${JSON.stringify(payload)}`
    );
    const summary = typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim() : offline.summary;
    const keyFindings = Array.isArray(parsed.keyFindings)
      ? parsed.keyFindings.map(String).filter((s) => s.trim().length > 0)
      : offline.keyFindings;
    const priorityGenes: AiPriorityGeneItem[] = Array.isArray(parsed.priorityGenes)
      ? parsed.priorityGenes
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map((item) => ({
            gene: String(item.gene ?? '').trim(),
            reason: String(item.reason ?? '').trim(),
          }))
          .filter((item) => item.gene.length > 0)
      : offline.priorityGenes;
    const limitations = Array.isArray(parsed.limitations)
      ? parsed.limitations.map(String).filter((s) => s.trim().length > 0)
      : offline.limitations;

    return {
      scope,
      mode: 'live_llm',
      summary,
      keyFindings: keyFindings.length > 0 ? keyFindings : offline.keyFindings,
      priorityGenes,
      limitations: limitations.length > 0 ? limitations : offline.limitations,
      citations: context.citations,
      toolActions: [],
    };
  } catch {
    return offline;
  }
}
