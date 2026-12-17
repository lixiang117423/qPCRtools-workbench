import type { AncovaGeneDiagnostics, AncovaResidualPoint, PAdjustMethod, PairwiseStatResult } from '../types/index.js';
import { adjustPValues } from './adjustments.js';
import { leveneTest, shapiroWilkTest } from './assumptions.js';
import { fUpperTailP, normalQuantile, tTwoSidedCritical, tTwoSidedP } from './distributions.js';
import { formatSignificance, mean } from './tests.js';

export interface AncovaInputRow {
  group: string;
  bioRep: string;
  targetCq: number;
  refCq: number;
}

export interface AncovaOutput {
  diagnostics: AncovaGeneDiagnostics;
  pairwise: PairwiseStatResult[];
  treatedStats: Map<
    string,
    {
      rawP: number;
      adjP: number;
      statistic: number;
      df: number;
      effectSize: number;
      significance: string;
    }
  >;
}

/** 列主元高斯-约旦求逆，用于小型正规方程矩阵 (X^T X)^(-1) */
function invertMatrix(mat: number[][]): number[][] | null {
  const n = mat.length;
  const aug = mat.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);

  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let maxVal = Math.abs(aug[col][col]);
    for (let r = col + 1; r < n; r += 1) {
      const v = Math.abs(aug[r][col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (!(maxVal > 1e-12)) return null;
    if (pivotRow !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivotRow];
      aug[pivotRow] = tmp;
    }
    const pivot = aug[col][col];
    for (let c = 0; c < 2 * n; c += 1) aug[col][c] /= pivot;
    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const factor = aug[r][col];
      if (factor === 0) continue;
      for (let c = 0; c < 2 * n; c += 1) {
        aug[r][c] -= factor * aug[col][c];
      }
    }
  }
  return aug.map((row) => row.slice(n));
}

function fitOls(X: number[][], y: number[]): {
  beta: number[];
  xtxInv: number[][];
  fitted: number[];
  residuals: number[];
  sse: number;
  sst: number;
} | null {
  const n = X.length;
  const p = X[0]?.length ?? 0;
  if (n <= p || p === 0) return null;

  const xtx: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const xty: number[] = new Array<number>(p).fill(0);
  for (let i = 0; i < n; i += 1) {
    const xi = X[i];
    const yi = y[i];
    for (let r = 0; r < p; r += 1) {
      xty[r] += xi[r] * yi;
      for (let c = 0; c < p; c += 1) {
        xtx[r][c] += xi[r] * xi[c];
      }
    }
  }
  const xtxInv = invertMatrix(xtx);
  if (!xtxInv) return null;

  const beta = new Array<number>(p).fill(0);
  for (let r = 0; r < p; r += 1) {
    let s = 0;
    for (let c = 0; c < p; c += 1) s += xtxInv[r][c] * xty[c];
    beta[r] = s;
  }

  const yMean = mean(y);
  const fitted = new Array<number>(n);
  const residuals = new Array<number>(n);
  let sse = 0;
  let sst = 0;
  for (let i = 0; i < n; i += 1) {
    let yh = 0;
    for (let c = 0; c < p; c += 1) yh += X[i][c] * beta[c];
    fitted[i] = yh;
    const e = y[i] - yh;
    residuals[i] = e;
    sse += e * e;
    const dy = y[i] - yMean;
    sst += dy * dy;
  }

  return { beta, xtxInv, fitted, residuals, sse, sst };
}

/**
 * 多变量协方差分析 ANCOVA（Hampton et al., 2025, Biochem Biophys Rep）
 * 拟合线性模型 Cq_target = β0 + Σ β_g I(Group = g) + β_ref * Cq_ref + ε
 * 输出组间偏 F 检验（Type III SS）、各处理组 vs 对照组对比及残差 Q-Q / Scale-Location 诊断。
 */
export function runAncovaForGene(params: {
  gene: string;
  rows: AncovaInputRow[];
  controlGroup: string;
  groups: string[];
  alpha: number;
  pAdjustMethod: PAdjustMethod;
}): AncovaOutput | null {
  const { gene, rows, controlGroup, groups, alpha, pAdjustMethod } = params;
  const clean = rows.filter((r) => Number.isFinite(r.targetCq) && Number.isFinite(r.refCq));
  const presentGroups = groups.filter((g) => clean.some((r) => r.group === g));
  if (presentGroups.length < 2) return null;

  const baseCtrl = presentGroups.includes(controlGroup) ? controlGroup : presentGroups[0];
  const treatedGroups = presentGroups.filter((g) => g !== baseCtrl);
  const n = clean.length;
  const pFull = 1 + treatedGroups.length + 1;
  if (n <= pFull) return null;

  const XFull = clean.map((r) => {
    const row = new Array<number>(pFull).fill(0);
    row[0] = 1;
    const tIdx = treatedGroups.indexOf(r.group);
    if (tIdx >= 0) row[1 + tIdx] = 1;
    row[pFull - 1] = r.refCq;
    return row;
  });
  const y = clean.map((r) => r.targetCq);

  const fullFit = fitOls(XFull, y);
  if (!fullFit) return null;

  // 简约模型：仅含截距与内参协变量 Cq_ref
  const XReduced = clean.map((r) => [1, r.refCq]);
  const reducedFit = fitOls(XReduced, y);
  if (!reducedFit) return null;

  const df1 = treatedGroups.length;
  const df2 = n - pFull;
  const mse = fullFit.sse / df2;
  const ssGroup = Math.max(0, reducedFit.sse - fullFit.sse);
  const overallGroupF = mse > 1e-15 ? (ssGroup / df1) / mse : ssGroup > 1e-12 ? 1e12 : 0;
  const overallGroupP = fUpperTailP(overallGroupF, df1, df2);

  const covIdx = pFull - 1;
  const covariateSlope = fullFit.beta[covIdx];
  const covariateSe = Math.sqrt(Math.max(0, mse * fullFit.xtxInv[covIdx][covIdx]));
  const covariateT = covariateSe > 0 ? covariateSlope / covariateSe : 0;
  const covariateP = covariateSe > 0 ? tTwoSidedP(covariateT, df2) : 1;
  const rSquared = fullFit.sst > 0 ? Math.max(0, 1 - fullFit.sse / fullFit.sst) : 1;

  // 各处理组 vs 对照组回归系数对比（ΔCq_adj = β_g，负值表示处理组 Cq 更低即表达上调）
  const tCrit = tTwoSidedCritical(alpha, df2);
  const rawList = treatedGroups.map((grp, idx) => {
    const col = 1 + idx;
    const est = fullFit.beta[col];
    const se = Math.sqrt(Math.max(0, mse * fullFit.xtxInv[col][col]));
    const tStat = se > 0 ? est / se : 0;
    const rawP = se > 0 ? tTwoSidedP(tStat, df2) : 1;
    return {
      grp,
      est,
      se,
      tStat,
      rawP,
      ciLower: Number.isFinite(tCrit) ? est - tCrit * se : null,
      ciUpper: Number.isFinite(tCrit) ? est + tCrit * se : null,
    };
  });

  const adjPs = adjustPValues(
    rawList.map((r) => r.rawP),
    pAdjustMethod
  );

  const pairwise: PairwiseStatResult[] = [];
  const treatedStats = new Map<
    string,
    { rawP: number; adjP: number; statistic: number; df: number; effectSize: number; significance: string }
  >();

  rawList.forEach((item, idx) => {
    const adjP = adjPs[idx];
    const sig = formatSignificance(adjP);
    pairwise.push({
      gene,
      group1: baseCtrl,
      group2: item.grp,
      testName: 'ANCOVA (Ref Covariate)',
      statScale: 'log2_dct',
      statistic: item.tStat,
      df: df2,
      rawPValue: item.rawP,
      adjustedPValue: adjP,
      pAdjustMethod,
      significance: sig,
      effectSize: -item.est, // -β_g 对应对数上调方向（-ΔΔCq 等价尺度）
      ciLower: item.ciLower,
      ciUpper: item.ciUpper,
    });
    treatedStats.set(item.grp, {
      rawP: item.rawP,
      adjP,
      statistic: item.tStat,
      df: df2,
      effectSize: -item.est,
      significance: sig,
    });
  });

  // 计算杠杆值与标准化残差，用于 Q-Q 图与 Scale-Location 图
  const stdResids = clean.map((_, i) => {
    const xi = XFull[i];
    let hii = 0;
    for (let r = 0; r < pFull; r += 1) {
      let rowDot = 0;
      for (let c = 0; c < pFull; c += 1) rowDot += fullFit.xtxInv[r][c] * xi[c];
      hii += xi[r] * rowDot;
    }
    const denom = Math.sqrt(Math.max(1e-12, mse * Math.max(1e-6, 1 - hii)));
    return fullFit.residuals[i] / denom;
  });

  // 按标准化残差排序计算理论正态分位数
  const order = stdResids.map((val, idx) => ({ val, idx })).sort((a, b) => a.val - b.val);
  const theorQ = new Array<number>(n);
  order.forEach((o, rankIdx) => {
    theorQ[o.idx] = normalQuantile((rankIdx + 0.5) / n);
  });

  const residuals: AncovaResidualPoint[] = clean.map((r, i) => ({
    group: r.group,
    bioRep: r.bioRep,
    fitted: fullFit.fitted[i],
    residual: fullFit.residuals[i],
    stdResidual: stdResids[i],
    theoreticalQuantile: theorQ[i],
    sqrtAbsStdResidual: Math.sqrt(Math.abs(stdResids[i])),
  }));

  const sw = shapiroWilkTest(fullFit.residuals);
  const residByGroup = presentGroups.map((g) =>
    clean.map((r, i) => (r.group === g ? fullFit.residuals[i] : Number.NaN)).filter((v) => Number.isFinite(v))
  );
  const lev = leveneTest(residByGroup);

  return {
    diagnostics: {
      gene,
      overallGroupF,
      df1,
      df2,
      overallGroupP,
      covariateSlope,
      covariateSe,
      covariateP,
      rSquared,
      residualShapiroW: Number.isFinite(sw.w) ? sw.w : null,
      residualShapiroP: Number.isFinite(sw.pValue) ? sw.pValue : null,
      residualLeveneP: Number.isFinite(lev.pValue) ? lev.pValue : null,
      residuals,
    },
    pairwise,
    treatedStats,
  };
}
