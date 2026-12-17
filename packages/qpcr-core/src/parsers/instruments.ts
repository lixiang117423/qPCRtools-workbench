import type { InstrumentType, PlateData, WellRecord, WellRole } from '../types/index.js';
import { parseDelimitedMatrix, parseDelimitedTable } from './csv.js';
import { formatWellPosition, inferPlateFormat, parseCqValue, parseWellPosition } from './plate-utils.js';

export interface ColumnMapping {
  well?: string;
  gene?: string;
  group?: string;
  bioRep?: string;
  techRep?: string;
  cq?: string;
  concentration?: string;
  efficiency?: string;
  role?: string;
  fluor?: string;
  sampleName?: string;
  factor2?: string;
  blockId?: string;
}

export interface InstrumentParsePreview {
  instrument: InstrumentType;
  headerRowIndex: number;
  headers: string[];
  suggestedMapping: ColumnMapping;
  sampleRows: Record<string, string>[];
  wells: WellRecord[];
  warnings: string[];
}

function inferRole(rawTask: string | undefined, conc: number | null | undefined, sample: string | undefined): WellRole {
  const t = `${rawTask ?? ''} ${sample ?? ''}`.toLowerCase();
  if (/\bntc\b|no\s*template|water|blank/.test(t)) return 'ntc';
  if (/\b-?rt\b|no\s*rt|nrt/.test(t)) return 'no_rt';
  if (/\bstd\b|standard|calibrator/.test(t)) return 'standard';
  if (/\bpos\b|positive/.test(t)) return 'positive_ctrl';
  if (conc !== null && conc !== undefined && Number.isFinite(conc) && conc > 0) return 'standard';
  return 'unknown';
}

function findHeaderRow(matrix: string[][]): { instrument: InstrumentType; headerRowIndex: number } {
  for (let i = 0; i < Math.min(matrix.length, 40); i += 1) {
    const joined = matrix[i].map((c) => c.trim().toLowerCase()).join('|');
    if (joined.includes('well position') && (joined.includes('target name') || joined.includes('ct') || joined.includes('cq'))) {
      return { instrument: 'abi_quantstudio', headerRowIndex: i };
    }
    if (joined.includes('well') && joined.includes('fluor') && joined.includes('target') && joined.includes('cq')) {
      return { instrument: 'biorad_cfx', headerRowIndex: i };
    }
    if (joined.includes('pos') && (joined.includes('cp') || joined.includes('cq')) && joined.includes('name')) {
      return { instrument: 'roche_lightcycler', headerRowIndex: i };
    }
    if (joined.includes('no.') && joined.includes('ct') && joined.includes('name')) {
      return { instrument: 'qiagen_rotorgene', headerRowIndex: i };
    }
    if (joined.includes('position') && (joined.includes('cq') || joined.includes('ct'))) {
      return { instrument: 'qpcrtools_classic', headerRowIndex: i };
    }
  }
  return { instrument: 'generic_table', headerRowIndex: 0 };
}

function pickHeader(headers: string[], patterns: RegExp[]): string | undefined {
  for (const pat of patterns) {
    const found = headers.find((h) => pat.test(h.trim()));
    if (found) return found;
  }
  return undefined;
}

export function inferColumnMapping(headers: string[]): ColumnMapping {
  return {
    well: pickHeader(headers, [/^well\s*position$/i, /^position$/i, /^well$/i, /^pos$/i, /^no\.?$/i]),
    gene: pickHeader(headers, [/^gene$/i, /^target\s*name$/i, /^target$/i, /^assay$/i]),
    group: pickHeader(headers, [/^group$/i, /^treatment$/i, /^condition$/i, /^sample\s*group$/i, /^sample\s*name$/i, /^sample$/i, /^name$/i]),
    bioRep: pickHeader(headers, [/^biorep$/i, /^bio[_\s-]?rep$/i, /^biological/i, /^rep$/i, /^replicate$/i]),
    techRep: pickHeader(headers, [/^techrep$/i, /^tech[_\s-]?rep$/i, /^technical/i]),
    cq: pickHeader(headers, [/^cq$/i, /^ct$/i, /^cp$/i, /^c[qt]\s*mean$/i, /^quantification\s*cycle$/i]),
    concentration: pickHeader(headers, [/^conc$/i, /^concen/i, /^concentration$/i, /^quantity$/i, /^starting\s*quantity$/i, /^given\s*conc/i]),
    efficiency: pickHeader(headers, [/^eff$/i, /^efficiency$/i, /^amp.*factor$/i]),
    role: pickHeader(headers, [/^task$/i, /^content$/i, /^role$/i, /^type$/i]),
    fluor: pickHeader(headers, [/^fluor$/i, /^reporter$/i, /^dye$/i, /^channel$/i]),
    sampleName: pickHeader(headers, [/^sample\s*name$/i, /^sample$/i, /^name$/i]),
    factor2: pickHeader(headers, [/^factor\s*2$/i, /^factor_?2$/i, /^timepoint$/i, /^time$/i, /^dose$/i, /^genotype$/i]),
    blockId: pickHeader(headers, [/^block(_?id)?$/i, /^batch$/i, /^subject$/i, /^donor$/i, /^patient$/i]),
  };
}

/** 尝试解析 96/384 孔板矩阵粘贴（首行 1..12/24，首列 A..H/P） */
export function tryParsePlateMatrix(content: string): WellRecord[] | null {
  const matrix = parseDelimitedMatrix(content);
  if (matrix.length < 2 || matrix[0].length < 2) return null;
  const headerNums = matrix[0].slice(1).map((c) => Number.parseInt(c.trim(), 10));
  const looksLikeCols = headerNums.length >= 4 && headerNums.every((n, i) => n === i + 1);
  const firstColLetters = matrix.slice(1).map((r) => (r[0] ?? '').trim().toUpperCase());
  const looksLikeRows = firstColLetters.every((ch) => /^[A-P]$/.test(ch));

  if (!looksLikeCols && !looksLikeRows) return null;

  const wells: WellRecord[] = [];
  const startRow = looksLikeCols ? 1 : 0;
  for (let rIdx = startRow; rIdx < matrix.length; rIdx += 1) {
    const rowArr = matrix[rIdx];
    const rowLetter = looksLikeRows ? rowArr[0].trim().toUpperCase() : String.fromCharCode(65 + (rIdx - startRow));
    const rowNum = rowLetter.charCodeAt(0) - 65;
    if (rowNum < 0 || rowNum > 15) continue;
    const startCol = looksLikeRows ? 1 : 0;
    for (let cIdx = startCol; cIdx < rowArr.length; cIdx += 1) {
      const colNum = cIdx - startCol;
      if (colNum > 23) continue;
      const rawCell = rowArr[cIdx]?.trim() ?? '';
      if (!rawCell) continue;
      const { cq, rawText } = parseCqValue(rawCell);
      wells.push({
        well: formatWellPosition(rowNum, colNum),
        row: rowNum,
        col: colNum,
        gene: 'Target1',
        group: 'Group1',
        bioRep: '1',
        techRep: String(colNum + 1),
        cq,
        rawCqText: rawText,
        role: 'unknown',
      });
    }
  }
  return wells.length > 0 ? wells : null;
}

/** 从原始文本自动探测仪器格式并转为 WellRecord[] */
export function parseInstrumentText(
  content: string,
  overrideMapping?: ColumnMapping
): InstrumentParsePreview {
  const warnings: string[] = [];

  // 先检查是否是纯孔板矩阵
  if (!overrideMapping) {
    const matrixWells = tryParsePlateMatrix(content);
    if (matrixWells && matrixWells.length > 0) {
      return {
        instrument: 'plate_matrix',
        headerRowIndex: 0,
        headers: ['Well', 'Cq'],
        suggestedMapping: { well: 'Well', cq: 'Cq' },
        sampleRows: matrixWells.slice(0, 10).map((w) => ({ Well: w.well, Cq: w.rawCqText ?? '' })),
        wells: matrixWells,
        warnings,
      };
    }
  }

  const matrix = parseDelimitedMatrix(content);
  const { instrument, headerRowIndex } = findHeaderRow(matrix);
  const table = parseDelimitedTable(content, undefined, headerRowIndex);
  const suggestedMapping = inferColumnMapping(table.headers);
  const mapping: ColumnMapping = { ...suggestedMapping, ...overrideMapping };

  const wells: WellRecord[] = [];
  const formatHint = table.rows.length > 96 ? 384 : 96;
  const autoCols = formatHint === 384 ? 24 : 12;
  let autoWellIdx = 0;

  for (const row of table.rows) {
    const rawWell = mapping.well ? row[mapping.well] : '';
    const parsedPos = rawWell ? parseWellPosition(rawWell, formatHint) : null;
    const clampedIdx = Math.min(autoWellIdx, formatHint - 1);
    const rowNum = parsedPos ? parsedPos.row : Math.floor(clampedIdx / autoCols);
    const colNum = parsedPos ? parsedPos.col : clampedIdx % autoCols;
    const wellId = parsedPos ? parsedPos.well : formatWellPosition(rowNum, colNum);
    autoWellIdx += 1;

    const { cq, rawText } = parseCqValue(mapping.cq ? row[mapping.cq] : null);
    const rawConc = mapping.concentration ? Number(row[mapping.concentration]) : Number.NaN;
    const concentration = Number.isFinite(rawConc) && rawConc > 0 ? rawConc : null;
    const rawEff = mapping.efficiency ? Number(row[mapping.efficiency]) : Number.NaN;
    const efficiency = Number.isFinite(rawEff) && rawEff > 0 ? rawEff : null;

    const sampleName = mapping.sampleName ? row[mapping.sampleName]?.trim() : undefined;
    const rawRole = mapping.role ? row[mapping.role] : undefined;
    const role = inferRole(rawRole, concentration, sampleName);

    const gene = (mapping.gene ? row[mapping.gene]?.trim() : '') || 'Unassigned';
    const group = (mapping.group ? row[mapping.group]?.trim() : '') || sampleName || 'Unassigned';
    const bioRep = (mapping.bioRep ? row[mapping.bioRep]?.trim() : '') || '1';
    const techRep = (mapping.techRep ? row[mapping.techRep]?.trim() : '') || '1';
    const factor2 = mapping.factor2 ? row[mapping.factor2]?.trim() || undefined : undefined;
    const blockId = mapping.blockId ? row[mapping.blockId]?.trim() || undefined : undefined;

    wells.push({
      well: wellId,
      row: rowNum,
      col: colNum,
      gene,
      group,
      bioRep,
      techRep,
      cq,
      rawCqText: rawText,
      role,
      concentration,
      efficiency,
      fluor: mapping.fluor ? row[mapping.fluor]?.trim() : undefined,
      sampleName,
      factor2,
      blockId,
    });
  }

  if (wells.length === 0) {
    warnings.push('No valid rows detected in the uploaded file.');
  } else if (!mapping.gene && !mapping.group) {
    warnings.push(
      'Raw Cq-only table detected (no Gene/Group columns): annotate wells interactively in Plate View or Well Inspector.'
    );
  }

  return {
    instrument,
    headerRowIndex,
    headers: table.headers,
    suggestedMapping,
    sampleRows: table.rows.slice(0, 12),
    wells,
    warnings,
  };
}

/**
 * 合并原 qPCRtools 经典双表（Cq 表 + Design/Concentration 表，按 Position 连接）
 * 完全兼容 code/examples/ 中的所有历史示例文件。
 */
export function mergeClassicQpcrTables(
  cqContent: string,
  metaContent: string,
  kind: 'expression' | 'standard_curve',
  plateName: string
): PlateData {
  const cqTable = parseDelimitedTable(cqContent);
  const metaTable = parseDelimitedTable(metaContent);
  const cqMap = new Map<string, Record<string, string>>();
  const posKeyCq = inferColumnMapping(cqTable.headers).well ?? 'Position';
  const cqKey = inferColumnMapping(cqTable.headers).cq ?? 'Cq';

  for (const row of cqTable.rows) {
    const rawPos = (row[posKeyCq] ?? '').trim();
    if (!rawPos) continue;
    const norm = parseWellPosition(rawPos)?.well ?? rawPos.toUpperCase();
    cqMap.set(norm, row);
  }

  const metaMapping = inferColumnMapping(metaTable.headers);
  const posKeyMeta = metaMapping.well ?? 'Position';
  const wells: WellRecord[] = [];
  let idx = 0;

  for (const mRow of metaTable.rows) {
    const rawPos = (mRow[posKeyMeta] ?? '').trim();
    if (!rawPos) continue;
    const parsedPos = parseWellPosition(rawPos);
    const norm = parsedPos?.well ?? rawPos.toUpperCase();
    const cRow = cqMap.get(norm);
    if (!cRow) continue;

    const { cq, rawText } = parseCqValue(cRow[cqKey]);
    const concNum = metaMapping.concentration ? Number(mRow[metaMapping.concentration]) : Number.NaN;
    const concentration = Number.isFinite(concNum) ? concNum : null;
    const effNum = metaMapping.efficiency ? Number(mRow[metaMapping.efficiency]) : Number.NaN;
    const efficiency = Number.isFinite(effNum) && effNum > 0 ? effNum : null;

    const gene =
      (metaMapping.gene ? mRow[metaMapping.gene]?.trim() : '') ||
      (cRow['Gene']?.trim() ?? '') ||
      'Target';
    const group =
      (metaMapping.group ? mRow[metaMapping.group]?.trim() : '') ||
      (kind === 'standard_curve' ? 'Standard' : 'Group1');
    const bioRep = (metaMapping.bioRep ? mRow[metaMapping.bioRep]?.trim() : '') || '1';
    const techRep = (metaMapping.techRep ? mRow[metaMapping.techRep]?.trim() : '') || '1';
    const factor2 = metaMapping.factor2 ? mRow[metaMapping.factor2]?.trim() || undefined : undefined;
    const blockId = metaMapping.blockId ? mRow[metaMapping.blockId]?.trim() || undefined : undefined;

    const rowNum = parsedPos ? parsedPos.row : Math.floor(idx / 12);
    const colNum = parsedPos ? parsedPos.col : idx % 12;
    idx += 1;

    wells.push({
      well: norm,
      row: rowNum,
      col: colNum,
      gene,
      group,
      bioRep,
      techRep,
      cq,
      rawCqText: rawText,
      role: kind === 'standard_curve' ? 'standard' : 'unknown',
      concentration,
      efficiency,
      factor2,
      blockId,
    });
  }

  return {
    id: `plate_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: plateName,
    kind,
    format: inferPlateFormat(wells),
    instrument: 'qpcrtools_classic',
    importedAt: new Date().toISOString(),
    wells,
  };
}
