import type { PlateData, PlateFormat, WellRecord, WellRole } from '../types/index.js';
import { formatWellPosition, parseWellPosition, plateDimensions, uniqueOrdered } from './plate-utils.js';

export type SeriesFillDirection = 'row_major' | 'col_major';

export interface AutoReplicateSeriesOptions {
  startBioRep: number;
  techRepsPerBioRep: number;
  direction?: SeriesFillDirection;
  samplePrefix?: string;
  gene?: string;
  group?: string;
  role?: WellRole;
}

export interface AutoDilutionSeriesOptions {
  startConcentration: number;
  dilutionFactor: number;
  techRepsPerStep: number;
  direction?: SeriesFillDirection;
  gene?: string;
  group?: string;
}

/**
 * 解析孔位表达式为标准零填充孔号列表（如 A01..H12 / P24）
 * 支持：
 * - 单孔："A1", "A01"
 * - 逗号列表："A01,A02,B01"
 * - 矩形范围："A01:B12"
 * - 整行："A" 或 "row:A" 或 "row:A-C"
 * - 整列："col:1" 或 "col:1-3"
 */
export function expandWellRange(rangeExpr: string, format: PlateFormat = 96): string[] {
  const { rows, cols } = plateDimensions(format);
  const out: string[] = [];
  const parts = rangeExpr
    .split(/[,\s;]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    // col:1 or col:1-3
    const colMatch = part.match(/^col:(\d+)(?:-(\d+))?$/i);
    if (colMatch) {
      const cStart = Math.max(1, Number.parseInt(colMatch[1], 10)) - 1;
      const cEnd = Math.min(cols, Number.parseInt(colMatch[2] ?? colMatch[1], 10)) - 1;
      const lo = Math.min(cStart, cEnd);
      const hi = Math.max(cStart, cEnd);
      for (let r = 0; r < rows; r += 1) {
        for (let c = lo; c <= hi; c += 1) {
          out.push(formatWellPosition(r, c));
        }
      }
      continue;
    }

    // row:A or row:A-C or bare single row letter "A"
    const rowMatch = part.match(/^(?:row:)?([A-P])(?:-([A-P]))?$/i);
    if (rowMatch) {
      const rStart = rowMatch[1].toUpperCase().charCodeAt(0) - 65;
      const rEnd = (rowMatch[2] ?? rowMatch[1]).toUpperCase().charCodeAt(0) - 65;
      const lo = Math.max(0, Math.min(rStart, rEnd));
      const hi = Math.min(rows - 1, Math.max(rStart, rEnd));
      for (let r = lo; r <= hi; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          out.push(formatWellPosition(r, c));
        }
      }
      continue;
    }

    // Rectangular range: A01:B12 or A1:C6
    if (part.includes(':')) {
      const [startRaw, endRaw] = part.split(':');
      const p1 = parseWellPosition(startRaw ?? '');
      const p2 = parseWellPosition(endRaw ?? '');
      if (p1 && p2) {
        const rLo = Math.max(0, Math.min(p1.row, p2.row));
        const rHi = Math.min(rows - 1, Math.max(p1.row, p2.row));
        const cLo = Math.max(0, Math.min(p1.col, p2.col));
        const cHi = Math.min(cols - 1, Math.max(p1.col, p2.col));
        for (let r = rLo; r <= rHi; r += 1) {
          for (let c = cLo; c <= cHi; c += 1) {
            out.push(formatWellPosition(r, c));
          }
        }
      }
      continue;
    }

    // Single well
    const single = parseWellPosition(part);
    if (single && single.row < rows && single.col < cols) {
      out.push(single.well);
    }
  }

  return uniqueOrdered(out);
}

/** 按行优先或列优先对选中孔位做确定性空间排序 */
export function sortWellIds(
  wells: WellRecord[],
  wellIds: string[],
  direction: SeriesFillDirection = 'row_major'
): string[] {
  const byId = new Map<string, { row: number; col: number }>();
  for (const w of wells) {
    byId.set(w.well, { row: w.row, col: w.col });
  }
  const coords = (id: string) => {
    const found = byId.get(id);
    if (found) return found;
    const parsed = parseWellPosition(id);
    return parsed ? { row: parsed.row, col: parsed.col } : { row: 999, col: 999 };
  };

  return [...uniqueOrdered(wellIds)].sort((a, b) => {
    const ca = coords(a);
    const cb = coords(b);
    if (direction === 'col_major') {
      return ca.col !== cb.col ? ca.col - cb.col : ca.row - cb.row;
    }
    return ca.row !== cb.row ? ca.row - cb.row : ca.col - cb.col;
  });
}

/**
 * 一键自动递增填充生物学重复（BioRep）与技术重复（TechRep）
 * 例：选中 12 孔，startBioRep=1, techRepsPerBioRep=3 -> BioRep 1,1,1,2,2,2,3,3,3,4,4,4; TechRep 1,2,3,...
 */
export function buildAutoReplicateUpdates(
  wells: WellRecord[],
  wellIds: string[],
  opts: AutoReplicateSeriesOptions
): Record<string, Partial<WellRecord>> {
  const direction = opts.direction ?? 'row_major';
  const ordered = sortWellIds(wells, wellIds, direction);
  const startBio = Math.max(1, Math.round(opts.startBioRep || 1));
  const techN = Math.max(1, Math.round(opts.techRepsPerBioRep || 1));
  const prefix = opts.samplePrefix?.trim() ?? '';

  const updates: Record<string, Partial<WellRecord>> = {};
  ordered.forEach((wellId, idx) => {
    const bioNum = startBio + Math.floor(idx / techN);
    const techNum = (idx % techN) + 1;
    const patch: Partial<WellRecord> = {
      bioRep: String(bioNum),
      techRep: String(techNum),
    };
    if (prefix) patch.sampleName = `${prefix}${bioNum}`;
    if (opts.gene?.trim()) patch.gene = opts.gene.trim();
    if (opts.group?.trim()) patch.group = opts.group.trim();
    if (opts.role) patch.role = opts.role;
    updates[wellId] = patch;
  });
  return updates;
}

/**
 * 一键自动填充标准曲线几何稀释梯度（Concentration + role='standard' + TechRep）
 */
export function buildDilutionSeriesUpdates(
  wells: WellRecord[],
  wellIds: string[],
  opts: AutoDilutionSeriesOptions
): Record<string, Partial<WellRecord>> {
  const direction = opts.direction ?? 'row_major';
  const ordered = sortWellIds(wells, wellIds, direction);
  const startConc = Math.max(1e-9, opts.startConcentration);
  const factor = Math.max(1.01, opts.dilutionFactor);
  const techN = Math.max(1, Math.round(opts.techRepsPerStep || 1));

  const updates: Record<string, Partial<WellRecord>> = {};
  ordered.forEach((wellId, idx) => {
    const step = Math.floor(idx / techN);
    const techNum = (idx % techN) + 1;
    const rawConc = startConc / Math.pow(factor, step);
    const conc = Number(rawConc.toPrecision(8));
    const patch: Partial<WellRecord> = {
      role: 'standard',
      concentration: conc,
      bioRep: '1',
      techRep: String(techNum),
      group: opts.group?.trim() || 'Standard',
    };
    if (opts.gene?.trim()) patch.gene = opts.gene.trim();
    updates[wellId] = patch;
  });
  return updates;
}

/**
 * 按孔位 ID 应用逐孔补丁（非破坏性返回新数组；若 createMissing=true，可为尚未存在的孔位创建记录）
 */
export function applyPerWellUpdates(
  wells: WellRecord[],
  updates: Record<string, Partial<WellRecord>>,
  createMissing = false
): WellRecord[] {
  const seen = new Set<string>();
  const next = wells.map((w) => {
    const patch = updates[w.well];
    if (!patch) return w;
    seen.add(w.well);
    return { ...w, ...patch };
  });

  if (createMissing) {
    for (const [wellId, patch] of Object.entries(updates)) {
      if (seen.has(wellId)) continue;
      const parsed = parseWellPosition(wellId);
      if (!parsed) continue;
      next.push({
        well: parsed.well,
        row: parsed.row,
        col: parsed.col,
        gene: patch.gene ?? 'Unassigned',
        group: patch.group ?? 'Unassigned',
        bioRep: patch.bioRep ?? '1',
        techRep: patch.techRep ?? '1',
        cq: patch.cq ?? null,
        rawCqText: patch.rawCqText ?? (patch.cq !== null && patch.cq !== undefined ? String(patch.cq) : 'Undetermined'),
        role: patch.role ?? 'unknown',
        concentration: patch.concentration ?? null,
        efficiency: patch.efficiency ?? null,
        sampleName: patch.sampleName,
        factor2: patch.factor2,
        blockId: patch.blockId,
        excluded: patch.excluded ?? false,
        excludeReason: patch.excludeReason,
      });
    }
    next.sort((a, b) => (a.row !== b.row ? a.row - b.row : a.col - b.col));
  }

  return next;
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** 导出完整孔位标注布局 CSV（支持编辑后再次导入或存档） */
export function exportPlateLayoutCsv(plate: PlateData): string {
  const headers = [
    'Well',
    'Gene',
    'Group',
    'BioRep',
    'TechRep',
    'SampleName',
    'Role',
    'Concentration',
    'Factor2',
    'BlockId',
    'Cq',
    'Excluded',
  ];
  const lines: string[] = [headers.join(',')];
  const sorted = [...plate.wells].sort((a, b) => (a.row !== b.row ? a.row - b.row : a.col - b.col));
  for (const w of sorted) {
    lines.push(
      [
        w.well,
        w.gene,
        w.group,
        w.bioRep,
        w.techRep,
        w.sampleName ?? '',
        w.role,
        w.concentration ?? '',
        w.factor2 ?? '',
        w.blockId ?? '',
        w.cq !== null && Number.isFinite(w.cq) ? w.cq.toFixed(4) : 'Undetermined',
        w.excluded ? 'TRUE' : 'FALSE',
      ]
        .map(csvCell)
        .join(',')
    );
  }
  return `${lines.join('\n')}\n`;
}
