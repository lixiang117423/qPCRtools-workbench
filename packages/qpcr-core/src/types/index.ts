/**
 * qPCRtools Workbench v2.0.0 — Core Domain Types & Project Schema
 */

export type PlateFormat = 96 | 384;

export type WellRole = 'unknown' | 'standard' | 'ntc' | 'no_rt' | 'positive_ctrl' | 'irc' | 'empty';

export interface WellRecord {
  /** Unique well id inside a plate, e.g. "A01" */
  well: string;
  /** Optional source plate identifier for multi-plate IRC workflows */
  plateId?: string;
  /** Row index (0-based: A=0 .. H=7 or P=15) */
  row: number;
  /** Column index (0-based: 0..11 or 0..23) */
  col: number;
  /** Target gene name */
  gene: string;
  /** Experimental group / treatment name */
  group: string;
  /** Biological replicate identifier */
  bioRep: string;
  /** Technical replicate identifier */
  techRep: string;
  /** Cq / Ct value; null means Undetermined / missing */
  cq: number | null;
  /** Raw text from instrument (e.g. "Undetermined", "N/A") */
  rawCqText?: string;
  /** Well task/role */
  role: WellRole;
  /** Standard curve concentration / copy number (for role='standard') */
  concentration?: number | null;
  /** Optional per-well amplification factor (e.g. 2.0 or 1.95) */
  efficiency?: number | null;
  /** Optional fluorophore / dye channel */
  fluor?: string;
  /** Optional sample label from instrument */
  sampleName?: string;
  /** Non-destructive exclusion flag */
  excluded?: boolean;
  /** Audit reason for exclusion */
  excludeReason?: string;
  /** Raw amplification fluorescence trace (unsubtracted baseline preferred per MIQE 2.0) */
  amplificationCurve?: { cycles: number[]; fluorescence: number[] };
  /** Raw melt fluorescence trace */
  meltCurve?: { temperatures: number[]; fluorescence: number[] };
  /** Optional second experimental factor for 2-way ANOVA */
  factor2?: string;
  /** Optional random-effect block/batch/subject identifier for LMM */
  blockId?: string;
}

export interface PlateData {
  id: string;
  name: string;
  kind: 'expression' | 'standard_curve';
  format: PlateFormat;
  instrument: InstrumentType;
  importedAt: string;
  sourceFile?: string;
  wells: WellRecord[];
}

export type InstrumentType =
  | 'qpcrtools_classic'
  | 'biorad_cfx'
  | 'abi_quantstudio'
  | 'roche_lightcycler'
  | 'qiagen_rotorgene'
  | 'plate_matrix'
  | 'rdml_v13'
  | 'rdes_tsv'
  | 'generic_table';

export interface GeneEfficiencyEntry {
  gene: string;
  /** Amplification factor E_factor = 1 + E (e.g. 2.0 for 100% efficiency) */
  amplificationFactor: number;
  /** Fractional efficiency E = E_factor - 1 (e.g. 1.0 for 100%) */
  efficiency: number;
  slope?: number;
  intercept?: number;
  rSquared?: number;
  pValue?: number;
  minCq?: number;
  maxCq?: number;
  dilution?: number;
  source: 'standard_curve' | 'imported' | 'manual' | 'default';
  updatedAt?: string;
}

export type QuantMethod =
  | 'delta_ct'
  | 'delta_delta_ct'
  | 'pfaffl'
  | 'qbase_cnrq'
  | 'common_base_wdct'
  | 'rqpcr'
  | 'standard_curve_abs';

export type StatTestMethod =
  | 'welch_t'
  | 'student_t'
  | 'paired_t'
  | 'wilcoxon'
  | 'anova_tukey'
  | 'anova_dunnett'
  | 'kruskal_dunn'
  | 'ancova';

export type StatScale = 'linear' | 'log2_dct';

export type PAdjustMethod = 'holm' | 'bh' | 'bonferroni' | 'none';

export type TechRepAggregation = 'mean' | 'median';

export type UndeterminedPolicy = 'omit' | 'cap_cycles' | 'mnar_mi';

export type ArrayNormalizationMode =
  | 'reference_genes'
  | 'global_mean'
  | 'quantile'
  | 'rank_invariant';

export type StandardCurveRegressionMode = 'ols' | 'wls';

export type RqPcrCalibrationMode = 'paired_by_biorep' | 'global_min_group';

export interface AnalysisConfig {
  method: QuantMethod;
  /** Reference gene(s); single or multiple (geometric mean normalization) */
  referenceGenes: string[];
  /** Control / calibrator group */
  controlGroup: string;
  /** Statistical comparison method */
  statMethod: StatTestMethod;
  /** Scale on which statistical tests are performed */
  statScale: StatScale;
  /** Multiple-comparison p-value adjustment (per-gene family) */
  pAdjustMethod: PAdjustMethod;
  /** Significance level alpha (default 0.05) */
  alpha: number;
  /** IQR outlier filtering on biological replicates (R type-7 quantiles) */
  removeOutliers: boolean;
  /** Technical replicate aggregation */
  techRepAggregation: TechRepAggregation;
  /** Technical replicate SD warning threshold in Cq cycles */
  techRepSdThreshold: number;
  /** Policy for Undetermined / null Cq wells */
  undeterminedPolicy: UndeterminedPolicy;
  /** Cycle cap when undeterminedPolicy === 'cap_cycles' (default 40) */
  cycleCap: number;
  /** Whether Pfaffl/RqPCR uses gene library efficiencies synced from standard curves */
  useGeneLibraryEfficiency: boolean;
  /** Calibration mode for RqPCR */
  rqpcrCalibrationMode: RqPcrCalibrationMode;
  /** High-throughput data-driven normalization mode (default 'reference_genes') */
  arrayNormalization?: ArrayNormalizationMode;
  /** Enable cross-plate Inter-Run Calibration (IRC / Factor-qPCR) */
  enableIrcCalibration?: boolean;
  /** Whether reference stability evaluation uses measured gene efficiencies */
  refStabilityUseEfficiency?: boolean;
  /** Number of deterministic imputations M for MNAR multiple imputation */
  mnarImputations?: number;
  /** Deterministic PRNG seed for MNAR multiple imputation */
  mnarSeed?: number;
  /** Display label for primary factor (Group) in 2-Way ANOVA */
  factor1Name?: string;
  /** Display label for secondary factor (factor2) in 2-Way ANOVA */
  factor2Name?: string;
}

export interface StandardCurveConfig {
  plateId: string;
  lowestConcen: number;
  highestConcen: number;
  dilution: number;
  byMean: boolean;
  /** Ordinary or Weighted Least Squares (Tellinghuisen & Spiess 2014) */
  regressionMode?: StandardCurveRegressionMode;
}

export interface StandardCurvePoint {
  concentration: number;
  logConcentration: number;
  cq: number;
  predictedCq: number;
  inRange: boolean;
  wellIds: string[];
}

export interface StandardCurveResult {
  gene: string;
  slope: number;
  intercept: number;
  rSquared: number;
  pValue: number;
  /** Fractional efficiency E = dilution^(-1/slope) - 1 (e.g. 0.98 = 98%) */
  efficiency: number;
  /** Amplification factor 1 + E = dilution^(-1/slope) (e.g. 1.98) */
  amplificationFactor: number;
  minCq: number;
  maxCq: number;
  dilution: number;
  formula: string;
  points: StandardCurvePoint[];
  passEfficiency: boolean;
  passR2: boolean;
  regressionMode?: StandardCurveRegressionMode;
  slopeSe?: number;
  efficiencySe?: number;
  quadraticPValue?: number | null;
  nonlinearityChiSq?: number | null;
  lod?: number | null;
  lodNote?: string;
  loqLow?: number | null;
  loqHigh?: number | null;
  dynamicRangeLogs?: number | null;
}

export interface TechRepPoint {
  well: string;
  techRep: string;
  cq: number;
  expression: number | null;
  log2Expression: number | null;
}

export interface BioRepExpressionRow {
  gene: string;
  group: string;
  bioRep: string;
  meanCq: number;
  sdCq: number;
  nTechReps: number;
  deltaCt: number | null;
  deltaDeltaCt: number | null;
  expression: number;
  log2Expression: number | null;
  isOutlier?: boolean;
  outOfCurveRange?: boolean;
  propagatedSe?: number | null;
  isImputed?: boolean;
  imputedSd?: number | null;
  techRepValues?: TechRepPoint[];
  factor2?: string;
  blockId?: string;
}

export interface AsymmetricBounds {
  sd: [number, number] | null;
  se: [number, number] | null;
  ci95: [number, number] | null;
}

export interface GroupSummaryRow {
  gene: string;
  group: string;
  n: number;
  mean: number;
  sd: number;
  se: number;
  ciLower: number | null;
  ciUpper: number | null;
  median: number;
  q1: number;
  q3: number;
  meanLog2: number | null;
  sdLog2: number | null;
  geoMean?: number | null;
  asymBounds?: AsymmetricBounds;
  rawPValue: number | null;
  adjustedPValue: number | null;
  pAdjustMethod: PAdjustMethod;
  statMethod: StatTestMethod;
  statScale: StatScale;
  statistic: number | null;
  df: number | null;
  effectSize: number | null;
  significance: string;
  letterGroup: string;
}

export interface NormalityTestResult {
  group: string;
  n: number;
  w: number;
  pValue: number;
  pass: boolean;
}

export interface AssumptionCheckReport {
  gene: string;
  groupCount: number;
  normality: NormalityTestResult[];
  allNormal: boolean;
  leveneF: number | null;
  leveneDf1: number | null;
  leveneDf2: number | null;
  levenePValue: number | null;
  equalVariance: boolean;
  recommendedMethod: StatTestMethod;
  rationale: string;
}

export interface AncovaResidualPoint {
  group: string;
  bioRep: string;
  fitted: number;
  residual: number;
  stdResidual: number;
  theoreticalQuantile: number;
  sqrtAbsStdResidual: number;
}

export interface AncovaGeneDiagnostics {
  gene: string;
  overallGroupF: number;
  df1: number;
  df2: number;
  overallGroupP: number;
  covariateSlope: number;
  covariateSe: number;
  covariateP: number;
  rSquared: number;
  residualShapiroW: number | null;
  residualShapiroP: number | null;
  residualLeveneP: number | null;
  residuals: AncovaResidualPoint[];
}

export interface IrcShiftEntry {
  plateId: string;
  plateName?: string;
  gene: string;
  shiftCq: number;
  nCalibrators: number;
  exceedsThreshold: boolean;
}

export interface PairwiseStatResult {
  gene: string;
  group1: string;
  group2: string;
  testName: string;
  statScale: StatScale;
  statistic: number;
  df: number | null;
  rawPValue: number;
  adjustedPValue: number;
  pAdjustMethod: PAdjustMethod;
  significance: string;
  effectSize: number | null;
  ciLower: number | null;
  ciUpper: number | null;
}

export interface ExpressionAnalysisResult {
  method: QuantMethod;
  statMethod: StatTestMethod;
  statScale: StatScale;
  pAdjustMethod: PAdjustMethod;
  referenceGenesUsed: string[];
  controlGroupUsed: string;
  efficienciesUsed: Record<string, number>;
  summary: GroupSummaryRow[];
  bioReps: BioRepExpressionRow[];
  pairwiseStats: PairwiseStatResult[];
  anovaOverall: Record<string, { statistic: number; df1: number; df2: number; pValue: number }>;
  excludedWellsCount: number;
  warnings: string[];
  arrayNormalizationUsed?: ArrayNormalizationMode;
  imputedWellsCount?: number;
  imputationNote?: string;
  ircShifts?: IrcShiftEntry[];
  assumptionChecks?: Record<string, AssumptionCheckReport>;
  ancovaDiagnostics?: Record<string, AncovaGeneDiagnostics>;
  twoWayAnova?: Record<string, TwoWayAnovaResult>;
  lmmResults?: Record<string, RandomInterceptLmmResult>;
}

export interface GeNormStep {
  step: number;
  remainingGenes: string[];
  eliminatedGene: string | null;
  mValues: Record<string, number>;
  averageM: number;
  pairwiseV?: number | null;
}

export interface RefStabilityEntry {
  gene: string;
  geNormM: number;
  geNormRank: number;
  normFinderStability: number;
  normFinderRank: number;
  bestKeeperSd: number;
  bestKeeperCv: number;
  bestKeeperR: number;
  bestKeeperP: number;
  bestKeeperRank: number;
  deltaCtMeanSd: number;
  deltaCtRank: number;
  comprehensiveGeoMeanRank: number;
  comprehensiveRank: number;
}

export interface RefStabilityReport {
  genes: RefStabilityEntry[];
  geNormSteps: GeNormStep[];
  recommendedPair: string[];
  normFinderBestSingle: string | null;
  normFinderBestPair: [string, string] | null;
  normFinderBestPairStability: number | null;
  efficiencyAware: boolean;
  efficienciesUsed: Record<string, number>;
}

export type DiagnosticSeverity = 'error' | 'warning' | 'info';

export type DiagnosticQuickFix =
  | { kind: 'exclude_wells'; label: string; plateId: string; wellIds: string[]; reason: string }
  | { kind: 'switch_method'; label: string; method: QuantMethod }
  | { kind: 'switch_stat_scale'; label: string; scale: StatScale }
  | { kind: 'set_reference_genes'; label: string; genes: string[] }
  | { kind: 'focus_wells'; label: string; plateId: string; wellIds: string[] }
  | { kind: 'switch_undetermined_policy'; label: string; policy: UndeterminedPolicy }
  | { kind: 'switch_stat_method'; label: string; statMethod: StatTestMethod }
  | { kind: 'switch_chart_style'; label: string; patch: Partial<ChartStyleConfig> }
  | { kind: 'switch_array_normalization'; label: string; mode: ArrayNormalizationMode };

export interface QcDiagnostic {
  id: string;
  code: string;
  severity: DiagnosticSeverity;
  title: string;
  message: string;
  plateId?: string;
  affectedWellIds?: string[];
  affectedGenes?: string[];
  quickFix?: DiagnosticQuickFix;
}

export type ChartType =
  | 'bar_points'
  | 'box_points'
  | 'violin_points'
  | 'heatmap_log2fc'
  | 'superplot'
  | 'violin_superplot'
  | 'volcano'
  | 'ref_transparency';

export type ErrorBarType = 'sd' | 'se' | 'ci95' | 'none';

export type ErrorBarMode = 'asymmetric_log' | 'symmetric_linear';

export type ColorPaletteId = 'okabe_ito' | 'hundred' | 'fifty' | 'twenty' | 'five' | 'one' | 'nature';

export type SignificanceDisplay = 'stars' | 'exact_p' | 'letters' | 'none';

export interface ChartStyleConfig {
  chartType: ChartType;
  yScale: 'linear' | 'log2' | 'log10';
  errorBar: ErrorBarType;
  errorBarMode?: ErrorBarMode;
  log2FoldLabels?: boolean;
  volcanoControlCompareGroup?: string;
  showPoints: boolean;
  significanceDisplay: SignificanceDisplay;
  palette: ColorPaletteId;
  widthCm: number;
  heightCm: number;
  fontSizePt: number;
  legendPosition: 'top' | 'right' | 'bottom' | 'none';
  yAxisLabel: string;
  title: string;
}

export interface AnalysisSnapshot {
  id: string;
  createdAt: string;
  label: string;
  config: AnalysisConfig;
  summaryCount: number;
  significantCount: number;
}

export type CqExtractionMethod =
  | 'linreg_wol'
  | 'td0'
  | 'cy0'
  | 'cy0_corrected'
  | 'sdm'
  | 'fdm';

export type CurveSmoothingMethod =
  | 'none'
  | 'median3'
  | 'moving_avg3'
  | 'savitzky_golay5';

export interface LimitingComponentConfig {
  enabled: boolean;
  componentType: 'primer' | 'dntp' | 'probe';
  /** Molar concentration of the limiting reagent (e.g. 2e-7 M = 200 nM) */
  concentrationMolar: number;
  /** Reaction volume in µL (e.g. 20) */
  reactionVolumeUl: number;
  /** Amplicon length in bp (used when componentType === 'dntp') */
  ampliconLengthBp: number;
}

export interface KineticsConfig {
  cqMethod: CqExtractionMethod;
  smoothing: CurveSmoothingMethod;
  minFluorescenceFold: number;
  efficiencyOutlierTolerance: number;
  enableMeltDeconvolution: boolean;
  targetTmByGene?: Record<string, { expectedTm: number; toleranceC: number }>;
  limitingComponent?: LimitingComponentConfig;
}

export interface MeltPeakInfo {
  tm: number;
  height: number;
  area: number;
  isTarget: boolean;
}

export interface RichardsFitParams {
  fBase: number;
  fMax: number;
  cMid: number;
  slope: number;
  asym: number;
  rSquared: number;
}

export interface WellKineticsResult {
  well: string;
  gene: string;
  group: string;
  bioRep: string;
  baseline: number;
  hasNegativeRawFluorescence: boolean;
  ampStatus: 'positive' | 'negative' | 'noisy' | 'hook_effect' | 'kinetic_outlier';
  cqLinReg: number | null;
  cqFdm: number | null;
  cqSdm: number | null;
  cqCy0: number | null;
  cqCy0Corrected: number | null;
  cqTd0: number | null;
  selectedCq: number | null;
  individualEfficiency: number | null;
  targetMeanEfficiency: number | null;
  f0Arbitrary: number | null;
  nCopy: number | null;
  wolCycles?: [number, number];
  wolThreshold?: number;
  richardsParams?: RichardsFitParams;
  hookLinearSlope: number | null;
  hookLinearP: number | null;
  isHookEffect: boolean;
  kodZScore: number | null;
  sodDistance: number | null;
  isKineticOutlier: boolean;
  meltPeaks?: MeltPeakInfo[];
  meltTargetFraction?: number | null;
  meltCorrectedCq?: number | null;
  meltCorrectedF0?: number | null;
  correctedFluorescence: number[];
}

export interface TargetKineticsSummary {
  gene: string;
  nTotal: number;
  nPositive: number;
  nHook: number;
  nOutliers: number;
  meanEfficiency: number | null;
  sdEfficiency: number | null;
  cvEfficiency: number | null;
  meanTm: number | null;
}

export interface PlateKineticsReport {
  wells: WellKineticsResult[];
  byTarget: TargetKineticsSummary[];
  hasNegativeRawSignal: boolean;
  warnings: string[];
}

export interface TwoWayAnovaResult {
  gene: string;
  factor1Name: string;
  factor2Name: string;
  ssFactor1: number;
  df1: number;
  fFactor1: number;
  pFactor1: number;
  ssFactor2: number;
  df2: number;
  fFactor2: number;
  pFactor2: number;
  ssInteraction: number;
  dfInt: number;
  fInteraction: number;
  pInteraction: number;
  ssError: number;
  dfError: number;
  rSquared: number;
}

export interface RandomInterceptLmmResult {
  gene: string;
  controlGroup: string;
  fixedEffects: Array<{
    group: string;
    estimate: number;
    se: number;
    tStatistic: number;
    df: number;
    pValue: number;
  }>;
  sigmaBlockSq: number;
  sigmaResidSq: number;
  icc: number;
  nBlocks: number;
  nObs: number;
  remlLogLik: number;
  converged: boolean;
}

export type McmcQpcrModelType = 'informed' | 'naive' | 'classic';

export interface McmcQpcrConfig {
  modelType: McmcQpcrModelType;
  /** Single-molecule Cq constant (default 37, Matz et al. 2013) */
  cq1: number;
  /** Total MCMC iterations (default 13000) */
  nitt: number;
  /** Burn-in iterations (default 3000) */
  burnin: number;
  /** Thinning interval (default 10) */
  thin: number;
  /** Include blockId as random effect if present in wells */
  includeBlockRandom: boolean;
  /** Embed plate Cq table inline via textConnection() for 1-file execution */
  embedDataInline: boolean;
}

export interface McmcQpcrImportedRow {
  gene: string;
  contrast: string;
  log2Fc: number;
  lower95: number;
  upper95: number;
  pMcmc: number;
  significance: string;
}

export interface PoissonSamplingInput {
  meanCopies: number;
  /** Fractional PCR efficiency E in (0.5, 1.2], e.g. 0.95 = 95% */
  efficiency: number;
  nTechReps: number;
  /** Optional observed Cq SD across replicates for varPCR theoretical check */
  observedCqSd?: number;
  /** Technical assay floor Cq SD (default 0.05) */
  assayFloorCqSd?: number;
}

export interface PoissonCurvePoint {
  copies: number;
  pDetectSingle: number;
  pDetectMulti: number;
  poissonCqSd: number;
  poissonCv: number;
}

export interface PoissonSamplingResult {
  meanCopies: number;
  efficiency: number;
  amplificationFactor: number;
  nTechReps: number;
  pZeroSingleWell: number;
  pDetectSingleWell: number;
  pDetectAnyRep: number;
  poissonCvSingle: number;
  poissonCvMean: number;
  poissonCqSd: number;
  lod95SingleWell: number;
  lod95MultiRep: number;
  varPcrEstimatedCopies: number | null;
  varPcrExcessVariance: number | null;
  curvePoints: PoissonCurvePoint[];
}

export interface PlateLayoutPlanInput {
  nGroups: number;
  nBioRepsPerGroup: number;
  nTechReps: number;
  nTargetGenes: number;
  nRefGenes: number;
  plateFormat: 96 | 384;
  includeNtcPerGene: boolean;
  includeNoRtPerSample: boolean;
  nIrcWellsPerGene: number;
}

export interface PlateLayoutStrategySummary {
  strategy: 'sample_maximization' | 'gene_maximization';
  platesNeeded: number;
  itemsPerPlate: number;
  wellsUsed: number;
  capacityWells: number;
  utilizationPct: number;
  ircRequired: boolean;
  ircWellsAdded: number;
  notes: string;
}

export interface PlateLayoutPlanComparison {
  sampleMax: PlateLayoutStrategySummary;
  geneMax: PlateLayoutStrategySummary;
  recommended: 'sample_maximization' | 'gene_maximization';
  totalBiologicalSamples: number;
  totalGenes: number;
}

export interface PowerCalcInput {
  targetLog2Fc: number;
  bioSdLog2: number;
  alpha: number;
  targetPower: number;
}

export interface PowerCalcResult {
  nPerGroup: number;
  achievedPower: number;
  effectSizeD: number;
  totalSamplesTwoGroups: number;
}

export interface QpcrProject {
  schemaVersion: '2.0.0';
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  plates: PlateData[];
  activeExpressionPlateId: string | null;
  activeStandardCurvePlateId: string | null;
  geneLibrary: Record<string, GeneEfficiencyEntry>;
  standardCurveConfig: StandardCurveConfig;
  analysisConfig: AnalysisConfig;
  kineticsConfig?: KineticsConfig;
  chartStyle: ChartStyleConfig;
  notes: string;
  snapshots: AnalysisSnapshot[];
}
