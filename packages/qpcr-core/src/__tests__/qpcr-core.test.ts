import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEMO_PRESET_CATALOG,
  adjustPValues,
  buildAnalysisRecordText,
  buildExcelWorkbookBytes,
  buildHtmlReport,
  buildReproducibleRScript,
  calculateExpression,
  calculateStandardCurves,
  createDefaultAnalysisConfig,
  createDemoWorkbenchProject,
  detectIqrOutliers,
  dunnettTest,
  evaluateReferenceStability,
  generateLetterGroups,
  kruskalWallisDunn,
  oneWayAnova,
  parseInstrumentText,
  renderExpressionSvg,
  renderPlateHeatmapSvg,
  renderStandardCurveSvg,
  runMiqeDiagnostics,
  serializeProject,
  deserializeProject,
  tTest,
  tukeyHSD,
  wilcoxonTest,
} from '../index.js';

describe('@qpcrtools/core statistical engine', () => {
  it('computes exact Wilcoxon p-value for small samples (3 vs 3 completely separated = 0.1)', () => {
    const res = wilcoxonTest([1, 2, 3], [4, 5, 6]);
    expect(res.pValue).toBeCloseTo(0.1, 10);
  });

  it('computes exact Wilcoxon p-value with ties matching R >= 4.2', () => {
    const res = wilcoxonTest([1, 2, 2], [2, 3, 4]);
    expect(res.pValue).toBeGreaterThan(0.1);
    expect(res.pValue).toBeLessThan(0.5);
  });

  it('computes Welch t-test and multiple-comparison adjustments (Holm, BH, Bonferroni)', () => {
    const res = tTest([10.2, 10.5, 10.1, 10.4], [8.0, 8.3, 8.1, 8.2], false);
    expect(res.pValue).toBeLessThan(1e-4);
    expect(res.df).toBeGreaterThan(4);

    const rawP = [0.004, 0.02, 0.04, 0.25];
    expect(adjustPValues(rawP, 'holm')).toEqual([0.016, 0.06, 0.08, 0.25]);
    expect(adjustPValues(rawP, 'bonferroni')).toEqual([0.016, 0.08, 0.16, 1]);
    const bh = adjustPValues(rawP, 'bh');
    expect(bh[0]).toBeCloseTo(0.016, 10);
    expect(bh[1]).toBeCloseTo(0.04, 10);
    expect(bh[2]).toBeCloseTo(0.0533333333, 8);
  });

  it('computes ANOVA, Tukey HSD studentized range, CLD letters, Dunnett, and Kruskal-Wallis', () => {
    const groups = [
      [1.0, 1.1, 0.9, 1.05],
      [2.5, 2.7, 2.6, 2.55],
      [5.0, 5.2, 4.9, 5.1],
    ];
    const names = ['Ctrl', 'Low', 'High'];
    const anova = oneWayAnova(groups);
    expect(anova.pValue).toBeLessThan(1e-6);

    const tukey = tukeyHSD(groups, names);
    expect(tukey).toHaveLength(3);
    for (const pair of tukey) expect(pair.pValue).toBeLessThan(0.001);

    const letters = generateLetterGroups({ Ctrl: 1.01, Low: 2.59, High: 5.05 }, tukey);
    expect(letters.High).toBe('a');
    expect(letters.Low).toBe('b');
    expect(letters.Ctrl).toBe('c');

    const dunnett = dunnettTest(groups, names, 0);
    expect(dunnett).toHaveLength(2);
    expect(dunnett[0].pValue).toBeLessThan(0.001);

    const kw = kruskalWallisDunn(groups, names, 'holm');
    expect(kw.pValue).toBeLessThan(0.01);
    expect(kw.dunnPairs).toHaveLength(3);
  });

  it('detects IQR outliers using R type-7 quantiles', () => {
    const res = detectIqrOutliers([1.0, 1.1, 1.05, 1.12, 9.5]);
    expect(res.removedIndices).toEqual([4]);
  });
});

describe('@qpcrtools/core parsers, quantification, QC & exports', () => {
  it('parses ABI QuantStudio, Bio-Rad CFX, and 96-well plate matrices', () => {
    const abiText = [
      '* Block Type = 96-Well',
      'Well Position\tSample Name\tTarget Name\tTask\tCT',
      'A1\tCK_1\tOsUBQ\tUNKNOWN\t19.2',
      'A2\tNTC\tOsUBQ\tNTC\tUndetermined',
    ].join('\n');
    const abi = parseInstrumentText(abiText);
    expect(abi.instrument).toBe('abi_quantstudio');
    expect(abi.wells).toHaveLength(2);
    expect(abi.wells[0].well).toBe('A01');
    expect(abi.wells[0].cq).toBeCloseTo(19.2, 6);
    expect(abi.wells[1].role).toBe('ntc');
    expect(abi.wells[1].cq).toBeNull();

    const matrixText = [
      ',1,2,3,4',
      'A,18.1,18.2,20.1,20.2',
      'B,19.1,19.2,21.1,21.2',
    ].join('\n');
    const mat = parseInstrumentText(matrixText);
    expect(mat.instrument).toBe('plate_matrix');
    expect(mat.wells).toHaveLength(8);
  });

  it('runs end-to-end demo project: standard curves, ref stability, Pfaffl, CalExpCurve, QC, SVG/XLSX/HTML', async () => {
    const proj = createDemoWorkbenchProject('rice_stress');
    const expPlate = proj.plates.find((p) => p.id === proj.activeExpressionPlateId)!;
    const scPlate = proj.plates.find((p) => p.id === proj.activeStandardCurvePlateId)!;

    const curves = calculateStandardCurves(scPlate.wells, proj.standardCurveConfig);
    expect(curves).toHaveLength(4);
    const badCurve = curves.find((c) => c.gene === 'Gene1_LowR2')!;
    expect(badCurve.passR2).toBe(false);

    // 同步标曲参数到基因库，测试 CalExpCurve 绝对定量
    for (const c of curves) {
      proj.geneLibrary[c.gene] = {
        gene: c.gene,
        amplificationFactor: c.amplificationFactor,
        efficiency: c.efficiency,
        slope: c.slope,
        intercept: c.intercept,
        rSquared: c.rSquared,
        minCq: c.minCq,
        maxCq: c.maxCq,
        dilution: c.dilution,
        source: 'standard_curve',
      };
    }

    const refReport = evaluateReferenceStability(expPlate.wells);
    expect(refReport.genes.length).toBeGreaterThanOrEqual(5);
    expect(refReport.recommendedPair).toHaveLength(2);

    const pfafflRes = calculateExpression(expPlate.wells, proj.analysisConfig, proj.geneLibrary);
    expect(pfafflRes.summary.length).toBeGreaterThan(0);
    expect(pfafflRes.referenceGenesUsed).toEqual(['OsUBQ', 'OsActin']);

    const absRes = calculateExpression(
      expPlate.wells,
      { ...createDefaultAnalysisConfig(), method: 'standard_curve_abs' },
      proj.geneLibrary
    );
    expect(absRes.bioReps.length).toBeGreaterThan(0);

    const diags = runMiqeDiagnostics({
      expressionPlate: expPlate,
      standardCurvePlate: scPlate,
      standardCurves: curves,
      analysisConfig: proj.analysisConfig,
      expressionResult: pfafflRes,
    });
    expect(diags.some((d) => d.code === 'SC_LOW_R2')).toBe(true);

    // 导出验证
    const exprSvg = renderExpressionSvg(pfafflRes, proj.chartStyle);
    expect(exprSvg).toContain('<svg');
    expect(exprSvg).toContain('OsWRKY45');
    expect(renderStandardCurveSvg(curves)).toContain('<svg');
    expect(renderPlateHeatmapSvg(expPlate)).toContain('<svg');

    const xlsxBytes = await buildExcelWorkbookBytes({
      project: proj,
      expressionPlate: expPlate,
      expressionResult: pfafflRes,
      standardCurves: curves,
      refStability: refReport,
      diagnostics: diags,
    });
    expect(xlsxBytes.byteLength).toBeGreaterThan(5000);

    const html = buildHtmlReport({
      project: proj,
      expressionPlate: expPlate,
      expressionResult: pfafflRes,
      standardCurves: curves,
      diagnostics: diags,
    });
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('qPCRtools Workbench v2.5.0');

    expect(buildAnalysisRecordText({
      project: proj,
      expressionPlate: expPlate,
      expressionResult: pfafflRes,
      standardCurves: curves,
      diagnostics: diags,
    })).toContain('Reproducible Analysis Record');
    expect(buildReproducibleRScript(proj)).toContain('library(ggplot2)');

    // 工程序列化往返
    const roundTrip = deserializeProject(serializeProject(proj));
    expect(roundTrip.name).toBe(proj.name);
    expect(roundTrip.plates).toHaveLength(2);
  });

  it('handles 384-well plates: numeric well IDs, >96 auto-mapping, 12-gene screening & rotated SVG', async () => {
    // 1. 纯数字孔号 1..384 解析
    const numRows = ['Well,Gene,Group,BioRep,TechRep,Cq'];
    for (let i = 1; i <= 120; i += 1) {
      numRows.push(`${i},GeneA,Ctrl,1,1,${(20 + (i % 5) * 0.1).toFixed(2)}`);
    }
    const parsedNum = parseInstrumentText(numRows.join('\n'));
    expect(parsedNum.wells).toHaveLength(120);
    expect(parsedNum.wells[0].well).toBe('A01');
    expect(parsedNum.wells[23].well).toBe('A24');
    expect(parsedNum.wells[24].well).toBe('B01');

    // 2. 内置 384 孔板高通量工程全流程
    const proj384 = createDemoWorkbenchProject('high_throughput_384');
    const plate384 = proj384.plates[0];
    expect(plate384.format).toBe(384);
    expect(plate384.wells.length).toBeGreaterThan(300);

    const res384 = calculateExpression(plate384.wells, proj384.analysisConfig);
    expect(res384.summary).toHaveLength(40); // 10 target genes × 4 groups
    const diags384 = runMiqeDiagnostics({
      expressionPlate: plate384,
      standardCurvePlate: null,
      standardCurves: [],
      analysisConfig: proj384.analysisConfig,
      expressionResult: res384,
    });
    expect(diags384.some((d) => d.code === 'HIGH_TECH_REP_SD')).toBe(true);

    const svg384 = renderExpressionSvg(res384, proj384.chartStyle);
    expect(svg384).toContain('rotate(-35');
    const heatmap384 = renderPlateHeatmapSvg(plate384);
    expect(heatmap384).toContain('384-well Cq Map');
    const scPlate384 = proj384.plates.find((p) => p.kind === 'standard_curve')!;
    const curves384 = calculateStandardCurves(scPlate384.wells, proj384.standardCurveConfig);
    expect(curves384).toHaveLength(12);
    expect(curves384.find((c) => c.gene === 'VEGFA')?.passEfficiency).toBe(false);
  });

  it('validates all built-in 96/384 presets and all 8 standalone demo files in examples/', () => {
    expect(DEMO_PRESET_CATALOG.filter((d) => d.format === 96)).toHaveLength(4);
    expect(DEMO_PRESET_CATALOG.filter((d) => d.format === 384)).toHaveLength(2);

    // 384/384 满板四象限预设校验
    const quad = createDemoWorkbenchProject('quadrant_384');
    const qPlate = quad.plates[0];
    expect(qPlate.format).toBe(384);
    expect(qPlate.wells).toHaveLength(384);
    const q1 = qPlate.wells.filter((w) => w.row % 2 === 0 && w.col % 2 === 0);
    const q2 = qPlate.wells.filter((w) => w.row % 2 === 0 && w.col % 2 === 1);
    const q3 = qPlate.wells.filter((w) => w.row % 2 === 1 && w.col % 2 === 0);
    const q4 = qPlate.wells.filter((w) => w.row % 2 === 1 && w.col % 2 === 1);
    expect(q1).toHaveLength(96);
    expect(q2).toHaveLength(96);
    expect(q3).toHaveLength(96);
    expect(q4).toHaveLength(96);
    expect(q1.every((w) => w.group === '0h')).toBe(true);
    expect(q4.every((w) => w.group === '24h')).toBe(true);

    const quadRes = calculateExpression(qPlate.wells, quad.analysisConfig);
    expect(quadRes.summary).toHaveLength(24); // 6 targets × 4 timepoints

    // 验证磁盘上的 8 个独立实体 Demo 文件均可自动无损解析
    const repoRoot = path.resolve(import.meta.dirname, '../../../..');
    const checks: Array<{ rel: string; expectedInstrument: string; minWells: number }> = [
      { rel: 'examples/96_well/01_rice_defense_expression_96well.csv', expectedInstrument: 'generic_table', minWells: 60 },
      { rel: 'examples/96_well/02_rice_defense_stdcurve_96well.csv', expectedInstrument: 'generic_table', minWells: 40 },
      { rel: 'examples/96_well/03_biorad_cfx96_timecourse.csv', expectedInstrument: 'biorad_cfx', minWells: 36 },
      { rel: 'examples/96_well/04_96well_cq_matrix_8x12.csv', expectedInstrument: 'plate_matrix', minWells: 60 },
      { rel: 'examples/384_well/01_quantstudio384_pathway_expression.tsv', expectedInstrument: 'abi_quantstudio', minWells: 320 },
      { rel: 'examples/384_well/02_quantstudio384_pathway_stdcurve.tsv', expectedInstrument: 'abi_quantstudio', minWells: 120 },
      { rel: 'examples/384_well/03_quadrant_4x96_full_384well.csv', expectedInstrument: 'generic_table', minWells: 384 },
      { rel: 'examples/384_well/04_384well_cq_matrix_16x24.csv', expectedInstrument: 'plate_matrix', minWells: 384 },
    ];
    for (const c of checks) {
      const content = fs.readFileSync(path.join(repoRoot, c.rel), 'utf8');
      const parsed = parseInstrumentText(content);
      expect(parsed.instrument, c.rel).toBe(c.expectedInstrument);
      expect(parsed.wells.length, c.rel).toBeGreaterThanOrEqual(c.minWells);
    }
  });
});
