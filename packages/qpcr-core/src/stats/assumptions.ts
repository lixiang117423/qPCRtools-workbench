import type { AssumptionCheckReport, NormalityTestResult, StatTestMethod } from '../types/index.js';
import { normalCDF, normalQuantile } from './distributions.js';
import { mean, median, oneWayAnova } from './tests.js';

function evalPoly(coeffs: number[], x: number): number {
  let acc = 0;
  for (let i = coeffs.length - 1; i >= 0; i -= 1) {
    acc = acc * x + coeffs[i];
  }
  return acc;
}

/**
 * Royston AS R94 Shapiro-Wilk 正态性检验（3 <= n <= 5000，对齐 R stats::shapiro.test）
 */
export function shapiroWilkTest(values: number[]): { w: number; pValue: number } {
  const clean = values.filter((v) => Number.isFinite(v));
  const n = clean.length;
  if (n < 3 || n > 5000) {
    return { w: Number.NaN, pValue: Number.NaN };
  }

  const x = clean.slice().sort((a, b) => a - b);
  const range = x[n - 1] - x[0];
  if (!(range > 0)) {
    return { w: 1, pValue: 1 };
  }

  const xMean = mean(x);
  let s2 = 0;
  for (let i = 0; i < n; i += 1) {
    const d = x[i] - xMean;
    s2 += d * d;
  }
  if (!(s2 > 0)) {
    return { w: 1, pValue: 1 };
  }

  if (n === 3) {
    const a1 = 1 / Math.SQRT2;
    const num = a1 * (x[2] - x[0]);
    const w = Math.min(1, Math.max(0.75, (num * num) / s2));
    const pValue = Math.min(1, Math.max(0, (6 / Math.PI) * (Math.asin(Math.sqrt(w)) - Math.asin(Math.sqrt(0.75)))));
    return { w, pValue };
  }

  // Blom 近似期望正态顺序统计量 m_i = qnorm((i - 0.375) / (n + 0.25))
  const m = new Array<number>(n);
  let ssumm2 = 0;
  for (let i = 0; i < n; i += 1) {
    const mi = normalQuantile((i + 1 - 0.375) / (n + 0.25));
    m[i] = mi;
    ssumm2 += mi * mi;
  }
  const sqrtSsumm2 = Math.sqrt(ssumm2);
  const rsn = 1 / Math.sqrt(n);

  const c1 = [0, 0.221157, -0.147981, -2.07119, 4.434685, -2.706056];
  const c2 = [0, 0.042981, -0.293762, -1.752461, 5.682633, -3.582633];

  const a = new Array<number>(n).fill(0);
  a[n - 1] = m[n - 1] / sqrtSsumm2 + evalPoly(c1, rsn);
  a[0] = -a[n - 1];

  if (n <= 5) {
    const phi = (ssumm2 - 2 * m[n - 1] * m[n - 1]) / (1 - 2 * a[n - 1] * a[n - 1]);
    const invSqrtPhi = 1 / Math.sqrt(phi);
    for (let i = 1; i <= n - 2; i += 1) {
      a[i] = m[i] * invSqrtPhi;
    }
  } else {
    a[n - 2] = m[n - 2] / sqrtSsumm2 + evalPoly(c2, rsn);
    a[1] = -a[n - 2];
    const phi =
      (ssumm2 - 2 * m[n - 1] * m[n - 1] - 2 * m[n - 2] * m[n - 2]) /
      (1 - 2 * a[n - 1] * a[n - 1] - 2 * a[n - 2] * a[n - 2]);
    const invSqrtPhi = 1 / Math.sqrt(phi);
    for (let i = 2; i <= n - 3; i += 1) {
      a[i] = m[i] * invSqrtPhi;
    }
  }

  let sax = 0;
  for (let i = 0; i < n; i += 1) {
    sax += a[i] * x[i];
  }
  const w = Math.min(1, Math.max(0, (sax * sax) / s2));
  const w1 = 1 - w;
  if (w1 <= 0) {
    return { w: 1, pValue: 1 };
  }

  let z: number;
  if (n <= 11) {
    const gamma = -2.273 + 0.459 * n;
    const logW1 = Math.log(w1);
    if (logW1 >= gamma) {
      return { w, pValue: 0 };
    }
    const y = -Math.log(gamma - logW1);
    const mu = evalPoly([0.544, -0.39978, 0.025054, -0.0006714], n);
    const sigma = Math.exp(evalPoly([1.3822, -0.77857, 0.062767, -0.0020322], n));
    z = (y - mu) / sigma;
  } else {
    const xx = Math.log(n);
    const y = Math.log(w1);
    const mu = evalPoly([-1.5861, -0.31082, -0.083751, 0.0038915], xx);
    const sigma = Math.exp(evalPoly([-0.4803, -0.082676, 0.0030302], xx));
    z = (y - mu) / sigma;
  }

  const pValue = Math.min(1, Math.max(0, 1 - normalCDF(z)));
  return { w, pValue };
}

/**
 * Brown-Forsythe（中位数中心化）Levene 方差齐性检验（对齐 R car::leveneTest）
 */
export function leveneTest(groups: number[][]): {
  fStatistic: number;
  df1: number;
  df2: number;
  pValue: number;
} {
  const validGroups = groups
    .map((g) => g.filter((v) => Number.isFinite(v)))
    .filter((g) => g.length >= 2);
  if (validGroups.length < 2) {
    return { fStatistic: Number.NaN, df1: 0, df2: 0, pValue: Number.NaN };
  }
  const zGroups = validGroups.map((g) => {
    const med = median(g);
    return g.map((v) => Math.abs(v - med));
  });
  const res = oneWayAnova(zGroups);
  return {
    fStatistic: res.fStatistic,
    df1: res.dfBetween,
    df2: res.dfWithin,
    pValue: res.pValue,
  };
}

/**
 * 自动化统计假设核查与检验推荐决策树（只提供建议，不黑箱替换用户选择）
 */
export function evaluateAssumptions(
  gene: string,
  groupedValues: Array<{ group: string; values: number[] }>,
  options: { alpha?: number; preferDunnett?: boolean } = {}
): AssumptionCheckReport {
  const alpha = options.alpha ?? 0.05;
  const nonEmpty = groupedValues.filter((g) => g.values.length > 0);
  const normality: NormalityTestResult[] = nonEmpty.map((g) => {
    if (g.values.length < 3) {
      return { group: g.group, n: g.values.length, w: Number.NaN, pValue: Number.NaN, pass: true };
    }
    const sw = shapiroWilkTest(g.values);
    return {
      group: g.group,
      n: g.values.length,
      w: sw.w,
      pValue: sw.pValue,
      pass: !Number.isFinite(sw.pValue) || sw.pValue >= alpha,
    };
  });

  const allNormal = normality.every((r) => r.pass);
  const lev = leveneTest(nonEmpty.map((g) => g.values));
  const equalVariance = !Number.isFinite(lev.pValue) || lev.pValue >= alpha;
  const k = nonEmpty.length;

  let recommendedMethod: StatTestMethod;
  let rationale: string;

  if (k <= 2) {
    if (!allNormal) {
      recommendedMethod = 'wilcoxon';
      rationale = 'At least one group failed Shapiro-Wilk normality (P < 0.05); exact Wilcoxon rank-sum is recommended.';
    } else if (!equalVariance) {
      recommendedMethod = 'welch_t';
      rationale = 'Normality holds, but Levene test indicates unequal variances; Welch t-test is recommended.';
    } else {
      recommendedMethod = 'welch_t';
      rationale = 'Normality and equal variance assumptions hold; Welch t-test (or Student t-test) is appropriate.';
    }
  } else {
    if (!allNormal || !equalVariance) {
      recommendedMethod = 'kruskal_dunn';
      rationale = !allNormal
        ? 'Shapiro-Wilk normality failed in ≥1 group; non-parametric Kruskal-Wallis + Dunn test is recommended.'
        : 'Levene test indicates heteroscedasticity across groups; Kruskal-Wallis + Dunn (or Welch/ANCOVA) is recommended.';
    } else {
      recommendedMethod = options.preferDunnett ? 'anova_dunnett' : 'anova_tukey';
      rationale = `Normality and variance homogeneity hold across ${k} groups; one-way ANOVA with ${options.preferDunnett ? 'Dunnett' : 'Tukey HSD'} post-hoc is recommended.`;
    }
  }

  return {
    gene,
    groupCount: k,
    normality,
    allNormal,
    leveneF: Number.isFinite(lev.fStatistic) ? lev.fStatistic : null,
    leveneDf1: lev.df1 > 0 ? lev.df1 : null,
    leveneDf2: lev.df2 > 0 ? lev.df2 : null,
    levenePValue: Number.isFinite(lev.pValue) ? lev.pValue : null,
    equalVariance,
    recommendedMethod,
    rationale,
  };
}
