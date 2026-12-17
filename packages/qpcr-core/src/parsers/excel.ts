import * as XLSX from 'xlsx';

export interface ExcelWorkbookPreview {
  sheetNames: string[];
  csvBySheet: Record<string, string>;
}

/**
 * 读取 .xlsx / .xls 二进制字节并提取各 Sheet 的 CSV 文本表示，
 * 供统一的仪器解析器与列映射向导消费。
 */
export function parseExcelBytes(bytes: Uint8Array): ExcelWorkbookPreview {
  const wb = XLSX.read(bytes, { type: 'array' });
  const csvBySheet: Record<string, string> = {};
  for (const name of wb.SheetNames) {
    const sheet = wb.Sheets[name];
    if (sheet) {
      csvBySheet[name] = XLSX.utils.sheet_to_csv(sheet, { FS: '\t' });
    }
  }
  return {
    sheetNames: wb.SheetNames,
    csvBySheet,
  };
}
