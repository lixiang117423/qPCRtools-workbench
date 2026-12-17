import type {
  CurveSmoothingMethod,
  KineticsConfig,
  LimitingComponentConfig,
  PlateKineticsReport,
  RichardsFitParams,
  TargetKineticsSummary,
  WellKineticsResult,
  WellRecord,
} from '../types/index.js';
import { tTwoSidedCritical, tTwoSidedP } from '../stats/distributions.js';
import { mean, median, sampleStdDev } from '../stats/tests.js';
import { uniqueOrdered } from '../parsers/plate-utils.js';
import { analyzeMeltCurve, applyMeltDeconvolution } from './melt.js';

export const DEFAULT_KINETICS_CONFIG: KineticsConfig = {
  cqMethod: 'linreg_wol',
  smoothing: 'none',
  minFluorescenceFold: 7,
  efficiencyOutlierTolerance: 0.05,
  enableMeltDeconvolution: false,
  limitingComponent: {
    enabled: false,
    componentType: 'primer',
    concentrationMolar: 2e-7, // 200 nM
    reactionVolumeUl: 20,
    ampliconLengthBp: 150,
  },
};

const AVOGADRO = 6.02214076e23;

/** 受控曲线平滑（默认 none，严格按 MIQE 2.0 记录预处理方式） */
export function smoothFluorescence(values: number[], method: CurveSmoothingMethod): number[] {
  const n = values.length;
  if (method === 'none' || n < 5) return values.slice();
  const out = values.slice();
  if (method === 'median3') {
    for (let i = 1; i < n - 1; i += 1) {
      const triple = [values[i - 1], values[i], values[i + 1]].sort((a, b) => a - b);
      out[i] = triple[1];
    }
  } else if (method === 'moving_avg3') {
    for (let i = 1; i < n - 1; i += 1) {
      out[i] = (values[i - 1] + values[i] + values[i + 1]) / 3;
    }
  } else if (method === 'savitzky_golay5') {
    for (let i = 2; i < n - 2; i += 1) {
      out[i] = (-3 * values[i - 2] + 12 * values[i - 1] + 17 * values[i] + 12 * values[i + 1] - 3 * values[i + 2]) / 35;
    }
  }
  return out;
}

/**
 * 5 点三次 Savitzky-Golay 精确一/二/三阶导数与 FDM / SDM / TD0（Untergasser 2026）提取
 */
export function computeCurveDerivatives(
  cycles: number[],
  flu: number[]
): {
  d1: number[];
  d2: number[];
  d3: number[];
  fdm: number | null;
  sdm: number | null;
  td0: number | null;
  sdmIndex: number;
  fdmIndex: number;
} {
  const n = Math.min(cycles.length, flu.length);
  const d1 = new Array<number>(n).fill(0);
  const d2 = new Array<number>(n).fill(0);
  const d3 = new Array<number>(n).fill(0);
  if (n < 7) {
    return { d1, d2, d3, fdm: null, sdm: null, td0: null, sdmIndex: -1, fdmIndex: -1 };
  }

  const h = cycles[1] - cycles[0] || 1;
  for (let i = 2; i < n - 2; i += 1) {
    d1[i] = (flu[i - 2] - 8 * flu[i - 1] + 8 * flu[i + 1] - flu[i + 2]) / (12 * h);
    d2[i] = (-flu[i - 2] + 16 * flu[i - 1] - 30 * flu[i] + 16 * flu[i + 1] - flu[i + 2]) / (12 * h * h);
    d3[i] = (-flu[i - 2] + 2 * flu[i - 1] - 2 * flu[i + 1] + flu[i + 2]) / (2 * h * h * h);
  }

  const parabolicPeak = (arr: number[], idx: number): number => {
    if (idx <= 2 || idx >= n - 3) return cycles[idx];
    const y1 = arr[idx - 1];
    const y2 = arr[idx];
    const y3 = arr[idx + 1];
    const denom = y1 - 2 * y2 + y3;
    if (Math.abs(denom) < 1e-12) return cycles[idx];
    const delta = Math.max(-0.5, Math.min(0.5, (0.5 * (y1 - y3)) / denom));
    return cycles[idx] + delta * h;
  };

  // FDM：一阶导数最大位置
  let fdmIdx = 2;
  for (let i = 3; i < n - 2; i += 1) {
    if (d1[i] > d1[fdmIdx]) fdmIdx = i;
  }
  const fdm = d1[fdmIdx] > 0 ? parabolicPeak(d1, fdmIdx) : null;

  // SDM：FDM 之前的二阶导数最大位置
  let sdmIdx = 2;
  const sdmEnd = Math.max(3, fdmIdx);
  for (let i = 3; i <= sdmEnd; i += 1) {
    if (d2[i] > d2[sdmIdx]) sdmIdx = i;
  }
  const sdm = d2[sdmIdx] > 0 ? parabolicPeak(d2, sdmIdx) : null;

  // TD0（Untergasser et al., 2026, IJMS）：二阶导数峰值附近三阶导数由正转负的精确零点
  let td0: number | null = null;
  const searchStart = Math.max(2, sdmIdx - 2);
  const searchEnd = Math.min(n - 4, Math.max(sdmIdx + 2, fdmIdx));
  for (let i = searchStart; i <= searchEnd; i += 1) {
    if (d3[i] >= 0 && d3[i + 1] < 0) {
      const span = d3[i] - d3[i + 1];
      const frac = span > 1e-15 ? d3[i] / span : 0;
      td0 = cycles[i] + frac * (cycles[i + 1] - cycles[i]);
      break;
    }
  }
  if (td0 === null && sdm !== null) td0 = sdm;

  return { d1, d2, d3, fdm, sdm, td0, sdmIndex: sdmIdx, fdmIndex: fdmIdx };
}

/** 求解小型线性方程组（列主元高斯消元） */
function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let maxV = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r += 1) {
      const v = Math.abs(M[r][col]);
      if (v > maxV) {
        maxV = v;
        pivotRow = r;
      }
    }
    if (!(maxV > 1e-14)) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const piv = M[col][col];
    for (let r = col + 1; r < n; r += 1) {
      const f = M[r][col] / piv;
      for (let c = col; c <= n; c += 1) M[r][c] -= f * M[col][c];
    }
  }
  const sol = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i -= 1) {
    let s = M[i][n];
    for (let j = i + 1; j < n; j += 1) s -= M[i][j] * sol[j];
    sol[i] = s / M[i][i];
  }
  return sol;
}

/**
 * 5 参数 Richards 曲线拟合（Levenberg-Marquardt）：
 * F(c) = fBase + (fMax - fBase) / (1 + exp(-slope * (c - cMid)))^(1 / asym)
 */
export function fitRichards5P(cycles: number[], flu: number[], initMid: number): RichardsFitParams | null {
  const n = Math.min(cycles.length, flu.length);
  if (n < 8) return null;

  const sorted = flu.slice().sort((a, b) => a - b);
  let fBase = sorted[Math.floor(n * 0.1)];
  let fMax = sorted[Math.floor(n * 0.95)];
  if (!(fMax > fBase + 1e-6)) return null;
  let cMid = Number.isFinite(initMid) ? initMid : cycles[Math.floor(n / 2)];
  let slope = 0.65;
  let asym = 1.0;

  const evalModel = (c: number, p: [number, number, number, number, number]): number => {
    const [fb, fm, cm, sl, asy] = p;
    const z = Math.max(-40, Math.min(40, -sl * (c - cm)));
    const e = Math.exp(z);
    return fb + (fm - fb) * Math.pow(1 + e, -1 / asy);
  };

  const computeSse = (p: [number, number, number, number, number]): number => {
    let sse = 0;
    for (let i = 0; i < n; i += 1) {
      const r = flu[i] - evalModel(cycles[i], p);
      sse += r * r;
    }
    return sse;
  };

  let params: [number, number, number, number, number] = [fBase, fMax, cMid, slope, asym];
  let sse = computeSse(params);
  let lambda = 1e-2;

  for (let iter = 0; iter < 50; iter += 1) {
    const [fb, fm, cm, sl, asy] = params;
    const span = fm - fb;
    const JTJ: number[][] = Array.from({ length: 5 }, () => new Array<number>(5).fill(0));
    const JTr: number[] = new Array<number>(5).fill(0);

    for (let i = 0; i < n; i += 1) {
      const c = cycles[i];
      const z = Math.max(-40, Math.min(40, -sl * (c - cm)));
      const e = Math.exp(z);
      const u = 1 + e;
      const g = Math.pow(u, -1 / asy);
      const pred = fb + span * g;
      const resid = flu[i] - pred;

      // 解析雅可比
      const dgdu = (-1 / asy) * Math.pow(u, -1 / asy - 1);
      const dF_dfb = 1 - g;
      const dF_dfm = g;
      const dF_dcm = span * dgdu * e * sl;
      const dF_dsl = span * dgdu * e * -(c - cm);
      const dF_dasy = span * g * (Math.log(u) / (asy * asy));
      const J = [dF_dfb, dF_dfm, dF_dcm, dF_dsl, dF_dasy];

      for (let r = 0; r < 5; r += 1) {
        JTr[r] += J[r] * resid;
        for (let col = 0; col < 5; col += 1) {
          JTJ[r][col] += J[r] * J[col];
        }
      }
    }

    for (let k = 0; k < 5; k += 1) {
      JTJ[k][k] += lambda * Math.max(1e-6, JTJ[k][k]);
    }
    const step = solveLinear(JTJ, JTr);
    if (!step) {
      lambda *= 10;
      continue;
    }

    const cand: [number, number, number, number, number] = [
      fb + step[0],
      Math.max(fb + step[0] + 1e-5, fm + step[1]),
      Math.max(cycles[0] - 5, Math.min(cycles[n - 1] + 5, cm + step[2])),
      Math.max(0.05, Math.min(5.0, sl + step[3])),
      Math.max(0.05, Math.min(10.0, asy + step[4])),
    ];
    const candSse = computeSse(cand);
    if (candSse < sse) {
      const relImprove = (sse - candSse) / Math.max(1e-12, sse);
      params = cand;
      sse = candSse;
      lambda = Math.max(1e-7, lambda * 0.3);
      if (relImprove < 1e-9) break;
    } else {
      lambda = Math.min(1e6, lambda * 5);
    }
  }

  const yMean = mean(flu);
  let sst = 0;
  for (let i = 0; i < n; i += 1) {
    const dy = flu[i] - yMean;
    sst += dy * dy;
  }
  const rSquared = sst > 0 ? Math.max(0, 1 - sse / sst) : 1;

  return {
    fBase: params[0],
    fMax: params[1],
    cMid: params[2],
    slope: params[3],
    asym: params[4],
    rSquared,
  };
}

/** 从 5 参数 Richards 拟合解析计算拐点切线法 Cy0（Guescini et al., 2008） */
export function computeCy0FromRichards(p: RichardsFitParams): number {
  const cInf = p.cMid - Math.log(p.asym) / p.slope;
  return cInf - (p.asym + 1) / p.slope;
}

/**
 * 晚期钩状效应（Hook Effect）线性尾端单侧 t 检验（Burdukiewicz et al., 2018, PCRedux hookreg）
 * 判定标准：斜率 k < 0，单侧 P < 0.0025，且 99.75% 置信上限 < 0。
 */
export function detectHookEffect(
  cycles: number[],
  flu: number[],
  fdmCycle: number | null
): { slope: number | null; pValue: number | null; isHookEffect: boolean } {
  const n = Math.min(cycles.length, flu.length);
  if (n < 10) return { slope: null, pValue: null, isHookEffect: false };

  let maxIdx = 0;
  for (let i = 1; i < n; i += 1) {
    if (flu[i] > flu[maxIdx]) maxIdx = i;
  }
  const startFromFdm = fdmCycle !== null ? cycles.findIndex((c) => c >= fdmCycle + 4) : -1;
  const tailStart = Math.max(maxIdx, startFromFdm >= 0 ? startFromFdm : maxIdx);
  const xs = cycles.slice(tailStart);
  const ys = flu.slice(tailStart);
  const m = xs.length;
  if (m < 4) return { slope: null, pValue: null, isHookEffect: false };

  const mx = mean(xs);
  const my = mean(ys);
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < m; i += 1) {
    const dx = xs[i] - mx;
    sxx += dx * dx;
    sxy += dx * (ys[i] - my);
  }
  if (!(sxx > 0)) return { slope: 0, pValue: 1, isHookEffect: false };

  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  let sse = 0;
  for (let i = 0; i < m; i += 1) {
    const r = ys[i] - (slope * xs[i] + intercept);
    sse += r * r;
  }
  const df = m - 2;
  const se = Math.sqrt(Math.max(0, sse / df) / sxx);
  if (!(se > 1e-12)) {
    const isHook = slope < -1e-6;
    return { slope, pValue: isHook ? 0 : 1, isHookEffect: isHook };
  }
  const tStat = slope / se;
  const twoSidedP = tTwoSidedP(tStat, df);
  const oneSidedLowerP = tStat < 0 ? 0.5 * twoSidedP : 1 - 0.5 * twoSidedP;
  // 99.75% 单侧上界对应双侧 alpha = 0.005
  const tCrit9975 = tTwoSidedCritical(0.005, df);
  const upper9975 = slope + tCrit9975 * se;
  const isHookEffect = slope < 0 && oneSidedLowerP < 0.0025 && upper9975 < 0;

  return { slope, pValue: oneSidedLowerP, isHookEffect };
}

/** 限制性组分绝对拷贝数换算（Ruijter & van den Hoff 2025 / Untergasser 2026） */
export function computeLimitingComponentNcopy(
  f0Arbitrary: number,
  fPlateau: number,
  cfg: LimitingComponentConfig
): number | null {
  if (!cfg.enabled || !(f0Arbitrary > 0) || !(fPlateau > 0)) return null;
  if (!(cfg.concentrationMolar > 0) || !(cfg.reactionVolumeUl > 0)) return null;
  const moles = cfg.concentrationMolar * (cfg.reactionVolumeUl * 1e-6);
  const totalMolecules = moles * AVOGADRO;
  const plateauCopies =
    cfg.componentType === 'dntp'
      ? totalMolecules / Math.max(1, 2 * cfg.ampliconLengthBp)
      : totalMolecules;
  return f0Arbitrary * (plateauCopies / fPlateau);
}

/** 对单个窗口 [start..start+3] 在给定基线 b 下做 log10(F - b) 线性回归 */
function fitLogWindow(
  cycles: number[],
  flu: number[],
  startIdx: number,
  baseline: number
): { slope: number; intercept: number; r2: number; eff: number } | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = startIdx; i < startIdx + 4; i += 1) {
    const val = flu[i] - baseline;
    if (!(val > 1e-9)) return null;
    if (i > startIdx && flu[i] <= flu[i - 1]) return null; // 窗口内严禁信号倒挂
    xs.push(cycles[i]);
    ys.push(Math.log10(val));
  }
  const mx = mean(xs);
  const my = mean(ys);
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < 4; i += 1) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  if (!(sxx > 0) || !(syy > 0)) return null;
  const slope = sxy / sxx;
  if (!(slope > 0)) return null;
  const intercept = my - slope * mx;
  const r2 = (sxy * sxy) / (sxx * syy);
  return { slope, intercept, r2, eff: Math.pow(10, slope) };
}

/**
 * LinRegPCR 迭代基线重构（Ruijter et al., 2009）：
 * 以 SDM 确定指数期终点，通过黄金分割搜索基线 b 使 4 点线性窗口 log10(F-b) 的 R² 最大化。
 */
function reconstructLinRegBaseline(
  cycles: number[],
  flu: number[],
  sdmIndex: number
): { baseline: number; winStart: number; slope: number; intercept: number; eff: number; r2: number } | null {
  const n = flu.length;
  // 选取靠近 SDM 且严格单调递增的 4 点窗口
  let winStart = Math.max(1, Math.min(n - 4, sdmIndex - 3));
  let foundMonotone = false;
  for (let shift = 0; shift <= 4; shift += 1) {
    const s = Math.max(1, Math.min(n - 4, sdmIndex - 3 - shift));
    if (flu[s + 1] > flu[s] && flu[s + 2] > flu[s + 1] && flu[s + 3] > flu[s + 2]) {
      winStart = s;
      foundMonotone = true;
      break;
    }
  }
  if (!foundMonotone) return null;

  const minWin = flu[winStart];
  const minEarly = Math.min(...flu.slice(0, Math.max(3, Math.min(10, winStart + 1))));
  const span = Math.max(1e-3, Math.max(...flu) - minEarly);
  let lo = minEarly - 0.35 * span;
  let hi = minWin - 1e-5;
  if (!(hi > lo)) lo = hi - 1;

  const phi = (Math.sqrt(5) - 1) / 2;
  let c = hi - phi * (hi - lo);
  let d = lo + phi * (hi - lo);
  const evalR2 = (b: number) => fitLogWindow(cycles, flu, winStart, b)?.r2 ?? -1;
  let fc = evalR2(c);
  let fd = evalR2(d);

  for (let iter = 0; iter < 40 && hi - lo > 1e-4; iter += 1) {
    if (fc < fd) {
      lo = c;
      c = d;
      fc = fd;
      d = lo + phi * (hi - lo);
      fd = evalR2(d);
    } else {
      hi = d;
      d = c;
      fd = fc;
      c = hi - phi * (hi - lo);
      fc = evalR2(c);
    }
  }

  const bestB = 0.5 * (lo + hi);
  const fit = fitLogWindow(cycles, flu, winStart, bestB);
  if (!fit) return null;
  return { baseline: bestB, winStart, ...fit };
}

/**
 * 全板原始荧光动力学分析引擎：
 * LinRegPCR (基线重构 + 4点 W-o-L + 靶标均效) + FDM/SDM/TD0 + 5P-Richards/Cy0 + hookreg + KOD/SOD + 熔解剥离 + Ncopy
 */
export function analyzePlateKinetics(
  wells: WellRecord[],
  userConfig: Partial<KineticsConfig> = {}
): PlateKineticsReport {
  const cfg: KineticsConfig = {
    ...DEFAULT_KINETICS_CONFIG,
    ...userConfig,
    limitingComponent: {
      ...DEFAULT_KINETICS_CONFIG.limitingComponent!,
      ...(userConfig.limitingComponent ?? {}),
    },
  };

  const warnings: string[] = [];
  let hasNegativeRawSignal = false;
  const results: WellKineticsResult[] = [];

  // 第一阶段：单孔基线、导数、Richards/Cy0、hookreg 与熔解曲线分析
  for (const w of wells) {
    const curve = w.amplificationCurve;
    if (!curve || curve.cycles.length < 7 || curve.fluorescence.length < 7) {
      if (w.meltCurve && w.meltCurve.temperatures.length >= 5) {
        const melt = analyzeMeltCurve(w.meltCurve.temperatures, w.meltCurve.fluorescence, {
          expectedTm: cfg.targetTmByGene?.[w.gene]?.expectedTm,
          toleranceC: cfg.targetTmByGene?.[w.gene]?.toleranceC,
          smooth: true,
        });
        results.push({
          well: w.well,
          gene: w.gene,
          group: w.group,
          bioRep: w.bioRep,
          baseline: 0,
          hasNegativeRawFluorescence: w.meltCurve.fluorescence.some((v) => v < 0),
          ampStatus: 'negative',
          cqLinReg: null,
          cqFdm: null,
          cqSdm: null,
          cqCy0: null,
          cqCy0Corrected: null,
          cqTd0: null,
          selectedCq: w.cq,
          individualEfficiency: null,
          targetMeanEfficiency: null,
          f0Arbitrary: null,
          nCopy: null,
          hookLinearSlope: null,
          hookLinearP: null,
          isHookEffect: false,
          kodZScore: null,
          sodDistance: null,
          isKineticOutlier: false,
          meltPeaks: melt.peaks,
          meltTargetFraction: melt.targetAreaFraction,
          meltCorrectedCq: null,
          meltCorrectedF0: null,
          correctedFluorescence: [],
        });
      }
      continue;
    }

    const hasNeg = curve.fluorescence.some((v) => v < 0);
    if (hasNeg) hasNegativeRawSignal = true;

    const cycles = curve.cycles;
    const smoothed = smoothFluorescence(curve.fluorescence, cfg.smoothing);
    const earlySlice = smoothed.slice(0, Math.min(8, Math.floor(smoothed.length * 0.25)));
    const earlyMean = mean(earlySlice);
    const earlySd = earlySlice.length >= 2 ? sampleStdDev(earlySlice) : 0;
    const maxFlu = Math.max(...smoothed);
    const minFlu = Math.min(...smoothed);
    const signalGain = maxFlu - earlyMean;
    const snr = earlySd > 1e-6 ? signalGain / earlySd : signalGain > 1e-3 ? 100 : 0;
    const foldRatio = earlyMean > 1e-6 ? maxFlu / earlyMean : maxFlu > 0 ? 100 : 0;

    // 阳性扩增判定（过滤无扩增孔与低信噪比噪声孔）
    const isPositiveAmp = signalGain > 1e-4 && (foldRatio >= cfg.minFluorescenceFold || (snr >= 12 && foldRatio >= 1.25));

    const melt =
      w.meltCurve && w.meltCurve.temperatures.length >= 5
        ? analyzeMeltCurve(w.meltCurve.temperatures, w.meltCurve.fluorescence, {
            expectedTm: cfg.targetTmByGene?.[w.gene]?.expectedTm,
            toleranceC: cfg.targetTmByGene?.[w.gene]?.toleranceC,
            smooth: true,
          })
        : null;

    if (!isPositiveAmp) {
      results.push({
        well: w.well,
        gene: w.gene,
        group: w.group,
        bioRep: w.bioRep,
        baseline: earlyMean,
        hasNegativeRawFluorescence: hasNeg,
        ampStatus: 'negative',
        cqLinReg: null,
        cqFdm: null,
        cqSdm: null,
        cqCy0: null,
        cqCy0Corrected: null,
        cqTd0: null,
        selectedCq: null,
        individualEfficiency: null,
        targetMeanEfficiency: null,
        f0Arbitrary: null,
        nCopy: null,
        hookLinearSlope: null,
        hookLinearP: null,
        isHookEffect: false,
        kodZScore: null,
        sodDistance: null,
        isKineticOutlier: false,
        meltPeaks: melt?.peaks,
        meltTargetFraction: melt?.targetAreaFraction ?? null,
        meltCorrectedCq: null,
        meltCorrectedF0: null,
        correctedFluorescence: smoothed.map((v) => v - earlyMean),
      });
      continue;
    }

    const deriv = computeCurveDerivatives(cycles, smoothed);
    const hook = detectHookEffect(cycles, smoothed, deriv.fdm);
    const linReg = deriv.sdmIndex >= 2 ? reconstructLinRegBaseline(cycles, smoothed, deriv.sdmIndex) : null;
    const baseline = linReg ? linReg.baseline : minFlu;
    const correctedFlu = smoothed.map((v) => v - baseline);

    const richards = fitRichards5P(cycles, smoothed, deriv.fdm ?? cycles[Math.floor(cycles.length / 2)]);
    const cqCy0 = richards ? computeCy0FromRichards(richards) : null;

    const wolThreshold =
      linReg !== null
        ? Math.pow(10, linReg.intercept + linReg.slope * cycles[linReg.winStart + 1])
        : undefined;
    const cqLinReg =
      linReg !== null && wolThreshold !== undefined
        ? (Math.log10(wolThreshold) - linReg.intercept) / linReg.slope
        : null;

    results.push({
      well: w.well,
      gene: w.gene,
      group: w.group,
      bioRep: w.bioRep,
      baseline,
      hasNegativeRawFluorescence: hasNeg,
      ampStatus: hook.isHookEffect ? 'hook_effect' : 'positive',
      cqLinReg,
      cqFdm: deriv.fdm,
      cqSdm: deriv.sdm,
      cqCy0,
      cqCy0Corrected: cqCy0,
      cqTd0: deriv.td0,
      selectedCq: null,
      individualEfficiency: linReg ? linReg.eff : null,
      targetMeanEfficiency: null,
      f0Arbitrary: null,
      nCopy: null,
      wolCycles: linReg ? [cycles[linReg.winStart], cycles[linReg.winStart + 3]] : undefined,
      wolThreshold,
      richardsParams: richards ?? undefined,
      hookLinearSlope: hook.slope,
      hookLinearP: hook.pValue,
      isHookEffect: hook.isHookEffect,
      kodZScore: null,
      sodDistance: null,
      isKineticOutlier: false,
      meltPeaks: melt?.peaks,
      meltTargetFraction: melt?.targetAreaFraction ?? null,
      meltCorrectedCq: null,
      meltCorrectedF0: null,
      correctedFluorescence: correctedFlu,
    });
  }

  // 第二阶段：按靶标基因汇总 W-o-L 共同阈值、KOD/SOD 离群点筛查、靶标平均效率、Cy0_corrected、熔解剥离与 Ncopy
  const genes = uniqueOrdered(results.map((r) => r.gene));
  const byTarget: TargetKineticsSummary[] = [];

  for (const gene of genes) {
    const sub = results.filter((r) => r.gene === gene);
    const posWithEff = sub.filter(
      (r) =>
        (r.ampStatus === 'positive' || r.ampStatus === 'hook_effect') &&
        r.individualEfficiency !== null &&
        Number.isFinite(r.individualEfficiency) &&
        r.individualEfficiency > 1.05 &&
        r.individualEfficiency < 2.4
    );

    const effVals = posWithEff.map((r) => r.individualEfficiency as number);
    const medEff = effVals.length > 0 ? median(effVals) : 2.0;
    const madEff = effVals.length >= 2 ? median(effVals.map((v) => Math.abs(v - medEff))) * 1.4826 : 0;

    // SOD 形态参数中位数与 MAD
    const richSub = sub.filter((r) => r.richardsParams);
    const medSlope = richSub.length > 0 ? median(richSub.map((r) => r.richardsParams!.slope)) : 0.65;
    const madSlope = richSub.length >= 2 ? Math.max(0.05, median(richSub.map((r) => Math.abs(r.richardsParams!.slope - medSlope))) * 1.4826) : 0.1;
    const medAsym = richSub.length > 0 ? median(richSub.map((r) => r.richardsParams!.asym)) : 1.0;
    const madAsym = richSub.length >= 2 ? Math.max(0.1, median(richSub.map((r) => Math.abs(r.richardsParams!.asym - medAsym))) * 1.4826) : 0.2;

    // 计算 KOD 与 SOD
    for (const r of sub) {
      if (r.individualEfficiency !== null && effVals.length >= 3) {
        const z = madEff > 1e-4 ? (r.individualEfficiency - medEff) / madEff : 0;
        r.kodZScore = z;
        const dev = Math.abs(r.individualEfficiency - medEff);
        if (dev > cfg.efficiencyOutlierTolerance || Math.abs(z) > 2.8) {
          r.isKineticOutlier = true;
        }
      }
      if (r.richardsParams && richSub.length >= 3) {
        const ds = (r.richardsParams.slope - medSlope) / madSlope;
        const da = (r.richardsParams.asym - medAsym) / madAsym;
        r.sodDistance = Math.sqrt(ds * ds + da * da);
        if (r.sodDistance > 3.5) {
          r.isKineticOutlier = true;
        }
        // Guescini (2013) 受抑制曲线平行轮廓 Cy0_corrected
        if (r.cqCy0 !== null && r.richardsParams.slope > 0 && medSlope > 0) {
          const slopeRatio = r.richardsParams.slope / medSlope;
          if (slopeRatio < 0.85) {
            r.cqCy0Corrected = r.cqCy0 + (1 - slopeRatio) * (r.richardsParams.asym + 1) / medSlope;
          }
        }
      }
      if (r.isKineticOutlier && r.ampStatus === 'positive') {
        r.ampStatus = 'kinetic_outlier';
      }
    }

    // 合格孔靶标平均效率（排除效率离群孔与钩状孔）
    const cleanEffs = posWithEff
      .filter((r) => !r.isKineticOutlier && !r.isHookEffect)
      .map((r) => r.individualEfficiency as number);
    const usedEffs = cleanEffs.length > 0 ? cleanEffs : effVals;
    const targetMeanEff = usedEffs.length > 0 ? mean(usedEffs) : null;
    const sdEff = usedEffs.length >= 2 ? sampleStdDev(usedEffs) : 0;
    const cvEff = targetMeanEff && targetMeanEff > 0 ? (sdEff / targetMeanEff) * 100 : null;

    // 统一 W-o-L 共同阈值（取同靶标合格孔阈值几何均值），并回算各孔 Cq、F0、熔解剥离与 Ncopy
    const validThresholds = posWithEff
      .filter((r) => !r.isKineticOutlier && r.wolThreshold !== undefined && r.wolThreshold > 0)
      .map((r) => r.wolThreshold as number);
    const commonFq =
      validThresholds.length > 0
        ? Math.exp(mean(validThresholds.map((v) => Math.log(v))))
        : null;

    for (const r of sub) {
      r.targetMeanEfficiency = targetMeanEff;
      if (commonFq !== null && r.wolCycles && targetMeanEff && targetMeanEff > 1) {
        r.wolThreshold = commonFq;
      }

      // 按用户所选量化点准则确定 selectedCq
      const pick = (): number | null => {
        switch (cfg.cqMethod) {
          case 'td0':
            return r.cqTd0;
          case 'cy0':
            return r.cqCy0;
          case 'cy0_corrected':
            return r.cqCy0Corrected;
          case 'sdm':
            return r.cqSdm;
          case 'fdm':
            return r.cqFdm;
          default:
            return r.cqLinReg ?? r.cqTd0 ?? r.cqSdm;
        }
      };
      r.selectedCq = pick();

      const effForCalc = targetMeanEff ?? r.individualEfficiency ?? 2.0;
      const fqForCalc = r.wolThreshold ?? (r.richardsParams ? 0.1 * (r.richardsParams.fMax - r.baseline) : null);
      if (r.selectedCq !== null && fqForCalc !== null && fqForCalc > 0 && effForCalc > 1) {
        r.f0Arbitrary = fqForCalc / Math.pow(effForCalc, r.selectedCq);

        if (cfg.enableMeltDeconvolution && r.meltTargetFraction !== null && r.meltTargetFraction !== undefined) {
          const dec = applyMeltDeconvolution(r.selectedCq, r.f0Arbitrary, effForCalc, r.meltTargetFraction);
          r.meltCorrectedCq = dec.correctedCq;
          r.meltCorrectedF0 = dec.correctedF0;
        }

        const f0Eff = cfg.enableMeltDeconvolution && r.meltCorrectedF0 !== null && r.meltCorrectedF0 !== undefined ? r.meltCorrectedF0 : r.f0Arbitrary;
        const fPlateau =
          r.richardsParams
            ? Math.max(1e-6, r.richardsParams.fMax - r.baseline)
            : Math.max(1e-6, ...r.correctedFluorescence);
        if (cfg.limitingComponent?.enabled && f0Eff !== null && f0Eff !== undefined) {
          r.nCopy = computeLimitingComponentNcopy(f0Eff, fPlateau, cfg.limitingComponent);
        }
      }
    }

    const tms = sub
      .map((r) => r.meltPeaks?.find((p) => p.isTarget)?.tm)
      .filter((v): v is number => v !== undefined && Number.isFinite(v));

    byTarget.push({
      gene,
      nTotal: sub.length,
      nPositive: sub.filter((r) => r.ampStatus === 'positive').length,
      nHook: sub.filter((r) => r.isHookEffect).length,
      nOutliers: sub.filter((r) => r.isKineticOutlier).length,
      meanEfficiency: targetMeanEff,
      sdEfficiency: usedEffs.length >= 2 ? sdEff : null,
      cvEfficiency: cvEff,
      meanTm: tms.length > 0 ? mean(tms) : null,
    });
  }

  if (hasNegativeRawSignal) {
    warnings.push(
      'Negative raw fluorescence values detected: instrument software may have pre-subtracted baseline (MIQE 2.0 recommends raw unsubtracted fluorescence).'
    );
  }
  const hookCount = results.filter((r) => r.isHookEffect).length;
  if (hookCount > 0) {
    warnings.push(`Hook effect detected in ${hookCount} well(s) (PCRedux hookreg P < 0.0025).`);
  }

  return {
    wells: results,
    byTarget,
    hasNegativeRawSignal,
    warnings,
  };
}
