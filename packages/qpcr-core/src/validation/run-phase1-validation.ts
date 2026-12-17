import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  calculateExpression,
  calculateStandardCurves,
  evaluateReferenceStability,
  leveneTest,
  normalizeArrayCqMatrix,
  runAncovaForGene,
  shapiroWilkTest,
  type AnalysisConfig,
  type WellRecord,
} from '../index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const repoRoot = resolve(__dirname, '../../../../');
const outPath = resolve(repoRoot, 'code/validation/results/phase1_ts_output.json');

function makeWell(partial: Partial<WellRecord> & { well: string; gene: string; group: string; bioRep: string; cq: number | null }): WellRecord {
  return { row: 0, col: 0, techRep: '1', role: 'unknown', ...partial };
}

// 1. 效率感知 geNorm & Comparative ΔCt 数据集
const refSamples = [
  { group: 'Ctrl', bioRep: '1', RefA: 20.0, RefB: 21.0, RefC: 22.0, VarD: 19.0 },
  { group: 'Ctrl', bioRep: '2', RefA: 21.0, RefB: 22.2, RefC: 23.0, VarD: 21.5 },
  { group: 'Trt', bioRep: '1', RefA: 22.0, RefB: 23.4, RefC: 24.0, VarD: 24.0 },
  { group: 'Trt', bioRep: '2', RefA: 23.0, RefB: 24.6, RefC: 25.0, VarD: 20.2 },
];
const refWells: WellRecord[] = [];
let wIdx = 1;
for (const s of refSamples) {
  for (const g of ['RefA', 'RefB', 'RefC', 'VarD'] as const) {
    refWells.push(makeWell({ well: `A${String(wIdx++).padStart(2, '0')}`, gene: g, group: s.group, bioRep: s.bioRep, cq: s[g] }));
  }
}
const refLib = {
  RefA: { gene: 'RefA', amplificationFactor: 2.0, efficiency: 1.0, source: 'standard_curve' as const },
  RefB: { gene: 'RefB', amplificationFactor: 1.78, efficiency: 0.78, source: 'standard_curve' as const },
  RefC: { gene: 'RefC', amplificationFactor: 1.92, efficiency: 0.92, source: 'standard_curve' as const },
  VarD: { gene: 'VarD', amplificationFactor: 1.95, efficiency: 0.95, source: 'standard_curve' as const },
};
const refReport = evaluateReferenceStability(refWells, refLib, { useEfficiency: true });

// 2. WLS 标曲 + 二次非线性检验数据集
const scData = [
  { c: 1, cqs: [34.4, 34.0, 33.6] },
  { c: 10, cqs: [30.72, 30.68, 30.64] },
  { c: 100, cqs: [27.38, 27.36, 27.34] },
  { c: 1000, cqs: [24.06, 24.04, 24.02] },
  { c: 10000, cqs: [20.92, 20.88, 20.84] },
];
const scWells: WellRecord[] = [];
wIdx = 1;
for (const lv of scData) {
  for (const cq of lv.cqs) {
    scWells.push(
      makeWell({
        well: `B${String(wIdx++).padStart(2, '0')}`,
        gene: 'WlsGene',
        group: 'Std',
        bioRep: '1',
        role: 'standard',
        concentration: lv.c,
        cq,
      })
    );
  }
}
const wlsCurve = calculateStandardCurves(scWells, {
  lowestConcen: 1,
  highestConcen: 10000,
  dilution: 10,
  byMean: false,
  regressionMode: 'wls',
})[0];

// 3. Common Base wΔCq & qBase CNRQ & 非对称 CI 数据集
const exprData = [
  { group: 'Ctrl', bioRep: '1', Actin: 20.1, GOI: 25.2 },
  { group: 'Ctrl', bioRep: '2', Actin: 20.4, GOI: 25.5 },
  { group: 'Ctrl', bioRep: '3', Actin: 19.8, GOI: 24.8 },
  { group: 'Ctrl', bioRep: '4', Actin: 20.2, GOI: 25.1 },
  { group: 'Trt', bioRep: '1', Actin: 20.0, GOI: 23.1 },
  { group: 'Trt', bioRep: '2', Actin: 20.5, GOI: 23.6 },
  { group: 'Trt', bioRep: '3', Actin: 19.9, GOI: 22.8 },
  { group: 'Trt', bioRep: '4', Actin: 20.3, GOI: 23.2 },
];
const exprWells: WellRecord[] = [];
wIdx = 1;
for (const r of exprData) {
  exprWells.push(makeWell({ well: `C${String(wIdx++).padStart(2, '0')}`, gene: 'Actin', group: r.group, bioRep: r.bioRep, cq: r.Actin }));
  exprWells.push(makeWell({ well: `C${String(wIdx++).padStart(2, '0')}`, gene: 'GOI', group: r.group, bioRep: r.bioRep, cq: r.GOI }));
}
const exprLib = {
  Actin: { gene: 'Actin', amplificationFactor: 1.96, efficiency: 0.96, source: 'standard_curve' as const },
  GOI: { gene: 'GOI', amplificationFactor: 1.88, efficiency: 0.88, source: 'standard_curve' as const },
};
const baseCfg: AnalysisConfig = {
  method: 'common_base_wdct',
  referenceGenes: ['Actin'],
  controlGroup: 'Ctrl',
  statMethod: 'welch_t',
  statScale: 'log2_dct',
  pAdjustMethod: 'holm',
  alpha: 0.05,
  removeOutliers: false,
  techRepAggregation: 'mean',
  techRepSdThreshold: 0.5,
  undeterminedPolicy: 'omit',
  cycleCap: 40,
  useGeneLibraryEfficiency: true,
  rqpcrCalibrationMode: 'paired_by_biorep',
};
const wdctRes = calculateExpression(exprWells, baseCfg, exprLib);
const cnrqRes = calculateExpression(exprWells, { ...baseCfg, method: 'qbase_cnrq' }, exprLib);

// 4. 分位数归一化 & 全局均值归一化
const normItems = [
  { gene: 'G1', group: 'S', bioRep: '1', meanCq: 20.2, sdCq: 0, nTechReps: 1 },
  { gene: 'G2', group: 'S', bioRep: '1', meanCq: 24.5, sdCq: 0, nTechReps: 1 },
  { gene: 'G3', group: 'S', bioRep: '1', meanCq: 29.1, sdCq: 0, nTechReps: 1 },
  { gene: 'G4', group: 'S', bioRep: '1', meanCq: 22.0, sdCq: 0, nTechReps: 1 },
  { gene: 'G1', group: 'S', bioRep: '2', meanCq: 21.8, sdCq: 0, nTechReps: 1 },
  { gene: 'G2', group: 'S', bioRep: '2', meanCq: 25.9, sdCq: 0, nTechReps: 1 },
  { gene: 'G3', group: 'S', bioRep: '2', meanCq: 31.0, sdCq: 0, nTechReps: 1 },
  { gene: 'G4', group: 'S', bioRep: '2', meanCq: 23.4, sdCq: 0, nTechReps: 1 },
  { gene: 'G1', group: 'S', bioRep: '3', meanCq: 19.5, sdCq: 0, nTechReps: 1 },
  { gene: 'G2', group: 'S', bioRep: '3', meanCq: 23.8, sdCq: 0, nTechReps: 1 },
  { gene: 'G3', group: 'S', bioRep: '3', meanCq: 28.0, sdCq: 0, nTechReps: 1 },
  { gene: 'G4', group: 'S', bioRep: '3', meanCq: 21.1, sdCq: 0, nTechReps: 1 },
];
const quantNorm = normalizeArrayCqMatrix(normItems, 'quantile');
const globalNorm = normalizeArrayCqMatrix(normItems, 'global_mean');

// 5. Shapiro-Wilk 多样本量对账
const swSamples = {
  n3: [1.2, 2.5, 4.9],
  n5: [1.1, 1.5, 1.8, 2.2, 3.9],
  n8: [10.2, 10.5, 10.8, 11.1, 11.4, 11.6, 12.0, 12.5],
  n15: [2.1, 2.4, 2.5, 2.8, 3.0, 3.1, 3.3, 3.4, 3.6, 3.8, 4.0, 4.2, 4.5, 4.9, 5.5],
  n30: Array.from({ length: 30 }, (_, i) => Number((20 + Math.sin(i * 0.7) * 1.5 + i * 0.08).toFixed(4))),
};
const swOut = Object.fromEntries(
  Object.entries(swSamples).map(([k, vals]) => [k, { values: vals, ...shapiroWilkTest(vals) }])
);

// 6. Brown-Forsythe Levene 对账
const levGroups = [
  [10.1, 10.4, 9.8, 10.2, 10.0],
  [12.0, 13.5, 11.2, 14.1, 12.8],
  [8.5, 8.7, 8.4, 8.9, 8.6],
];
const levOut = leveneTest(levGroups);

// 7. ANCOVA 对账
const ancovaRows = [
  { group: 'Ctrl', bioRep: '1', targetCq: 25.0, refCq: 20.0 },
  { group: 'Ctrl', bioRep: '2', targetCq: 26.2, refCq: 21.0 },
  { group: 'Ctrl', bioRep: '3', targetCq: 24.1, refCq: 19.2 },
  { group: 'Ctrl', bioRep: '4', targetCq: 25.5, refCq: 20.4 },
  { group: 'Trt1', bioRep: '1', targetCq: 22.0, refCq: 20.1 },
  { group: 'Trt1', bioRep: '2', targetCq: 23.1, refCq: 21.0 },
  { group: 'Trt1', bioRep: '3', targetCq: 21.2, refCq: 19.3 },
  { group: 'Trt1', bioRep: '4', targetCq: 22.4, refCq: 20.4 },
  { group: 'Trt2', bioRep: '1', targetCq: 23.8, refCq: 20.2 },
  { group: 'Trt2', bioRep: '2', targetCq: 24.9, refCq: 21.1 },
  { group: 'Trt2', bioRep: '3', targetCq: 23.0, refCq: 19.4 },
  { group: 'Trt2', bioRep: '4', targetCq: 24.2, refCq: 20.5 },
];
const ancovaOut = runAncovaForGene({
  gene: 'GOI',
  rows: ancovaRows,
  controlGroup: 'Ctrl',
  groups: ['Ctrl', 'Trt1', 'Trt2'],
  alpha: 0.05,
  pAdjustMethod: 'holm',
})!;

const payload = {
  refStability: {
    genes: refReport.genes.map((g) => ({ gene: g.gene, geNormM: g.geNormM, deltaCtMeanSd: g.deltaCtMeanSd })),
  },
  wlsCurve: {
    slope: wlsCurve.slope,
    intercept: wlsCurve.intercept,
    rSquared: wlsCurve.rSquared,
    pValue: wlsCurve.pValue,
    efficiency: wlsCurve.efficiency,
    quadraticPValue: wlsCurve.quadraticPValue,
  },
  wdct: wdctRes.bioReps.map((b) => ({ group: b.group, bioRep: b.bioRep, expression: b.expression, log2Expression: b.log2Expression })),
  cnrq: cnrqRes.bioReps.map((b) => ({ group: b.group, bioRep: b.bioRep, expression: b.expression })),
  asymCiTrt: wdctRes.summary.find((r) => r.group === 'Trt')!.asymBounds!.ci95,
  quantNorm: quantNorm.map((x) => ({ gene: x.gene, bioRep: x.bioRep, meanCq: x.meanCq })),
  globalNorm: globalNorm.map((x) => ({ gene: x.gene, bioRep: x.bioRep, meanCq: x.meanCq })),
  shapiroWilk: swOut,
  levene: { groups: levGroups, ...levOut },
  ancova: {
    rows: ancovaRows,
    overallGroupF: ancovaOut.diagnostics.overallGroupF,
    overallGroupP: ancovaOut.diagnostics.overallGroupP,
    covariateSlope: ancovaOut.diagnostics.covariateSlope,
    covariateSe: ancovaOut.diagnostics.covariateSe,
    covariateP: ancovaOut.diagnostics.covariateP,
    rSquared: ancovaOut.diagnostics.rSquared,
    pairwise: ancovaOut.pairwise.map((p) => ({
      group2: p.group2,
      statistic: p.statistic,
      rawPValue: p.rawPValue,
      adjustedPValue: p.adjustedPValue,
      effectSize: p.effectSize,
    })),
    residuals: ancovaOut.diagnostics.residuals.map((r) => r.residual),
  },
};

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8');
console.log(`Wrote Phase 1 TS validation output to ${outPath}`);
