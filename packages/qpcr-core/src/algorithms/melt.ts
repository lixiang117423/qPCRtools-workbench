import type { MeltPeakInfo } from '../types/index.js';
import { mean } from '../stats/tests.js';

export interface MeltCurveAnalysis {
  temperatures: number[];
  negDeriv: number[];
  negDerivClean: number[];
  peaks: MeltPeakInfo[];
  primaryTm: number | null;
  targetAreaFraction: number | null;
}

/**
 * 熔解曲线负一阶导数（-dF/dT）寻峰、热背景扣除与峰面积积分（Untergasser & Ruijter 2021）
 */
export function analyzeMeltCurve(
  temperatures: number[],
  fluorescence: number[],
  options: { expectedTm?: number; toleranceC?: number; smooth?: boolean } = {}
): MeltCurveAnalysis {
  const pairs = temperatures
    .map((t, i) => ({ t, f: fluorescence[i] }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.f))
    .sort((a, b) => a.t - b.t);

  const n = pairs.length;
  if (n < 5) {
    return {
      temperatures: pairs.map((p) => p.t),
      negDeriv: [],
      negDerivClean: [],
      peaks: [],
      primaryTm: null,
      targetAreaFraction: null,
    };
  }

  const ts = pairs.map((p) => p.t);
  let fs = pairs.map((p) => p.f);

  if (options.smooth) {
    const sm = fs.slice();
    for (let i = 1; i < n - 1; i += 1) {
      sm[i] = (fs[i - 1] + fs[i] + fs[i + 1]) / 3;
    }
    fs = sm;
  }

  // 中心差分计算 -dF/dT
  const negDeriv = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i += 1) {
    if (i === 0) {
      const dt = ts[1] - ts[0];
      negDeriv[i] = dt > 0 ? -(fs[1] - fs[0]) / dt : 0;
    } else if (i === n - 1) {
      const dt = ts[n - 1] - ts[n - 2];
      negDeriv[i] = dt > 0 ? -(fs[n - 1] - fs[n - 2]) / dt : 0;
    } else {
      const dt = ts[i + 1] - ts[i - 1];
      negDeriv[i] = dt > 0 ? -(fs[i + 1] - fs[i - 1]) / dt : 0;
    }
  }

  // 估计首尾 10% 温度区间的线性热荧光衰减本底并扣除
  const edgeCount = Math.max(2, Math.floor(n * 0.1));
  const leftT = mean(ts.slice(0, edgeCount));
  const rightT = mean(ts.slice(n - edgeCount));
  const leftBg = Math.max(0, mean(negDeriv.slice(0, edgeCount)));
  const rightBg = Math.max(0, mean(negDeriv.slice(n - edgeCount)));
  const bgSlope = rightT > leftT ? (rightBg - leftBg) / (rightT - leftT) : 0;

  const negDerivClean = negDeriv.map((v, i) => {
    const bg = leftBg + bgSlope * (ts[i] - leftT);
    return Math.max(0, v - bg);
  });

  const maxH = Math.max(...negDerivClean);
  if (!(maxH > 0)) {
    return {
      temperatures: ts,
      negDeriv,
      negDerivClean,
      peaks: [],
      primaryTm: null,
      targetAreaFraction: null,
    };
  }

  // 局部极大值检峰 + 3 点抛物线亚度插值 + 左右谷底间梯形面积积分
  const minPeakHeight = maxH * 0.08;
  const rawPeaks: Array<{ idx: number; tm: number; height: number; area: number }> = [];

  for (let i = 1; i < n - 1; i += 1) {
    const h = negDerivClean[i];
    if (h >= minPeakHeight && h >= negDerivClean[i - 1] && h > negDerivClean[i + 1]) {
      // 抛物线插值精确定位 Tm
      const y1 = negDerivClean[i - 1];
      const y2 = negDerivClean[i];
      const y3 = negDerivClean[i + 1];
      const denom = y1 - 2 * y2 + y3;
      const step = 0.5 * (ts[i + 1] - ts[i - 1]);
      const delta = Math.abs(denom) > 1e-12 ? (0.5 * (y1 - y3)) / denom : 0;
      const tm = ts[i] + Math.max(-0.5, Math.min(0.5, delta)) * step;

      // 向左/向右搜索谷底或近零点作为积分边界
      let left = i;
      while (left > 0 && negDerivClean[left - 1] <= negDerivClean[left] && negDerivClean[left] > maxH * 0.01) {
        left -= 1;
      }
      let right = i;
      while (right < n - 1 && negDerivClean[right + 1] <= negDerivClean[right] && negDerivClean[right] > maxH * 0.01) {
        right += 1;
      }
      let area = 0;
      for (let k = left; k < right; k += 1) {
        area += 0.5 * (negDerivClean[k] + negDerivClean[k + 1]) * (ts[k + 1] - ts[k]);
      }
      if (area > 0) {
        rawPeaks.push({ idx: i, tm, height: h, area });
      }
    }
  }

  if (rawPeaks.length === 0) {
    return {
      temperatures: ts,
      negDeriv,
      negDerivClean,
      peaks: [],
      primaryTm: null,
      targetAreaFraction: null,
    };
  }

  // 判定目标产物主峰
  const tol = options.toleranceC ?? 1.5;
  let peaks: MeltPeakInfo[];
  if (options.expectedTm !== undefined && Number.isFinite(options.expectedTm)) {
    peaks = rawPeaks.map((p) => ({
      tm: p.tm,
      height: p.height,
      area: p.area,
      isTarget: Math.abs(p.tm - options.expectedTm!) <= tol,
    }));
  } else {
    // 默认：在 Tm >= 76°C 的峰中取最高峰为目标主峰（排除典型 70–75°C 引物二聚体）；若无则取整体最高峰
    const highTmPeaks = rawPeaks.filter((p) => p.tm >= 76);
    const pool = highTmPeaks.length > 0 ? highTmPeaks : rawPeaks;
    let best = pool[0];
    for (const p of pool) {
      if (p.height > best.height) best = p;
    }
    peaks = rawPeaks.map((p) => ({
      tm: p.tm,
      height: p.height,
      area: p.area,
      isTarget: p.idx === best.idx,
    }));
  }

  const totalArea = peaks.reduce((acc, p) => acc + p.area, 0);
  const targetArea = peaks.filter((p) => p.isTarget).reduce((acc, p) => acc + p.area, 0);
  const targetPeak = peaks.filter((p) => p.isTarget).sort((a, b) => b.height - a.height)[0] ?? peaks[0];
  const targetAreaFraction = totalArea > 0 ? Math.min(1, Math.max(1e-6, targetArea / totalArea)) : null;

  return {
    temperatures: ts,
    negDeriv,
    negDerivClean,
    peaks,
    primaryTm: targetPeak?.tm ?? null,
    targetAreaFraction,
  };
}

/**
 * 饱和染料熔解峰面积非特异伪影剥离（Untergasser & Ruijter 2021, BMC Bioinformatics）
 * correctedF0 = F0 * targetFraction
 * correctedCq = Cq - log(targetFraction) / log(E)
 */
export function applyMeltDeconvolution(
  cq: number,
  f0: number,
  efficiency: number,
  targetFraction: number
): { correctedCq: number; correctedF0: number } {
  const frac = Math.min(1, Math.max(1e-6, targetFraction));
  const eff = efficiency > 1 ? efficiency : 2.0;
  return {
    correctedF0: f0 * frac,
    correctedCq: cq - Math.log(frac) / Math.log(eff),
  };
}
