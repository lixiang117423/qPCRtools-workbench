import type {
  PlateLayoutPlanComparison,
  PlateLayoutPlanInput,
  PlateLayoutStrategySummary,
  PoissonCurvePoint,
  PoissonSamplingInput,
  PoissonSamplingResult,
  PowerCalcInput,
  PowerCalcResult,
} from '../types/index.js';
import { lgamma, normalCDF, tTwoSidedCritical } from '../stats/distributions.js';

/**
 * Poisson 低拷贝抽样误差、LoD95 与 varPCR（Kubista 2026 理论诊断）分析
 */
export function analyzePoissonAndVarPcr(input: PoissonSamplingInput): PoissonSamplingResult {
  const lambda = Math.max(1e-6, input.meanCopies);
  const eff = Math.min(1.2, Math.max(0.5, input.efficiency));
  const ampFactor = 1 + eff;
  const lnA = Math.log(ampFactor);
  const nTech = Math.max(1, Math.round(input.nTechReps));

  const pZeroSingleWell = Math.exp(-lambda);
  const pDetectSingleWell = 1 - pZeroSingleWell;
  const pDetectAnyRep = 1 - Math.exp(-nTech * lambda);
  const poissonCvSingle = 1 / Math.sqrt(lambda);
  const poissonCvMean = 1 / Math.sqrt(nTech * lambda);
  const poissonCqSd = 1 / (lnA * Math.sqrt(lambda));
  const lod95SingleWell = -Math.log(0.05);
  const lod95MultiRep = lod95SingleWell / nTech;

  // varPCR 理论方差-均值反推（仅用于低拷贝实验设计与质控诊断，非日常定量替代）
  let varPcrExcessVariance: number | null = null;
  let varPcrEstimatedCopies: number | null = null;
  if (
    input.observedCqSd !== undefined &&
    Number.isFinite(input.observedCqSd) &&
    input.observedCqSd > 0
  ) {
    const floorSd =
      input.assayFloorCqSd !== undefined && Number.isFinite(input.assayFloorCqSd) && input.assayFloorCqSd >= 0
        ? input.assayFloorCqSd
        : 0.05;
    const excess = Math.max(0, input.observedCqSd * input.observedCqSd - floorSd * floorSd);
    varPcrExcessVariance = excess;
    varPcrEstimatedCopies = excess > 1e-12 ? 1 / (lnA * lnA * excess) : null;
  }

  const gridCopies = [0.5, 1, 2, 3, 5, 10, 20, 50, 100, 500, 1000];
  const curvePoints: PoissonCurvePoint[] = gridCopies.map((copies) => ({
    copies,
    pDetectSingle: 1 - Math.exp(-copies),
    pDetectMulti: 1 - Math.exp(-nTech * copies),
    poissonCqSd: 1 / (lnA * Math.sqrt(copies)),
    poissonCv: 1 / Math.sqrt(copies),
  }));

  return {
    meanCopies: lambda,
    efficiency: eff,
    amplificationFactor: ampFactor,
    nTechReps: nTech,
    pZeroSingleWell,
    pDetectSingleWell,
    pDetectAnyRep,
    poissonCvSingle,
    poissonCvMean,
    poissonCqSd,
    lod95SingleWell,
    lod95MultiRep,
    varPcrEstimatedCopies,
    varPcrExcessVariance,
    curvePoints,
  };
}

/**
 * 样本最大化（Sample Maximization）vs 基因最大化（Gene Maximization）孔板布局规划（Hellemans 2007 / MIQE 2.0）
 */
export function comparePlateLayoutStrategies(input: PlateLayoutPlanInput): PlateLayoutPlanComparison {
  const nGroups = Math.max(1, Math.round(input.nGroups));
  const nBioReps = Math.max(1, Math.round(input.nBioRepsPerGroup));
  const nTech = Math.max(1, Math.round(input.nTechReps));
  const nTargets = Math.max(1, Math.round(input.nTargetGenes));
  const nRefs = Math.max(0, Math.round(input.nRefGenes));
  const totalBiologicalSamples = nGroups * nBioReps;
  const totalGenes = nTargets + nRefs;
  const plateCap = input.plateFormat === 384 ? 384 : 96;
  const nIrc = Math.max(0, Math.round(input.nIrcWellsPerGene));

  const ntcPerGene = input.includeNtcPerGene ? nTech : 0;
  const noRtPerGene = input.includeNoRtPerSample ? totalBiologicalSamples : 0;

  // 1. Sample Maximization：同一基因的全部样本尽量放在同一块板上，天然消除板间误差
  const wellsPerGeneBase = totalBiologicalSamples * nTech + ntcPerGene + noRtPerGene;
  let smPlates: number;
  let smItemsPerPlate: number;
  let smIrcRequired = false;
  let smIrcWellsAdded = 0;
  let smWellsUsed: number;
  let smNotes: string;

  if (wellsPerGeneBase <= plateCap) {
    smItemsPerPlate = Math.max(1, Math.floor(plateCap / wellsPerGeneBase));
    smPlates = Math.ceil(totalGenes / smItemsPerPlate);
    smWellsUsed = totalGenes * wellsPerGeneBase;
    smNotes =
      'All biological samples for each gene fit on a single plate; inter-run calibration (IRC) is not required for between-group comparisons.';
  } else {
    // 单基因超过单板容量时，该基因需跨板并补加 IRC
    const ircPerSplitPlate = Math.max(2, nIrc);
    const usablePerPlate = Math.max(1, plateCap - ntcPerGene - ircPerSplitPlate);
    const platesPerGene = Math.ceil((totalBiologicalSamples * nTech + noRtPerGene) / usablePerPlate);
    smPlates = totalGenes * platesPerGene;
    smItemsPerPlate = 1;
    smIrcRequired = true;
    smIrcWellsAdded = smPlates * ircPerSplitPlate;
    smWellsUsed = totalGenes * (totalBiologicalSamples * nTech + noRtPerGene) + smPlates * ntcPerGene + smIrcWellsAdded;
    smNotes =
      'Each gene spans multiple plates; include identical IRC calibrator wells on every plate for Factor-qPCR/IRC correction.';
  }

  const smCapTotal = smPlates * plateCap;
  const sampleMax: PlateLayoutStrategySummary = {
    strategy: 'sample_maximization',
    platesNeeded: smPlates,
    itemsPerPlate: smItemsPerPlate,
    wellsUsed: smWellsUsed,
    capacityWells: smCapTotal,
    utilizationPct: smCapTotal > 0 ? (smWellsUsed / smCapTotal) * 100 : 0,
    ircRequired: smIrcRequired,
    ircWellsAdded: smIrcWellsAdded,
    notes: smNotes,
  };

  // 2. Gene Maximization：同一样本的全部基因放在同一块板上；若 >1 块板则必须加入 IRC
  const wellsPerSampleBase = totalGenes * nTech + (input.includeNoRtPerSample ? totalGenes : 0);
  const perPlateNtc = input.includeNtcPerGene ? totalGenes * nTech : 0;
  const maxSamplesWithoutIrc = Math.max(0, Math.floor((plateCap - perPlateNtc) / Math.max(1, wellsPerSampleBase)));

  let gmPlates: number;
  let gmItemsPerPlate: number;
  let gmIrcRequired = false;
  let gmIrcWellsAdded = 0;
  let gmWellsUsed: number;
  let gmNotes: string;

  if (maxSamplesWithoutIrc >= totalBiologicalSamples && maxSamplesWithoutIrc >= 1) {
    gmPlates = 1;
    gmItemsPerPlate = totalBiologicalSamples;
    gmWellsUsed = totalBiologicalSamples * wellsPerSampleBase + perPlateNtc;
    gmNotes = 'All samples and genes fit on a single plate; no inter-run variation.';
  } else {
    gmIrcRequired = true;
    const ircPerPlate = totalGenes * Math.max(2, nIrc);
    const usable = Math.max(wellsPerSampleBase, plateCap - perPlateNtc - ircPerPlate);
    gmItemsPerPlate = Math.max(1, Math.floor(usable / Math.max(1, wellsPerSampleBase)));
    gmPlates = Math.ceil(totalBiologicalSamples / gmItemsPerPlate);
    gmIrcWellsAdded = gmPlates * ircPerPlate;
    gmWellsUsed = totalBiologicalSamples * wellsPerSampleBase + gmPlates * perPlateNtc + gmIrcWellsAdded;
    gmNotes =
      'Samples are split across plates; mandatory IRC calibrator wells are required for every gene on every plate.';
  }

  const gmCapTotal = gmPlates * plateCap;
  const geneMax: PlateLayoutStrategySummary = {
    strategy: 'gene_maximization',
    platesNeeded: gmPlates,
    itemsPerPlate: gmItemsPerPlate,
    wellsUsed: gmWellsUsed,
    capacityWells: gmCapTotal,
    utilizationPct: gmCapTotal > 0 ? (gmWellsUsed / gmCapTotal) * 100 : 0,
    ircRequired: gmIrcRequired,
    ircWellsAdded: gmIrcWellsAdded,
    notes: gmNotes,
  };

  const recommended: 'sample_maximization' | 'gene_maximization' =
    !sampleMax.ircRequired && geneMax.ircRequired
      ? 'sample_maximization'
      : sampleMax.platesNeeded <= geneMax.platesNeeded
        ? 'sample_maximization'
        : 'gene_maximization';

  return {
    sampleMax,
    geneMax,
    recommended,
    totalBiologicalSamples,
    totalGenes,
  };
}

/**
 * 精确两独立样本双侧 t 检验功效计算（对 χ_ν 分布做高精度数值积分，与 R stats::power.t.test 一致）
 */
export function computeTwoSampleTPower(nPerGroup: number, effectSizeD: number, alpha: number): number {
  const n = Math.max(2, nPerGroup);
  const df = 2 * n - 2;
  const ncp = Math.abs(effectSizeD) * Math.sqrt(n / 2);
  const tCrit = tTwoSidedCritical(alpha, df);
  if (!Number.isFinite(tCrit)) return Number.NaN;

  // 令 s = sqrt(u), u ~ chi^2_df，则 s ~ chi_df，密度 f(s) = 2^(1 - df/2) / Gamma(df/2) * s^(df - 1) * exp(-s^2 / 2)
  const sqrtDf = Math.sqrt(df);
  const sMin = Math.max(1e-7, sqrtDf - 8.5);
  const sMax = sqrtDf + 8.5;
  const steps = 200; // 偶数，用于复合 Simpson 积分
  const h = (sMax - sMin) / steps;
  const logNorm = (1 - df / 2) * Math.LN2 - lgamma(df / 2);

  const integrand = (s: number): number => {
    const logPdf = logNorm + (df - 1) * Math.log(s) - 0.5 * s * s;
    const pdf = Math.exp(logPdf);
    const scale = tCrit * (s / sqrtDf);
    const tailProb = 1 - normalCDF(scale - ncp) + normalCDF(-scale - ncp);
    return tailProb * pdf;
  };

  let sum = integrand(sMin) + integrand(sMax);
  for (let i = 1; i < steps; i += 1) {
    const s = sMin + i * h;
    sum += (i % 2 === 0 ? 2 : 4) * integrand(s);
  }
  const power = (sum * h) / 3;
  return Math.min(1, Math.max(0, power));
}

/**
 * 最小生物学重复数功效计算器（两独立样本双侧 t 检验，对数表达尺度）
 */
export function calculateTwoGroupPower(input: PowerCalcInput): PowerCalcResult {
  const delta = Math.max(1e-4, Math.abs(input.targetLog2Fc));
  const sd = Math.max(1e-4, Math.abs(input.bioSdLog2));
  const alpha = Math.min(0.2, Math.max(1e-5, input.alpha));
  const targetPower = Math.min(0.999, Math.max(0.1, input.targetPower));
  const effectSizeD = delta / sd;

  for (let n = 2; n <= 500; n += 1) {
    const pwr = computeTwoSampleTPower(n, effectSizeD, alpha);
    if (pwr >= targetPower) {
      return {
        nPerGroup: n,
        achievedPower: pwr,
        effectSizeD,
        totalSamplesTwoGroups: n * 2,
      };
    }
  }

  const p500 = computeTwoSampleTPower(500, effectSizeD, alpha);
  return {
    nPerGroup: 500,
    achievedPower: p500,
    effectSizeD,
    totalSamplesTwoGroups: 1000,
  };
}

/**
 * 生成出版级白底双面板 Poisson 抽样与 LoD95 设计 SVG 图
 */
export function renderPoissonDesignSvg(result: PoissonSamplingResult): string {
  const width = 760;
  const height = 270;
  const padL = 56;
  const padR = 24;
  const padT = 34;
  const padB = 44;
  const gap = 58;
  const panelW = (width - padL - padR - gap) / 2;
  const panelH = height - padT - padB;

  const minLogX = Math.log10(0.5);
  const maxLogX = Math.log10(1000);
  const mapX = (copies: number, offsetX: number) => {
    const clamped = Math.min(1000, Math.max(0.5, copies));
    const frac = (Math.log10(clamped) - minLogX) / (maxLogX - minLogX);
    return offsetX + frac * panelW;
  };

  // 左图：检测概率 P(detect)
  const leftX0 = padL;
  const mapYProb = (p: number) => padT + (1 - Math.min(1, Math.max(0, p))) * panelH;
  const singlePath = result.curvePoints
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${mapX(pt.copies, leftX0).toFixed(1)} ${mapYProb(pt.pDetectSingle).toFixed(1)}`)
    .join(' ');
  const multiPath = result.curvePoints
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${mapX(pt.copies, leftX0).toFixed(1)} ${mapYProb(pt.pDetectMulti).toFixed(1)}`)
    .join(' ');
  const lodX = mapX(result.lod95SingleWell, leftX0);
  const curXLeft = mapX(result.meanCopies, leftX0);
  const curYLeft = mapYProb(result.pDetectSingleWell);

  // 右图：Poisson Cq SD
  const rightX0 = padL + panelW + gap;
  const maxSd = Math.max(1.5, result.curvePoints[0]?.poissonCqSd ?? 2.2);
  const mapYSd = (sd: number) => padT + (1 - Math.min(maxSd, Math.max(0, sd)) / maxSd) * panelH;
  const sdPath = result.curvePoints
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${mapX(pt.copies, rightX0).toFixed(1)} ${mapYSd(pt.poissonCqSd).toFixed(1)}`)
    .join(' ');
  const curXRight = mapX(result.meanCopies, rightX0);
  const curYRight = mapYSd(result.poissonCqSd);

  const xTicks = [1, 3, 10, 100, 1000];
  const tickMarkup = (offsetX: number) =>
    xTicks
      .map((val) => {
        const x = mapX(val, offsetX);
        return `<line x1="${x.toFixed(1)}" y1="${padT + panelH}" x2="${x.toFixed(1)}" y2="${padT + panelH + 4}" stroke="#374151" stroke-width="1"/>
          <text x="${x.toFixed(1)}" y="${padT + panelH + 17}" text-anchor="middle" font-size="10" fill="#4B5563">${val}</text>`;
      })
      .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="font-family: -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif;">
  <rect x="0" y="0" width="${width}" height="${height}" fill="#FFFFFF"/>

  <!-- Left Panel: Detection Probability -->
  <text x="${(leftX0 + panelW / 2).toFixed(1)}" y="18" text-anchor="middle" font-size="12" font-weight="600" fill="#111827">A. Poisson Detection Probability vs Copies</text>
  <rect x="${leftX0}" y="${padT}" width="${panelW}" height="${panelH}" fill="#FAFAFA" stroke="#D1D5DB" stroke-width="1"/>
  <line x1="${leftX0}" y1="${mapYProb(0.95).toFixed(1)}" x2="${(leftX0 + panelW).toFixed(1)}" y2="${mapYProb(0.95).toFixed(1)}" stroke="#DC2626" stroke-width="1" stroke-dasharray="4 3"/>
  <line x1="${lodX.toFixed(1)}" y1="${padT}" x2="${lodX.toFixed(1)}" y2="${padT + panelH}" stroke="#DC2626" stroke-width="1" stroke-dasharray="4 3"/>
  <text x="${(lodX + 4).toFixed(1)}" y="${(padT + 14).toFixed(1)}" font-size="9.5" fill="#DC2626">LoD95 = 3.0</text>
  <path d="${multiPath}" fill="none" stroke="#009E73" stroke-width="2" stroke-dasharray="5 3"/>
  <path d="${singlePath}" fill="none" stroke="#0072B2" stroke-width="2.2"/>
  <circle cx="${curXLeft.toFixed(1)}" cy="${curYLeft.toFixed(1)}" r="4.5" fill="#D55E00" stroke="#FFFFFF" stroke-width="1.5"/>
  ${tickMarkup(leftX0)}
  ${[0, 0.25, 0.5, 0.75, 1].map((p) => `<text x="${leftX0 - 7}" y="${(mapYProb(p) + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="#4B5563">${Math.round(p * 100)}%</text>`).join('')}
  <text x="${(leftX0 + panelW / 2).toFixed(1)}" y="${height - 8}" text-anchor="middle" font-size="10.5" fill="#374151">Mean Template Copies per Reaction (log10)</text>
  <text x="14" y="${(padT + panelH / 2).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="#374151" transform="rotate(-90 14 ${(padT + panelH / 2).toFixed(1)})">P(Detect)</text>
  <line x1="${leftX0 + 10}" y1="${padT + panelH - 28}" x2="${leftX0 + 26}" y2="${padT + panelH - 28}" stroke="#0072B2" stroke-width="2.2"/>
  <text x="${leftX0 + 30}" y="${padT + panelH - 24.5}" font-size="9.5" fill="#374151">1 well</text>
  <line x1="${leftX0 + 10}" y1="${padT + panelH - 13}" x2="${leftX0 + 26}" y2="${padT + panelH - 13}" stroke="#009E73" stroke-width="2" stroke-dasharray="5 3"/>
  <text x="${leftX0 + 30}" y="${padT + panelH - 9.5}" font-size="9.5" fill="#374151">≥1 of ${result.nTechReps} reps</text>

  <!-- Right Panel: Poisson Cq SD -->
  <text x="${(rightX0 + panelW / 2).toFixed(1)}" y="18" text-anchor="middle" font-size="12" font-weight="600" fill="#111827">B. Poisson Sampling Cq SD (E = ${(result.efficiency * 100).toFixed(0)}%)</text>
  <rect x="${rightX0}" y="${padT}" width="${panelW}" height="${panelH}" fill="#FAFAFA" stroke="#D1D5DB" stroke-width="1"/>
  <line x1="${rightX0}" y1="${mapYSd(0.5).toFixed(1)}" x2="${(rightX0 + panelW).toFixed(1)}" y2="${mapYSd(0.5).toFixed(1)}" stroke="#D97706" stroke-width="1" stroke-dasharray="4 3"/>
  <text x="${(rightX0 + panelW - 6).toFixed(1)}" y="${(mapYSd(0.5) - 4).toFixed(1)}" text-anchor="end" font-size="9.5" fill="#B45309">SD = 0.50 Cq QC limit</text>
  <path d="${sdPath}" fill="none" stroke="#7A3F9D" stroke-width="2.2"/>
  <circle cx="${curXRight.toFixed(1)}" cy="${curYRight.toFixed(1)}" r="4.5" fill="#D55E00" stroke="#FFFFFF" stroke-width="1.5"/>
  ${tickMarkup(rightX0)}
  ${[0, 0.5, 1.0, 1.5, 2.0]
    .filter((v) => v <= maxSd + 1e-6)
    .map((v) => `<text x="${rightX0 - 7}" y="${(mapYSd(v) + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="#4B5563">${v.toFixed(1)}</text>`)
    .join('')}
  <text x="${(rightX0 + panelW / 2).toFixed(1)}" y="${height - 8}" text-anchor="middle" font-size="10.5" fill="#374151">Mean Template Copies per Reaction (log10)</text>
  <text x="${(rightX0 - 38).toFixed(1)}" y="${(padT + panelH / 2).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="#374151" transform="rotate(-90 ${(rightX0 - 38).toFixed(1)} ${(padT + panelH / 2).toFixed(1)})">Poisson Cq SD</text>
</svg>`;
}
