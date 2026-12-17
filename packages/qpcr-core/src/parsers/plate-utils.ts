import type { PlateFormat } from '../types/index.js';

const ROW_LETTERS = 'ABCDEFGHIJKLMNOP';

export function parseWellPosition(
  raw: string,
  formatHint?: PlateFormat
): { well: string; row: number; col: number } | null {
  const cleaned = raw.trim().toUpperCase();
  const m = /^([A-P])0?(\d{1,2})$/.exec(cleaned);
  if (m) {
    const row = ROW_LETTERS.indexOf(m[1]);
    const colNum = Number.parseInt(m[2], 10);
    if (row < 0 || colNum < 1 || colNum > 24) return null;
    const well = `${m[1]}${String(colNum).padStart(2, '0')}`;
    return { well, row, col: colNum - 1 };
  }
  // 兼容部分仪器导出的纯数字孔号（1..96 或 1..384）
  if (/^\d{1,3}$/.test(cleaned)) {
    const idx = Number.parseInt(cleaned, 10);
    if (idx >= 1 && idx <= 384) {
      const cols = formatHint === 384 || idx > 96 ? 24 : 12;
      const row = Math.floor((idx - 1) / cols);
      const col = (idx - 1) % cols;
      if (row >= 0 && row < 16 && col >= 0 && col < 24) {
        return { well: formatWellPosition(row, col), row, col };
      }
    }
  }
  return null;
}

export function formatWellPosition(row: number, col: number): string {
  const letter = ROW_LETTERS[row] ?? 'A';
  return `${letter}${String(col + 1).padStart(2, '0')}`;
}

export function inferPlateFormat(wells: Array<{ row: number; col: number }>): PlateFormat {
  for (const w of wells) {
    if (w.row >= 8 || w.col >= 12) return 384;
  }
  return 96;
}

export function plateDimensions(format: PlateFormat): { rows: number; cols: number } {
  return format === 384 ? { rows: 16, cols: 24 } : { rows: 8, cols: 12 };
}

/** 按首次出现顺序去重，保证结果确定性 */
export function uniqueOrdered<T>(items: T[]): T[] {
  const seen = new Set<T>();
  const out: T[] = [];
  for (const item of items) {
    if (!seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

/** 解析数值型 Cq；Undetermined / NA / 空值返回 null */
export function parseCqValue(raw: unknown): { cq: number | null; rawText: string } {
  if (raw === null || raw === undefined) return { cq: null, rawText: '' };
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? { cq: raw, rawText: String(raw) } : { cq: null, rawText: '' };
  }
  const text = String(raw).trim();
  if (
    text === '' ||
    /^(undetermined|na|n\/a|nan|null|-|none|no\s*ct|no\s*cq)$/i.test(text)
  ) {
    return { cq: null, rawText: text };
  }
  const num = Number(text.replace(',', '.'));
  if (Number.isFinite(num)) return { cq: num, rawText: text };
  return { cq: null, rawText: text };
}
