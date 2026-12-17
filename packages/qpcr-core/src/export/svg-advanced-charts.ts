import type {
  AncovaGeneDiagnostics,
  ChartStyleConfig,
  ExpressionAnalysisResult,
  WellRecord,
} from '../types/index.js';
import { uniqueOrdered } from '../parsers/plate-utils.js';
import { mean } from '../stats/tests.js';

const CM_TO_PX = 96 / 2.54;

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function niceTicks(minVal: number, maxVal: number, count = 5): number[] {
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return [0, 1];
  if (minVal === maxVal) return [minVal, minVal + 1];
  const range = maxVal - minVal;
  const roughStep = range / Math.max(1, count - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;
  let step = mag;
  if (norm > 5) step = 10 * mag;
  else if (norm > 2) step = 5 * mag;
  else if (norm > 1) step = 2 * mag;
  const start = Math.floor(minVal / step) * step;
  const end = Math.ceil(maxVal / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step * 0.5; v += step) {
    ticks.push(Number(v.toPrecision(10)));
    if (ticks.length > 12) break;
  }
  return ticks;
}

/**
 * 渲染多基因差异表达火山图（X = log2(Fold Change), Y = -log10(Adjusted P-value)）
 */
export function renderVolcanoSvg(
  result: ExpressionAnalysisResult,
  style: ChartStyleConfig
): string {
  const widthPx = Math.max(360, Math.round(style.widthCm * CM_TO_PX));
  const heightPx = Math.max(260, Math.round(style.heightCm * CM_TO_PX));
  const fontSize = Math.max(8, Math.min(18, style.fontSizePt));

  const groups = uniqueOrdered(result.summary.map((r) => r.group));
  const nonCtrlGroups = groups.filter((g) => g !== result.controlGroupUsed);
  const targetGroup =
    style.volcanoControlCompareGroup && nonCtrlGroups.includes(style.volcanoControlCompareGroup)
      ? style.volcanoControlCompareGroup
      : nonCtrlGroups[0];

  if (!targetGroup) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${style.widthCm}cm" height="${style.heightCm}cm" viewBox="0 0 ${widthPx} ${heightPx}"><rect width="100%" height="100%" fill="#FFFFFF"/><text x="${widthPx / 2}" y="${heightPx / 2}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" fill="#64748B">Volcano plot requires ≥1 treatment group vs control</text></svg>`;
  }

  const ctrlByGene = new Map<string, number>();
  for (const r of result.summary) {
    if (r.group === result.controlGroupUsed) {
      ctrlByGene.set(r.gene, r.geoMean ?? r.mean);
    }
  }

  const pts: Array<{ gene: string; log2Fc: number; negLog10P: number; adjP: number; status: 'up' | 'down' | 'ns' }> = [];
  for (const r of result.summary) {
    if (r.group !== targetGroup) continue;
    const ctrlVal = ctrlByGene.get(r.gene) ?? 1;
    const trtVal = r.geoMean ?? r.mean;
    const log2Fc =
      r.meanLog2 !== null && result.summary.find((x) => x.gene === r.gene && x.group === result.controlGroupUsed)?.meanLog2 != null
        ? r.meanLog2 - (result.summary.find((x) => x.gene === r.gene && x.group === result.controlGroupUsed)!.meanLog2 as number)
        : Math.log2(Math.max(1e-6, trtVal) / Math.max(1e-6, ctrlVal));
    const adjP = r.adjustedPValue ?? r.rawPValue ?? 1;
    const clampedP = Math.min(1, Math.max(1e-12, adjP));
    const negLog10P = -Math.log10(clampedP);
    const status = adjP < 0.05 && log2Fc >= 1 ? 'up' : adjP < 0.05 && log2Fc <= -1 ? 'down' : 'ns';
    pts.push({ gene: r.gene, log2Fc, negLog10P, adjP, status });
  }

  const marginTop = 44;
  const marginRight = 28;
  const marginBottom = 50;
  const marginLeft = 62;
  const plotX = marginLeft;
  const plotY = marginTop;
  const plotW = Math.max(160, widthPx - marginLeft - marginRight);
  const plotH = Math.max(120, heightPx - marginTop - marginBottom);

  const maxAbsX = Math.max(2, ...pts.map((p) => Math.abs(p.log2Fc) * 1.15));
  const maxY = Math.max(2, ...pts.map((p) => p.negLog10P * 1.15));
  const xTicks = niceTicks(-maxAbsX, maxAbsX, 5);
  const yTicks = niceTicks(0, maxY, 5);
  const xMin = xTicks[0];
  const xMax = xTicks[xTicks.length - 1];
  const yMin = 0;
  const yMax = yTicks[yTicks.length - 1];

  const xToPx = (v: number) => plotX + ((v - xMin) / Math.max(1e-12, xMax - xMin)) * plotW;
  const yToPx = (v: number) => plotY + plotH - ((v - yMin) / Math.max(1e-12, yMax - yMin)) * plotH;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${style.widthCm}cm" height="${style.heightCm}cm" viewBox="0 0 ${widthPx} ${heightPx}" font-family="Arial, Helvetica, sans-serif">`,
    `<rect width="100%" height="100%" fill="#FFFFFF"/>`,
    `<text x="${plotX + plotW / 2}" y="22" text-anchor="middle" font-size="${fontSize + 1.5}" font-weight="600" fill="#111827">${esc(style.title || `Volcano Plot: ${targetGroup} vs ${result.controlGroupUsed}`)}</text>`,
  ];

  // 网格与坐标轴
  for (const xt of xTicks) {
    const px = xToPx(xt);
    parts.push(`<line x1="${px.toFixed(1)}" y1="${plotY}" x2="${px.toFixed(1)}" y2="${plotY + plotH}" stroke="#F1F5F9" stroke-width="0.75"/>`);
    parts.push(`<line x1="${px.toFixed(1)}" y1="${plotY + plotH}" x2="${px.toFixed(1)}" y2="${plotY + plotH + 4}" stroke="#111827" stroke-width="1"/>`);
    parts.push(`<text x="${px.toFixed(1)}" y="${plotY + plotH + 16}" text-anchor="middle" font-size="${fontSize - 1}" fill="#374151">${xt}</text>`);
  }
  for (const yt of yTicks) {
    const py = yToPx(yt);
    parts.push(`<line x1="${plotX}" y1="${py.toFixed(1)}" x2="${plotX + plotW}" y2="${py.toFixed(1)}" stroke="#F1F5F9" stroke-width="0.75"/>`);
    parts.push(`<line x1="${plotX - 4}" y1="${py.toFixed(1)}" x2="${plotX}" y2="${py.toFixed(1)}" stroke="#111827" stroke-width="1"/>`);
    parts.push(`<text x="${plotX - 8}" y="${(py + 3.5).toFixed(1)}" text-anchor="end" font-size="${fontSize - 1}" fill="#374151">${yt}</text>`);
  }

  // 阈值虚线：|log2FC| = 1 与 adjP = 0.05
  const ySig = yToPx(-Math.log10(0.05));
  if (ySig >= plotY && ySig <= plotY + plotH) {
    parts.push(`<line x1="${plotX}" y1="${ySig.toFixed(1)}" x2="${plotX + plotW}" y2="${ySig.toFixed(1)}" stroke="#94A3B8" stroke-width="1" stroke-dasharray="4 3"/>`);
  }
  for (const cut of [-1, 1]) {
    const xCut = xToPx(cut);
    if (xCut >= plotX && xCut <= plotX + plotW) {
      parts.push(`<line x1="${xCut.toFixed(1)}" y1="${plotY}" x2="${xCut.toFixed(1)}" y2="${plotY + plotH}" stroke="#94A3B8" stroke-width="1" stroke-dasharray="4 3"/>`);
    }
  }

  parts.push(`<line x1="${plotX}" y1="${plotY}" x2="${plotX}" y2="${plotY + plotH}" stroke="#111827" stroke-width="1.2"/>`);
  parts.push(`<line x1="${plotX}" y1="${plotY + plotH}" x2="${plotX + plotW}" y2="${plotY + plotH}" stroke="#111827" stroke-width="1.2"/>`);
  parts.push(`<text x="${plotX + plotW / 2}" y="${heightPx - 10}" text-anchor="middle" font-size="${fontSize}" fill="#111827">log2(Fold Change: ${esc(targetGroup)} / ${esc(result.controlGroupUsed)})</text>`);
  parts.push(`<text transform="translate(18, ${(plotY + plotH / 2).toFixed(1)}) rotate(-90)" text-anchor="middle" font-size="${fontSize}" fill="#111827">-log10(Adjusted P)</text>`);

  const statusColor = { up: '#D55E00', down: '#0072B2', ns: '#9CA3AF' };
  for (const p of pts) {
    const px = xToPx(p.log2Fc);
    const py = yToPx(p.negLog10P);
    parts.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4.2" fill="${statusColor[p.status]}" fill-opacity="0.85" stroke="#111827" stroke-width="0.7"/>`);
    if (p.status !== 'ns' || pts.length <= 12) {
      parts.push(`<text x="${(px + 6).toFixed(1)}" y="${(py + 3).toFixed(1)}" font-size="${Math.max(8, fontSize - 1.5)}" font-style="italic" fill="#111827">${esc(p.gene)}</text>`);
    }
  }

  // 右上角简明图例
  const legItems: Array<[string, string]> = [['Up (FC≥2, P<0.05)', '#D55E00'], ['Down (FC≤0.5, P<0.05)', '#0072B2'], ['NS', '#9CA3AF']];
  legItems.forEach(([label, col], i) => {
    const lx = plotX + 10 + i * 126;
    const ly = plotY + 12;
    parts.push(`<circle cx="${lx}" cy="${ly}" r="3.5" fill="${col}"/>`);
    parts.push(`<text x="${lx + 7}" y="${ly + 3}" font-size="${Math.max(8, fontSize - 2)}" fill="#374151">${esc(label)}</text>`);
  });

  parts.push('</svg>');
  return parts.join('');
}

/**
 * 内参基因透明并列图（Hampton et al., 2025）
 * 在同一画布中并列展示内参基因（带 [REF] 浅色底纹标识）与目的基因在各实验组下的原始 Cq 分布。
 */
export function renderRefTransparencySvg(
  wells: WellRecord[],
  refGenes: string[],
  controlGroup: string,
  style: ChartStyleConfig,
  groupColors: Record<string, string>
): string {
  const widthPx = Math.max(420, Math.round(style.widthCm * CM_TO_PX));
  const heightPx = Math.max(260, Math.round(style.heightCm * CM_TO_PX));
  const fontSize = Math.max(8, Math.min(18, style.fontSizePt));

  const valid = wells.filter((w) => !w.excluded && w.role === 'unknown' && w.cq !== null && Number.isFinite(w.cq) && w.gene.trim());
  if (valid.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${style.widthCm}cm" height="${style.heightCm}cm" viewBox="0 0 ${widthPx} ${heightPx}"><rect width="100%" height="100%" fill="#FFFFFF"/><text x="${widthPx / 2}" y="${heightPx / 2}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" fill="#64748B">No Cq wells available</text></svg>`;
  }

  const refSet = new Set(refGenes);
  const allGenes = uniqueOrdered(valid.map((w) => w.gene));
  const orderedGenes = [...allGenes.filter((g) => refSet.has(g)), ...allGenes.filter((g) => !refSet.has(g))];
  const groups = uniqueOrdered(valid.map((w) => w.group));

  const cqs = valid.map((w) => w.cq as number);
  const ticks = niceTicks(Math.min(...cqs) - 1, Math.max(...cqs) + 1, 5);
  const yMin = ticks[0];
  const yMax = ticks[ticks.length - 1];

  const marginTop = 44;
  const marginRight = 24;
  const marginBottom = 60;
  const marginLeft = 60;
  const plotX = marginLeft;
  const plotY = marginTop;
  const plotW = Math.max(180, widthPx - marginLeft - marginRight);
  const plotH = Math.max(120, heightPx - marginTop - marginBottom);
  const yToPx = (v: number) => plotY + plotH - ((v - yMin) / Math.max(1e-12, yMax - yMin)) * plotH;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${style.widthCm}cm" height="${style.heightCm}cm" viewBox="0 0 ${widthPx} ${heightPx}" font-family="Arial, Helvetica, sans-serif">`,
    `<rect width="100%" height="100%" fill="#FFFFFF"/>`,
    `<text x="${plotX + plotW / 2}" y="22" text-anchor="middle" font-size="${fontSize + 1.5}" font-weight="600" fill="#111827">Reference &amp; Target Raw Cq Transparency</text>`,
  ];

  const slotW = plotW / orderedGenes.length;
  // 为内参基因区域添加柔和背景底纹
  const nRef = orderedGenes.filter((g) => refSet.has(g)).length;
  if (nRef > 0) {
    parts.push(`<rect x="${plotX}" y="${plotY}" width="${(nRef * slotW).toFixed(1)}" height="${plotH}" fill="#EFF6FF" fill-opacity="0.7"/>`);
    parts.push(`<text x="${(plotX + (nRef * slotW) / 2).toFixed(1)}" y="${plotY + 13}" text-anchor="middle" font-size="${Math.max(8, fontSize - 2)}" font-weight="600" fill="#1D4ED8">REFERENCE GENES</text>`);
  }

  for (const t of ticks) {
    const py = yToPx(t);
    parts.push(`<line x1="${plotX}" y1="${py.toFixed(1)}" x2="${plotX + plotW}" y2="${py.toFixed(1)}" stroke="#E5E7EB" stroke-width="0.75"/>`);
    parts.push(`<text x="${plotX - 8}" y="${(py + 3.5).toFixed(1)}" text-anchor="end" font-size="${fontSize - 1}" fill="#374151">${t}</text>`);
  }
  parts.push(`<line x1="${plotX}" y1="${plotY}" x2="${plotX}" y2="${plotY + plotH}" stroke="#111827" stroke-width="1.2"/>`);
  parts.push(`<line x1="${plotX}" y1="${plotY + plotH}" x2="${plotX + plotW}" y2="${plotY + plotH}" stroke="#111827" stroke-width="1.2"/>`);
  parts.push(`<text transform="translate(18, ${(plotY + plotH / 2).toFixed(1)}) rotate(-90)" text-anchor="middle" font-size="${fontSize}" fill="#111827">Raw Cq (cycles)</text>`);

  const clusterW = slotW * 0.72;
  const subW = clusterW / Math.max(1, groups.length);

  orderedGenes.forEach((gene, gi) => {
    const left = plotX + gi * slotW + (slotW - clusterW) / 2;
    const cxGene = plotX + gi * slotW + slotW / 2;
    const isRef = refSet.has(gene);
    parts.push(
      `<text x="${cxGene.toFixed(1)}" y="${plotY + plotH + 17}" text-anchor="middle" font-size="${Math.max(8, fontSize - 1)}" font-style="italic" font-weight="${isRef ? '700' : '400'}" fill="${isRef ? '#1D4ED8' : '#111827'}">${esc(gene)}${isRef ? ' [REF]' : ''}</text>`
    );

    groups.forEach((grp, ki) => {
      const subVals = valid.filter((w) => w.gene === gene && w.group === grp).map((w) => w.cq as number);
      if (subVals.length === 0) return;
      const cx = left + ki * subW + subW / 2;
      const col = groupColors[grp] ?? (grp === controlGroup ? '#999999' : '#0072B2');
      const m = mean(subVals);
      const yMean = yToPx(m);
      subVals.forEach((v, idx) => {
        const jx = subVals.length > 1 ? ((idx / (subVals.length - 1)) - 0.5) * Math.min(8, subW * 0.5) : 0;
        parts.push(`<circle cx="${(cx + jx).toFixed(1)}" cy="${yToPx(v).toFixed(1)}" r="2.6" fill="${col}" fill-opacity="0.75" stroke="#111827" stroke-width="0.6"/>`);
      });
      parts.push(`<line x1="${(cx - subW * 0.32).toFixed(1)}" y1="${yMean.toFixed(1)}" x2="${(cx + subW * 0.32).toFixed(1)}" y2="${yMean.toFixed(1)}" stroke="#111827" stroke-width="2"/>`);
    });
  });

  // 底部图例
  const itemW = Math.min(90, plotW / Math.max(1, groups.length));
  const startX = plotX + Math.max(0, (plotW - itemW * groups.length) / 2);
  groups.forEach((grp, i) => {
    const lx = startX + i * itemW;
    const ly = heightPx - 14;
    const col = groupColors[grp] ?? (grp === controlGroup ? '#999999' : '#0072B2');
    parts.push(`<circle cx="${(lx + 4).toFixed(1)}" cy="${(ly - 3).toFixed(1)}" r="4" fill="${col}"/>`);
    parts.push(`<text x="${(lx + 12).toFixed(1)}" y="${ly}" font-size="${Math.max(8, fontSize - 1)}" fill="#374151">${esc(grp)}</text>`);
  });

  parts.push('</svg>');
  return parts.join('');
}

/**
 * ANCOVA / 线性模型残差双面板诊断图（左：Normal Q-Q Plot；右：Scale-Location Plot）
 */
export function renderResidualDiagnosticsSvg(
  diag: AncovaGeneDiagnostics,
  widthPx = 680,
  heightPx = 260
): string {
  const pts = diag.residuals;
  if (pts.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}"><rect width="100%" height="100%" fill="#FFFFFF"/><text x="${widthPx / 2}" y="${heightPx / 2}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="12" fill="#64748B">No residuals</text></svg>`;
  }

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}" font-family="Arial, Helvetica, sans-serif">`,
    `<rect width="100%" height="100%" fill="#FFFFFF"/>`,
  ];

  const halfW = widthPx / 2;
  const pad = { top: 34, right: 18, bottom: 38, left: 48 };
  const pW = halfW - pad.left - pad.right;
  const pH = heightPx - pad.top - pad.bottom;

  // Panel A: Normal Q-Q
  const qVals = pts.map((p) => p.theoreticalQuantile);
  const rVals = pts.map((p) => p.stdResidual);
  const minQ = Math.min(-2, ...qVals);
  const maxQ = Math.max(2, ...qVals);
  const minR = Math.min(-2, ...rVals);
  const maxR = Math.max(2, ...rVals);
  const qx = (v: number) => pad.left + ((v - minQ) / Math.max(1e-9, maxQ - minQ)) * pW;
  const ry = (v: number) => pad.top + pH - ((v - minR) / Math.max(1e-9, maxR - minR)) * pH;

  const swLabel =
    diag.residualShapiroP !== null ? `Shapiro P=${diag.residualShapiroP.toFixed(3)}` : 'Shapiro N/A';
  parts.push(`<text x="${pad.left + pW / 2}" y="20" text-anchor="middle" font-size="11" font-weight="600" fill="#111827">Normal Q-Q (${esc(diag.gene)}, ${swLabel})</text>`);
  parts.push(`<rect x="${pad.left}" y="${pad.top}" width="${pW}" height="${pH}" fill="none" stroke="#CBD5E1" stroke-width="1"/>`);
  const diagLo = Math.max(minQ, minR);
  const diagHi = Math.min(maxQ, maxR);
  parts.push(`<line x1="${qx(diagLo).toFixed(1)}" y1="${ry(diagLo).toFixed(1)}" x2="${qx(diagHi).toFixed(1)}" y2="${ry(diagHi).toFixed(1)}" stroke="#94A3B8" stroke-width="1" stroke-dasharray="4 3"/>`);
  for (const p of pts) {
    parts.push(`<circle cx="${qx(p.theoreticalQuantile).toFixed(1)}" cy="${ry(p.stdResidual).toFixed(1)}" r="3.2" fill="#0072B2" fill-opacity="0.8" stroke="#111827" stroke-width="0.6"/>`);
  }
  parts.push(`<text x="${pad.left + pW / 2}" y="${heightPx - 10}" text-anchor="middle" font-size="10" fill="#374151">Theoretical Quantiles</text>`);
  parts.push(`<text transform="translate(14, ${pad.top + pH / 2}) rotate(-90)" text-anchor="middle" font-size="10" fill="#374151">Std. Residuals</text>`);

  // Panel B: Scale-Location
  const bLeft = halfW + pad.left;
  const fVals = pts.map((p) => p.fitted);
  const sVals = pts.map((p) => p.sqrtAbsStdResidual);
  const minF = Math.min(...fVals) - 0.5;
  const maxF = Math.max(...fVals) + 0.5;
  const maxS = Math.max(1.5, ...sVals) * 1.1;
  const fx = (v: number) => bLeft + ((v - minF) / Math.max(1e-9, maxF - minF)) * pW;
  const sy = (v: number) => pad.top + pH - (v / Math.max(1e-9, maxS)) * pH;

  const levLabel =
    diag.residualLeveneP !== null ? `Levene P=${diag.residualLeveneP.toFixed(3)}` : 'Levene N/A';
  parts.push(`<text x="${bLeft + pW / 2}" y="20" text-anchor="middle" font-size="11" font-weight="600" fill="#111827">Scale-Location (${levLabel})</text>`);
  parts.push(`<rect x="${bLeft}" y="${pad.top}" width="${pW}" height="${pH}" fill="none" stroke="#CBD5E1" stroke-width="1"/>`);
  for (const p of pts) {
    parts.push(`<circle cx="${fx(p.fitted).toFixed(1)}" cy="${sy(p.sqrtAbsStdResidual).toFixed(1)}" r="3.2" fill="#D55E00" fill-opacity="0.8" stroke="#111827" stroke-width="0.6"/>`);
  }
  parts.push(`<text x="${bLeft + pW / 2}" y="${heightPx - 10}" text-anchor="middle" font-size="10" fill="#374151">Fitted Cq</text>`);
  parts.push(`<text transform="translate(${halfW + 14}, ${pad.top + pH / 2}) rotate(-90)" text-anchor="middle" font-size="10" fill="#374151">√|Std. Resid|</text>`);

  parts.push('</svg>');
  return parts.join('');
}
