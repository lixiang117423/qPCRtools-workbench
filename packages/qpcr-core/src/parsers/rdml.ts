import type { PlateData, PlateKineticsReport, WellRecord, WellRole } from '../types/index.js';
import { formatWellPosition, inferPlateFormat, parseCqValue, parseWellPosition } from './plate-utils.js';

export interface OpenFormatParseResult {
  instrument: 'rdml_v13' | 'rdes_tsv';
  wells: WellRecord[];
  detectedRefGenes: string[];
  hasNegativeRawFluorescence: boolean;
  warnings: string[];
}

function mapSampleTypeToRole(raw: string | undefined): WellRole {
  const s = (raw ?? '').trim().toLowerCase();
  if (s === 'std' || s === 'standard') return 'standard';
  if (s === 'ntc') return 'ntc';
  if (s === 'nrt' || s === 'no_rt' || s === 'nac') return 'no_rt';
  if (s === 'pos' || s === 'positive' || s === 'positive_ctrl') return 'positive_ctrl';
  if (s === 'ipc' || s === 'irc') return 'irc';
  return 'unknown';
}

function mapRoleToRdmlType(role: WellRole): string {
  switch (role) {
    case 'standard':
      return 'std';
    case 'ntc':
      return 'ntc';
    case 'no_rt':
      return 'nrt';
    case 'positive_ctrl':
      return 'pos';
    case 'irc':
      return 'ipc';
    default:
      return 'unkn';
  }
}

function parseSampleGroupBioRep(sample: string): { group: string; bioRep: string } {
  const clean = sample.trim() || 'Sample';
  const m = clean.match(/^(.+?)[_\-\s#]+(\d+)$/);
  if (m) return { group: m[1].trim(), bioRep: m[2] };
  return { group: clean, bioRep: '1' };
}

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function xmlUnescape(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * 解析 RDES（Real-Time PCR Data Essential Spreadsheet, MIT）UTF-8 制表符分隔表
 * 前 7 列固定：Well, Sample, Sample Type, Target, Target Type (toi/ref), Dye, Cq/Tm
 * 第 8 列起依次为逐循环或逐温度原始荧光强度；自动检测负荧光值并发出基线篡改告警。
 */
export function parseRdesTsv(tsvText: string, existingWells?: WellRecord[]): OpenFormatParseResult {
  const lines = tsvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  const warnings: string[] = [];
  const detectedRefGenes = new Set<string>();
  let hasNegativeRawFluorescence = false;

  if (lines.length < 2) {
    return {
      instrument: 'rdes_tsv',
      wells: existingWells ? existingWells.map((w) => ({ ...w })) : [],
      detectedRefGenes: [],
      hasNegativeRawFluorescence: false,
      warnings: ['RDES file has fewer than 2 rows.'],
    };
  }

  const headers = lines[0].split('\t').map((h) => h.trim());
  const axisVals: number[] = [];
  for (let c = 7; c < headers.length; c += 1) {
    const v = Number(headers[c]);
    if (Number.isFinite(v)) axisVals.push(v);
  }
  const col6Header = (headers[6] ?? '').toLowerCase();
  const isMelt =
    col6Header.includes('tm') ||
    (axisVals.length >= 4 && axisVals[0] >= 40 && axisVals[axisVals.length - 1] <= 105 && axisVals[1] - axisVals[0] <= 1.5);

  const wellMap = new Map<string, WellRecord>();
  const wells: WellRecord[] = [];
  if (existingWells) {
    for (const ew of existingWells) {
      const cloned = { ...ew };
      wells.push(cloned);
      wellMap.set(`${cloned.well}\x1f${cloned.gene}`, cloned);
    }
  }

  for (let r = 1; r < lines.length; r += 1) {
    const cols = lines[r].split('\t');
    if (cols.length < 7) continue;
    const rawWell = cols[0].trim();
    const pos = parseWellPosition(rawWell) ?? { row: Math.floor((r - 1) / 12), col: (r - 1) % 12 };
    const wellId = formatWellPosition(pos.row, pos.col);
    const sample = cols[1].trim() || `Sample_${r}`;
    const role = mapSampleTypeToRole(cols[2]);
    const gene = cols[3].trim() || 'Target';
    const targetType = cols[4].trim().toLowerCase();
    if (targetType === 'ref') detectedRefGenes.add(gene);
    const fluor = cols[5].trim() || 'SYBR';
    const cq = isMelt ? null : parseCqValue(cols[6]).cq;

    const xs: number[] = [];
    const ys: number[] = [];
    for (let c = 7; c < cols.length && c < headers.length; c += 1) {
      const xv = Number(headers[c]);
      const yv = Number(cols[c].trim());
      if (Number.isFinite(xv) && Number.isFinite(yv)) {
        if (yv < 0) hasNegativeRawFluorescence = true;
        xs.push(xv);
        ys.push(yv);
      }
    }

    const key = `${wellId}\x1f${gene}`;
    const existing = wellMap.get(key);
    if (existing) {
      if (isMelt && xs.length >= 3) {
        existing.meltCurve = { temperatures: xs, fluorescence: ys };
      } else if (!isMelt && xs.length >= 3) {
        existing.amplificationCurve = { cycles: xs, fluorescence: ys };
        if (cq !== null) existing.cq = cq;
      }
    } else {
      const { group, bioRep } = parseSampleGroupBioRep(sample);
      const rec: WellRecord = {
        well: wellId,
        row: pos.row,
        col: pos.col,
        gene,
        group,
        bioRep,
        techRep: '1',
        cq,
        rawCqText: cols[6].trim(),
        role,
        fluor,
        sampleName: sample,
      };
      if (isMelt && xs.length >= 3) rec.meltCurve = { temperatures: xs, fluorescence: ys };
      if (!isMelt && xs.length >= 3) rec.amplificationCurve = { cycles: xs, fluorescence: ys };
      wells.push(rec);
      wellMap.set(key, rec);
    }
  }

  if (hasNegativeRawFluorescence) {
    warnings.push(
      'Negative raw fluorescence values detected in RDES data — baseline may have been pre-subtracted by instrument software (MIQE 2.0 recommends unsubtracted raw fluorescence).'
    );
  }

  return {
    instrument: 'rdes_tsv',
    wells,
    detectedRefGenes: Array.from(detectedRefGenes),
    hasNegativeRawFluorescence,
    warnings,
  };
}

/**
 * 导出严格符合 RDES 规范的 UTF-8 制表符分隔表（amplification 或 melt）
 */
export function exportRdesTsv(
  plate: PlateData,
  kind: 'amplification' | 'melt' = 'amplification',
  refGenes: string[] = []
): string {
  const refSet = new Set(refGenes);
  const relevant = plate.wells.filter((w) =>
    kind === 'amplification' ? Boolean(w.amplificationCurve?.cycles.length) : Boolean(w.meltCurve?.temperatures.length)
  );
  const axis =
    kind === 'amplification'
      ? (relevant[0]?.amplificationCurve?.cycles ?? [])
      : (relevant[0]?.meltCurve?.temperatures ?? []);

  const header = [
    'Well',
    'Sample',
    'Sample Type',
    'Target',
    'Target Type',
    'Dye',
    kind === 'amplification' ? 'Cq' : 'Tm',
    ...axis.map((v) => String(v)),
  ];

  const rows: string[] = [header.join('\t')];
  const srcWells = relevant.length > 0 ? relevant : plate.wells;
  for (const w of srcWells) {
    const sample = w.sampleName || `${w.group}_${w.bioRep}`;
    const targetType = refSet.has(w.gene) ? 'ref' : 'toi';
    const series =
      kind === 'amplification'
        ? (w.amplificationCurve?.fluorescence ?? [])
        : (w.meltCurve?.fluorescence ?? []);
    const cqOrTm =
      kind === 'amplification'
        ? (w.cq !== null && Number.isFinite(w.cq) ? w.cq.toFixed(4) : '')
        : '';
    rows.push(
      [
        w.well,
        sample,
        mapRoleToRdmlType(w.role),
        w.gene,
        targetType,
        w.fluor || 'SYBR',
        cqOrTm,
        ...axis.map((_, idx) => (series[idx] !== undefined && Number.isFinite(series[idx]) ? String(series[idx]) : '')),
      ].join('\t')
    );
  }
  return rows.join('\n');
}

/**
 * 解析 RDML v1.0–v1.3 XML 文本（零外部依赖纯 TS 解析器）
 */
export function parseRdmlXml(xmlText: string): OpenFormatParseResult {
  const warnings: string[] = [];
  const detectedRefGenes = new Set<string>();
  let hasNegativeRawFluorescence = false;

  // 提取 <sample id="..."> 的类型
  const sampleTypes = new Map<string, string>();
  const sampleRe = /<sample\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/sample>/gi;
  let m: RegExpExecArray | null;
  while ((m = sampleRe.exec(xmlText)) !== null) {
    const id = xmlUnescape(m[1]);
    const typeM = m[2].match(/<type>([^<]+)<\/type>/i);
    if (typeM) sampleTypes.set(id, typeM[1].trim());
  }

  // 提取 <target id="..."> 的类型（toi / ref）与染料
  const targetDyes = new Map<string, string>();
  const targetRe = /<target\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/target>/gi;
  while ((m = targetRe.exec(xmlText)) !== null) {
    const id = xmlUnescape(m[1]);
    const typeM = m[2].match(/<type>([^<]+)<\/type>/i);
    if (typeM && typeM[1].trim().toLowerCase() === 'ref') {
      detectedRefGenes.add(id);
    }
    const dyeM = m[2].match(/<dyeId\b[^>]*\bid="([^"]+)"/i);
    if (dyeM) targetDyes.set(id, xmlUnescape(dyeM[1]));
  }

  // 解析板型列数（用于将数字 react id="1..96/384" 转为 A01）
  const colsM = xmlText.match(/<columns>(\d+)<\/columns>/i);
  const plateCols = colsM ? Math.max(1, Number(colsM[1])) : 12;

  const wells: WellRecord[] = [];
  const reactRe = /<react\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/react>/gi;
  while ((m = reactRe.exec(xmlText)) !== null) {
    const rawReactId = m[1].trim();
    const reactBody = m[2];
    const sampleM = reactBody.match(/<sample\b[^>]*\bid="([^"]+)"/i);
    const sampleName = sampleM ? xmlUnescape(sampleM[1]) : `React_${rawReactId}`;
    const role = mapSampleTypeToRole(sampleTypes.get(sampleName));
    const { group, bioRep } = parseSampleGroupBioRep(sampleName);

    let row = 0;
    let col = 0;
    const parsedPos = parseWellPosition(rawReactId);
    if (parsedPos) {
      row = parsedPos.row;
      col = parsedPos.col;
    } else if (/^\d+$/.test(rawReactId)) {
      const idx0 = Math.max(0, Number(rawReactId) - 1);
      row = Math.floor(idx0 / plateCols);
      col = idx0 % plateCols;
    }
    const wellId = formatWellPosition(row, col);

    const dataRe = /<data\b[^>]*>([\s\S]*?)<\/data>/gi;
    let dm: RegExpExecArray | null;
    while ((dm = dataRe.exec(reactBody)) !== null) {
      const dataBody = dm[1];
      const tarM = dataBody.match(/<tar\b[^>]*\bid="([^"]+)"/i);
      const gene = tarM ? xmlUnescape(tarM[1]) : 'Target';
      const cqM = dataBody.match(/<cq>([^<]+)<\/cq>/i);
      const cq = cqM ? parseCqValue(cqM[1]).cq : null;

      // 提取 <adp> 扩增曲线点
      const cycles: number[] = [];
      const ampFlu: number[] = [];
      const adpRe = /<adp>([\s\S]*?)<\/adp>/gi;
      let am: RegExpExecArray | null;
      while ((am = adpRe.exec(dataBody)) !== null) {
        const cM = am[1].match(/<cyc>([^<]+)<\/cyc>/i);
        const fM = am[1].match(/<flu>([^<]+)<\/flu>/i);
        if (cM && fM) {
          const cv = Number(cM[1].trim());
          const fv = Number(fM[1].trim());
          if (Number.isFinite(cv) && Number.isFinite(fv)) {
            if (fv < 0) hasNegativeRawFluorescence = true;
            cycles.push(cv);
            ampFlu.push(fv);
          }
        }
      }

      // 提取 <mdp> 熔解曲线点
      const temps: number[] = [];
      const meltFlu: number[] = [];
      const mdpRe = /<mdp>([\s\S]*?)<\/mdp>/gi;
      let mm: RegExpExecArray | null;
      while ((mm = mdpRe.exec(dataBody)) !== null) {
        const tM = mm[1].match(/<tmp>([^<]+)<\/tmp>/i);
        const fM = mm[1].match(/<flu>([^<]+)<\/flu>/i);
        if (tM && fM) {
          const tv = Number(tM[1].trim());
          const fv = Number(fM[1].trim());
          if (Number.isFinite(tv) && Number.isFinite(fv)) {
            if (fv < 0) hasNegativeRawFluorescence = true;
            temps.push(tv);
            meltFlu.push(fv);
          }
        }
      }

      const rec: WellRecord = {
        well: wellId,
        row,
        col,
        gene,
        group,
        bioRep,
        techRep: '1',
        cq,
        rawCqText: cqM ? cqM[1].trim() : undefined,
        role,
        fluor: targetDyes.get(gene) ?? 'SYBR',
        sampleName,
      };
      if (cycles.length >= 3) rec.amplificationCurve = { cycles, fluorescence: ampFlu };
      if (temps.length >= 3) rec.meltCurve = { temperatures: temps, fluorescence: meltFlu };
      wells.push(rec);
    }
  }

  if (hasNegativeRawFluorescence) {
    warnings.push(
      'Negative raw fluorescence values detected in RDML data — baseline may have been pre-subtracted by instrument software.'
    );
  }
  if (wells.length === 0) {
    warnings.push('No <react>/<data> entries were found in the RDML XML.');
  }

  return {
    instrument: 'rdml_v13',
    wells,
    detectedRefGenes: Array.from(detectedRefGenes),
    hasNegativeRawFluorescence,
    warnings,
  };
}

/** CRC32 计算（用于零依赖标准 ZIP 读写） */
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is unavailable in this runtime for deflated .rdml archives.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  await writer.write(copy);
  await writer.close();
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const ch of chunks) {
    out.set(ch, offset);
    offset += ch.byteLength;
  }
  return out;
}

/**
 * 解析 .rdml（ZIP 容器或明文 XML）字节数组
 */
export async function parseRdmlBytes(bytes: Uint8Array): Promise<OpenFormatParseResult> {
  const decoder = new TextDecoder('utf-8');
  // 检测 ZIP 魔数 PK\x03\x04
  if (bytes.length >= 30 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // 查找 End of Central Directory (0x06054b50) 以兼容带 data descriptor 的 ZIP
    let eocdOffset = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i -= 1) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset >= 0) {
      const cdOffset = view.getUint32(eocdOffset + 16, true);
      const cdCount = view.getUint16(eocdOffset + 10, true);
      let ptr = cdOffset;
      for (let e = 0; e < cdCount && ptr + 46 <= bytes.length; e += 1) {
        if (view.getUint32(ptr, true) !== 0x02014b50) break;
        const method = view.getUint16(ptr + 10, true);
        const compSize = view.getUint32(ptr + 20, true);
        const nameLen = view.getUint16(ptr + 28, true);
        const extraLen = view.getUint16(ptr + 30, true);
        const commentLen = view.getUint16(ptr + 32, true);
        const localHeaderOffset = view.getUint32(ptr + 42, true);
        const entryName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
        ptr += 46 + nameLen + extraLen + commentLen;

        if (!entryName.toLowerCase().endsWith('.xml')) continue;
        const lNameLen = view.getUint16(localHeaderOffset + 26, true);
        const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
        const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
        const rawSlice = bytes.subarray(dataStart, dataStart + compSize);
        const xmlBytes = method === 0 ? rawSlice : method === 8 ? await inflateRawBytes(rawSlice) : rawSlice;
        return parseRdmlXml(decoder.decode(xmlBytes));
      }
    }
  }
  return parseRdmlXml(decoder.decode(bytes));
}

/**
 * 导出标准 RDML v1.3 XML 文本
 */
export function exportRdmlXml(
  plate: PlateData,
  refGenes: string[] = [],
  kinetics?: PlateKineticsReport | null
): string {
  const refSet = new Set(refGenes);
  const format = plate.format || inferPlateFormat(plate.wells);
  const rows = format === 384 ? 16 : 8;
  const cols = format === 384 ? 24 : 12;

  const sampleMap = new Map<string, WellRole>();
  const targetMap = new Map<string, string>();
  const wellGroups = new Map<string, WellRecord[]>();
  const kinMap = new Map<string, PlateKineticsReport['wells'][number]>();
  for (const kw of kinetics?.wells ?? []) kinMap.set(`${kw.well}\x1f${kw.gene}`, kw);

  for (const w of plate.wells) {
    const sampleName = w.sampleName || `${w.group}_${w.bioRep}`;
    if (!sampleMap.has(sampleName)) sampleMap.set(sampleName, w.role);
    if (w.gene && !targetMap.has(w.gene)) targetMap.set(w.gene, w.fluor || 'SYBR');
    const reactId = String(w.row * cols + w.col + 1);
    const list = wellGroups.get(reactId) ?? [];
    list.push(w);
    wellGroups.set(reactId, list);
  }

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rdml xmlns="http://www.rdml.org" version="1.3">',
    '  <dateMade>' + new Date().toISOString() + '</dateMade>',
    '  <experimenter id="qPCRtools"><firstName>qPCRtools</firstName><lastName>Workbench</lastName></experimenter>',
    '  <dye id="SYBR"><description>DNA-binding dye</description></dye>',
  ];

  for (const [sampleName, role] of sampleMap.entries()) {
    lines.push(`  <sample id="${xmlEscape(sampleName)}"><type>${mapRoleToRdmlType(role)}</type></sample>`);
  }
  for (const [gene, dye] of targetMap.entries()) {
    const tType = refSet.has(gene) ? 'ref' : 'toi';
    lines.push(
      `  <target id="${xmlEscape(gene)}"><type>${tType}</type><dyeId id="${xmlEscape(dye)}"/></target>`
    );
  }

  lines.push(`  <experiment id="${xmlEscape(plate.name || 'exp_1')}">`);
  lines.push(`    <run id="${xmlEscape(plate.id || 'run_1')}">`);
  lines.push(
    `      <pcrFormat><rows>${rows}</rows><columns>${cols}</columns><rowLabel>ABC</rowLabel><columnLabel>123</columnLabel></pcrFormat>`
  );

  for (const [reactId, list] of wellGroups.entries()) {
    const first = list[0];
    const sampleName = first.sampleName || `${first.group}_${first.bioRep}`;
    lines.push(`      <react id="${reactId}">`);
    lines.push(`        <sample id="${xmlEscape(sampleName)}"/>`);
    for (const w of list) {
      const kw = kinMap.get(`${w.well}\x1f${w.gene}`);
      const cqVal = w.cq ?? kw?.selectedCq ?? null;
      lines.push(`        <data>`);
      lines.push(`          <tar id="${xmlEscape(w.gene)}"/>`);
      if (cqVal !== null && Number.isFinite(cqVal)) {
        lines.push(`          <cq>${cqVal.toFixed(4)}</cq>`);
      }
      if (w.amplificationCurve) {
        const { cycles, fluorescence } = w.amplificationCurve;
        for (let i = 0; i < cycles.length; i += 1) {
          lines.push(`          <adp><cyc>${cycles[i]}</cyc><flu>${fluorescence[i]}</flu></adp>`);
        }
      }
      if (w.meltCurve) {
        const { temperatures, fluorescence } = w.meltCurve;
        for (let i = 0; i < temperatures.length; i += 1) {
          lines.push(`          <mdp><tmp>${temperatures[i]}</tmp><flu>${fluorescence[i]}</flu></mdp>`);
        }
      }
      lines.push(`        </data>`);
    }
    lines.push(`      </react>`);
  }

  lines.push('    </run>');
  lines.push('  </experiment>');
  lines.push('</rdml>');
  return lines.join('\n');
}

/**
 * 打包标准 .rdml ZIP 文件（内含 rdml_data.xml，STORE 方式，零依赖跨平台可读）
 */
export function exportRdmlZipBytes(
  plate: PlateData,
  refGenes: string[] = [],
  kinetics?: PlateKineticsReport | null
): Uint8Array {
  const xml = exportRdmlXml(plate, refGenes, kinetics);
  const encoder = new TextEncoder();
  const nameBytes = encoder.encode('rdml_data.xml');
  const dataBytes = encoder.encode(xml);
  const crc = crc32(dataBytes);

  const localHeaderSize = 30 + nameBytes.length;
  const cdHeaderSize = 46 + nameBytes.length;
  const eocdSize = 22;
  const totalSize = localHeaderSize + dataBytes.length + cdHeaderSize + eocdSize;

  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  // Local file header
  let p = 0;
  view.setUint32(p, 0x04034b50, true); p += 4;
  view.setUint16(p, 20, true); p += 2; // version needed
  view.setUint16(p, 0, true); p += 2; // flags
  view.setUint16(p, 0, true); p += 2; // method 0 = STORE
  view.setUint16(p, 0, true); p += 2; // time
  view.setUint16(p, 0, true); p += 2; // date
  view.setUint32(p, crc, true); p += 4;
  view.setUint32(p, dataBytes.length, true); p += 4;
  view.setUint32(p, dataBytes.length, true); p += 4;
  view.setUint16(p, nameBytes.length, true); p += 2;
  view.setUint16(p, 0, true); p += 2; // extra len
  out.set(nameBytes, p); p += nameBytes.length;
  out.set(dataBytes, p); p += dataBytes.length;

  const cdOffset = p;
  // Central directory header
  view.setUint32(p, 0x02014b50, true); p += 4;
  view.setUint16(p, 20, true); p += 2; // version made by
  view.setUint16(p, 20, true); p += 2; // version needed
  view.setUint16(p, 0, true); p += 2; // flags
  view.setUint16(p, 0, true); p += 2; // method 0
  view.setUint16(p, 0, true); p += 2;
  view.setUint16(p, 0, true); p += 2;
  view.setUint32(p, crc, true); p += 4;
  view.setUint32(p, dataBytes.length, true); p += 4;
  view.setUint32(p, dataBytes.length, true); p += 4;
  view.setUint16(p, nameBytes.length, true); p += 2;
  view.setUint16(p, 0, true); p += 2;
  view.setUint16(p, 0, true); p += 2;
  view.setUint16(p, 0, true); p += 2;
  view.setUint16(p, 0, true); p += 2;
  view.setUint32(p, 0, true); p += 4;
  view.setUint32(p, 0, true); p += 4; // local header offset
  out.set(nameBytes, p); p += nameBytes.length;

  // End of central directory
  view.setUint32(p, 0x06054b50, true); p += 4;
  view.setUint16(p, 0, true); p += 2;
  view.setUint16(p, 0, true); p += 2;
  view.setUint16(p, 1, true); p += 2;
  view.setUint16(p, 1, true); p += 2;
  view.setUint32(p, cdHeaderSize, true); p += 4;
  view.setUint32(p, cdOffset, true); p += 4;
  view.setUint16(p, 0, true);

  return out;
}
