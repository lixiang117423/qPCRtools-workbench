import {
  chiSquareUpperTailP,
  dunnettTwoSidedP,
  fUpperTailP,
  normalCDF,
  studentizedRangeUpperTail,
  tTwoSidedCritical,
  tTwoSidedP,
} from './distributions.js';
import { adjustPValues } from './adjustments.js';
import type { PAdjustMethod } from '../types/index.js';

export interface BasicTestResult {
  testName: string;
  statistic: number;
  df: number | null;
  pValue: number;
  ciLower: number | null;
  ciUpper: number | null;
  effectSize: number | null;
  significance: string;
  group1Name?: string;
  group2Name?: string;
}

export function mean(values: number[]): number {
  if (values.length === 0) return Number.NaN;
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) sum += values[i];
  return sum / values.length;
}

export function median(values: number[]): number {
  if (values.length === 0) return Number.NaN;
  const s = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
}

export function sampleVariance(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  const m = mean(values);
  let ss = 0;
  for (let i = 0; i < n; i += 1) {
    const d = values[i] - m;
    ss += d * d;
  }
  return ss / (n - 1);
}

export function sampleStdDev(values: number[]): number {
  return Math.sqrt(sampleVariance(values));
}

export function geometricMean(values: number[]): number {
  if (values.length === 0) return Number.NaN;
  let logSum = 0;
  for (let i = 0; i < values.length; i += 1) {
    if (!(values[i] > 0)) return Number.NaN;
    logSum += Math.log(values[i]);
  }
  return Math.exp(logSum / values.length);
}

export function formatSignificance(pValue: number | null): string {
  if (pValue === null || !Number.isFinite(pValue)) return 'NS';
  if (pValue < 0.001) return '***';
  if (pValue < 0.01) return '**';
  if (pValue < 0.05) return '*';
  return 'NS';
}

export function cohensD(g1: number[], g2: number[]): number {
  if (g1.length < 2 || g2.length < 2) return Number.NaN;
  const v1 = sampleVariance(g1);
  const v2 = sampleVariance(g2);
  const pooled = Math.sqrt(((g1.length - 1) * v1 + (g2.length - 1) * v2) / (g1.length + g2.length - 2));
  if (!(pooled > 0)) return 0;
  return (mean(g1) - mean(g2)) / pooled;
}

export function confidenceIntervalMean(
  values: number[],
  confidence = 0.95
): [number | null, number | null] {
  const n = values.length;
  if (n < 2) return [null, null];
  const m = mean(values);
  const se = sampleStdDev(values) / Math.sqrt(n);
  const crit = tTwoSidedCritical(1 - confidence, n - 1);
  return [m - crit * se, m + crit * se];
}

/** 独立样本 t 检验（默认 Welch，equalVariance=false） */
export function tTest(
  g1: number[],
  g2: number[],
  equalVariance = false,
  alpha = 0.05
): BasicTestResult {
  const testName = equalVariance ? "Student's t-test" : "Welch's t-test";
  if (g1.length < 2 || g2.length < 2) {
    return {
      testName,
      statistic: Number.NaN,
      df: null,
      pValue: Number.NaN,
      ciLower: null,
      ciUpper: null,
      effectSize: null,
      significance: 'NS',
    };
  }
  const m1 = mean(g1);
  const m2 = mean(g2);
  const v1 = sampleVariance(g1);
  const v2 = sampleVariance(g2);
  const n1 = g1.length;
  const n2 = g2.length;

  let se: number;
  let df: number;
  if (equalVariance) {
    const sp2 = ((n1 - 1) * v1 + (n2 - 1) * v2) / (n1 + n2 - 2);
    se = Math.sqrt(sp2 * (1 / n1 + 1 / n2));
    df = n1 + n2 - 2;
  } else {
    const s1 = v1 / n1;
    const s2 = v2 / n2;
    se = Math.sqrt(s1 + s2);
    const denom = (s1 * s1) / (n1 - 1) + (s2 * s2) / (n2 - 1);
    df = denom > 0 ? ((s1 + s2) * (s1 + s2)) / denom : n1 + n2 - 2;
  }

  const diff = m1 - m2;
  if (!(se > 0)) {
    const pVal = diff === 0 ? 1 : 0;
    return {
      testName,
      statistic: diff === 0 ? 0 : Math.sign(diff) * Infinity,
      df,
      pValue: pVal,
      ciLower: diff,
      ciUpper: diff,
      effectSize: cohensD(g1, g2),
      significance: formatSignificance(pVal),
    };
  }

  const tStat = diff / se;
  const pValue = tTwoSidedP(tStat, df);
  const crit = tTwoSidedCritical(alpha, df);
  return {
    testName,
    statistic: tStat,
    df,
    pValue,
    ciLower: diff - crit * se,
    ciUpper: diff + crit * se,
    effectSize: cohensD(g1, g2),
    significance: formatSignificance(pValue),
  };
}

/** 配对样本 t 检验 */
export function pairedTTest(g1: number[], g2: number[], alpha = 0.05): BasicTestResult {
  const n = Math.min(g1.length, g2.length);
  const testName = 'Paired t-test';
  if (n < 2) {
    return {
      testName,
      statistic: Number.NaN,
      df: null,
      pValue: Number.NaN,
      ciLower: null,
      ciUpper: null,
      effectSize: null,
      significance: 'NS',
    };
  }
  const diffs: number[] = [];
  for (let i = 0; i < n; i += 1) diffs.push(g1[i] - g2[i]);
  const m = mean(diffs);
  const sd = sampleStdDev(diffs);
  const se = sd / Math.sqrt(n);
  const df = n - 1;
  if (!(se > 0)) {
    const pVal = m === 0 ? 1 : 0;
    return {
      testName,
      statistic: m === 0 ? 0 : Math.sign(m) * Infinity,
      df,
      pValue: pVal,
      ciLower: m,
      ciUpper: m,
      effectSize: 0,
      significance: formatSignificance(pVal),
    };
  }
  const tStat = m / se;
  const pValue = tTwoSidedP(tStat, df);
  const crit = tTwoSidedCritical(alpha, df);
  return {
    testName,
    statistic: tStat,
    df,
    pValue,
    ciLower: m - crit * se,
    ciUpper: m + crit * se,
    effectSize: sd > 0 ? m / sd : 0,
    significance: formatSignificance(pValue),
  };
}

/** 计算平均秩及平局校正项 Σ(t³ - t) */
export function averageRanks(values: number[]): { ranks: number[]; tieCorrection: number } {
  const n = values.length;
  const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(n);
  let tieCorrection = 0;
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && indexed[j + 1].v === indexed[i].v) j += 1;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k += 1) ranks[indexed[k].i] = avgRank;
    const t = j - i + 1;
    tieCorrection += t * t * t - t;
    i = j + 1;
  }
  return { ranks, tieCorrection };
}

/** 精确双侧 Wilcoxon 秩和检验（支持并列值，多重集背包 DP，对齐 R >= 4.2） */
function exactWilcoxonTwoSided(combined: number[], n1: number, observedSumRanks: number): number {
  const n = combined.length;
  if (n === 0 || n1 <= 0 || n1 >= n) return Number.NaN;
  const { ranks } = averageRanks(combined);

  const rank2Map = new Map<number, number>();
  let total2 = 0;
  for (let i = 0; i < ranks.length; i += 1) {
    const r2 = Math.round(2 * ranks[i]);
    total2 += r2;
    rank2Map.set(r2, (rank2Map.get(r2) ?? 0) + 1);
  }

  const rank2Entries = Array.from(rank2Map.entries());
  const maxW = total2;
  const dp: Float64Array[] = Array.from({ length: n1 + 1 }, () => new Float64Array(maxW + 1));
  dp[0][0] = 1;

  for (let g = 0; g < rank2Entries.length; g += 1) {
    const [r2, m] = rank2Entries[g];
    for (let j = Math.min(n1, n); j >= 1; j -= 1) {
      const targetRow = dp[j];
      for (let w = maxW; w >= 0; w -= 1) {
        let acc = 0;
        let binom = 1;
        const maxK = Math.min(m, j);
        for (let k = 1; k <= maxK; k += 1) {
          binom = (binom * (m - k + 1)) / k;
          const prevW = w - k * r2;
          if (prevW < 0) break;
          const prev = dp[j - k][prevW];
          if (prev > 0) acc += prev * binom;
        }
        targetRow[w] += acc;
      }
    }
  }

  let total = 0;
  const finalRow = dp[n1];
  for (let w = 0; w <= maxW; w += 1) total += finalRow[w];
  if (!(total > 0)) return Number.NaN;

  const meanSum = (n1 * (n + 1)) / 2;
  const observed2 = 2 * observedSumRanks;
  const deviation2 = Math.abs(observed2 - 2 * meanSum);
  const tol = 1e-9;

  let extreme = 0;
  for (let w = 0; w <= maxW; w += 1) {
    if (finalRow[w] <= 0) continue;
    const dev = Math.abs(w - 2 * meanSum);
    if (dev >= deviation2 - tol) extreme += finalRow[w];
  }
  return Math.min(1, extreme / total);
}

/** Wilcoxon 秩和检验（Mann-Whitney U）：n1, n2 <= 25 用精确分布，否则正态近似 */
export function wilcoxonTest(g1: number[], g2: number[]): BasicTestResult {
  const testName = 'Wilcoxon rank-sum test';
  const n1 = g1.length;
  const n2 = g2.length;
  if (n1 === 0 || n2 === 0) {
    return {
      testName,
      statistic: Number.NaN,
      df: null,
      pValue: Number.NaN,
      ciLower: null,
      ciUpper: null,
      effectSize: null,
      significance: 'NS',
    };
  }
  const combined = [...g1, ...g2];
  const { ranks, tieCorrection } = averageRanks(combined);
  let sumRanks1 = 0;
  for (let i = 0; i < n1; i += 1) sumRanks1 += ranks[i];
  const u1 = sumRanks1 - (n1 * (n1 + 1)) / 2;

  let pValue: number;
  if (n1 <= 25 && n2 <= 25) {
    pValue = exactWilcoxonTwoSided(combined, n1, sumRanks1);
  } else {
    const n = n1 + n2;
    const mu = (n1 * n2) / 2;
    const varU =
      ((n1 * n2) / 12) * (n + 1 - (n > 1 ? tieCorrection / (n * (n - 1)) : 0));
    pValue = varU > 0 ? 2 * (1 - normalCDF(Math.abs(u1 - mu) / Math.sqrt(varU))) : 1;
  }

  return {
    testName,
    statistic: u1,
    df: null,
    pValue,
    ciLower: null,
    ciUpper: null,
    effectSize: (2 * u1) / (n1 * n2) - 1, // rank-biserial correlation
    significance: formatSignificance(pValue),
  };
}

export interface AnovaResult {
  fStatistic: number;
  dfBetween: number;
  dfWithin: number;
  mse: number;
  pValue: number;
  significance: string;
}

/** 单因素方差分析 (One-way ANOVA) */
export function oneWayAnova(groups: number[][]): AnovaResult {
  const validGroups = groups.filter((g) => g.length > 0);
  const k = validGroups.length;
  const totalN = validGroups.reduce((acc, g) => acc + g.length, 0);
  if (k < 2 || totalN <= k) {
    return {
      fStatistic: Number.NaN,
      dfBetween: Math.max(0, k - 1),
      dfWithin: Math.max(0, totalN - k),
      mse: Number.NaN,
      pValue: Number.NaN,
      significance: 'NS',
    };
  }
  const grandMean =
    validGroups.reduce((acc, g) => acc + g.reduce((s, v) => s + v, 0), 0) / totalN;

  let ssBetween = 0;
  let ssWithin = 0;
  for (const g of validGroups) {
    const gm = mean(g);
    ssBetween += g.length * (gm - grandMean) * (gm - grandMean);
    for (const v of g) ssWithin += (v - gm) * (v - gm);
  }
  const dfBetween = k - 1;
  const dfWithin = totalN - k;
  const msBetween = ssBetween / dfBetween;
  const mse = ssWithin / dfWithin;
  const fStatistic = mse > 0 ? msBetween / mse : ssBetween === 0 ? 0 : Infinity;
  const pValue = Number.isFinite(fStatistic) ? fUpperTailP(fStatistic, dfBetween, dfWithin) : 0;

  return {
    fStatistic,
    dfBetween,
    dfWithin,
    mse,
    pValue,
    significance: formatSignificance(pValue),
  };
}

/** Tukey-Kramer HSD 事后两两比较（使用学生化极差精确分布） */
export function tukeyHSD(
  groups: number[][],
  groupNames: string[],
  alpha = 0.05
): BasicTestResult[] {
  const k = groups.length;
  const anova = oneWayAnova(groups);
  const results: BasicTestResult[] = [];
  if (k < 2 || !Number.isFinite(anova.mse) || anova.dfWithin <= 0) return results;

  for (let i = 0; i < k; i += 1) {
    for (let j = i + 1; j < k; j += 1) {
      const n1 = groups[i].length;
      const n2 = groups[j].length;
      if (n1 === 0 || n2 === 0) continue;
      const diff = Math.abs(mean(groups[i]) - mean(groups[j]));
      const se = Math.sqrt(0.5 * anova.mse * (1 / n1 + 1 / n2));
      const qStat = se > 0 ? diff / se : diff === 0 ? 0 : Infinity;
      const pValue = Number.isFinite(qStat)
        ? studentizedRangeUpperTail(qStat, k, anova.dfWithin)
        : 0;
      results.push({
        testName: 'Tukey HSD',
        statistic: qStat,
        df: anova.dfWithin,
        pValue,
        ciLower: null,
        ciUpper: null,
        effectSize: null,
        significance: pValue < alpha ? formatSignificance(pValue) : 'NS',
        group1Name: groupNames[i],
        group2Name: groupNames[j],
      });
    }
  }
  return results;
}

/** Dunnett 事后检验（所有处理组 vs 共同对照组） */
export function dunnettTest(
  groups: number[][],
  groupNames: string[],
  controlIndex: number,
  alpha = 0.05
): BasicTestResult[] {
  const k = groups.length;
  const anova = oneWayAnova(groups);
  const results: BasicTestResult[] = [];
  if (
    k < 2 ||
    controlIndex < 0 ||
    controlIndex >= k ||
    !Number.isFinite(anova.mse) ||
    anova.dfWithin <= 0
  ) {
    return results;
  }

  const n0 = groups[controlIndex].length;
  const m0 = mean(groups[controlIndex]);
  const treatedIndices: number[] = [];
  const rhos: number[] = [];
  for (let i = 0; i < k; i += 1) {
    if (i === controlIndex || groups[i].length === 0) continue;
    treatedIndices.push(i);
    const ni = groups[i].length;
    rhos.push(ni / (ni + n0));
  }

  for (const idx of treatedIndices) {
    const ni = groups[idx].length;
    const diff = mean(groups[idx]) - m0;
    const se = Math.sqrt(anova.mse * (1 / ni + 1 / n0));
    const tStat = se > 0 ? diff / se : diff === 0 ? 0 : Math.sign(diff) * Infinity;
    const pValue = Number.isFinite(tStat)
      ? dunnettTwoSidedP(Math.abs(tStat), anova.dfWithin, rhos)
      : 0;
    results.push({
      testName: "Dunnett's test",
      statistic: tStat,
      df: anova.dfWithin,
      pValue,
      ciLower: null,
      ciUpper: null,
      effectSize: cohensD(groups[idx], groups[controlIndex]),
      significance: pValue < alpha ? formatSignificance(pValue) : 'NS',
      group1Name: groupNames[controlIndex],
      group2Name: groupNames[idx],
    });
  }
  return results;
}

export interface KruskalWallisResult {
  hStatistic: number;
  df: number;
  pValue: number;
  significance: string;
  dunnPairs: BasicTestResult[];
}

/** Kruskal-Wallis 非参数方差分析 + Dunn 两两事后检验 */
export function kruskalWallisDunn(
  groups: number[][],
  groupNames: string[],
  pAdjustMethod: PAdjustMethod = 'holm'
): KruskalWallisResult {
  const k = groups.length;
  const combined: number[] = [];
  const groupIdx: number[] = [];
  for (let i = 0; i < k; i += 1) {
    for (const v of groups[i]) {
      combined.push(v);
      groupIdx.push(i);
    }
  }
  const N = combined.length;
  if (k < 2 || N <= k) {
    return {
      hStatistic: Number.NaN,
      df: Math.max(0, k - 1),
      pValue: Number.NaN,
      significance: 'NS',
      dunnPairs: [],
    };
  }

  const { ranks, tieCorrection } = averageRanks(combined);
  const rankSums = new Array<number>(k).fill(0);
  for (let i = 0; i < N; i += 1) {
    rankSums[groupIdx[i]] += ranks[i];
  }

  let sumTerm = 0;
  for (let i = 0; i < k; i += 1) {
    if (groups[i].length > 0) {
      sumTerm += (rankSums[i] * rankSums[i]) / groups[i].length;
    }
  }
  const hRaw = (12 / (N * (N + 1))) * sumTerm - 3 * (N + 1);
  const denom = 1 - tieCorrection / (N * N * N - N);
  const hStatistic = denom > 0 ? hRaw / denom : 0;
  const df = k - 1;
  const pValue = chiSquareUpperTailP(Math.max(0, hStatistic), df);

  // Dunn's pairwise post-hoc test
  const baseFactor = (N * (N + 1)) / 12 - tieCorrection / (12 * (N - 1));
  const rawPairs: Array<{ i: number; j: number; z: number; rawP: number }> = [];
  for (let i = 0; i < k; i += 1) {
    for (let j = i + 1; j < k; j += 1) {
      const ni = groups[i].length;
      const nj = groups[j].length;
      if (ni === 0 || nj === 0) continue;
      const meanRankDiff = rankSums[i] / ni - rankSums[j] / nj;
      const se = Math.sqrt(Math.max(0, baseFactor * (1 / ni + 1 / nj)));
      const z = se > 0 ? Math.abs(meanRankDiff) / se : 0;
      const rawP = 2 * (1 - normalCDF(z));
      rawPairs.push({ i, j, z, rawP });
    }
  }

  const adjPs = adjustPValues(
    rawPairs.map((p) => p.rawP),
    pAdjustMethod
  );
  const dunnPairs: BasicTestResult[] = rawPairs.map((pair, idx) => ({
    testName: "Dunn's test",
    statistic: pair.z,
    df: null,
    pValue: adjPs[idx],
    ciLower: null,
    ciUpper: null,
    effectSize: null,
    significance: formatSignificance(adjPs[idx]),
    group1Name: groupNames[pair.i],
    group2Name: groupNames[pair.j],
  }));

  return {
    hStatistic,
    df,
    pValue,
    significance: formatSignificance(pValue),
    dunnPairs,
  };
}

/**
 * 紧凑字母显示（CLD，Compact Letter Display）
 * 使用 Bron-Kerbosch 求不显著关系图的极大团，确保显著差异组绝不共享字母。
 */
export function generateLetterGroups(
  groupMeans: Record<string, number>,
  pairwiseResults: BasicTestResult[],
  alpha = 0.05
): Record<string, string> {
  const names = Object.keys(groupMeans).sort((a, b) => groupMeans[b] - groupMeans[a]);
  const n = names.length;
  if (n === 0) return {};
  if (n === 1) return { [names[0]]: 'a' };

  const sigPairs = new Set<string>();
  for (const res of pairwiseResults) {
    if (!res.group1Name || !res.group2Name) continue;
    if (Number.isFinite(res.pValue) && res.pValue < alpha) {
      sigPairs.add(`${res.group1Name}\x1f${res.group2Name}`);
      sigPairs.add(`${res.group2Name}\x1f${res.group1Name}`);
    }
  }

  const adj: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if (!sigPairs.has(`${names[i]}\x1f${names[j]}`)) {
        adj[i].add(j);
        adj[j].add(i);
      }
    }
  }

  const cliques: number[][] = [];
  const bronKerbosch = (r: number[], p: Set<number>, x: Set<number>) => {
    if (p.size === 0 && x.size === 0) {
      cliques.push(r.slice().sort((a, b) => a - b));
      return;
    }
    const pArr = Array.from(p);
    for (const v of pArr) {
      const nextP = new Set<number>();
      const nextX = new Set<number>();
      for (const u of adj[v]) {
        if (p.has(u)) nextP.add(u);
        if (x.has(u)) nextX.add(u);
      }
      r.push(v);
      bronKerbosch(r, nextP, nextX);
      r.pop();
      p.delete(v);
      x.add(v);
    }
  };

  bronKerbosch([], new Set(names.map((_, i) => i)), new Set());

  // 按最大均值成员排序团，分配字母 a, b, c...
  cliques.sort((a, b) => {
    for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
      if (a[i] !== b[i]) return a[i] - b[i];
    }
    return a.length - b.length;
  });

  const lettersByIdx: string[] = Array.from({ length: n }, () => '');
  for (let c = 0; c < cliques.length; c += 1) {
    const ch = String.fromCharCode(97 + (c % 26));
    for (const idx of cliques[c]) {
      lettersByIdx[idx] += ch;
    }
  }

  const out: Record<string, string> = {};
  for (let i = 0; i < n; i += 1) {
    out[names[i]] = lettersByIdx[i] || 'a';
  }
  return out;
}
