import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyMeltDeconvolution,
  computeCurveDerivatives,
  computeCy0FromRichards,
  computeLimitingComponentNcopy,
  detectHookEffect,
  runRandomInterceptLmm,
  runTwoWayAnova,
} from '../index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const repoRoot = resolve(__dirname, '../../../../');
const outPath = resolve(repoRoot, 'code/validation/results/phase2_ts_output.json');

// 1. 5 点 Savitzky-Golay 导数与 TD0
const cycles = Array.from({ length: 45 }, (_, i) => i + 1);
const flu = cycles.map((c) => 150 + 3800 / (1 + Math.exp(-0.65 * (c - 24.7))));
const deriv = computeCurveDerivatives(cycles, flu);

// 2. Cy0 闭式公式
const richardsSample = { fBase: 150, fMax: 3950, cMid: 24.7, slope: 0.65, asym: 1.35, rSquared: 0.9999 };
const cy0 = computeCy0FromRichards(richardsSample);

// 3. hookreg 尾端单侧 t 检验
const fluHook = cycles.map((c, idx) => (c > 30 ? flu[idx] - 50 * (c - 30) + ((idx % 3) - 1) * 4 : flu[idx]));
const hook = detectHookEffect(cycles, fluHook, deriv.fdm);

// 4. 熔解峰面积剥离与 Ncopy
const meltDec = applyMeltDeconvolution(24.35, 2.4e-5, 1.92, 0.72);
const ncopy = computeLimitingComponentNcopy(2.4e-5, 3800, {
  enabled: true,
  componentType: 'primer',
  concentrationMolar: 2e-7,
  reactionVolumeUl: 20,
  ampliconLengthBp: 150,
});

// 5. 双因素 2-way ANOVA
const rows2w = [
  { factor1: 'WT', factor2: '0h', value: 1.05 },
  { factor1: 'WT', factor2: '0h', value: 1.18 },
  { factor1: 'WT', factor2: '0h', value: 0.92 },
  { factor1: 'WT', factor2: '6h', value: 4.25 },
  { factor1: 'WT', factor2: '6h', value: 3.88 },
  { factor1: 'WT', factor2: '6h', value: 4.10 },
  { factor1: 'Mut', factor2: '0h', value: 1.02 },
  { factor1: 'Mut', factor2: '0h', value: 1.24 },
  { factor1: 'Mut', factor2: '0h', value: 0.85 },
  { factor1: 'Mut', factor2: '6h', value: 1.62 },
  { factor1: 'Mut', factor2: '6h', value: 1.44 },
  { factor1: 'Mut', factor2: '6h', value: 1.55 },
];
const tw = runTwoWayAnova({ gene: 'G1', rows: rows2w })!;

// 6. 随机截距 REML LMM
const lmmRows = [
  { group: 'Ctrl', block: 'B1', value: 10.1 },
  { group: 'Trt1', block: 'B1', value: 12.4 },
  { group: 'Trt2', block: 'B1', value: 14.2 },
  { group: 'Ctrl', block: 'B2', value: 13.0 },
  { group: 'Trt1', block: 'B2', value: 15.1 },
  { group: 'Trt2', block: 'B2', value: 16.8 },
  { group: 'Ctrl', block: 'B3', value: 8.3 },
  { group: 'Trt1', block: 'B3', value: 10.6 },
  { group: 'Trt2', block: 'B3', value: 12.1 },
  { group: 'Ctrl', block: 'B4', value: 15.2 },
  { group: 'Trt1', block: 'B4', value: 17.3 },
  { group: 'Trt2', block: 'B4', value: 19.5 },
];
const lmm = runRandomInterceptLmm({ gene: 'G1', rows: lmmRows, controlGroup: 'Ctrl' })!;

const payload = {
  cycles,
  flu,
  deriv: { d1_24: deriv.d1[23], d2_22: deriv.d2[21], d3_22: deriv.d3[21], fdm: deriv.fdm, sdm: deriv.sdm, td0: deriv.td0 },
  richardsSample,
  cy0,
  fluHook,
  hook,
  meltDec,
  ncopy,
  rows2w,
  tw,
  lmmRows,
  lmm,
};

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8');
console.log(`Wrote Phase 2 TS validation output to ${outPath}`);
