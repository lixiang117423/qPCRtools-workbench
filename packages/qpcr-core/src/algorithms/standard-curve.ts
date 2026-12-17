import type { StandardCurveConfig, StandardCurvePoint, StandardCurveResult, WellRecord } from '../types/index.js';
import { fUpperTailP, tTwoSidedP } from '../stats/distributions.js';
import { mean, median, sampleStdDev, sampleVariance } from '../stats/tests.js';
import { uniqueOrdered } from '../parsers/plate-utils.js';

interface RegressionOutput {
  slope: number;
  intercept: number;
  rSquared: number;
  pValue: number;
  slopeSe: number;
  sse: number;
}

function weightedLinearRegression(x: number[], y: number[], weights: number[]): RegressionOutput {
  const n = x.length;
  if (n < 2) {
    return {
      slope: Number.NaN,
      intercept: Number.NaN,
      rSquared: Number.NaN,
      pValue: Number.NaN,
      slopeSe: Number.NaN,
      sse: Number.NaN,
    };
  }
  let wSum = 0;
  let wxSum = 0;
  let wySum = 0;
  for (let i = 0; i < n; i += 1) {
    const w = weights[i] > 0 && Number.isFinite(weights[i]) ? weights[i] : 1;
    wSum += w;
    wxSum += w * x[i];
    wySum += w * y[i];
  }
  if (!(wSum > 0)) {
    return {
      slope: Number.NaN,
      intercept: Number.NaN,
      rSquared: Number.NaN,
      pValue: Number.NaN,
      slopeSe: Number.NaN,
      sse: Number.NaN,
    };
  }
  const mx = wxSum / wSum;
  const my = wySum / wSum;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i += 1) {
    const w = weights[i] > 0 && Number.isFinite(weights[i]) ? weights[i] : 1;
    const dx = x[i] - mx;
    const dy = y[i] - my;
    sxx += w * dx * dx;
    syy += w * dy * dy;
    sxy += w * dx * dy;
  }
  if (!(sxx > 0)) {
    return {
      slope: Number.NaN,
      intercept: Number.NaN,
      rSquared: Number.NaN,
      pValue: Number.NaN,
      slopeSe: Number.NaN,
      sse: Number.NaN,
    };
  }
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const rSquared = syy > 0 ? (sxy * sxy) / (sxx * syy) : 1;

  let sse = 0;
  for (let i = 0; i < n; i += 1) {
    const w = weights[i] > 0 && Number.isFinite(weights[i]) ? weights[i] : 1;
    const resid = y[i] - (slope * x[i] + intercept);
    sse += w * resid * resid;
  }

  let pValue = Number.NaN;
  let slopeSe = Number.NaN;
  if (n > 2) {
    const df = n - 2;
    slopeSe = Math.sqrt(Math.max(0, sse / df) / sxx);
    if (slopeSe > 0) {
      pValue = tTwoSidedP(slope / slopeSe, df);
    } else {
      pValue = slope === 0 ? 1 : 0;
    }
  }

  return { slope, intercept, rSquared, pValue, slopeSe, sse };
}

/** 求解小型线性方程组 A * beta = b（列主元高斯消元） */
function solveSmallSystem(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r += 1) {
      const v = Math.abs(M[r][col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (!(maxVal > 1e-14)) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const pivot = M[col][col];
    for (let r = col + 1; r < n; r += 1) {
      const factor = M[r][col] / pivot;
      for (let c = col; c <= n; c += 1) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }
  const sol = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i -= 1) {
    let sum = M[i][n];
    for (let j = i + 1; j < n; j += 1) sum -= M[i][j] * sol[j];
    sol[i] = sum / M[i][i];
  }
  return sol;
}

/** 加权二次拟合检验非线性失真（Extra-SS F-test + Δχ²） */
function evaluateQuadraticNonlinearity(
  x: number[],
  y: number[],
  weights: number[],
  sseLinear: number,
  pooledRepVar: number
): { quadraticPValue: number | null; nonlinearityChiSq: number | null } {
  const n = x.length;
  const distinctX = new Set(x.map((v) => v.toPrecision(10))).size;
  if (n < 4 || distinctX < 3 || !Number.isFinite(sseLinear)) {
    return { quadraticPValue: null, nonlinearityChiSq: null };
  }
  const xMean = mean(x);
  const xc = x.map((v) => v - xMean);
  const A = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const rhs = [0, 0, 0];
  for (let i = 0; i < n; i += 1) {
    const w = weights[i] > 0 && Number.isFinite(weights[i]) ? weights[i] : 1;
    const f = [1, xc[i], xc[i] * xc[i]];
    for (let r = 0; r < 3; r += 1) {
      rhs[r] += w * f[r] * y[i];
      for (let c = 0; c < 3; c += 1) {
        A[r][c] += w * f[r] * f[c];
      }
    }
  }
  const beta = solveSmallSystem(A, rhs);
  if (!beta) return { quadraticPValue: null, nonlinearityChiSq: null };
  let sseQuad = 0;
  for (let i = 0; i < n; i += 1) {
    const w = weights[i] > 0 && Number.isFinite(weights[i]) ? weights[i] : 1;
    const pred = beta[0] + beta[1] * xc[i] + beta[2] * xc[i] * xc[i];
    const resid = y[i] - pred;
    sseQuad += w * resid * resid;
  }
  const sseDiff = Math.max(0, sseLinear - sseQuad);
  const df2 = n - 3;
  const mseQuad = sseQuad / df2;
  const fStat = mseQuad > 1e-15 ? sseDiff / mseQuad : sseDiff > 1e-12 ? 1e12 : 0;
  const quadraticPValue = fUpperTailP(fStat, 1, df2);
  const nonlinearityChiSq = pooledRepVar > 1e-12 ? sseDiff / pooledRepVar : sseDiff;
  return { quadraticPValue, nonlinearityChiSq };
}

export function calculateEfficiencyFromSlope(slope: number, dilution: number): number {
  if (!Number.isFinite(slope) || slope === 0 || !(dilution > 1)) return Number.NaN;
  return Math.pow(dilution, -1 / slope) - 1;
}

export function formatCurveFormula(slope: number, intercept: number): string {
  if (!Number.isFinite(slope) || !Number.isFinite(intercept)) return 'N/A';
  const sign = intercept >= 0 ? '+' : '-';
  return `y = ${slope.toFixed(3)}x ${sign} ${Math.abs(intercept).toFixed(3)}`;
}

/**
 * 计算所有基因的标准曲线（对齐 R CalCurve() 与 C++ StandardCurve::calculate）
 * 支持孔级非破坏性排除、范围外点保留展示（标为 inRange=false）、以及按浓度均值或逐孔拟合。
 */
export function calculateStandardCurves(
  wells: WellRecord[],
  config: Omit<StandardCurveConfig, 'plateId'>
): StandardCurveResult[] {
  const { lowestConcen, highestConcen, dilution, byMean } = config;
  const regressionMode = config.regressionMode ?? 'ols';
  const logBase = Math.log(dilution);

  // 所有非排除且有有效浓度的标准品孔（含 Undetermined，用于计算 LoD 检出率）
  const allConcWells = wells.filter(
    (w) =>
      !w.excluded &&
      w.concentration !== null &&
      w.concentration !== undefined &&
      Number.isFinite(w.concentration) &&
      w.concentration > 0 &&
      w.gene.trim() !== ''
  );

  const activeWells = allConcWells.filter((w) => w.cq !== null && Number.isFinite(w.cq));

  const genes = uniqueOrdered(activeWells.map((w) => w.gene));
  const results: StandardCurveResult[] = [];

  for (const gene of genes) {
    const geneWells = activeWells.filter((w) => w.gene === gene);
    const geneAllConcWells = allConcWells.filter((w) => w.gene === gene);
    const inRangeWells = geneWells.filter(
      (w) =>
        (w.concentration as number) >= lowestConcen &&
        (w.concentration as number) <= highestConcen
    );

    // 按浓度汇总技术重复方差（用于 WLS 权重与池化重复方差）
    const repVarByConc = new Map<number, { variance: number; count: number }>();
    const byConcRaw = new Map<number, number[]>();
    for (const w of inRangeWells) {
      const c = w.concentration as number;
      const arr = byConcRaw.get(c) ?? [];
      arr.push(w.cq as number);
      byConcRaw.set(c, arr);
    }
    const positiveVars: number[] = [];
    let pooledNum = 0;
    let pooledDen = 0;
    for (const [c, vals] of byConcRaw.entries()) {
      if (vals.length >= 2) {
        const v = Math.max(1e-6, sampleVariance(vals));
        repVarByConc.set(c, { variance: v, count: vals.length });
        positiveVars.push(v);
        pooledNum += (vals.length - 1) * v;
        pooledDen += vals.length - 1;
      }
    }
    const fallbackVar = positiveVars.length > 0 ? median(positiveVars) : 1.0;
    const pooledRepVar = pooledDen > 0 ? pooledNum / pooledDen : 0;

    const buildSeries = (subset: WellRecord[]) => {
      if (!byMean) {
        const sorted = subset
          .slice()
          .sort((a, b) => (a.concentration as number) - (b.concentration as number));
        return sorted.map((w) => {
          const c = w.concentration as number;
          const vInfo = repVarByConc.get(c);
          const weight = regressionMode === 'wls' ? 1 / (vInfo ? vInfo.variance : fallbackVar) : 1;
          return {
            concentration: c,
            logConcentration: Math.log(c) / logBase,
            cq: w.cq as number,
            wellIds: [w.well],
            weight,
          };
        });
      }
      const byConc = new Map<number, WellRecord[]>();
      for (const w of subset) {
        const c = w.concentration as number;
        const list = byConc.get(c) ?? [];
        list.push(w);
        byConc.set(c, list);
      }
      return Array.from(byConc.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([conc, list]) => {
          const vInfo = repVarByConc.get(conc);
          const weight =
            regressionMode === 'wls'
              ? list.length / (vInfo ? vInfo.variance : fallbackVar)
              : 1;
          return {
            concentration: conc,
            logConcentration: Math.log(conc) / logBase,
            cq: mean(list.map((w) => w.cq as number)),
            wellIds: list.map((w) => w.well),
            weight,
          };
        });
    };

    const fitSeries = buildSeries(inRangeWells);
    if (fitSeries.length < 2) continue;

    const xFit = fitSeries.map((p) => p.logConcentration);
    const yFit = fitSeries.map((p) => p.cq);
    const wFit = fitSeries.map((p) => p.weight);
    const reg = weightedLinearRegression(xFit, yFit, wFit);
    const efficiency = calculateEfficiencyFromSlope(reg.slope, dilution);
    const amplificationFactor = 1 + efficiency;
    const minCq = Math.min(...yFit);
    const maxCq = Math.max(...yFit);

    // Delta 法估算扩增效率标准误
    const efficiencySe =
      Number.isFinite(reg.slopeSe) && Number.isFinite(reg.slope) && reg.slope !== 0
        ? Math.abs((Math.log(dilution) * Math.pow(dilution, -1 / reg.slope)) / (reg.slope * reg.slope)) * reg.slopeSe
        : Number.NaN;

    const { quadraticPValue, nonlinearityChiSq } = evaluateQuadraticNonlinearity(
      xFit,
      yFit,
      wFit,
      reg.sse,
      regressionMode === 'wls' ? 1 : pooledRepVar
    );

    // LoD / LoQ 与动态范围估算（MIQE 2.0）
    const concStats = new Map<number, { total: number; detected: number; cqs: number[] }>();
    for (const w of geneAllConcWells) {
      const c = w.concentration as number;
      const st = concStats.get(c) ?? { total: 0, detected: 0, cqs: [] };
      st.total += 1;
      if (w.cq !== null && Number.isFinite(w.cq)) {
        st.detected += 1;
        st.cqs.push(w.cq);
      }
      concStats.set(c, st);
    }
    const sortedConcLevels = Array.from(concStats.entries()).sort((a, b) => a[0] - b[0]);
    let lod: number | null = null;
    let lodNote = '';
    for (const [c, st] of sortedConcLevels) {
      if (st.total > 0 && st.detected / st.total >= 0.95) {
        lod = c;
        lodNote = `Lowest level with ≥95% detection (${st.detected}/${st.total})`;
        break;
      }
    }
    if (lod === null) {
      const firstDetected = sortedConcLevels.find(([, st]) => st.detected > 0);
      if (firstDetected) {
        lod = firstDetected[0];
        lodNote = `Lowest detected level (${firstDetected[1].detected}/${firstDetected[1].total})`;
      }
    }

    const loqLevels = sortedConcLevels.filter(([c, st]) => {
      if (c < lowestConcen || c > highestConcen) return false;
      if (st.detected === 0 || st.detected < st.total) return false;
      if (st.cqs.length >= 2 && sampleStdDev(st.cqs) > 0.5) return false;
      return true;
    });
    const loqLow = loqLevels.length > 0 ? loqLevels[0][0] : null;
    const loqHigh = loqLevels.length > 0 ? loqLevels[loqLevels.length - 1][0] : null;
    const dynamicRangeLogs =
      loqLow !== null && loqHigh !== null && loqLow > 0 && loqHigh > loqLow
        ? Math.log10(loqHigh / loqLow)
        : null;

    const allSeries = buildSeries(geneWells);
    const points: StandardCurvePoint[] = allSeries.map((p) => ({
      concentration: p.concentration,
      logConcentration: p.logConcentration,
      cq: p.cq,
      predictedCq: reg.slope * p.logConcentration + reg.intercept,
      inRange: p.concentration >= lowestConcen && p.concentration <= highestConcen,
      wellIds: p.wellIds,
    }));

    results.push({
      gene,
      slope: reg.slope,
      intercept: reg.intercept,
      rSquared: reg.rSquared,
      pValue: reg.pValue,
      efficiency,
      amplificationFactor,
      minCq,
      maxCq,
      dilution,
      formula: formatCurveFormula(reg.slope, reg.intercept),
      points,
      passEfficiency: Number.isFinite(efficiency) && efficiency >= 0.9 && efficiency <= 1.1,
      passR2: Number.isFinite(reg.rSquared) && reg.rSquared >= 0.98,
      regressionMode,
      slopeSe: reg.slopeSe,
      efficiencySe,
      quadraticPValue,
      nonlinearityChiSq,
      lod,
      lodNote,
      loqLow,
      loqHigh,
      dynamicRangeLogs,
    });
  }

  return results;
}
