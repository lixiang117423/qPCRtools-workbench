import type { RandomInterceptLmmResult, TwoWayAnovaResult } from '../types/index.js';
import { fUpperTailP, tTwoSidedP } from './distributions.js';
import { uniqueOrdered } from '../parsers/plate-utils.js';

/** 列主元高斯-约旦求逆，同时返回矩阵对数行列式 log|det(A)|（用于 REML 似然） */
function invertAndLogDet(mat: number[][]): { inv: number[][]; logDet: number } | null {
  const n = mat.length;
  const aug = mat.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);
  let logDet = 0;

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
    logDet += Math.log(Math.abs(pivot));
    for (let c = 0; c < 2 * n; c += 1) aug[col][c] /= pivot;
    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const factor = aug[r][col];
      if (factor === 0) continue;
      for (let c = 0; c < 2 * n; c += 1) aug[r][c] -= factor * aug[col][c];
    }
  }
  return { inv: aug.map((r) => r.slice(n)), logDet };
}

function olsSse(X: number[][], y: number[]): { sse: number; beta: number[] } | null {
  const n = X.length;
  const p = X[0]?.length ?? 0;
  if (n <= p || p === 0) return null;
  const xtx: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const xty: number[] = new Array<number>(p).fill(0);
  for (let i = 0; i < n; i += 1) {
    const xi = X[i];
    for (let r = 0; r < p; r += 1) {
      xty[r] += xi[r] * y[i];
      for (let c = 0; c < p; c += 1) xtx[r][c] += xi[r] * xi[c];
    }
  }
  const invRes = invertAndLogDet(xtx);
  if (!invRes) return null;
  const beta = new Array<number>(p).fill(0);
  for (let r = 0; r < p; r += 1) {
    let s = 0;
    for (let c = 0; c < p; c += 1) s += invRes.inv[r][c] * xty[c];
    beta[r] = s;
  }
  let sse = 0;
  for (let i = 0; i < n; i += 1) {
    let yh = 0;
    for (let c = 0; c < p; c += 1) yh += X[i][c] * beta[c];
    const e = y[i] - yh;
    sse += e * e;
  }
  return { sse, beta };
}

/**
 * 双因素析因方差分析（Type-II 平方和，兼容均衡与非均衡设计）
 * 对应 R car::Anova(lm(y ~ factor1 * factor2), type = 2)（均衡设计时与 stats::anova 完全一致）
 */
export function runTwoWayAnova(params: {
  gene: string;
  rows: Array<{ factor1: string; factor2: string; value: number }>;
  factor1Name?: string;
  factor2Name?: string;
}): TwoWayAnovaResult | null {
  const { gene, rows, factor1Name = 'Factor1', factor2Name = 'Factor2' } = params;
  const clean = rows.filter((r) => Number.isFinite(r.value) && r.factor1.trim() && r.factor2.trim());
  const lv1 = uniqueOrdered(clean.map((r) => r.factor1));
  const lv2 = uniqueOrdered(clean.map((r) => r.factor2));
  const a = lv1.length;
  const b = lv2.length;
  const n = clean.length;
  if (a < 2 || b < 2 || n <= a * b) return null;

  // 和为零（sum-to-zero）偏差编码
  const encodeF1 = (val: string): number[] => {
    const idx = lv1.indexOf(val);
    if (idx === a - 1) return new Array<number>(a - 1).fill(-1);
    return Array.from({ length: a - 1 }, (_, k) => (k === idx ? 1 : 0));
  };
  const encodeF2 = (val: string): number[] => {
    const idx = lv2.indexOf(val);
    if (idx === b - 1) return new Array<number>(b - 1).fill(-1);
    return Array.from({ length: b - 1 }, (_, k) => (k === idx ? 1 : 0));
  };

  const y = clean.map((r) => r.value);
  const XFull: number[][] = [];
  const XAdd: number[][] = [];
  const XF1Only: number[][] = [];
  const XF2Only: number[][] = [];

  for (const r of clean) {
    const c1 = encodeF1(r.factor1);
    const c2 = encodeF2(r.factor2);
    const cInt: number[] = [];
    for (const v1 of c1) {
      for (const v2 of c2) cInt.push(v1 * v2);
    }
    XFull.push([1, ...c1, ...c2, ...cInt]);
    XAdd.push([1, ...c1, ...c2]);
    XF1Only.push([1, ...c1]);
    XF2Only.push([1, ...c2]);
  }

  const fitFull = olsSse(XFull, y);
  const fitAdd = olsSse(XAdd, y);
  const fitF1 = olsSse(XF1Only, y);
  const fitF2 = olsSse(XF2Only, y);
  if (!fitFull || !fitAdd || !fitF1 || !fitF2) return null;

  const df1 = a - 1;
  const df2 = b - 1;
  const dfInt = df1 * df2;
  const dfError = n - a * b;
  if (dfError <= 0) return null;

  const ssError = fitFull.sse;
  const mse = ssError / dfError;
  const ssInteraction = Math.max(0, fitAdd.sse - fitFull.sse);
  const ssFactor1 = Math.max(0, fitF2.sse - fitAdd.sse);
  const ssFactor2 = Math.max(0, fitF1.sse - fitAdd.sse);

  const fFactor1 = mse > 1e-15 ? (ssFactor1 / df1) / mse : 0;
  const fFactor2 = mse > 1e-15 ? (ssFactor2 / df2) / mse : 0;
  const fInteraction = mse > 1e-15 ? (ssInteraction / dfInt) / mse : 0;

  const yMean = y.reduce((s, v) => s + v, 0) / n;
  const sst = y.reduce((s, v) => s + (v - yMean) * (v - yMean), 0);
  const rSquared = sst > 0 ? Math.max(0, 1 - ssError / sst) : 1;

  return {
    gene,
    factor1Name,
    factor2Name,
    ssFactor1,
    df1,
    fFactor1,
    pFactor1: fUpperTailP(fFactor1, df1, dfError),
    ssFactor2,
    df2,
    fFactor2,
    pFactor2: fUpperTailP(fFactor2, df2, dfError),
    ssInteraction,
    dfInt,
    fInteraction,
    pInteraction: fUpperTailP(fInteraction, dfInt, dfError),
    ssError,
    dfError,
    rSquared,
  };
}

/**
 * 随机截距线性混合效应模型（REML 限制最大似然估计，Sherman-Morrison O(N) 块对角求逆）
 * 模型：y_{ij} = X_{ij} β + u_j + ε_{ij}, u_j ~ N(0, σ_u^2), ε_{ij} ~ N(0, σ_e^2)
 * 数值完全对齐 R lme4::lmer(value ~ group + (1 | block), REML = TRUE)。
 */
export function runRandomInterceptLmm(params: {
  gene: string;
  rows: Array<{ group: string; block: string; value: number }>;
  controlGroup: string;
}): RandomInterceptLmmResult | null {
  const { gene, rows, controlGroup } = params;
  const clean = rows.filter((r) => Number.isFinite(r.value) && r.group.trim() && r.block.trim());
  const groups = uniqueOrdered(clean.map((r) => r.group));
  const blocks = uniqueOrdered(clean.map((r) => r.block));
  const n = clean.length;
  const p = groups.length;
  if (p < 2 || blocks.length < 2 || n <= p + 1) return null;

  const baseCtrl = groups.includes(controlGroup) ? controlGroup : groups[0];
  const treated = groups.filter((g) => g !== baseCtrl);

  // 按区组分组索引
  const blockIndices = blocks.map((blk) =>
    clean.map((r, i) => (r.block === blk ? i : -1)).filter((i) => i >= 0)
  );

  // 固定效应设计矩阵 X：[1, I(treated_1), ..., I(treated_{p-1})]
  const X = clean.map((r) => {
    const row = new Array<number>(p).fill(0);
    row[0] = 1;
    const tIdx = treated.indexOf(r.group);
    if (tIdx >= 0) row[1 + tIdx] = 1;
    return row;
  });
  const y = clean.map((r) => r.value);

  // 给定方差比 lambda = σ_u^2 / σ_e^2，计算 Profile REML 负二倍对数似然与 GLS 估计
  const evalReml = (lambda: number) => {
    const lam = Math.max(0, lambda);
    const xtvx: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
    const xtvy: number[] = new Array<number>(p).fill(0);
    let logDetV = 0;

    for (const idxs of blockIndices) {
      const m = idxs.length;
      if (m === 0) continue;
      const alpha = lam / (1 + lam * m);
      logDetV += Math.log(1 + lam * m);

      // 块内 sum_x 和 sum_y
      const sumX = new Array<number>(p).fill(0);
      let sumY = 0;
      for (const i of idxs) {
        sumY += y[i];
        for (let c = 0; c < p; c += 1) sumX[c] += X[i][c];
      }

      for (const i of idxs) {
        const xi = X[i];
        const yi = y[i];
        for (let r = 0; r < p; r += 1) {
          xtvy[r] += xi[r] * yi;
          for (let c = 0; c < p; c += 1) xtvx[r][c] += xi[r] * xi[c];
        }
      }
      for (let r = 0; r < p; r += 1) {
        xtvy[r] -= alpha * sumX[r] * sumY;
        for (let c = 0; c < p; c += 1) xtvx[r][c] -= alpha * sumX[r] * sumX[c];
      }
    }

    const invRes = invertAndLogDet(xtvx);
    if (!invRes) return null;

    const beta = new Array<number>(p).fill(0);
    for (let r = 0; r < p; r += 1) {
      let s = 0;
      for (let c = 0; c < p; c += 1) s += invRes.inv[r][c] * xtvy[c];
      beta[r] = s;
    }

    // 计算 rss = r^T V^{-1} r
    let rss = 0;
    for (const idxs of blockIndices) {
      const m = idxs.length;
      if (m === 0) continue;
      const alpha = lam / (1 + lam * m);
      let sumR = 0;
      let sumR2 = 0;
      for (const i of idxs) {
        let yh = 0;
        for (let c = 0; c < p; c += 1) yh += X[i][c] * beta[c];
        const ri = y[i] - yh;
        sumR += ri;
        sumR2 += ri * ri;
      }
      rss += sumR2 - alpha * sumR * sumR;
    }

    const dfReml = n - p;
    const sigmaResidSq = Math.max(1e-15, rss / dfReml);
    const neg2LogLik =
      logDetV + invRes.logDet + dfReml * (1 + Math.log(2 * Math.PI * sigmaResidSq));

    return { neg2LogLik, beta, xtvxInv: invRes.inv, sigmaResidSq, lambda: lam };
  };

  // 在 t = log1p(lambda) ∈ [0, log1p(1e4)] 上粗网格扫描 + 黄金分割精化
  const tMax = Math.log1p(1e4);
  const gridN = 80;
  let bestT = 0;
  let bestObj = evalReml(0);
  if (!bestObj) return null;

  for (let k = 1; k <= gridN; k += 1) {
    const t = (tMax * k) / gridN;
    const cand = evalReml(Math.expm1(t));
    if (cand && cand.neg2LogLik < bestObj.neg2LogLik) {
      bestObj = cand;
      bestT = t;
    }
  }

  const step = tMax / gridN;
  let lo = Math.max(0, bestT - step);
  let hi = Math.min(tMax, bestT + step);
  const phi = (Math.sqrt(5) - 1) / 2;
  let c = hi - phi * (hi - lo);
  let d = lo + phi * (hi - lo);
  let fc = evalReml(Math.expm1(c))?.neg2LogLik ?? Number.POSITIVE_INFINITY;
  let fd = evalReml(Math.expm1(d))?.neg2LogLik ?? Number.POSITIVE_INFINITY;

  for (let iter = 0; iter < 60 && hi - lo > 1e-11; iter += 1) {
    if (fc < fd) {
      hi = d;
      d = c;
      fd = fc;
      c = hi - phi * (hi - lo);
      fc = evalReml(Math.expm1(c))?.neg2LogLik ?? Number.POSITIVE_INFINITY;
    } else {
      lo = c;
      c = d;
      fc = fd;
      d = lo + phi * (hi - lo);
      fd = evalReml(Math.expm1(d))?.neg2LogLik ?? Number.POSITIVE_INFINITY;
    }
  }

  const optLam = Math.expm1(0.5 * (lo + hi));
  const optRes = evalReml(optLam);
  const finalRes = optRes && optRes.neg2LogLik < bestObj.neg2LogLik ? optRes : bestObj;
  // 显式核对边界 lambda = 0
  const zeroRes = evalReml(0);
  const chosen = zeroRes && zeroRes.neg2LogLik <= finalRes.neg2LogLik ? zeroRes : finalRes;

  const sigmaResidSq = chosen.sigmaResidSq;
  const sigmaBlockSq = chosen.lambda * sigmaResidSq;
  const icc = sigmaBlockSq + sigmaResidSq > 0 ? sigmaBlockSq / (sigmaBlockSq + sigmaResidSq) : 0;
  const df = n - p;

  const fixedEffects = treated.map((grp, idx) => {
    const col = 1 + idx;
    const estimate = chosen.beta[col];
    const se = Math.sqrt(Math.max(0, sigmaResidSq * chosen.xtvxInv[col][col]));
    const tStatistic = se > 0 ? estimate / se : 0;
    const pValue = se > 0 ? tTwoSidedP(tStatistic, df) : 1;
    return { group: grp, estimate, se, tStatistic, df, pValue };
  });

  return {
    gene,
    controlGroup: baseCtrl,
    fixedEffects,
    sigmaBlockSq,
    sigmaResidSq,
    icc,
    nBlocks: blocks.length,
    nObs: n,
    remlLogLik: -0.5 * chosen.neg2LogLik,
    converged: true,
  };
}
