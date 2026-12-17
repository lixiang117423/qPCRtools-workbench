/**
 * Phase 3 (v2.3.0) 数值与语法交叉验证数据导出脚本
 * 输出 JSON 供独立 base-R (/opt/homebrew/bin/Rscript code/validation/compare_v23_phase3.R) 逐项比对
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  analyzePoissonAndVarPcr,
  buildMcmcQpcrScript,
  calculateExpression,
  calculateTwoGroupPower,
  computeTwoSampleTPower,
  createDemoWorkbenchProject,
} from '../index.js';

const outDir = path.resolve(process.cwd(), 'code/validation/results');
fs.mkdirSync(outDir, { recursive: true });

// 1. Poisson & varPCR 指标
const poissonCases = [
  { meanCopies: 3, efficiency: 1.0, nTechReps: 3, observedCqSd: 0.65, assayFloorCqSd: 0.05 },
  { meanCopies: 10, efficiency: 0.95, nTechReps: 4, observedCqSd: 0.42, assayFloorCqSd: 0.05 },
  { meanCopies: 50, efficiency: 0.9, nTechReps: 2, observedCqSd: 0.25, assayFloorCqSd: 0.04 },
].map((inp) => ({
  input: inp,
  output: analyzePoissonAndVarPcr(inp),
}));

// 2. 两独立样本 t 检验功效计算器（比对 R stats::power.t.test）
const powerCases = [
  { targetLog2Fc: 1.0, bioSdLog2: 0.5, alpha: 0.05, targetPower: 0.8 },
  { targetLog2Fc: 0.8, bioSdLog2: 0.5, alpha: 0.05, targetPower: 0.9 },
  { targetLog2Fc: 1.5, bioSdLog2: 0.6, alpha: 0.01, targetPower: 0.85 },
  { targetLog2Fc: 0.5, bioSdLog2: 0.4, alpha: 0.05, targetPower: 0.8 },
].map((inp) => ({
  input: inp,
  output: calculateTwoGroupPower(inp),
  powerAtN6: computeTwoSampleTPower(6, inp.targetLog2Fc / inp.bioSdLog2, inp.alpha),
}));

// 3. factorial_lmm_2x2 预设经 calculateExpression 端到端输出的 2-Way ANOVA 与 REML LMM
const project = createDemoWorkbenchProject('factorial_lmm_2x2');
const exprRes = calculateExpression(project.plates[0].wells, project.analysisConfig, project.geneLibrary);

// 4. 生成完整 MCMC.qpcr R 脚本并落盘供 R parse() 语法核验
const mcmcScript = buildMcmcQpcrScript({
  project,
  plate: project.plates[0],
  config: { modelType: 'informed', embedDataInline: true, includeBlockRandom: true },
});
const mcmcScriptPath = path.join(outDir, 'mcmc_qpcr_syntax_check.R');
fs.writeFileSync(mcmcScriptPath, mcmcScript, 'utf8');

const payload = {
  generatedAt: new Date().toISOString(),
  poissonCases,
  powerCases,
  factorialBioReps: exprRes.bioReps.map((b) => ({
    gene: b.gene,
    group: b.group,
    bioRep: b.bioRep,
    factor2: b.factor2 ?? '',
    blockId: b.blockId ?? '',
    statVal: b.deltaCt !== null ? -b.deltaCt : b.log2Expression,
  })),
  twoWayAnova: exprRes.twoWayAnova ?? {},
  lmmResults: exprRes.lmmResults ?? {},
};

const jsonPath = path.join(outDir, 'v23_phase3_validation.json');
fs.writeFileSync(jsonPath, JSON.stringify(payload, null, 2), 'utf8');
console.log(`Wrote ${jsonPath} and ${mcmcScriptPath}`);
