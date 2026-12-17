import type {
  McmcQpcrConfig,
  McmcQpcrImportedRow,
  PlateData,
  QpcrProject,
} from '../types/index.js';
import { uniqueOrdered } from '../parsers/plate-utils.js';
import { formatSignificance } from '../stats/tests.js';

export const DEFAULT_MCMC_QPCR_CONFIG: McmcQpcrConfig = {
  modelType: 'informed',
  cq1: 37,
  nitt: 13000,
  burnin: 3000,
  thin: 10,
  includeBlockRandom: true,
  embedDataInline: true,
};

function sanitizeRColName(name: string): string {
  const cleaned = name.trim().replace(/[^A-Za-z0-9._]+/g, '_');
  return /^[A-Za-z]/.test(cleaned) ? cleaned : `G_${cleaned}`;
}

function csvEscape(val: string): string {
  if (/[",\n\r]/.test(val)) return `"${val.replace(/"/g, '""')}"`;
  return val;
}

/**
 * 将孔板数据转换为 MCMC.qpcr（Matz et al., 2013）宽表格式（样本×基因 Cq 表 + 扩增效率表）
 */
export function buildMcmcQpcrInputCsv(
  plate: PlateData,
  geneLibrary: QpcrProject['geneLibrary'] = {}
): {
  dataCsv: string;
  efficiencyCsv: string;
  geneCols: string[];
  condCols: string[];
  hasFactor2: boolean;
  hasBlock: boolean;
} {
  const active = plate.wells.filter((w) => !w.excluded && w.role === 'unknown' && w.gene.trim() && w.group.trim());
  const rawGenes = uniqueOrdered(active.map((w) => w.gene.trim()));
  const geneCols = rawGenes.map(sanitizeRColName);
  const geneMap = new Map<string, string>();
  rawGenes.forEach((g, i) => geneMap.set(g, geneCols[i]));

  const hasFactor2 = active.some((w) => Boolean(w.factor2?.trim()));
  const hasBlock = active.some((w) => Boolean(w.blockId?.trim()));
  const condCols = ['sample', 'condition'];
  if (hasFactor2) condCols.push('factor2');
  if (hasBlock) condCols.push('block');

  // 按 sampleKey (group|bioRep|techRep) 聚合成宽表行
  interface WideRow {
    sample: string;
    condition: string;
    factor2: string;
    block: string;
    cqs: Record<string, string>;
  }
  const rowsMap = new Map<string, WideRow>();

  for (const w of active) {
    const sampleId = `${w.group}_${w.bioRep}_T${w.techRep}`;
    let row = rowsMap.get(sampleId);
    if (!row) {
      row = {
        sample: sampleId,
        condition: w.group.trim(),
        factor2: w.factor2?.trim() || '',
        block: w.blockId?.trim() || '',
        cqs: {},
      };
      rowsMap.set(sampleId, row);
    }
    const gCol = geneMap.get(w.gene.trim())!;
    row.cqs[gCol] = w.cq !== null && Number.isFinite(w.cq) ? w.cq.toFixed(4) : 'NA';
  }

  const header = [...condCols, ...geneCols];
  const dataLines: string[] = [header.map(csvEscape).join(',')];
  for (const r of rowsMap.values()) {
    const base = [r.sample, r.condition];
    if (hasFactor2) base.push(r.factor2);
    if (hasBlock) base.push(r.block);
    const vals = geneCols.map((gc) => r.cqs[gc] ?? 'NA');
    dataLines.push([...base, ...vals].map(csvEscape).join(','));
  }

  const effLines: string[] = ['gene,efficiency'];
  rawGenes.forEach((g, i) => {
    const entry = geneLibrary[g];
    const ampFactor = entry && Number.isFinite(entry.amplificationFactor) && entry.amplificationFactor > 1
      ? entry.amplificationFactor
      : 2.0;
    effLines.push(`${csvEscape(geneCols[i])},${ampFactor.toFixed(4)}`);
  });

  return {
    dataCsv: `${dataLines.join('\n')}\n`,
    efficiencyCsv: `${effLines.join('\n')}\n`,
    geneCols,
    condCols,
    hasFactor2,
    hasBlock,
  };
}

/**
 * 生成可直接在本地 R 中运行的 MCMC.qpcr 贝叶斯层次广义线性混合模型脚本
 */
export function buildMcmcQpcrScript(params: {
  project: QpcrProject;
  plate: PlateData;
  config?: Partial<McmcQpcrConfig>;
}): string {
  const { project, plate } = params;
  const cfg: McmcQpcrConfig = { ...DEFAULT_MCMC_QPCR_CONFIG, ...(params.config ?? {}) };
  const { dataCsv, efficiencyCsv, geneCols, condCols, hasFactor2, hasBlock } = buildMcmcQpcrInputCsv(
    plate,
    project.geneLibrary
  );

  const refCols = project.analysisConfig.referenceGenes
    .map(sanitizeRColName)
    .filter((rc) => geneCols.includes(rc));

  const fixedExpr = hasFactor2 ? 'c("condition", "factor2")' : '"condition"';
  const randomArg =
    cfg.includeBlockRandom && hasBlock ? ',\n  random = "block"' : '';

  const controlArgs =
    cfg.modelType === 'naive' || refCols.length === 0
      ? ''
      : cfg.modelType === 'classic'
        ? `,\n  controls = c(${refCols.map((c) => `"${c}"`).join(', ')}),\n  m.fix = 1.0,\n  v.fix = 1e-6`
        : `,\n  controls = c(${refCols.map((c) => `"${c}"`).join(', ')})`;

  const dataLoaderBlock = cfg.embedDataInline
    ? `raw_cq_csv <- "\n${dataCsv.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"
eff_csv <- "\n${efficiencyCsv.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"
cq_df <- read.csv(textConnection(raw_cq_csv), check.names = FALSE, stringsAsFactors = FALSE)
eff_df <- read.csv(textConnection(eff_csv), check.names = FALSE, stringsAsFactors = FALSE)`
    : `cq_df <- read.csv("mcmc_qpcr_input.csv", check.names = FALSE, stringsAsFactors = FALSE)
eff_df <- read.csv("mcmc_qpcr_efficiencies.csv", check.names = FALSE, stringsAsFactors = FALSE)`;

  const startGeneCol = condCols.length + 1;
  const endGeneCol = condCols.length + geneCols.length;
  const controlGroup = project.analysisConfig.controlGroup || 'Control';

  return `#!/usr/bin/env Rscript
# ==============================================================================
# qPCRtools Workbench v2.3.0 — Local MCMC.qpcr Bayesian Bridge Script
# Method: Matz et al. (2013) BMC Bioinformatics 14:153 (Poisson-Lognormal GLMM)
# Project: ${project.name}
# Model Mode: ${cfg.modelType} | Cq1 = ${cfg.cq1} | nitt = ${cfg.nitt}
# ==============================================================================

if (!requireNamespace("MCMC.qpcr", quietly = TRUE)) {
  stop("Package 'MCMC.qpcr' is not installed. Run: install.packages('MCMC.qpcr')")
}

library(MCMC.qpcr)
set.seed(2026)

# 1. Load plate Cq wide table & gene efficiencies
${dataLoaderBlock}

if ("condition" %in% names(cq_df) && "${controlGroup}" %in% cq_df$condition) {
  cq_df$condition <- stats::relevel(factor(cq_df$condition), ref = "${controlGroup}")
}

# 2. Convert Cq values into molecule counts (accounts for low-copy Poisson noise & non-detects)
dd <- MCMC.qpcr::cq2counts(
  data = cq_df,
  genecols = c(${startGeneCol}:${endGeneCol}),
  condcols = c(1:${condCols.length}),
  effic = eff_df,
  Cq1 = ${cfg.cq1}
)

# 3. Fit Bayesian Poisson-lognormal hierarchical model
model <- MCMC.qpcr::mcmc.qpcr(
  fixed = ${fixedExpr},
  data = dd${randomArg}${controlArgs},
  nitt = ${cfg.nitt},
  burnin = ${cfg.burnin},
  thin = ${cfg.thin},
  pr = TRUE,
  pl = TRUE
)

# 4. Extract 95% HPD credible intervals and export standardized CSV for qPCRtools re-import
sm <- MCMC.qpcr::HPDsummary(
  model = model,
  data = dd,
  relative = TRUE,
  pl = FALSE
)

out_df <- data.frame(
  Gene = as.character(sm$summary$gene),
  Contrast = as.character(sm$summary$condition),
  Log2FC = as.numeric(sm$summary$mean),
  Lower95 = as.numeric(sm$summary$lower),
  Upper95 = as.numeric(sm$summary$upper),
  pMCMC = if ("pMCMC" %in% names(sm$summary)) as.numeric(sm$summary$pMCMC) else NA_real_,
  stringsAsFactors = FALSE
)

utils::write.csv(out_df, "mcmc_qpcr_results.csv", row.names = FALSE)
message("Saved mcmc_qpcr_results.csv (", nrow(out_df), " rows). Import it back into qPCRtools Workbench.")
`;
}

/**
 * 解析本地 R 运行 MCMC.qpcr 产出的 mcmc_qpcr_results.csv / TSV
 */
export function parseMcmcQpcrResultsCsv(text: string): McmcQpcrImportedRow[] {
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) return [];

  const delim = lines[0].includes('\t') ? '\t' : ',';
  const splitLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delim && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitLine(lines[0]).map((h) => h.toLowerCase());
  const findIdx = (patterns: RegExp[]): number =>
    headers.findIndex((h) => patterns.some((p) => p.test(h)));

  const iGene = findIdx([/^gene$/i, /^target/i]);
  const iContrast = findIdx([/^contrast$/i, /^condition$/i, /^group$/i, /^comparison$/i]);
  const iLog2 = findIdx([/^log2fc$/i, /^mean$/i, /^estimate$/i, /^post\.mean$/i]);
  const iLow = findIdx([/^lower95$/i, /^lower$/i, /^l-95/i, /^ci_low/i]);
  const iHigh = findIdx([/^upper95$/i, /^upper$/i, /^u-95/i, /^ci_high/i]);
  const iP = findIdx([/^pmcmc$/i, /^p\.?val/i, /^p$/i]);

  if (iGene < 0 || iLog2 < 0) return [];

  const rows: McmcQpcrImportedRow[] = [];
  for (let r = 1; r < lines.length; r += 1) {
    const cols = splitLine(lines[r]);
    const gene = cols[iGene]?.trim();
    const log2Fc = Number(cols[iLog2]);
    if (!gene || !Number.isFinite(log2Fc)) continue;
    const contrast = iContrast >= 0 ? cols[iContrast]?.trim() || 'Treatment' : 'Treatment';
    const lower95 = iLow >= 0 && Number.isFinite(Number(cols[iLow])) ? Number(cols[iLow]) : log2Fc;
    const upper95 = iHigh >= 0 && Number.isFinite(Number(cols[iHigh])) ? Number(cols[iHigh]) : log2Fc;
    const pMcmc = iP >= 0 && Number.isFinite(Number(cols[iP])) ? Number(cols[iP]) : Number.NaN;
    const sig = Number.isFinite(pMcmc)
      ? formatSignificance(pMcmc)
      : lower95 > 0 || upper95 < 0
        ? '*'
        : 'NS';

    rows.push({
      gene,
      contrast,
      log2Fc,
      lower95,
      upper95,
      pMcmc,
      significance: sig,
    });
  }
  return rows;
}

/**
 * 生成 MCMC.qpcr 95% HPD 贝叶斯可信区间森林图 SVG
 */
export function renderMcmcForestSvg(rows: McmcQpcrImportedRow[]): string {
  if (rows.length === 0) return '';
  const width = 680;
  const rowH = 30;
  const padL = 175;
  const padR = 120;
  const padT = 36;
  const padB = 38;
  const plotW = width - padL - padR;
  const height = padT + rows.length * rowH + padB;

  const allVals = rows.flatMap((r) => [r.lower95, r.upper95, r.log2Fc, 0]);
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(...allVals);
  const span = Math.max(1, maxVal - minVal);
  const lo = minVal - span * 0.12;
  const hi = maxVal + span * 0.12;
  const mapX = (v: number) => padL + ((v - lo) / (hi - lo)) * plotW;
  const zeroX = mapX(0);

  const rowMarkup = rows
    .map((r, idx) => {
      const y = padT + idx * rowH + rowH / 2;
      const xLo = mapX(r.lower95);
      const xHi = mapX(r.upper95);
      const xPt = mapX(r.log2Fc);
      const sigColor = r.lower95 > 0 ? '#0072B2' : r.upper95 < 0 ? '#D55E00' : '#6B7280';
      const pText = Number.isFinite(r.pMcmc)
        ? r.pMcmc < 0.001
          ? r.pMcmc.toExponential(1)
          : r.pMcmc.toFixed(3)
        : '—';

      return `
        <line x1="${padL}" y1="${(y + rowH / 2).toFixed(1)}" x2="${padL + plotW}" y2="${(y + rowH / 2).toFixed(1)}" stroke="#F3F4F6" stroke-width="1"/>
        <text x="${padL - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#111827"><tspan font-style="italic" font-weight="600">${r.gene}</tspan> (${r.contrast})</text>
        <line x1="${xLo.toFixed(1)}" y1="${y.toFixed(1)}" x2="${xHi.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${sigColor}" stroke-width="2.2"/>
        <line x1="${xLo.toFixed(1)}" y1="${(y - 4).toFixed(1)}" x2="${xLo.toFixed(1)}" y2="${(y + 4).toFixed(1)}" stroke="${sigColor}" stroke-width="1.5"/>
        <line x1="${xHi.toFixed(1)}" y1="${(y - 4).toFixed(1)}" x2="${xHi.toFixed(1)}" y2="${(y + 4).toFixed(1)}" stroke="${sigColor}" stroke-width="1.5"/>
        <circle cx="${xPt.toFixed(1)}" cy="${y.toFixed(1)}" r="4.2" fill="${sigColor}" stroke="#FFFFFF" stroke-width="1.2"/>
        <text x="${padL + plotW + 10}" y="${(y + 4).toFixed(1)}" font-size="10.5" fill="#374151">${r.log2Fc >= 0 ? '+' : ''}${r.log2Fc.toFixed(2)} | p=${pText} ${r.significance}</text>
      `;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="font-family: -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif;">
  <rect x="0" y="0" width="${width}" height="${height}" fill="#FFFFFF"/>
  <text x="${(width / 2).toFixed(1)}" y="20" text-anchor="middle" font-size="12.5" font-weight="600" fill="#111827">MCMC.qpcr Posterior Log2 Fold-Change (95% HPD Credible Intervals)</text>
  <rect x="${padL}" y="${padT}" width="${plotW}" height="${rows.length * rowH}" fill="#FAFAFA" stroke="#D1D5DB" stroke-width="1"/>
  <line x1="${zeroX.toFixed(1)}" y1="${padT}" x2="${zeroX.toFixed(1)}" y2="${padT + rows.length * rowH}" stroke="#6B7280" stroke-width="1.2" stroke-dasharray="4 3"/>
  ${rowMarkup}
  <text x="${(padL + plotW / 2).toFixed(1)}" y="${height - 10}" text-anchor="middle" font-size="10.5" fill="#374151">Posterior Log2(Fold Change) ± 95% HPD</text>
</svg>`;
}
