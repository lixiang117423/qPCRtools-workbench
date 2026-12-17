/**
 * RFC 4180 兼容 CSV/TSV 解析器（自动去 BOM、自动探测分隔符）
 */

export interface ParsedTable {
  headers: string[];
  rows: Record<string, string>[];
  rawRows: string[][];
  delimiter: string;
}

export function detectDelimiter(text: string): string {
  const sampleLines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0)
    .slice(0, 12);
  const candidates = ['\t', ',', ';'];
  let best = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    const counts = sampleLines.map((line) => {
      let inQuotes = false;
      let c = 0;
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (ch === '"') inQuotes = !inQuotes;
        else if (!inQuotes && ch === delim) c += 1;
      }
      return c;
    });
    const maxCount = Math.max(0, ...counts);
    const positiveLines = counts.filter((c) => c > 0).length;
    const score = maxCount > 0 ? positiveLines * 10 + maxCount : 0;
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

export function parseDelimitedMatrix(content: string, delimiter?: string): string[][] {
  const text = content.replace(/^\uFEFF/, '');
  const delim = delimiter ?? detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }
  return rows;
}

export function parseDelimitedTable(content: string, delimiter?: string, headerRowIndex = 0): ParsedTable {
  const delim = delimiter ?? detectDelimiter(content);
  const rawRows = parseDelimitedMatrix(content, delim);
  if (rawRows.length <= headerRowIndex) {
    return { headers: [], rows: [], rawRows, delimiter: delim };
  }
  const headers = rawRows[headerRowIndex].map((h, i) => (h.trim() ? h.trim() : `Col_${i + 1}`));
  const rows: Record<string, string>[] = [];
  for (let r = headerRowIndex + 1; r < rawRows.length; r += 1) {
    const cells = rawRows[r];
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c += 1) {
      obj[headers[c]] = cells[c] ?? '';
    }
    rows.push(obj);
  }
  return { headers, rows, rawRows, delimiter: delim };
}
