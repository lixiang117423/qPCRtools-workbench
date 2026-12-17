import type {
  GeneEfficiencyEntry,
  GeNormStep,
  RefStabilityEntry,
  RefStabilityReport,
  WellRecord,
} from '../types/index.js';
import { geometricMean, mean, sampleStdDev, sampleVariance } from '../stats/tests.js';
import { tTwoSidedP } from '../stats/distributions.js';
import { uniqueOrdered } from '../parsers/plate-utils.js';

interface SampleCqMatrix {
  genes: string[];
  samples: Array<{ key: string; group: string }>;
  /** matrix[geneIdx][sampleIdx] = mean Cq or NaN */
  cq: number[][];
  /** Per-gene amplification factor E (default 2.0 when efficiency-unaware) */
  effs: number[];
}

function resolveRefEfficiency(
  gene: string,
  wells: WellRecord[],
  geneLibrary: Record<string, GeneEfficiencyEntry>,
  useEfficiency: boolean
): number {
  if (!useEfficiency) return 2.0;
  const lib = geneLibrary[gene];
  if (lib && Number.isFinite(lib.amplificationFactor) && lib.amplificationFactor > 1) {
    return lib.amplificationFactor;
  }
  for (const w of wells) {
    if (
      w.gene === gene &&
      w.efficiency !== null &&
      w.efficiency !== undefined &&
      Number.isFinite(w.efficiency) &&
      w.efficiency > 0
    ) {
      return w.efficiency > 1 ? w.efficiency : 1 + w.efficiency;
    }
  }
  return 2.0;
}

function buildSampleCqMatrix(
  wells: WellRecord[],
  geneLibrary: Record<string, GeneEfficiencyEntry>,
  useEfficiency: boolean
): SampleCqMatrix {
  const valid = wells.filter(
    (w) => !w.excluded && w.role === 'unknown' && w.cq !== null && Number.isFinite(w.cq) && w.gene.trim() !== ''
  );
  const genes = uniqueOrdered(valid.map((w) => w.gene));
  const sampleKeys = uniqueOrdered(valid.map((w) => `${w.group}\x1f${w.bioRep}`));
  const samples = sampleKeys.map((k) => {
    const [group] = k.split('\x1f');
    return { key: k, group };
  });

  const buckets = new Map<string, number[]>();
  for (const w of valid) {
    const k = `${w.gene}\x1f${w.group}\x1f${w.bioRep}`;
    const arr = buckets.get(k) ?? [];
    arr.push(w.cq as number);
    buckets.set(k, arr);
  }

  const cq = genes.map((g) =>
    samples.map((s) => {
      const arr = buckets.get(`${g}\x1f${s.key}`);
      return arr && arr.length > 0 ? mean(arr) : Number.NaN;
    })
  );

  const effs = genes.map((g) => resolveRefEfficiency(g, wells, geneLibrary, useEfficiency));

  return { genes, samples, cq, effs };
}

/**
 * 1. geNorm（Vandesompele et al. 2002；支持实测扩增效率 E）
 * 相对量 Q = E^(minCq - Cq)，M = 与其余基因两两 log2(Q_a / Q_b) 标准差的均值；
 * 逐步剔除 M 最大者直到剩 2 个基因，同时计算成对变异 V_{n/n+1}。
 */
function runGeNorm(mat: SampleCqMatrix): {
  finalM: Record<string, number>;
  steps: GeNormStep[];
  recommendedPair: string[];
} {
  const { genes, samples, cq, effs } = mat;
  const nGenes = genes.length;
  const nSamples = samples.length;

  // 相对量 Q = E^(minCq - Cq)
  const relQ: number[][] = cq.map((row, geneIdx) => {
    const eff = effs[geneIdx] ?? 2.0;
    const finite = row.filter((v) => Number.isFinite(v));
    if (finite.length === 0) return row.map(() => Number.NaN);
    const minVal = Math.min(...finite);
    return row.map((v) => (Number.isFinite(v) ? Math.pow(eff, minVal - v) : Number.NaN));
  });

  // 预计算两两 log2(Q_a / Q_b) 的标准差矩阵
  const pairSd: number[][] = Array.from({ length: nGenes }, () => new Array<number>(nGenes).fill(Number.NaN));
  for (let i = 0; i < nGenes; i += 1) {
    for (let j = i + 1; j < nGenes; j += 1) {
      const ratios: number[] = [];
      for (let s = 0; s < nSamples; s += 1) {
        const qa = relQ[i][s];
        const qb = relQ[j][s];
        if (Number.isFinite(qa) && Number.isFinite(qb) && qa > 0 && qb > 0) {
          ratios.push(Math.log2(qa / qb));
        }
      }
      const sd = ratios.length >= 2 ? sampleStdDev(ratios) : Number.POSITIVE_INFINITY;
      pairSd[i][j] = sd;
      pairSd[j][i] = sd;
    }
  }

  let active = genes.map((_, i) => i);
  const steps: GeNormStep[] = [];
  const finalM: Record<string, number> = {};
  let stepNum = 1;

  const computeNF = (indices: number[]): number[] => {
    const nf: number[] = [];
    for (let s = 0; s < nSamples; s += 1) {
      const vals: number[] = [];
      for (const idx of indices) {
        if (Number.isFinite(relQ[idx][s]) && relQ[idx][s] > 0) vals.push(relQ[idx][s]);
      }
      nf.push(vals.length === indices.length ? geometricMean(vals) : Number.NaN);
    }
    return nf;
  };

  while (active.length > 2) {
    const mMap: Record<string, number> = {};
    let worstIdx = active[0];
    let worstM = -1;

    for (const i of active) {
      let sumSd = 0;
      let count = 0;
      for (const j of active) {
        if (i === j) continue;
        sumSd += pairSd[i][j];
        count += 1;
      }
      const mVal = count > 0 ? sumSd / count : Number.POSITIVE_INFINITY;
      mMap[genes[i]] = mVal;
      if (mVal > worstM) {
        worstM = mVal;
        worstIdx = i;
      }
    }

    const nextActive = active.filter((idx) => idx !== worstIdx);
    // V_{n/(n+1)} = SD(log2(NF_n / NF_{n+1}))
    const nfNext = computeNF(nextActive);
    const nfCurr = computeNF(active);
    const logRatios: number[] = [];
    for (let s = 0; s < nSamples; s += 1) {
      if (Number.isFinite(nfNext[s]) && Number.isFinite(nfCurr[s]) && nfNext[s] > 0 && nfCurr[s] > 0) {
        logRatios.push(Math.log2(nfNext[s] / nfCurr[s]));
      }
    }
    const pairwiseV = logRatios.length >= 2 ? sampleStdDev(logRatios) : null;

    finalM[genes[worstIdx]] = worstM;
    const avgM = mean(Object.values(mMap).filter((v) => Number.isFinite(v)));
    steps.push({
      step: stepNum,
      remainingGenes: active.map((i) => genes[i]),
      eliminatedGene: genes[worstIdx],
      mValues: mMap,
      averageM: avgM,
      pairwiseV,
    });
    active = nextActive;
    stepNum += 1;
  }

  // 剩余最后 2 个基因共享最终 M 值
  if (active.length === 2) {
    const mPair = pairSd[active[0]][active[1]];
    const mMap: Record<string, number> = {
      [genes[active[0]]]: mPair,
      [genes[active[1]]]: mPair,
    };
    finalM[genes[active[0]]] = mPair;
    finalM[genes[active[1]]] = mPair;
    steps.push({
      step: stepNum,
      remainingGenes: active.map((i) => genes[i]),
      eliminatedGene: null,
      mValues: mMap,
      averageM: mPair,
      pairwiseV: null,
    });
  } else if (active.length === 1) {
    finalM[genes[active[0]]] = 0;
  }

  return {
    finalM,
    steps,
    recommendedPair: active.map((i) => genes[i]),
  };
}

/**
 * 2. NormFinder（Andersen et al. 2004）
 * 评估组内方差与组间系统差异，计算稳定值 rho_i 与最佳双内参组合稳定值。
 */
function runNormFinder(mat: SampleCqMatrix): {
  stability: Record<string, number>;
  bestSingle: string | null;
  bestPair: [string, string] | null;
  bestPairStability: number | null;
} {
  const { genes, samples, cq } = mat;
  const K = genes.length;
  const groups = uniqueOrdered(samples.map((s) => s.group));
  const G = groups.length;
  const stability: Record<string, number> = {};

  if (K < 2 || samples.length < 3) {
    for (const g of genes) stability[g] = Number.NaN;
    return { stability, bestSingle: null, bestPair: null, bestPairStability: null };
  }

  // 使用效率加权对数表达量 y_igj = log2(E_i) * (minCq_i - Cq_igj)（E=2 时与 -Cq 中心化残差完全等价）
  const y = cq.map((row, geneIdx) => {
    const log2E = Math.log2(mat.effs[geneIdx] ?? 2.0);
    const finite = row.filter((v) => Number.isFinite(v));
    const minVal = finite.length > 0 ? Math.min(...finite) : 0;
    return row.map((v) => (Number.isFinite(v) ? log2E * (minVal - v) : Number.NaN));
  });

  if (G < 2) {
    // 单组退化：按去均值残差 SD 评估
    const sampleMeans = samples.map((_, s) => {
      const col = y.map((r) => r[s]).filter((v) => Number.isFinite(v));
      return col.length > 0 ? mean(col) : Number.NaN;
    });
    for (let i = 0; i < K; i += 1) {
      const resid: number[] = [];
      for (let s = 0; s < samples.length; s += 1) {
        if (Number.isFinite(y[i][s]) && Number.isFinite(sampleMeans[s])) {
          resid.push(y[i][s] - sampleMeans[s]);
        }
      }
      stability[genes[i]] = resid.length >= 2 ? sampleStdDev(resid) : Number.NaN;
    }
    const sorted = genes
      .filter((g) => Number.isFinite(stability[g]))
      .sort((a, b) => stability[a] - stability[b]);
    return {
      stability,
      bestSingle: sorted[0] ?? null,
      bestPair: sorted.length >= 2 ? [sorted[0], sorted[1]] : null,
      bestPairStability: sorted.length >= 2 ? 0.5 * (stability[sorted[0]] + stability[sorted[1]]) : null,
    };
  }

  // 计算各组内样本索引
  const groupIndices = groups.map((grp) =>
    samples.map((s, idx) => (s.group === grp ? idx : -1)).filter((idx) => idx >= 0)
  );

  // 每基因每组均值 yBar_ig
  const yBar: number[][] = Array.from({ length: K }, (_, i) =>
    groupIndices.map((idxs) => {
      const vals = idxs.map((s) => y[i][s]).filter((v) => Number.isFinite(v));
      return vals.length > 0 ? mean(vals) : Number.NaN;
    })
  );

  const geneMean = yBar.map((row) => mean(row.filter((v) => Number.isFinite(v))));
  const groupMean = groups.map((_, g) => mean(yBar.map((row) => row[g]).filter((v) => Number.isFinite(v))));
  const grandMean = mean(groupMean.filter((v) => Number.isFinite(v)));

  // 组间偏差 d_ig = yBar_ig - geneMean_i - groupMean_g + grandMean
  const dMat: number[][] = Array.from({ length: K }, (_, i) =>
    groups.map((_, g) => yBar[i][g] - geneMean[i] - groupMean[g] + grandMean)
  );

  // 组内方差 sigma^2_ig（经双重中心化残差估计）
  const sigma2: number[][] = Array.from({ length: K }, () => new Array<number>(G).fill(0));
  const sampleNPerGroup = groupIndices.map((idxs) => idxs.length);

  for (let g = 0; g < G; g += 1) {
    const idxs = groupIndices[g];
    const ng = idxs.length;
    if (ng < 2) continue;

    // 样本在组内的跨基因均值
    const sampleGrpMean = idxs.map((s) => {
      const vals = y.map((row) => row[s]).filter((v) => Number.isFinite(v));
      return vals.length > 0 ? mean(vals) : Number.NaN;
    });
    const grpAvgOfSample = mean(sampleGrpMean.filter((v) => Number.isFinite(v)));

    const s2Raw = new Array<number>(K).fill(0);
    for (let i = 0; i < K; i += 1) {
      let ss = 0;
      let cnt = 0;
      for (let t = 0; t < ng; t += 1) {
        const s = idxs[t];
        if (!Number.isFinite(y[i][s]) || !Number.isFinite(sampleGrpMean[t])) continue;
        const r = y[i][s] - yBar[i][g] - sampleGrpMean[t] + grpAvgOfSample;
        ss += r * r;
        cnt += 1;
      }
      s2Raw[i] = cnt > 1 ? ss / (cnt - 1) : 0;
    }
    const meanS2 = mean(s2Raw);
    for (let i = 0; i < K; i += 1) {
      // Andersen 2004 无偏组内方差估计（K > 2 时做 (1 - 2/K) 校正）
      const est = K > 2 ? (s2Raw[i] - meanS2 / K) / (1 - 2 / K) : s2Raw[i];
      sigma2[i][g] = Math.max(0, est);
    }
  }

  // 估计组间方差 tau^2
  let dSqSum = 0;
  let varSum = 0;
  let dfCount = 0;
  for (let i = 0; i < K; i += 1) {
    for (let g = 0; g < G; g += 1) {
      if (Number.isFinite(dMat[i][g]) && sampleNPerGroup[g] > 0) {
        dSqSum += dMat[i][g] * dMat[i][g];
        varSum += sigma2[i][g] / sampleNPerGroup[g];
        dfCount += 1;
      }
    }
  }
  const denomDf = Math.max(1, (K - 1) * (G - 1));
  const tau2 = Math.max(0, (dSqSum - (dfCount > 0 ? (denomDf / dfCount) * varSum : 0)) / denomDf);

  // 单基因稳定值 rho_i（经验贝叶斯收缩后的 |gamma_ig| + 变异性，跨组平均）
  for (let i = 0; i < K; i += 1) {
    let sumRho = 0;
    let cnt = 0;
    for (let g = 0; g < G; g += 1) {
      const ng = sampleNPerGroup[g];
      if (ng <= 0 || !Number.isFinite(dMat[i][g])) continue;
      const v = sigma2[i][g] / ng;
      const denom = tau2 + v;
      const gammaHat = denom > 0 ? (tau2 * dMat[i][g]) / denom : 0;
      const varGamma = denom > 0 ? (tau2 * v) / denom : 0;
      sumRho += Math.abs(gammaHat) + Math.sqrt(Math.max(0, v + varGamma));
      cnt += 1;
    }
    stability[genes[i]] = cnt > 0 ? sumRho / cnt : Number.NaN;
  }

  const sortedSingle = genes
    .filter((g) => Number.isFinite(stability[g]))
    .sort((a, b) => stability[a] - stability[b]);

  // 最佳双内参组合（组间偏差平均抵消 + 组内方差减半）
  let bestPair: [string, string] | null = null;
  let bestPairStability: number | null = null;
  for (let i = 0; i < K; i += 1) {
    for (let j = i + 1; j < K; j += 1) {
      let sumRho = 0;
      let cnt = 0;
      for (let g = 0; g < G; g += 1) {
        const ng = sampleNPerGroup[g];
        if (ng <= 0) continue;
        const dAvg = 0.5 * (dMat[i][g] + dMat[j][g]);
        const vAvg = 0.25 * (sigma2[i][g] + sigma2[j][g]) / ng;
        const denom = 0.5 * tau2 + vAvg;
        const gammaHat = denom > 0 ? (0.5 * tau2 * dAvg) / denom : 0;
        const varGamma = denom > 0 ? (0.5 * tau2 * vAvg) / denom : 0;
        sumRho += Math.abs(gammaHat) + Math.sqrt(Math.max(0, vAvg + varGamma));
        cnt += 1;
      }
      const pairVal = cnt > 0 ? sumRho / cnt : Number.POSITIVE_INFINITY;
      if (bestPairStability === null || pairVal < bestPairStability) {
        bestPairStability = pairVal;
        bestPair = [genes[i], genes[j]];
      }
    }
  }

  return {
    stability,
    bestSingle: sortedSingle[0] ?? null,
    bestPair,
    bestPairStability,
  };
}

/**
 * 3. BestKeeper（Pfaffl et al. 2004）
 * 计算各基因 Cq 的 SD、CV(%)，以及与 BestKeeper Index（所有基因几何均值）的 Pearson r 与 P 值。
 */
function runBestKeeper(mat: SampleCqMatrix): Record<string, { sd: number; cv: number; r: number; p: number }> {
  const { genes, samples, cq } = mat;
  const bkIndex = samples.map((_, s) => {
    const col = cq.map((row) => row[s]).filter((v) => Number.isFinite(v) && v > 0);
    return col.length > 0 ? geometricMean(col) : Number.NaN;
  });

  const out: Record<string, { sd: number; cv: number; r: number; p: number }> = {};
  for (let i = 0; i < genes.length; i += 1) {
    const vals = cq[i].filter((v) => Number.isFinite(v));
    const m = mean(vals);
    const sd = sampleStdDev(vals);
    const cv = m > 0 ? (sd / m) * 100 : Number.NaN;

    const xs: number[] = [];
    const ys: number[] = [];
    for (let s = 0; s < samples.length; s += 1) {
      if (Number.isFinite(cq[i][s]) && Number.isFinite(bkIndex[s])) {
        xs.push(cq[i][s]);
        ys.push(bkIndex[s]);
      }
    }

    let r = Number.NaN;
    let p = Number.NaN;
    if (xs.length >= 3) {
      const mx = mean(xs);
      const my = mean(ys);
      const vx = sampleVariance(xs);
      const vy = sampleVariance(ys);
      if (vx > 0 && vy > 0) {
        let cov = 0;
        for (let k = 0; k < xs.length; k += 1) cov += (xs[k] - mx) * (ys[k] - my);
        cov /= xs.length - 1;
        r = Math.max(-1, Math.min(1, cov / Math.sqrt(vx * vy)));
        const df = xs.length - 2;
        const denom = 1 - r * r;
        p = denom > 0 ? tTwoSidedP((r * Math.sqrt(df)) / Math.sqrt(denom), df) : 0;
      }
    }

    out[genes[i]] = { sd, cv, r, p };
  }
  return out;
}

function assignRanks(values: Record<string, number>, ascending = true): Record<string, number> {
  const entries = Object.entries(values).sort((a, b) => {
    const va = Number.isFinite(a[1]) ? a[1] : ascending ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
    const vb = Number.isFinite(b[1]) ? b[1] : ascending ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
    return ascending ? va - vb : vb - va;
  });
  const ranks: Record<string, number> = {};
  let i = 0;
  while (i < entries.length) {
    let j = i;
    while (j + 1 < entries.length && Math.abs(entries[j + 1][1] - entries[i][1]) < 1e-12) j += 1;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k += 1) ranks[entries[k][0]] = avgRank;
    i = j + 1;
  }
  return ranks;
}

/**
 * 4. Comparative ΔCt 法（Silver et al. 2006；支持效率加权 wCq = log2(E) * Cq）
 * 计算每个基因与其余候选基因两两 wΔCt 跨样本标准差的均值，越小越稳定。
 */
function runComparativeDeltaCt(mat: SampleCqMatrix): Record<string, number> {
  const { genes, samples, cq, effs } = mat;
  const nGenes = genes.length;
  const nSamples = samples.length;
  const wCq = cq.map((row, i) => {
    const scale = Math.log2(effs[i] ?? 2.0);
    return row.map((v) => (Number.isFinite(v) ? scale * v : Number.NaN));
  });

  const out: Record<string, number> = {};
  for (let i = 0; i < nGenes; i += 1) {
    const sds: number[] = [];
    for (let j = 0; j < nGenes; j += 1) {
      if (i === j) continue;
      const diffs: number[] = [];
      for (let s = 0; s < nSamples; s += 1) {
        if (Number.isFinite(wCq[i][s]) && Number.isFinite(wCq[j][s])) {
          diffs.push(wCq[i][s] - wCq[j][s]);
        }
      }
      if (diffs.length >= 2) sds.push(sampleStdDev(diffs));
    }
    out[genes[i]] = sds.length > 0 ? mean(sds) : Number.NaN;
  }
  return out;
}

/** 综合内参稳定性评估套件：效率感知 geNorm + NormFinder + BestKeeper + Comparative ΔCt + 四法几何平均排名 */
export function evaluateReferenceStability(
  wells: WellRecord[],
  geneLibrary: Record<string, GeneEfficiencyEntry> = {},
  options: { useEfficiency?: boolean } = {}
): RefStabilityReport {
  const useEfficiency = options.useEfficiency !== false;
  const mat = buildSampleCqMatrix(wells, geneLibrary, useEfficiency);
  const efficienciesUsed: Record<string, number> = {};
  mat.genes.forEach((g, idx) => {
    efficienciesUsed[g] = mat.effs[idx];
  });

  if (mat.genes.length < 2) {
    return {
      genes: [],
      geNormSteps: [],
      recommendedPair: mat.genes,
      normFinderBestSingle: mat.genes[0] ?? null,
      normFinderBestPair: null,
      normFinderBestPairStability: null,
      efficiencyAware: useEfficiency,
      efficienciesUsed,
    };
  }

  const ge = runGeNorm(mat);
  const nf = runNormFinder(mat);
  const bk = runBestKeeper(mat);
  const dct = runComparativeDeltaCt(mat);

  const geRanks = assignRanks(ge.finalM, true);
  const nfRanks = assignRanks(nf.stability, true);
  const bkSdMap: Record<string, number> = {};
  for (const g of mat.genes) bkSdMap[g] = bk[g].sd;
  const bkRanks = assignRanks(bkSdMap, true);
  const dctRanks = assignRanks(dct, true);

  const entries: RefStabilityEntry[] = mat.genes.map((gene) => {
    const rGe = geRanks[gene];
    const rNf = nfRanks[gene];
    const rBk = bkRanks[gene];
    const rDct = dctRanks[gene];
    const geoRank = Math.pow(rGe * rNf * rBk * rDct, 0.25);
    return {
      gene,
      geNormM: ge.finalM[gene],
      geNormRank: rGe,
      normFinderStability: nf.stability[gene],
      normFinderRank: rNf,
      bestKeeperSd: bk[gene].sd,
      bestKeeperCv: bk[gene].cv,
      bestKeeperR: bk[gene].r,
      bestKeeperP: bk[gene].p,
      bestKeeperRank: rBk,
      deltaCtMeanSd: dct[gene],
      deltaCtRank: rDct,
      comprehensiveGeoMeanRank: geoRank,
      comprehensiveRank: 0,
    };
  });

  entries.sort((a, b) => a.comprehensiveGeoMeanRank - b.comprehensiveGeoMeanRank);
  entries.forEach((e, idx) => {
    e.comprehensiveRank = idx + 1;
  });

  return {
    genes: entries,
    geNormSteps: ge.steps,
    recommendedPair: ge.recommendedPair,
    normFinderBestSingle: nf.bestSingle,
    normFinderBestPair: nf.bestPair,
    normFinderBestPairStability: nf.bestPairStability,
    efficiencyAware: useEfficiency,
    efficienciesUsed,
  };
}
