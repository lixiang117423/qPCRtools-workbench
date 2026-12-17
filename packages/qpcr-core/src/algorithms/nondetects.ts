import type { AnalysisConfig, WellRecord } from '../types/index.js';
import { normalCDF, normalQuantile } from '../stats/distributions.js';
import { mean, sampleStdDev } from '../stats/tests.js';

export interface MnarImputationResult {
  /** 合并后的孔表（未检出孔填充为 M 次截尾多重插补的 Rubin 均值） */
  pooledWells: WellRecord[];
  /** 每个被插补 (group\x1fbioRep\x1fgene) 的插补不确定度（Rubin 总 SD） */
  imputedKeySd: Map<string, number>;
  /** 实际插补的未检出孔数量 */
  imputedWellsCount: number;
  /** 可审计的方法学说明 */
  imputationNote: string;
}

/** 确定性 PRNG（mulberry32），保证固定种子下跨端结果 100% 一致 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 在 [lower, upper] 区间内对 N(mu, sigma^2) 做逆变换截尾正态抽样（零拒绝死循环风险）
 */
function sampleTruncatedNormal(
  mu: number,
  sigma: number,
  lower: number,
  upper: number,
  rand: () => number
): number {
  const s = Math.max(1e-3, sigma);
  const lo = Math.min(lower, upper - 1e-3);
  const hi = Math.max(upper, lo + 1e-3);
  const cdfLo = normalCDF((lo - mu) / s);
  const cdfHi = normalCDF((hi - mu) / s);
  const span = cdfHi - cdfLo;
  if (!(span > 1e-12)) {
    return lo + rand() * (hi - lo);
  }
  const u = Math.min(1 - 1e-12, Math.max(1e-12, cdfLo + rand() * span));
  const z = normalQuantile(u);
  const draw = mu + s * z;
  return Number.isFinite(draw) ? Math.min(hi, Math.max(lo, draw)) : 0.5 * (lo + hi);
}

/**
 * 非随机缺失（MNAR）未检出值多重插补（仿 McCall 2014 / Sherina 2020 nondetects）
 * 1. 基于同基因已检出孔分布与循环上限估计右截尾下界（避免简单填 40 导致的 ΔΔCq 坍缩）；
 * 2. 对每个未检出孔生成 M 次确定性截尾正态插补值并按 Rubin 规则汇总均值与总方差（含组间插补方差）。
 */
export function imputeNonDetectsMnar(
  wells: WellRecord[],
  config: AnalysisConfig
): MnarImputationResult {
  const M = Math.max(3, Math.min(50, Math.round(config.mnarImputations ?? 10)));
  const seed = config.mnarSeed ?? 202604;
  const cycleCap = Number.isFinite(config.cycleCap) && config.cycleCap > 0 ? config.cycleCap : 40;
  const rand = mulberry32(seed);

  const missingIndices: number[] = [];
  const obsByGene = new Map<string, number[]>();
  const obsByGeneGroup = new Map<string, number[]>();
  const obsByGeneGroupBioRep = new Map<string, number[]>();

  wells.forEach((w, idx) => {
    if (w.excluded || w.role !== 'unknown' || !w.gene.trim() || !w.group.trim()) return;
    if (w.cq === null || !Number.isFinite(w.cq)) {
      missingIndices.push(idx);
      return;
    }
    const gList = obsByGene.get(w.gene) ?? [];
    gList.push(w.cq);
    obsByGene.set(w.gene, gList);

    const ggKey = `${w.gene}\x1f${w.group}`;
    const ggList = obsByGeneGroup.get(ggKey) ?? [];
    ggList.push(w.cq);
    obsByGeneGroup.set(ggKey, ggList);

    const ggbKey = `${w.group}\x1f${w.bioRep}\x1f${w.gene}`;
    const ggbList = obsByGeneGroupBioRep.get(ggbKey) ?? [];
    ggbList.push(w.cq);
    obsByGeneGroupBioRep.set(ggbKey, ggbList);
  });

  if (missingIndices.length === 0) {
    return {
      pooledWells: wells.map((w) => ({ ...w })),
      imputedKeySd: new Map(),
      imputedWellsCount: 0,
      imputationNote: 'No Undetermined wells required MNAR imputation.',
    };
  }

  const pooledWells = wells.map((w) => ({ ...w }));
  const imputedKeySd = new Map<string, number>();

  for (const idx of missingIndices) {
    const w = wells[idx];
    const gObs = obsByGene.get(w.gene) ?? [];
    const ggObs = obsByGeneGroup.get(`${w.gene}\x1f${w.group}`) ?? [];
    const ggbObs = obsByGeneGroupBioRep.get(`${w.group}\x1f${w.bioRep}\x1f${w.gene}`) ?? [];

    // 估计右截尾下界（检出阈值附近）与潜在均值/标准差
    const maxGeneObs = gObs.length > 0 ? Math.max(...gObs) : cycleCap - 2;
    const lowerBound = Math.min(cycleCap, Math.max(maxGeneObs, 34));
    const upperBound = cycleCap + 2.5;

    let latentMu: number;
    let latentSigma: number;
    if (ggbObs.length >= 1) {
      // 同生物学重复有已检出技术重复：受右截尾条件约束
      latentMu = Math.max(mean(ggbObs) + 0.5, lowerBound);
      latentSigma = ggbObs.length >= 2 ? Math.max(0.5, sampleStdDev(ggbObs)) : 0.9;
    } else if (ggObs.length >= 2) {
      latentMu = Math.max(mean(ggObs) + sampleStdDev(ggObs), lowerBound);
      latentSigma = Math.max(0.6, sampleStdDev(ggObs));
    } else if (ggObs.length === 1) {
      latentMu = Math.max(ggObs[0] + 1.0, lowerBound);
      latentSigma = 1.0;
    } else {
      // 整组全部未检出：位于基因最高检出 Cq 之上的低丰度截尾区，避免坍缩到固定常数
      latentMu = Math.min(cycleCap + 1.0, Math.max(lowerBound + 0.8, cycleCap - 0.5));
      latentSigma = 1.1;
    }

    const draws: number[] = [];
    for (let m = 0; m < M; m += 1) {
      draws.push(sampleTruncatedNormal(latentMu, latentSigma, lowerBound, upperBound, rand));
    }

    const pooledMean = mean(draws);
    const betweenVar = draws.length >= 2 ? Math.pow(sampleStdDev(draws), 2) : 0;
    const withinVar = latentSigma * latentSigma;
    // Rubin 总方差 T = U_bar + (1 + 1/M) * B
    const rubinTotalSd = Math.sqrt(withinVar + (1 + 1 / M) * betweenVar);

    pooledWells[idx] = {
      ...w,
      cq: pooledMean,
      rawCqText: w.rawCqText ? `${w.rawCqText} (MNAR-MI)` : 'Undetermined (MNAR-MI)',
    };

    const sampleKey = `${w.group}\x1f${w.bioRep}\x1f${w.gene}`;
    const prevSd = imputedKeySd.get(sampleKey) ?? 0;
    imputedKeySd.set(sampleKey, Math.max(prevSd, rubinTotalSd));
  }

  return {
    pooledWells,
    imputedKeySd,
    imputedWellsCount: missingIndices.length,
    imputationNote: `MNAR Multiple Imputation (M=${M}, seed=${seed}, cap=${cycleCap}, Rubin's Rules) imputed ${missingIndices.length} Undetermined well(s).`,
  };
}
