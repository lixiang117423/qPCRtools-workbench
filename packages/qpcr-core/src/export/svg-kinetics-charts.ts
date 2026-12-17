import type { PlateKineticsReport, WellRecord } from '../types/index.js';
import { analyzeMeltCurve } from '../algorithms/melt.js';
import { uniqueOrdered } from '../parsers/plate-utils.js';

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const GENE_COLORS = ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#E69F00', '#56B4E9'];

/**
 * 渲染双尺度原始扩增曲线矢量图（左：线性去基线荧光轴；右：log10 对数荧光轴 + W-o-L 阈值线）
 * 严格遵循 Ruijter & van den Hoff (2025) 双尺度展示规范。
 */
export function renderKineticsDualScaleSvg(
  wells: WellRecord[],
  report: PlateKineticsReport,
  options: { selectedGene?: string; widthPx?: number; heightPx?: number } = {}
): string {
  const widthPx = options.widthPx ?? 820;
  const heightPx = options.heightPx ?? 310;
  const wellMap = new Map(wells.map((w) => [`${w.well}\x1f${w.gene}`, w]));
  const filtered = report.wells.filter(
    (r) =>
      r.correctedFluorescence.length >= 5 &&
      (!options.selectedGene || r.gene === options.selectedGene)
  );

  if (filtered.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}"><rect width="100%" height="100%" fill="#FFFFFF"/><text x="${widthPx / 2}" y="${heightPx / 2}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="12" fill="#64748B">No raw amplification curves available</text></svg>`;
  }

  const genes = uniqueOrdered(filtered.map((r) => r.gene));
  const geneColor = new Map(genes.map((g, i) => [g, GENE_COLORS[i % GENE_COLORS.length]]));

  let minCyc = Infinity;
  let maxCyc = -Infinity;
  let minLin = 0;
  let maxLin = 1;
  let minLog = -2;
  let maxLog = 2;

  const series = filtered.map((r) => {
    const rawW = wellMap.get(`${r.well}\x1f${r.gene}`);
    const cycles = rawW?.amplificationCurve?.cycles ?? r.correctedFluorescence.map((_, i) => i + 1);
    const lin = r.correctedFluorescence;
    for (let i = 0; i < cycles.length; i += 1) {
      minCyc = Math.min(minCyc, cycles[i]);
      maxCyc = Math.max(maxCyc, cycles[i]);
      if (Number.isFinite(lin[i])) {
        minLin = Math.min(minLin, lin[i]);
        maxLin = Math.max(maxLin, lin[i]);
        if (lin[i] > 1e-4) {
          const lv = Math.log10(lin[i]);
          minLog = Math.min(minLog, lv);
          maxLog = Math.max(maxLog, lv);
        }
      }
    }
    return { r, cycles, lin };
  });

  minLog = Math.max(-3, Math.floor(minLog));
  maxLog = Math.ceil(maxLog + 0.3);
  maxLin = maxLin * 1.08;

  const halfW = widthPx / 2;
  const pad = { top: 36, right: 18, bottom: 42, left: 54 };
  const pW = halfW - pad.left - pad.right;
  const pH = heightPx - pad.top - pad.bottom;

  const xLeft = (c: number) => pad.left + ((c - minCyc) / Math.max(1e-9, maxCyc - minCyc)) * pW;
  const yLin = (v: number) => pad.top + pH - ((v - minLin) / Math.max(1e-9, maxLin - minLin)) * pH;

  const rLeft = halfW + pad.left;
  const xRight = (c: number) => rLeft + ((c - minCyc) / Math.max(1e-9, maxCyc - minCyc)) * pW;
  const yLog = (v: number) => pad.top + pH - ((v - minLog) / Math.max(1e-9, maxLog - minLog)) * pH;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}" font-family="Arial, Helvetica, sans-serif">`,
    `<rect width="100%" height="100%" fill="#FFFFFF"/>`,
    `<text x="${pad.left + pW / 2}" y="22" text-anchor="middle" font-size="12" font-weight="600" fill="#111827">Linear Scale (Baseline-Subtracted RFU)</text>`,
    `<text x="${rLeft + pW / 2}" y="22" text-anchor="middle" font-size="12" font-weight="600" fill="#111827">Log10 Scale (Exponential W-o-L View)</text>`,
    `<rect x="${pad.left}" y="${pad.top}" width="${pW}" height="${pH}" fill="none" stroke="#CBD5E1" stroke-width="1"/>`,
    `<rect x="${rLeft}" y="${pad.top}" width="${pW}" height="${pH}" fill="none" stroke="#CBD5E1" stroke-width="1"/>`,
  ];

  // X 轴刻度
  const cycStep = maxCyc - minCyc > 30 ? 10 : 5;
  for (let c = Math.ceil(minCyc / cycStep) * cycStep; c <= maxCyc; c += cycStep) {
    const px1 = xLeft(c).toFixed(1);
    const px2 = xRight(c).toFixed(1);
    parts.push(`<text x="${px1}" y="${pad.top + pH + 15}" text-anchor="middle" font-size="9.5" fill="#475569">${c}</text>`);
    parts.push(`<text x="${px2}" y="${pad.top + pH + 15}" text-anchor="middle" font-size="9.5" fill="#475569">${c}</text>`);
  }
  // Y 轴刻度（左线性、右对数）
  for (let k = 0; k <= 4; k += 1) {
    const v = minLin + ((maxLin - minLin) * k) / 4;
    const py = yLin(v).toFixed(1);
    parts.push(`<line x1="${pad.left}" y1="${py}" x2="${pad.left + pW}" y2="${py}" stroke="#F1F5F9" stroke-width="0.75"/>`);
    parts.push(`<text x="${pad.left - 6}" y="${Number(py) + 3}" text-anchor="end" font-size="9" fill="#475569">${v >= 1000 ? v.toExponential(1) : v.toFixed(0)}</text>`);
  }
  for (let lv = Math.ceil(minLog); lv <= Math.floor(maxLog); lv += 1) {
    const py = yLog(lv).toFixed(1);
    parts.push(`<line x1="${rLeft}" y1="${py}" x2="${rLeft + pW}" y2="${py}" stroke="#F1F5F9" stroke-width="0.75"/>`);
    parts.push(`<text x="${rLeft - 6}" y="${Number(py) + 3}" text-anchor="end" font-size="9" fill="#475569">10^${lv}</text>`);
  }

  // 绘制曲线
  const drawnThresholds = new Set<string>();
  for (const { r, cycles, lin } of series) {
    const stroke =
      r.ampStatus === 'hook_effect'
        ? '#DC2626'
        : r.ampStatus === 'kinetic_outlier'
          ? '#D97706'
          : r.ampStatus === 'negative'
            ? '#94A3B8'
            : (geneColor.get(r.gene) ?? '#0072B2');
    const dash = r.ampStatus === 'hook_effect' ? ' stroke-dasharray="4 2"' : r.ampStatus === 'kinetic_outlier' ? ' stroke-dasharray="2 2"' : '';
    const opacity = r.ampStatus === 'negative' ? '0.45' : '0.82';

    const linPts = cycles.map((c, i) => `${xLeft(c).toFixed(1)},${yLin(lin[i]).toFixed(1)}`).join(' ');
    parts.push(`<polyline fill="none" stroke="${stroke}" stroke-width="1.35" stroke-opacity="${opacity}"${dash} points="${linPts}"/>`);

    const logPts: string[] = [];
    for (let i = 0; i < cycles.length; i += 1) {
      if (lin[i] > Math.pow(10, minLog)) {
        const lv = Math.min(maxLog, Math.max(minLog, Math.log10(lin[i])));
        logPts.push(`${xRight(cycles[i]).toFixed(1)},${yLog(lv).toFixed(1)}`);
      }
    }
    if (logPts.length >= 2) {
      parts.push(`<polyline fill="none" stroke="${stroke}" stroke-width="1.35" stroke-opacity="${opacity}"${dash} points="${logPts.join(' ')}"/>`);
    }

    // 靶标 W-o-L 共同阈值虚线（每个靶标画一条）
    if (r.wolThreshold && r.wolThreshold > 0 && !drawnThresholds.has(r.gene)) {
      drawnThresholds.add(r.gene);
      const lfq = Math.log10(r.wolThreshold);
      if (lfq >= minLog && lfq <= maxLog) {
        const py = yLog(lfq).toFixed(1);
        parts.push(`<line x1="${rLeft}" y1="${py}" x2="${rLeft + pW}" y2="${py}" stroke="${geneColor.get(r.gene) ?? '#111827'}" stroke-width="1" stroke-dasharray="5 3"/>`);
      }
    }
  }

  parts.push(`<text x="${pad.left + pW / 2}" y="${heightPx - 8}" text-anchor="middle" font-size="10.5" fill="#111827">Cycle</text>`);
  parts.push(`<text x="${rLeft + pW / 2}" y="${heightPx - 8}" text-anchor="middle" font-size="10.5" fill="#111827">Cycle (dashed = W-o-L Fq)</text>`);
  parts.push(`<text transform="translate(14, ${pad.top + pH / 2}) rotate(-90)" text-anchor="middle" font-size="10.5" fill="#111827">RFU (F - b)</text>`);
  parts.push(`<text transform="translate(${halfW + 14}, ${pad.top + pH / 2}) rotate(-90)" text-anchor="middle" font-size="10.5" fill="#111827">log10(RFU)</text>`);
  parts.push('</svg>');
  return parts.join('');
}

/**
 * 渲染熔解曲线负一阶导数（-dF/dT vs Temperature °C）矢量图，标注主峰 Tm 与非特异伪影峰
 */
export function renderMeltCurveSvg(
  wells: WellRecord[],
  report: PlateKineticsReport,
  options: { selectedGene?: string; widthPx?: number; heightPx?: number } = {}
): string {
  const widthPx = options.widthPx ?? 820;
  const heightPx = options.heightPx ?? 290;
  const meltWells = wells.filter(
    (w) =>
      w.meltCurve &&
      w.meltCurve.temperatures.length >= 5 &&
      (!options.selectedGene || w.gene === options.selectedGene)
  );
  if (meltWells.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}"><rect width="100%" height="100%" fill="#FFFFFF"/><text x="${widthPx / 2}" y="${heightPx / 2}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="12" fill="#64748B">No melt curve data available</text></svg>`;
  }

  const genes = uniqueOrdered(meltWells.map((w) => w.gene));
  const geneColor = new Map(genes.map((g, i) => [g, GENE_COLORS[i % GENE_COLORS.length]]));

  let minT = Infinity;
  let maxT = -Infinity;
  let maxD = 1e-6;

  const analyzed = meltWells.map((w) => {
    const m = analyzeMeltCurve(w.meltCurve!.temperatures, w.meltCurve!.fluorescence, { smooth: true });
    for (const t of m.temperatures) {
      minT = Math.min(minT, t);
      maxT = Math.max(maxT, t);
    }
    for (const d of m.negDerivClean) {
      if (d > maxD) maxD = d;
    }
    return { w, m };
  });

  const pad = { top: 34, right: 24, bottom: 42, left: 58 };
  const pW = widthPx - pad.left - pad.right;
  const pH = heightPx - pad.top - pad.bottom;
  const xToPx = (t: number) => pad.left + ((t - minT) / Math.max(1e-9, maxT - minT)) * pW;
  const yToPx = (d: number) => pad.top + pH - (d / (maxD * 1.15)) * pH;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}" font-family="Arial, Helvetica, sans-serif">`,
    `<rect width="100%" height="100%" fill="#FFFFFF"/>`,
    `<text x="${pad.left + pW / 2}" y="20" text-anchor="middle" font-size="12" font-weight="600" fill="#111827">Melt Curve Derivative (-dF/dT vs Temperature)</text>`,
    `<rect x="${pad.left}" y="${pad.top}" width="${pW}" height="${pH}" fill="none" stroke="#CBD5E1" stroke-width="1"/>`,
  ];

  for (let t = Math.ceil(minT / 5) * 5; t <= maxT; t += 5) {
    const px = xToPx(t).toFixed(1);
    parts.push(`<line x1="${px}" y1="${pad.top}" x2="${px}" y2="${pad.top + pH}" stroke="#F1F5F9" stroke-width="0.75"/>`);
    parts.push(`<text x="${px}" y="${pad.top + pH + 15}" text-anchor="middle" font-size="9.5" fill="#475569">${t}°C</text>`);
  }

  const labeledGenes = new Set<string>();
  for (const { w, m } of analyzed) {
    const col = geneColor.get(w.gene) ?? '#0072B2';
    const hasArtifact = m.peaks.some((p) => !p.isTarget);
    const pts = m.temperatures.map((t, i) => `${xToPx(t).toFixed(1)},${yToPx(m.negDerivClean[i]).toFixed(1)}`).join(' ');
    parts.push(`<polyline fill="none" stroke="${hasArtifact ? '#DC2626' : col}" stroke-width="${hasArtifact ? '1.6' : '1.25'}" stroke-opacity="0.82" points="${pts}"/>`);

    if (!labeledGenes.has(w.gene) && m.primaryTm !== null) {
      labeledGenes.add(w.gene);
      const topPeak = m.peaks.find((p) => p.isTarget) ?? m.peaks[0];
      if (topPeak) {
        parts.push(`<text x="${xToPx(topPeak.tm).toFixed(1)}" y="${Math.max(pad.top + 12, yToPx(topPeak.height) - 6).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="600" fill="${col}">${esc(w.gene)} (${topPeak.tm.toFixed(1)}°C)</text>`);
      }
    }
  }

  // 若存在非特异引物二聚体峰则标注
  const artWell = report.wells.find((r) => (r.meltTargetFraction ?? 1) < 0.92 && r.meltPeaks?.some((p) => !p.isTarget));
  if (artWell) {
    const artPeak = artWell.meltPeaks!.find((p) => !p.isTarget)!;
    parts.push(`<text x="${xToPx(artPeak.tm).toFixed(1)}" y="${Math.max(pad.top + 14, yToPx(artPeak.height) - 6).toFixed(1)}" text-anchor="middle" font-size="9" font-weight="600" fill="#DC2626">Artifact (${artPeak.tm.toFixed(1)}°C)</text>`);
  }

  parts.push(`<text x="${pad.left + pW / 2}" y="${heightPx - 8}" text-anchor="middle" font-size="10.5" fill="#111827">Temperature (°C)</text>`);
  parts.push(`<text transform="translate(15, ${pad.top + pH / 2}) rotate(-90)" text-anchor="middle" font-size="10.5" fill="#111827">-dF / dT</text>`);
  parts.push('</svg>');
  return parts.join('');
}
