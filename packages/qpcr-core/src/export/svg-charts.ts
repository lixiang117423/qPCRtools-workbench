import type {
  ChartStyleConfig,
  ColorPaletteId,
  ExpressionAnalysisResult,
  PlateData,
  StandardCurveResult,
} from '../types/index.js';
import { uniqueOrdered, plateDimensions } from '../parsers/plate-utils.js';
import { renderVolcanoSvg } from './svg-advanced-charts.js';

/** 科研色板：Control 固定 #999999，其余按色盲友好或项目既定色板分配 */
export const SCIENTIFIC_PALETTES: Record<ColorPaletteId, string[]> = {
  okabe_ito: ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#E69F00', '#56B4E9', '#F0E442'],
  hundred: ['#780018', '#AA0033', '#DD0022', '#CC0044', '#FA8095'],
  fifty: ['#0B3D2E', '#14664B', '#1E8E63', '#3FA97E', '#A8D8C0'],
  twenty: ['#4A2C17', '#6B3E1E', '#8B5A2B', '#A9713D', '#D9B08C'],
  five: ['#3B1F4E', '#5C2E7A', '#7A3F9D', '#9A6BBE', '#D0B8E0'],
  one: ['#4B5320', '#667351', '#7D8A4A', '#A3AC60', '#C9CD9E'],
  nature: ['#3C5488', '#E64B35', '#00A087', '#4DBBD5', '#F39B7F', '#8491B4', '#91D1C2'],
};

const CM_TO_PX = 96 / 2.54;

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function resolveGroupColors(
  groups: string[],
  controlGroup: string,
  paletteId: ColorPaletteId
): Record<string, string> {
  const palette = SCIENTIFIC_PALETTES[paletteId] ?? SCIENTIFIC_PALETTES.okabe_ito;
  const map: Record<string, string> = {};
  let nonCtrlIdx = 0;
  for (const g of groups) {
    if (g === controlGroup) {
      map[g] = '#999999';
    } else {
      map[g] = palette[nonCtrlIdx % palette.length];
      nonCtrlIdx += 1;
    }
  }
  return map;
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

function formatTick(v: number, log2FoldLabels = false): string {
  if (log2FoldLabels) {
    const rounded = Math.round(v);
    if (Math.abs(v - rounded) < 1e-6) {
      if (rounded === 0) return '1';
      if (rounded > 0) return String(Math.pow(2, rounded));
      return `1/${Math.pow(2, -rounded)}`;
    }
  }
  if (Math.abs(v) >= 1000 || (Math.abs(v) > 0 && Math.abs(v) < 0.01)) {
    return v.toExponential(1);
  }
  return Number(v.toFixed(3)).toString();
}

function log2IntegerTicks(minVal: number, maxVal: number): number[] {
  const lo = Math.floor(minVal);
  const hi = Math.ceil(maxVal);
  const span = hi - lo;
  const step = span > 10 ? 2 : 1;
  const ticks: number[] = [];
  for (let k = lo; k <= hi; k += step) {
    ticks.push(k);
    if (ticks.length > 14) break;
  }
  return ticks.length >= 2 ? ticks : [lo, lo + 1];
}

function formatSigLabel(
  row: ExpressionAnalysisResult['summary'][number],
  mode: ChartStyleConfig['significanceDisplay']
): string {
  if (mode === 'none') return '';
  if (mode === 'letters') return row.letterGroup || '';
  if (mode === 'exact_p') {
    if (row.adjustedPValue === null || !Number.isFinite(row.adjustedPValue)) return '';
    return row.adjustedPValue < 0.001
      ? 'P < 0.001'
      : `P = ${row.adjustedPValue.toFixed(3)}`;
  }
  if (row.significance === 'NS' || !row.significance) return '';
  return row.significance;
}

/** 确定性抖动偏移（基于索引，保证两次导出 100% 相同） */
function deterministicJitter(idx: number, total: number, spread: number): number {
  if (total <= 1) return 0;
  return ((idx / (total - 1)) - 0.5) * spread;
}

/**
 * 渲染出版级真矢量 SVG 表达量图（柱+点 / 箱线+点 / 小提琴+点 / log2FC 热图）
 * 统一白底、英文标签、精确 cm 物理尺寸与 Okabe-Ito 默认色板。
 */
export function renderExpressionSvg(
  result: ExpressionAnalysisResult,
  style: ChartStyleConfig
): string {
  const widthPx = Math.max(320, Math.round(style.widthCm * CM_TO_PX));
  const heightPx = Math.max(240, Math.round(style.heightCm * CM_TO_PX));
  const fontSize = Math.max(8, Math.min(18, style.fontSizePt));

  if (result.summary.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${style.widthCm}cm" height="${style.heightCm}cm" viewBox="0 0 ${widthPx} ${heightPx}"><rect width="100%" height="100%" fill="#FFFFFF"/><text x="${widthPx / 2}" y="${heightPx / 2}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize + 1}" fill="#64748B">No expression data to display</text></svg>`;
  }

  const genes = uniqueOrdered(result.summary.map((r) => r.gene));
  const groups = uniqueOrdered(result.summary.map((r) => r.group));
  const colors = resolveGroupColors(groups, result.controlGroupUsed, style.palette);

  if (style.chartType === 'heatmap_log2fc') {
    return renderHeatmapSvg(result, genes, groups, style, widthPx, heightPx, fontSize);
  }
  if (style.chartType === 'volcano') {
    return renderVolcanoSvg(result, style);
  }

  const useAsym = style.errorBarMode !== 'symmetric_linear';
  const useLog2FoldLabels = style.yScale === 'log2' && style.log2FoldLabels !== false;

  const resolveErrorBounds = (row: ExpressionAnalysisResult['summary'][number]): { center: number; lo: number; hi: number } => {
    if (useAsym && row.asymBounds && row.geoMean !== null && row.geoMean !== undefined && style.errorBar !== 'none') {
      const b =
        style.errorBar === 'sd'
          ? row.asymBounds.sd
          : style.errorBar === 'se'
            ? row.asymBounds.se
            : row.asymBounds.ci95;
      if (b) {
        return { center: row.geoMean, lo: b[0], hi: b[1] };
      }
    }
    const err =
      style.errorBar === 'sd'
        ? row.sd
        : style.errorBar === 'se'
          ? row.se
          : style.errorBar === 'ci95' && row.ciUpper !== null
            ? Math.max(0, row.ciUpper - row.mean)
            : 0;
    return {
      center: row.mean,
      lo: Math.max(style.yScale === 'linear' ? 0 : 1e-6, row.mean - err),
      hi: row.mean + err,
    };
  };

  const rotateXLabels = genes.length > 6;
  const marginTop = style.title ? 46 : 26;
  const marginRight = style.legendPosition === 'right' ? 120 : 24;
  const marginBottom = (style.legendPosition === 'bottom' ? 76 : 54) + (rotateXLabels ? 26 : 0);
  const marginLeft = 68;
  const topLegendOffset = style.legendPosition === 'top' ? 24 : 0;

  const plotX = marginLeft;
  const plotY = marginTop + topLegendOffset;
  const plotW = Math.max(120, widthPx - marginLeft - marginRight);
  const plotH = Math.max(100, heightPx - plotY - marginBottom);

  const transformY = (v: number): number => {
    if (style.yScale === 'log2') return Math.log2(Math.max(1e-6, v));
    if (style.yScale === 'log10') return Math.log10(Math.max(1e-6, v));
    return v;
  };

  // 计算 Y 轴数据极值（覆盖误差线上端、生物学重复点与 SuperPlots 技术重复点）
  let dataMin = style.yScale === 'linear' ? 0 : Infinity;
  let dataMax = -Infinity;
  for (const row of result.summary) {
    const eb = resolveErrorBounds(row);
    const hi = transformY(eb.hi);
    const lo = transformY(eb.lo);
    if (Number.isFinite(hi)) dataMax = Math.max(dataMax, hi);
    if (Number.isFinite(lo)) dataMin = Math.min(dataMin, lo);
  }
  for (const br of result.bioReps) {
    const ty = transformY(br.expression);
    if (Number.isFinite(ty)) {
      dataMax = Math.max(dataMax, ty);
      dataMin = Math.min(dataMin, ty);
    }
    if ((style.chartType === 'superplot' || style.chartType === 'violin_superplot') && br.techRepValues) {
      for (const tr of br.techRepValues) {
        if (tr.expression !== null && Number.isFinite(tr.expression)) {
          const tty = transformY(tr.expression);
          if (Number.isFinite(tty)) {
            dataMax = Math.max(dataMax, tty);
            dataMin = Math.min(dataMin, tty);
          }
        }
      }
    }
  }
  if (!Number.isFinite(dataMin)) dataMin = 0;
  if (!Number.isFinite(dataMax) || dataMax <= dataMin) dataMax = dataMin + 1;
  // 顶部留 18% 空间放显著性标注
  const paddedMax = dataMax + (dataMax - dataMin) * 0.18;
  const ticks = useLog2FoldLabels ? log2IntegerTicks(dataMin, paddedMax) : niceTicks(dataMin, paddedMax, 5);
  const yMin = ticks[0];
  const yMax = ticks[ticks.length - 1];
  const yToPx = (val: number) => plotY + plotH - ((val - yMin) / Math.max(1e-12, yMax - yMin)) * plotH;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${style.widthCm}cm" height="${style.heightCm}cm" viewBox="0 0 ${widthPx} ${heightPx}" font-family="Arial, Helvetica, sans-serif">`
  );
  parts.push(`<rect width="100%" height="100%" fill="#FFFFFF"/>`);

  if (style.title) {
    parts.push(
      `<text x="${plotX + plotW / 2}" y="22" text-anchor="middle" font-size="${fontSize + 2}" font-weight="600" fill="#111827">${esc(style.title)}</text>`
    );
  }

  // 水平网格线与 Y 轴刻度
  for (const t of ticks) {
    const py = yToPx(t);
    parts.push(`<line x1="${plotX}" y1="${py.toFixed(1)}" x2="${plotX + plotW}" y2="${py.toFixed(1)}" stroke="#E5E7EB" stroke-width="0.75"/>`);
    parts.push(`<line x1="${plotX - 4}" y1="${py.toFixed(1)}" x2="${plotX}" y2="${py.toFixed(1)}" stroke="#111827" stroke-width="1"/>`);
    parts.push(`<text x="${plotX - 8}" y="${(py + 3.5).toFixed(1)}" text-anchor="end" font-size="${fontSize - 1}" fill="#374151">${esc(formatTick(t, useLog2FoldLabels))}</text>`);
  }

  // 坐标轴线
  parts.push(`<line x1="${plotX}" y1="${plotY}" x2="${plotX}" y2="${plotY + plotH}" stroke="#111827" stroke-width="1.2"/>`);
  parts.push(`<line x1="${plotX}" y1="${plotY + plotH}" x2="${plotX + plotW}" y2="${plotY + plotH}" stroke="#111827" stroke-width="1.2"/>`);

  const yLabel =
    style.yAxisLabel ||
    (useLog2FoldLabels
      ? 'Relative Expression (Fold Change, log2 scale)'
      : style.yScale === 'log2'
        ? 'log2(Relative Expression)'
        : style.yScale === 'log10'
          ? 'log10(Relative Expression)'
          : 'Relative Expression');
  parts.push(
    `<text transform="translate(18, ${(plotY + plotH / 2).toFixed(1)}) rotate(-90)" text-anchor="middle" font-size="${fontSize}" font-weight="500" fill="#111827">${esc(yLabel)}</text>`
  );

  // 逐基因绘制柱/箱/小提琴 + 散点 + 误差线 + 显著性
  const geneSlotW = plotW / genes.length;
  const clusterW = geneSlotW * 0.72;
  const groupGap = groups.length > 1 ? Math.min(6, clusterW * 0.08) : 0;
  const barW = Math.max(8, (clusterW - groupGap * (groups.length - 1)) / groups.length);

  const summaryMap = new Map<string, ExpressionAnalysisResult['summary'][number]>();
  for (const r of result.summary) summaryMap.set(`${r.gene}\x1f${r.group}`, r);

  genes.forEach((gene, gIdx) => {
    const clusterLeft = plotX + gIdx * geneSlotW + (geneSlotW - clusterW) / 2;
    const geneCenterX = plotX + gIdx * geneSlotW + geneSlotW / 2;

    if (rotateXLabels) {
      const lx = geneCenterX.toFixed(1);
      const ly = (plotY + plotH + 14).toFixed(1);
      parts.push(
        `<text x="${lx}" y="${ly}" transform="rotate(-35 ${lx} ${ly})" text-anchor="end" font-size="${Math.max(8, fontSize - 1)}" font-style="italic" fill="#111827">${esc(gene)}</text>`
      );
    } else {
      parts.push(
        `<text x="${geneCenterX.toFixed(1)}" y="${(plotY + plotH + 18).toFixed(1)}" text-anchor="middle" font-size="${fontSize}" font-style="italic" fill="#111827">${esc(gene)}</text>`
      );
    }

    groups.forEach((grp, kIdx) => {
      const row = summaryMap.get(`${gene}\x1f${grp}`);
      if (!row) return;
      const color = colors[grp];
      const bx = clusterLeft + kIdx * (barW + groupGap);
      const cx = bx + barW / 2;
      const repVals = result.bioReps
        .filter((b) => b.gene === gene && b.group === grp)
        .map((b) => transformY(b.expression))
        .filter((v) => Number.isFinite(v));

      let topAnchorY = yToPx(transformY(row.mean));

      if (style.chartType === 'bar_points') {
        const eb = resolveErrorBounds(row);
        const yMean = yToPx(transformY(eb.center));
        const yBase = yToPx(Math.max(yMin, 0));
        const rectY = Math.min(yMean, yBase);
        const rectH = Math.max(1, Math.abs(yBase - yMean));
        parts.push(
          `<rect data-gene="${esc(gene)}" data-group="${esc(grp)}" x="${bx.toFixed(1)}" y="${rectY.toFixed(1)}" width="${barW.toFixed(1)}" height="${rectH.toFixed(1)}" fill="${color}" fill-opacity="0.82" stroke="${color}" stroke-width="1" rx="1.5"/>`
        );

        // 误差线（默认采用对数空间指数还原的非对称误差线，杜绝线性尺度下界跌破 0）
        if (style.errorBar !== 'none') {
          const yHi = yToPx(transformY(eb.hi));
          const yLo = yToPx(transformY(eb.lo));
          topAnchorY = Math.min(topAnchorY, yHi);
          const cap = Math.min(6, barW * 0.3);
          parts.push(`<line x1="${cx.toFixed(1)}" y1="${yLo.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${yHi.toFixed(1)}" stroke="#111827" stroke-width="1.1"/>`);
          parts.push(`<line x1="${(cx - cap).toFixed(1)}" y1="${yHi.toFixed(1)}" x2="${(cx + cap).toFixed(1)}" y2="${yHi.toFixed(1)}" stroke="#111827" stroke-width="1.1"/>`);
          parts.push(`<line x1="${(cx - cap).toFixed(1)}" y1="${yLo.toFixed(1)}" x2="${(cx + cap).toFixed(1)}" y2="${yLo.toFixed(1)}" stroke="#111827" stroke-width="1.1"/>`);
        }
      } else if (style.chartType === 'superplot' || style.chartType === 'violin_superplot') {
        // SuperPlots / Violin SuperPlots（Lord et al., 2020）：底层按生物学重复着色的技术重复点 + 顶层生物学重复均值 + 组均值误差线
        const groupBioReps = result.bioReps.filter((b) => b.gene === gene && b.group === grp);
        const bioPalette = SCIENTIFIC_PALETTES.okabe_ito;
        const eb = resolveErrorBounds(row);

        // Violin SuperPlots：先画组级半透明核密度轮廓
        if (style.chartType === 'violin_superplot') {
          const allTechY: number[] = [];
          for (const b of groupBioReps) {
            if (b.techRepValues && b.techRepValues.length > 0) {
              for (const tr of b.techRepValues) {
                if (tr.expression !== null && Number.isFinite(tr.expression)) {
                  const ty = transformY(tr.expression);
                  if (Number.isFinite(ty)) allTechY.push(ty);
                }
              }
            } else {
              const ty = transformY(b.expression);
              if (Number.isFinite(ty)) allTechY.push(ty);
            }
          }
          if (allTechY.length >= 2) {
            const sorted = allTechY.slice().sort((a, b) => a - b);
            const vMin = sorted[0];
            const vMax = sorted[sorted.length - 1];
            const span = Math.max(1e-6, vMax - vMin);
            const bw = Math.max(span * 0.32, 0.12);
            const steps = 18;
            const gridY: number[] = [];
            const dens: number[] = [];
            let maxD = 0;
            for (let s = 0; s <= steps; s += 1) {
              const yv = vMin - bw * 0.35 + ((span + bw * 0.7) * s) / steps;
              let d = 0;
              for (const pv of sorted) {
                const u = (yv - pv) / bw;
                d += Math.exp(-0.5 * u * u);
              }
              gridY.push(yv);
              dens.push(d);
              if (d > maxD) maxD = d;
            }
            const halfMaxW = barW * 0.48;
            const leftPts: string[] = [];
            const rightPts: string[] = [];
            for (let s = 0; s <= steps; s += 1) {
              const py = yToPx(gridY[s]);
              const dx = maxD > 0 ? (dens[s] / maxD) * halfMaxW : 0;
              rightPts.push(`${(cx + dx).toFixed(1)},${py.toFixed(1)}`);
              leftPts.unshift(`${(cx - dx).toFixed(1)},${py.toFixed(1)}`);
            }
            parts.push(
              `<polygon data-gene="${esc(gene)}" data-group="${esc(grp)}" points="${[...rightPts, ...leftPts].join(' ')}" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1"/>`
            );
          }
        }

        // 底层技术重复小圆点（按所属生物学重复着色）
        const techSpread = Math.min(barW * 0.7, 22);
        groupBioReps.forEach((b, bIdx) => {
          const bColor = bioPalette[bIdx % bioPalette.length];
          const trs = b.techRepValues ?? [];
          trs.forEach((tr, tIdx) => {
            if (tr.expression === null || !Number.isFinite(tr.expression)) return;
            const ty = transformY(tr.expression);
            if (!Number.isFinite(ty)) return;
            const py = yToPx(ty);
            const px = cx + deterministicJitter(bIdx * Math.max(1, trs.length) + tIdx, Math.max(2, groupBioReps.length * Math.max(1, trs.length)), techSpread);
            topAnchorY = Math.min(topAnchorY, py);
            parts.push(
              `<circle data-superplot-tech="true" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="2.3" fill="${bColor}" fill-opacity="0.45" stroke="${bColor}" stroke-width="0.6"/>`
            );
          });
        });

        // 顶层生物学重复均值大圆点
        const bioSpread = Math.min(barW * 0.45, 14);
        groupBioReps.forEach((b, bIdx) => {
          const bColor = bioPalette[bIdx % bioPalette.length];
          const ty = transformY(b.expression);
          if (!Number.isFinite(ty)) return;
          const py = yToPx(ty);
          const px = cx + deterministicJitter(bIdx, groupBioReps.length, bioSpread);
          topAnchorY = Math.min(topAnchorY, py);
          parts.push(
            `<circle data-superplot-biorep="${esc(b.bioRep)}" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4.4" fill="${bColor}" stroke="#111827" stroke-width="1.2"/>`
          );
        });

        // 组级生物学重复均值横线 + 误差线
        const yCenter = yToPx(transformY(eb.center));
        const halfBar = Math.min(12, barW * 0.36);
        parts.push(`<line x1="${(cx - halfBar).toFixed(1)}" y1="${yCenter.toFixed(1)}" x2="${(cx + halfBar).toFixed(1)}" y2="${yCenter.toFixed(1)}" stroke="#111827" stroke-width="2.2"/>`);
        if (style.errorBar !== 'none') {
          const yHi = yToPx(transformY(eb.hi));
          const yLo = yToPx(transformY(eb.lo));
          topAnchorY = Math.min(topAnchorY, yHi);
          const cap = Math.min(6, barW * 0.25);
          parts.push(`<line x1="${cx.toFixed(1)}" y1="${yLo.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${yHi.toFixed(1)}" stroke="#111827" stroke-width="1.2"/>`);
          parts.push(`<line x1="${(cx - cap).toFixed(1)}" y1="${yHi.toFixed(1)}" x2="${(cx + cap).toFixed(1)}" y2="${yHi.toFixed(1)}" stroke="#111827" stroke-width="1.2"/>`);
          parts.push(`<line x1="${(cx - cap).toFixed(1)}" y1="${yLo.toFixed(1)}" x2="${(cx + cap).toFixed(1)}" y2="${yLo.toFixed(1)}" stroke="#111827" stroke-width="1.2"/>`);
        }
      } else if (style.chartType === 'box_points' && repVals.length > 0) {
        const sorted = repVals.slice().sort((a, b) => a - b);
        const yQ1 = yToPx(transformY(row.q1));
        const yQ3 = yToPx(transformY(row.q3));
        const yMed = yToPx(transformY(row.median));
        const yMinPt = yToPx(sorted[0]);
        const yMaxPt = yToPx(sorted[sorted.length - 1]);
        topAnchorY = Math.min(topAnchorY, yMaxPt);
        const cap = Math.min(6, barW * 0.28);

        parts.push(`<line x1="${cx.toFixed(1)}" y1="${yMinPt.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${yMaxPt.toFixed(1)}" stroke="#111827" stroke-width="1.1"/>`);
        parts.push(`<line x1="${(cx - cap).toFixed(1)}" y1="${yMaxPt.toFixed(1)}" x2="${(cx + cap).toFixed(1)}" y2="${yMaxPt.toFixed(1)}" stroke="#111827" stroke-width="1.1"/>`);
        parts.push(`<line x1="${(cx - cap).toFixed(1)}" y1="${yMinPt.toFixed(1)}" x2="${(cx + cap).toFixed(1)}" y2="${yMinPt.toFixed(1)}" stroke="#111827" stroke-width="1.1"/>`);
        parts.push(
          `<rect data-gene="${esc(gene)}" data-group="${esc(grp)}" x="${bx.toFixed(1)}" y="${Math.min(yQ1, yQ3).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, Math.abs(yQ1 - yQ3)).toFixed(1)}" fill="${color}" fill-opacity="0.7" stroke="#111827" stroke-width="1.1" rx="1"/>`
        );
        parts.push(`<line x1="${bx.toFixed(1)}" y1="${yMed.toFixed(1)}" x2="${(bx + barW).toFixed(1)}" y2="${yMed.toFixed(1)}" stroke="#111827" stroke-width="2"/>`);
      } else if (style.chartType === 'violin_points' && repVals.length > 0) {
        // 核密度估计小提琴轮廓
        const sorted = repVals.slice().sort((a, b) => a - b);
        const vMin = sorted[0];
        const vMax = sorted[sorted.length - 1];
        const span = Math.max(1e-6, vMax - vMin);
        const bw = Math.max(span * 0.35, 0.15);
        const steps = 18;
        const gridY: number[] = [];
        const dens: number[] = [];
        let maxD = 0;
        for (let s = 0; s <= steps; s += 1) {
          const yv = vMin - bw * 0.4 + ((span + bw * 0.8) * s) / steps;
          let d = 0;
          for (const pv of sorted) {
            const u = (yv - pv) / bw;
            d += Math.exp(-0.5 * u * u);
          }
          gridY.push(yv);
          dens.push(d);
          if (d > maxD) maxD = d;
        }
        const halfMaxW = barW * 0.46;
        const leftPts: string[] = [];
        const rightPts: string[] = [];
        for (let s = 0; s <= steps; s += 1) {
          const py = yToPx(gridY[s]);
          const dx = maxD > 0 ? (dens[s] / maxD) * halfMaxW : 0;
          rightPts.push(`${(cx + dx).toFixed(1)},${py.toFixed(1)}`);
          leftPts.unshift(`${(cx - dx).toFixed(1)},${py.toFixed(1)}`);
        }
        parts.push(
          `<polygon data-gene="${esc(gene)}" data-group="${esc(grp)}" points="${[...rightPts, ...leftPts].join(' ')}" fill="${color}" fill-opacity="0.55" stroke="${color}" stroke-width="1.1"/>`
        );
        const yMed = yToPx(transformY(row.median));
        parts.push(`<line x1="${(cx - barW * 0.25).toFixed(1)}" y1="${yMed.toFixed(1)}" x2="${(cx + barW * 0.25).toFixed(1)}" y2="${yMed.toFixed(1)}" stroke="#111827" stroke-width="2"/>`);
        topAnchorY = Math.min(topAnchorY, yToPx(vMax));
      }

      // 单生物学重复散点（严格跟随柱中心 cx + 确定性微抖动；SuperPlots 已自带双层散点）
      if (style.showPoints && repVals.length > 0 && style.chartType !== 'superplot' && style.chartType !== 'violin_superplot') {
        const spread = Math.min(barW * 0.42, 12);
        const ptRadius = barW < 12 ? 2.0 : 2.8;
        repVals.forEach((yv, idx) => {
          const px = cx + deterministicJitter(idx, repVals.length, spread);
          const py = yToPx(yv);
          topAnchorY = Math.min(topAnchorY, py);
          parts.push(
            `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${ptRadius}" fill="#FFFFFF" stroke="#111827" stroke-width="1"/>`
          );
        });
      }

      // 显著性标注（严格位于该柱误差线与散点最高点上方）
      const sigText = formatSigLabel(row, style.significanceDisplay);
      if (sigText) {
        const sy = Math.max(plotY + 10, topAnchorY - 7);
        const sigFontSize = barW < 14 ? Math.max(7.5, fontSize - 2.5) : fontSize - 0.5;
        parts.push(
          `<text x="${cx.toFixed(1)}" y="${sy.toFixed(1)}" text-anchor="middle" font-size="${sigFontSize}" font-weight="600" fill="#111827">${esc(sigText)}</text>`
        );
      }
    });
  });

  // 图例
  if (style.legendPosition !== 'none') {
    if (style.legendPosition === 'right') {
      const lx = plotX + plotW + 14;
      groups.forEach((grp, i) => {
        const ly = plotY + 10 + i * 18;
        parts.push(`<rect x="${lx}" y="${ly - 8}" width="10" height="10" fill="${colors[grp]}" rx="1.5"/>`);
        parts.push(`<text x="${lx + 15}" y="${ly}" font-size="${fontSize - 1}" fill="#374151">${esc(grp)}</text>`);
      });
    } else {
      const ly = style.legendPosition === 'top' ? marginTop + 6 : heightPx - 16;
      const itemW = Math.min(96, plotW / Math.max(1, groups.length));
      const startX = plotX + Math.max(0, (plotW - itemW * groups.length) / 2);
      groups.forEach((grp, i) => {
        const lx = startX + i * itemW;
        parts.push(`<rect x="${lx.toFixed(1)}" y="${(ly - 8).toFixed(1)}" width="10" height="10" fill="${colors[grp]}" rx="1.5"/>`);
        parts.push(`<text x="${(lx + 14).toFixed(1)}" y="${ly.toFixed(1)}" font-size="${fontSize - 1}" fill="#374151">${esc(grp)}</text>`);
      });
    }
  }

  parts.push('</svg>');
  return parts.join('');
}

/** log2(Fold Change) 热图（多基因 × 多组） */
function renderHeatmapSvg(
  result: ExpressionAnalysisResult,
  genes: string[],
  groups: string[],
  style: ChartStyleConfig,
  widthPx: number,
  heightPx: number,
  fontSize: number
): string {
  const marginLeft = 92;
  const marginTop = style.title ? 44 : 26;
  const marginRight = 72;
  const marginBottom = 48;
  const plotW = Math.max(120, widthPx - marginLeft - marginRight);
  const plotH = Math.max(100, heightPx - marginTop - marginBottom);
  const cellW = plotW / Math.max(1, groups.length);
  const cellH = plotH / Math.max(1, genes.length);

  const summaryMap = new Map<string, number>();
  let absMax = 1;
  for (const r of result.summary) {
    const val = r.meanLog2 !== null && Number.isFinite(r.meanLog2)
      ? r.meanLog2
      : Math.log2(Math.max(1e-6, r.mean));
    summaryMap.set(`${r.gene}\x1f${r.group}`, val);
    absMax = Math.max(absMax, Math.abs(val));
  }

  // 色盲友好发散色板（蓝 #2166AC → 白 #F7F7F7 → 橙红 #B2182B）
  const colorFor = (v: number): string => {
    const t = Math.max(-1, Math.min(1, v / absMax));
    if (t >= 0) {
      const r = Math.round(247 + (178 - 247) * t);
      const g = Math.round(247 + (24 - 247) * t);
      const b = Math.round(247 + (43 - 247) * t);
      return `rgb(${r},${g},${b})`;
    }
    const u = -t;
    const r = Math.round(247 + (33 - 247) * u);
    const g = Math.round(247 + (102 - 247) * u);
    const b = Math.round(247 + (172 - 247) * u);
    return `rgb(${r},${g},${b})`;
  };

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${style.widthCm}cm" height="${style.heightCm}cm" viewBox="0 0 ${widthPx} ${heightPx}" font-family="Arial, Helvetica, sans-serif">`,
    `<rect width="100%" height="100%" fill="#FFFFFF"/>`,
  ];
  if (style.title) {
    parts.push(`<text x="${marginLeft + plotW / 2}" y="22" text-anchor="middle" font-size="${fontSize + 2}" font-weight="600" fill="#111827">${esc(style.title)}</text>`);
  }

  genes.forEach((gene, gi) => {
    const y = marginTop + gi * cellH;
    parts.push(`<text x="${marginLeft - 8}" y="${(y + cellH / 2 + 4).toFixed(1)}" text-anchor="end" font-size="${fontSize}" font-style="italic" fill="#111827">${esc(gene)}</text>`);
    groups.forEach((grp, ki) => {
      const x = marginLeft + ki * cellW;
      const v = summaryMap.get(`${gene}\x1f${grp}`) ?? 0;
      const fill = colorFor(v);
      const textFill = Math.abs(v / absMax) > 0.55 ? '#FFFFFF' : '#111827';
      parts.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${cellW.toFixed(1)}" height="${cellH.toFixed(1)}" fill="${fill}" stroke="#FFFFFF" stroke-width="1.5"/>`);
      parts.push(`<text x="${(x + cellW / 2).toFixed(1)}" y="${(y + cellH / 2 + 3.5).toFixed(1)}" text-anchor="middle" font-size="${fontSize - 1}" fill="${textFill}">${v.toFixed(2)}</text>`);
    });
  });

  groups.forEach((grp, ki) => {
    const x = marginLeft + ki * cellW + cellW / 2;
    parts.push(`<text x="${x.toFixed(1)}" y="${(marginTop + plotH + 18).toFixed(1)}" text-anchor="middle" font-size="${fontSize}" fill="#111827">${esc(grp)}</text>`);
  });

  // 右侧色条说明
  const cbX = marginLeft + plotW + 18;
  parts.push(`<defs><linearGradient id="hmGrad" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#2166AC"/><stop offset="50%" stop-color="#F7F7F7"/><stop offset="100%" stop-color="#B2182B"/></linearGradient></defs>`);
  parts.push(`<rect x="${cbX}" y="${marginTop}" width="12" height="${plotH}" fill="url(#hmGrad)" stroke="#CBD5E1" stroke-width="0.8"/>`);
  parts.push(`<text x="${cbX + 16}" y="${marginTop + 8}" font-size="${fontSize - 2}" fill="#374151">+${absMax.toFixed(1)}</text>`);
  parts.push(`<text x="${cbX + 16}" y="${(marginTop + plotH / 2 + 3).toFixed(1)}" font-size="${fontSize - 2}" fill="#374151">0</text>`);
  parts.push(`<text x="${cbX + 16}" y="${marginTop + plotH}" font-size="${fontSize - 2}" fill="#374151">-${absMax.toFixed(1)}</text>`);
  parts.push('</svg>');
  return parts.join('');
}

/** 渲染标准曲线多面板真矢量 SVG */
export function renderStandardCurveSvg(
  curves: StandardCurveResult[],
  widthCm = 16,
  heightCm = 11
): string {
  const widthPx = Math.round(widthCm * CM_TO_PX);
  const heightPx = Math.round(heightCm * CM_TO_PX);
  if (curves.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${widthCm}cm" height="${heightCm}cm" viewBox="0 0 ${widthPx} ${heightPx}"><rect width="100%" height="100%" fill="#FFFFFF"/><text x="${widthPx / 2}" y="${heightPx / 2}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="12" fill="#64748B">No standard curve results</text></svg>`;
  }

  const cols = curves.length <= 2 ? curves.length : 2;
  const rows = Math.ceil(curves.length / cols);
  const cellW = widthPx / cols;
  const cellH = heightPx / rows;
  const palette = SCIENTIFIC_PALETTES.okabe_ito;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${widthCm}cm" height="${heightCm}cm" viewBox="0 0 ${widthPx} ${heightPx}" font-family="Arial, Helvetica, sans-serif">`,
    `<rect width="100%" height="100%" fill="#FFFFFF"/>`,
  ];

  curves.forEach((curve, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const ox = c * cellW;
    const oy = r * cellH;
    const ml = 50;
    const mr = 18;
    const mt = 32;
    const mb = 38;
    const pw = Math.max(80, cellW - ml - mr);
    const ph = Math.max(60, cellH - mt - mb);
    const color = palette[idx % palette.length];

    const xs = curve.points.map((p) => p.logConcentration);
    const ys = curve.points.map((p) => p.cq);
    const xTicks = niceTicks(Math.min(...xs), Math.max(...xs), 4);
    const yTicks = niceTicks(Math.min(...ys) - 1, Math.max(...ys) + 1, 4);
    const xMin = xTicks[0];
    const xMax = xTicks[xTicks.length - 1];
    const yMin = yTicks[0];
    const yMax = yTicks[yTicks.length - 1];

    const xToPx = (v: number) => ox + ml + ((v - xMin) / Math.max(1e-12, xMax - xMin)) * pw;
    const yToPx = (v: number) => oy + mt + ph - ((v - yMin) / Math.max(1e-12, yMax - yMin)) * ph;

    // 面板标题与质量标签
    const effPct = (curve.efficiency * 100).toFixed(1);
    const statusFill = curve.passR2 && curve.passEfficiency ? '#047857' : '#B91C1C';
    parts.push(`<text x="${ox + ml}" y="${oy + 18}" font-size="11" font-weight="600" font-style="italic" fill="#111827">${esc(curve.gene)}</text>`);
    parts.push(`<text x="${ox + ml + pw}" y="${oy + 18}" text-anchor="end" font-size="9.5" fill="${statusFill}">E = ${effPct}% | R² = ${curve.rSquared.toFixed(4)}</text>`);

    // 坐标轴与刻度
    for (const yt of yTicks) {
      const py = yToPx(yt);
      parts.push(`<line x1="${ox + ml}" y1="${py.toFixed(1)}" x2="${ox + ml + pw}" y2="${py.toFixed(1)}" stroke="#F1F5F9" stroke-width="0.75"/>`);
      parts.push(`<text x="${ox + ml - 6}" y="${(py + 3).toFixed(1)}" text-anchor="end" font-size="9" fill="#475569">${formatTick(yt)}</text>`);
    }
    for (const xt of xTicks) {
      const px = xToPx(xt);
      parts.push(`<text x="${px.toFixed(1)}" y="${(oy + mt + ph + 13).toFixed(1)}" text-anchor="middle" font-size="9" fill="#475569">${formatTick(xt)}</text>`);
    }
    parts.push(`<line x1="${ox + ml}" y1="${oy + mt}" x2="${ox + ml}" y2="${oy + mt + ph}" stroke="#111827" stroke-width="1"/>`);
    parts.push(`<line x1="${ox + ml}" y1="${oy + mt + ph}" x2="${ox + ml + pw}" y2="${oy + mt + ph}" stroke="#111827" stroke-width="1"/>`);
    parts.push(`<text x="${(ox + ml + pw / 2).toFixed(1)}" y="${(oy + mt + ph + 28).toFixed(1)}" text-anchor="middle" font-size="9.5" fill="#334155">log${curve.dilution}(Concentration)</text>`);
    parts.push(`<text transform="translate(${ox + 14}, ${(oy + mt + ph / 2).toFixed(1)}) rotate(-90)" text-anchor="middle" font-size="9.5" fill="#334155">Cq</text>`);

    // 回归线（覆盖范围内点）
    const inPts = curve.points.filter((p) => p.inRange);
    if (inPts.length >= 2) {
      const x1 = Math.min(...inPts.map((p) => p.logConcentration));
      const x2 = Math.max(...inPts.map((p) => p.logConcentration));
      const y1 = curve.slope * x1 + curve.intercept;
      const y2 = curve.slope * x2 + curve.intercept;
      parts.push(`<line x1="${xToPx(x1).toFixed(1)}" y1="${yToPx(y1).toFixed(1)}" x2="${xToPx(x2).toFixed(1)}" y2="${yToPx(y2).toFixed(1)}" stroke="${color}" stroke-width="1.6"/>`);
    }

    // 散点（范围内实心，范围外空心）
    for (const pt of curve.points) {
      const px = xToPx(pt.logConcentration);
      const py = yToPx(pt.cq);
      parts.push(
        `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.2" fill="${pt.inRange ? color : '#FFFFFF'}" stroke="${color}" stroke-width="1.4"/>`
      );
    }

    // 公式注释
    parts.push(`<text x="${ox + ml + 6}" y="${oy + mt + ph - 8}" font-size="8.5" fill="#334155">${esc(curve.formula)}</text>`);
  });

  parts.push('</svg>');
  return parts.join('');
}

/** 渲染 96/384 孔板 Cq 热图 SVG */
export function renderPlateHeatmapSvg(plate: PlateData, widthCm = 15, heightCm = 9.5): string {
  const widthPx = Math.round(widthCm * CM_TO_PX);
  const heightPx = Math.round(heightCm * CM_TO_PX);
  const { rows, cols } = plateDimensions(plate.format);
  const ml = 34;
  const mt = 32;
  const mr = 20;
  const mb = 22;
  const pw = widthPx - ml - mr;
  const ph = heightPx - mt - mb;
  const cellW = pw / cols;
  const cellH = ph / rows;
  const radius = Math.min(cellW, cellH) * 0.38;

  const validCqs = plate.wells.filter((w) => !w.excluded && w.cq !== null).map((w) => w.cq as number);
  const minCq = validCqs.length > 0 ? Math.min(...validCqs) : 15;
  const maxCq = validCqs.length > 0 ? Math.max(...validCqs) : 35;

  const wellMap = new Map(plate.wells.map((w) => [`${w.row}_${w.col}`, w]));
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${widthCm}cm" height="${heightCm}cm" viewBox="0 0 ${widthPx} ${heightPx}" font-family="Arial, Helvetica, sans-serif">`,
    `<rect width="100%" height="100%" fill="#FFFFFF"/>`,
    `<text x="${ml}" y="18" font-size="11" font-weight="600" fill="#111827">${esc(plate.name)} (${plate.format}-well Cq Map)</text>`,
  ];

  const labelFontSize = plate.format === 384 ? 7.5 : 8.5;
  const wellStrokeW = plate.format === 384 ? 0.6 : 0.9;

  for (let c = 0; c < cols; c += 1) {
    parts.push(`<text x="${(ml + c * cellW + cellW / 2).toFixed(1)}" y="${mt - 6}" text-anchor="middle" font-size="${labelFontSize}" fill="#475569">${c + 1}</text>`);
  }
  for (let r = 0; r < rows; r += 1) {
    const letter = String.fromCharCode(65 + r);
    parts.push(`<text x="${ml - 8}" y="${(mt + r * cellH + cellH / 2 + 3).toFixed(1)}" text-anchor="end" font-size="${labelFontSize}" fill="#475569">${letter}</text>`);
    for (let c = 0; c < cols; c += 1) {
      const cx = ml + c * cellW + cellW / 2;
      const cy = mt + r * cellH + cellH / 2;
      const w = wellMap.get(`${r}_${c}`);
      let fill = '#F8FAFC';
      let stroke = '#CBD5E1';
      if (w) {
        if (w.excluded) {
          fill = '#FEE2E2';
          stroke = '#DC2626';
        } else if (w.cq !== null) {
          const t = (w.cq - minCq) / Math.max(1e-6, maxCq - minCq);
          const cr = Math.round(13 + (254 - 13) * t);
          const cg = Math.round(110 + (240 - 110) * t);
          const cb = Math.round(140 + (138 - 140) * t);
          fill = `rgb(${cr},${cg},${cb})`;
          stroke = '#334155';
        }
      }
      parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${radius.toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="${wellStrokeW}"/>`);
    }
  }
  parts.push('</svg>');
  return parts.join('');
}
