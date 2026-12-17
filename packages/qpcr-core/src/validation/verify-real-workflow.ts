import fs from 'node:fs';
import path from 'node:path';
import {
  buildAnalysisRecordText,
  buildExcelWorkbookBytes,
  buildHtmlReport,
  buildReproducibleRScript,
  calculateExpression,
  calculateStandardCurves,
  createDefaultAnalysisConfig,
  createDefaultChartStyle,
  evaluateReferenceStability,
  mergeClassicQpcrTables,
  renderExpressionSvg,
  renderStandardCurveSvg,
  runMiqeDiagnostics,
  type QpcrProject,
} from '../index.js';

const repoRoot = path.resolve(import.meta.dirname, '../../../..');
const rwDir = path.join(repoRoot, 'code', 'examples', 'real_workflow');
const outDir = path.resolve(process.cwd(), 'validation/results/real_workflow_out');
fs.mkdirSync(outDir, { recursive: true });

const scPlate = mergeClassicQpcrTables(
  fs.readFileSync(path.join(rwDir, '01_standard_curve_cq.csv'), 'utf8'),
  fs.readFileSync(path.join(rwDir, '01_standard_curve_concentration.csv'), 'utf8'),
  'standard_curve',
  'RealWorkflow_StandardCurve'
);

const expPlate = mergeClassicQpcrTables(
  fs.readFileSync(path.join(rwDir, '02_group_cq.csv'), 'utf8'),
  fs.readFileSync(path.join(rwDir, '02_group_design.csv'), 'utf8'),
  'expression',
  'RealWorkflow_Expression'
);

const curves = calculateStandardCurves(scPlate.wells, {
  lowestConcen: 4,
  highestConcen: 4096,
  dilution: 4,
  byMean: true,
});

const cfg = {
  ...createDefaultAnalysisConfig(),
  method: 'rqpcr' as const,
  referenceGenes: ['OsUBQ'],
  controlGroup: 'CK',
  statMethod: 'welch_t' as const,
  statScale: 'linear' as const,
  pAdjustMethod: 'holm' as const,
  useGeneLibraryEfficiency: false,
};

const exprRes = calculateExpression(expPlate.wells, cfg);
const refStab = evaluateReferenceStability(expPlate.wells);
const diags = runMiqeDiagnostics({
  expressionPlate: expPlate,
  standardCurvePlate: scPlate,
  standardCurves: curves,
  analysisConfig: cfg,
  expressionResult: exprRes,
});

const proj: QpcrProject = {
  schemaVersion: '2.0.0',
  id: 'real_workflow_v2',
  name: 'Real-Data End-to-End Workflow (Li et al. 2022)',
  description: 'Verified dual-plate RT-qPCR workflow',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  plates: [expPlate, scPlate],
  activeExpressionPlateId: expPlate.id,
  activeStandardCurvePlateId: scPlate.id,
  geneLibrary: {},
  standardCurveConfig: { plateId: scPlate.id, lowestConcen: 4, highestConcen: 4096, dilution: 4, byMean: true },
  analysisConfig: cfg,
  chartStyle: { ...createDefaultChartStyle(), title: 'Real-Data Expression (RqPCR)' },
  notes: '',
  snapshots: [],
};

const exprSvg = renderExpressionSvg(exprRes, proj.chartStyle);
const scSvg = renderStandardCurveSvg(curves, 16, 10);
const html = buildHtmlReport({
  project: proj,
  expressionPlate: expPlate,
  expressionResult: exprRes,
  standardCurves: curves,
  diagnostics: diags,
});
const recordTxt = buildAnalysisRecordText({
  project: proj,
  expressionPlate: expPlate,
  expressionResult: exprRes,
  standardCurves: curves,
  diagnostics: diags,
});
const rScript = buildReproducibleRScript(proj);
const xlsxBytes = await buildExcelWorkbookBytes({
  project: proj,
  expressionPlate: expPlate,
  expressionResult: exprRes,
  standardCurves: curves,
  refStability: refStab,
  diagnostics: diags,
});

fs.writeFileSync(path.join(outDir, 'expression.svg'), exprSvg, 'utf8');
fs.writeFileSync(path.join(outDir, 'standard_curves.svg'), scSvg, 'utf8');
fs.writeFileSync(path.join(outDir, 'report.html'), html, 'utf8');
fs.writeFileSync(path.join(outDir, 'analysis_record.txt'), recordTxt, 'utf8');
fs.writeFileSync(path.join(outDir, 'reproduce.R'), rScript, 'utf8');
fs.writeFileSync(path.join(outDir, 'results.xlsx'), xlsxBytes);

const gene1 = curves.find((c) => c.gene === 'Gene1');
if (!gene1 || gene1.passR2) throw new Error('Expected Gene1 to fail R² QC');
if (exprRes.summary.length !== 10) throw new Error(`Expected 10 summary rows, got ${exprRes.summary.length}`);
if (xlsxBytes.byteLength < 6000) throw new Error('Excel output unexpectedly small');

console.log(
  `V2-REAL-WORKFLOW PASS: curves=${curves.length}, summary=${exprRes.summary.length}, diagnostics=${diags.length}, xlsx=${xlsxBytes.byteLength}B`
);
