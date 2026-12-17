import fs from 'node:fs';
import path from 'node:path';
import { createDemoWorkbenchProject } from './examples.js';
import { rowsToCsv } from '../export/csv-export.js';
import type { PlateData } from '../types/index.js';

const repoRoot = path.resolve(import.meta.dirname, '../../../..');
const dir96 = path.join(repoRoot, 'examples', '96_well');
const dir384 = path.join(repoRoot, 'examples', '384_well');
fs.mkdirSync(dir96, { recursive: true });
fs.mkdirSync(dir384, { recursive: true });

function plateToLongCsv(plate: PlateData): string {
  const headers = ['Well', 'Gene', 'Group', 'BioRep', 'TechRep', 'Role', 'Cq', 'Conc', 'Eff'];
  return rowsToCsv(
    headers,
    plate.wells.map((w) => ({
      Well: w.well,
      Gene: w.gene,
      Group: w.group,
      BioRep: w.bioRep,
      TechRep: w.techRep,
      Role: w.role,
      Cq: w.cq ?? 'Undetermined',
      Conc: w.concentration ?? '',
      Eff: w.efficiency ?? '',
    }))
  );
}

function plateToMatrixCsv(plate: PlateData): string {
  const rows = plate.format === 384 ? 16 : 8;
  const cols = plate.format === 384 ? 24 : 12;
  const ROW_LETTERS = 'ABCDEFGHIJKLMNOP';
  const map = new Map(plate.wells.map((w) => [`${w.row}_${w.col}`, w]));
  const lines: string[] = [`,${Array.from({ length: cols }, (_, i) => i + 1).join(',')}`];
  for (let r = 0; r < rows; r += 1) {
    const cells: string[] = [ROW_LETTERS[r]];
    for (let c = 0; c < cols; c += 1) {
      const w = map.get(`${r}_${c}`);
      cells.push(w ? (w.cq !== null ? w.cq.toFixed(3) : 'Undetermined') : '');
    }
    lines.push(cells.join(','));
  }
  return `${lines.join('\n')}\n`;
}

// ---------- 96-well demos ----------
const riceProj = createDemoWorkbenchProject('rice_stress');
const riceExp = riceProj.plates.find((p) => p.kind === 'expression')!;
const riceSc = riceProj.plates.find((p) => p.kind === 'standard_curve')!;
fs.writeFileSync(path.join(dir96, '01_rice_defense_expression_96well.csv'), plateToLongCsv(riceExp), 'utf8');
fs.writeFileSync(path.join(dir96, '02_rice_defense_stdcurve_96well.csv'), plateToLongCsv(riceSc), 'utf8');

// Bio-Rad CFX96 原始导出格式
const ddctProj = createDemoWorkbenchProject('classic_ddct');
const ddctPlate = ddctProj.plates[0];
const cfxLines = [
  'Bio-Rad CFX96 Real-Time System',
  'Run Date,2026-12-17',
  'Well,Fluor,Target,Content,Sample,BioRep,TechRep,Cq',
  ...ddctPlate.wells.map(
    (w) => `${w.well},SYBR,${w.gene},Unkn,${w.group},${w.bioRep},${w.techRep},${w.cq ?? 'NaN'}`
  ),
];
fs.writeFileSync(path.join(dir96, '03_biorad_cfx96_timecourse.csv'), `${cfxLines.join('\n')}\n`, 'utf8');
fs.writeFileSync(path.join(dir96, '04_96well_cq_matrix_8x12.csv'), plateToMatrixCsv(riceExp), 'utf8');

// ---------- 384-well demos ----------
const screenProj = createDemoWorkbenchProject('high_throughput_384');
const screenExp = screenProj.plates.find((p) => p.kind === 'expression')!;
const screenSc = screenProj.plates.find((p) => p.kind === 'standard_curve')!;

const qsExpLines = [
  '* Block Type = 384-Well Block',
  '* Instrument Name = QuantStudio 7 Flex',
  'Well Position\tSample Name\tTarget Name\tTask\tBioRep\tTechRep\tCT',
  ...screenExp.wells.map((w) => {
    const task = w.role === 'ntc' ? 'NTC' : w.role === 'no_rt' ? '-RT' : w.role === 'positive_ctrl' ? 'POS' : 'UNKNOWN';
    return `${w.well}\t${w.group}\t${w.gene}\t${task}\t${w.bioRep}\t${w.techRep}\t${w.cq ?? 'Undetermined'}`;
  }),
];
fs.writeFileSync(path.join(dir384, '01_quantstudio384_pathway_expression.tsv'), `${qsExpLines.join('\n')}\n`, 'utf8');

const qsScLines = [
  '* Block Type = 384-Well Block',
  '* Instrument Name = QuantStudio 7 Flex',
  'Well Position\tSample Name\tTarget Name\tTask\tQuantity\tCT',
  ...screenSc.wells.map(
    (w) => `${w.well}\tStandard\t${w.gene}\tSTANDARD\t${w.concentration ?? ''}\t${w.cq ?? 'Undetermined'}`
  ),
];
fs.writeFileSync(path.join(dir384, '02_quantstudio384_pathway_stdcurve.tsv'), `${qsScLines.join('\n')}\n`, 'utf8');

const quadProj = createDemoWorkbenchProject('quadrant_384');
const quadPlate = quadProj.plates[0];
fs.writeFileSync(path.join(dir384, '03_quadrant_4x96_full_384well.csv'), plateToLongCsv(quadPlate), 'utf8');
fs.writeFileSync(path.join(dir384, '04_384well_cq_matrix_16x24.csv'), plateToMatrixCsv(quadPlate), 'utf8');

// ---------- README ----------
const readme = `# qPCRtools Workbench v2.0 — Demo Datasets (96-Well & 384-Well)

All files below can be dragged directly into **Import** in qPCRtools Workbench v2.0.

## 96-Well Plate Demos (\`examples/96_well/\`)

| File | Format / Instrument | Description |
| --- | --- | --- |
| \`01_rice_defense_expression_96well.csv\` | Generic Long Table (96-well) | 62 wells: 2 references (*OsUBQ*, *OsActin*) + 3 targets (*OsWRKY45*, *OsPR1a*, *OsNAC4*) + 2 NTC wells |
| \`02_rice_defense_stdcurve_96well.csv\` | Generic Long Table (96-well) | 40 wells: 4 genes × 5 four-fold dilutions (16–4096), including intentional low-R² QC case (\`Gene1_LowR2\`) |
| \`03_biorad_cfx96_timecourse.csv\` | **Bio-Rad CFX96** raw export | 36 wells: 0h / 24h / 48h time-course (*Beta Actin* + *fos-glo-myc*) matching base-R reference validation |
| \`04_96well_cq_matrix_8x12.csv\` | **8×12 Plate Matrix** | Raw Cq matrix suitable for direct paste/upload testing |

## 384-Well Plate Demos (\`examples/384_well/\`)

| File | Format / Instrument | Description |
| --- | --- | --- |
| \`01_quantstudio384_pathway_expression.tsv\` | **ABI QuantStudio 384** raw TSV | 324 wells across rows A–P: 2 references (*Actin*, *GAPDH*) + 10 targets × 4 treatments + NTC/-RT/low-copy controls + outlier at \`C06\` |
| \`02_quantstudio384_pathway_stdcurve.tsv\` | **ABI QuantStudio 384** raw TSV | 120 wells: 12 genes × 5 four-fold dilutions (16–4096), with \`VEGFA\` (~84% efficiency) triggering MIQE efficiency warning |
| \`03_quadrant_4x96_full_384well.csv\` | Full **384/384** Interleaved 4×96 | Four 96-well sub-plates interleaved into Q1 (\`0h\`), Q2 (\`6h\`), Q3 (\`12h\`), Q4 (\`24h\`); 8 genes × 4 BioRep × 3 TechRep |
| \`04_384well_cq_matrix_16x24.csv\` | **16×24 Plate Matrix** | Full 16×24 Cq matrix suitable for direct paste/upload testing |
`;
fs.writeFileSync(path.join(repoRoot, 'examples', 'README.md'), readme, 'utf8');
console.log('Generated 96-well and 384-well demo datasets in examples/');
