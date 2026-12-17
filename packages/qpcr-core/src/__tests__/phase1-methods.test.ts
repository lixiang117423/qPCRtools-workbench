import { describe, expect, it } from 'vitest';
import {
  applyInterRunCalibration,
  calculateExpression,
  calculateStandardCurves,
  createDemoWorkbenchProject,
  evaluateAssumptions,
  evaluateReferenceStability,
  imputeNonDetectsMnar,
  leveneTest,
  normalizeArrayCqMatrix,
  renderExpressionSvg,
  renderRefTransparencySvg,
  renderResidualDiagnosticsSvg,
  resolveGroupColors,
  runAncovaForGene,
  shapiroWilkTest,
  type AnalysisConfig,
  type PlateData,
  type WellRecord,
} from '../index.js';

function makeWell(partial: Partial<WellRecord> & { well: string; gene: string; group: string; bioRep: string; cq: number | null }): WellRecord {
  return {
    row: 0,
    col: 0,
    techRep: '1',
    role: 'unknown',
    ...partial,
  };
}

describe('Phase 1 (v2.1.0) Modern MIQE 2.0 Methods', () => {
  it('efficiency-aware reference stability includes Comparative ΔCt and responds to measured efficiencies', () => {
    const samples = [
      { group: 'Ctrl', bioRep: '1', gA: 20.0, gB: 21.0, gC: 22.0, gD: 19.0 },
      { group: 'Ctrl', bioRep: '2', gA: 21.0, gB: 22.2, gC: 23.0, gD: 21.5 },
      { group: 'Trt', bioRep: '1', gA: 22.0, gB: 23.4, gC: 24.0, gD: 24.0 },
      { group: 'Trt', bioRep: '2', gA: 23.0, gB: 24.6, gC: 25.0, gD: 20.2 },
    ];
    const wells: WellRecord[] = [];
    let idx = 1;
    for (const s of samples) {
      for (const [gene, cq] of [
        ['RefA', s.gA],
        ['RefB', s.gB],
        ['RefC', s.gC],
        ['UnstableD', s.gD],
      ] as const) {
        wells.push(makeWell({ well: `A${String(idx++).padStart(2, '0')}`, gene, group: s.group, bioRep: s.bioRep, cq }));
      }
    }

    const repNoEff = evaluateReferenceStability(wells, {}, { useEfficiency: false });
    const repEff = evaluateReferenceStability(
      wells,
      {
        RefA: { gene: 'RefA', amplificationFactor: 2.0, efficiency: 1.0, source: 'standard_curve' },
        RefB: { gene: 'RefB', amplificationFactor: 1.78, efficiency: 0.78, source: 'standard_curve' },
        RefC: { gene: 'RefC', amplificationFactor: 2.0, efficiency: 1.0, source: 'standard_curve' },
        UnstableD: { gene: 'UnstableD', amplificationFactor: 1.95, efficiency: 0.95, source: 'standard_curve' },
      },
      { useEfficiency: true }
    );

    expect(repNoEff.efficiencyAware).toBe(false);
    expect(repEff.efficiencyAware).toBe(true);
    expect(repEff.genes.every((g) => Number.isFinite(g.deltaCtMeanSd) && g.deltaCtRank >= 1)).toBe(true);
    expect(repEff.efficienciesUsed.RefB).toBeCloseTo(1.78, 6);
    // RefB 效率 1.78 导致 log2(1.78)*1.2 ≈ 0.998，与 RefA/RefC 高度协同，M 值显著低于忽略效率时
    const mNoEff = repNoEff.genes.find((g) => g.gene === 'RefB')!.geNormM;
    const mEff = repEff.genes.find((g) => g.gene === 'RefB')!.geNormM;
    expect(mEff).toBeLessThan(mNoEff);
  });

  it('WLS standard curve detects quadratic nonlinearity and reports LoD/LoQ', () => {
    const concs = [1, 10, 100, 1000, 10000];
    const wells: WellRecord[] = [];
    let idx = 1;
    for (const c of concs) {
      const log10c = Math.log10(c);
      // 线性基因（含异方差重复）
      const linCenter = 34 - 3.32 * log10c;
      const spread = c === 1 ? 0.35 : 0.05;
      for (const d of [-spread, 0, spread]) {
        wells.push(
          makeWell({
            well: `A${String(idx++).padStart(2, '0')}`,
            gene: 'LinearG',
            group: 'Std',
            bioRep: '1',
            role: 'standard',
            concentration: c,
            cq: linCenter + d,
          })
        );
      }
      // 明显二次弯曲基因
      const quadCenter = 34 - 3.32 * log10c + 0.38 * (log10c - 2) * (log10c - 2);
      for (const d of [-0.04, 0, 0.04]) {
        wells.push(
          makeWell({
            well: `B${String(idx++).padStart(2, '0')}`,
            gene: 'CurvedG',
            group: 'Std',
            bioRep: '1',
            role: 'standard',
            concentration: c,
            cq: quadCenter + d,
          })
        );
      }
    }
    // 增加一个更低浓度 0.1，其中 2/3 未检出，用于验证 LoD 判定
    for (const cq of [38.2, null, null]) {
      wells.push(
        makeWell({
          well: `C${String(idx++).padStart(2, '0')}`,
          gene: 'LinearG',
          group: 'Std',
          bioRep: '1',
          role: 'standard',
          concentration: 0.1,
          cq,
        })
      );
    }

    const curves = calculateStandardCurves(wells, {
      lowestConcen: 1,
      highestConcen: 10000,
      dilution: 10,
      byMean: false,
      regressionMode: 'wls',
    });

    const lin = curves.find((c) => c.gene === 'LinearG')!;
    const curved = curves.find((c) => c.gene === 'CurvedG')!;
    expect(lin.regressionMode).toBe('wls');
    expect(lin.quadraticPValue!).toBeGreaterThan(0.05);
    expect(curved.quadraticPValue!).toBeLessThan(0.001);
    expect(lin.lod).toBe(1);
    expect(lin.loqLow).toBe(1);
    expect(lin.loqHigh).toBe(10000);
    expect(lin.dynamicRangeLogs).toBeCloseTo(4, 6);
  });

  it('supports qBase/CNRQ (with Taylor SE), Common Base wΔCq, and multi-plate IRC calibration', () => {
    const makePlate = (plateId: string, shift: number, groups: Array<[string, string, number, number]>): PlateData => ({
      id: plateId,
      name: plateId,
      kind: 'expression',
      format: 96,
      instrument: 'generic_table',
      importedAt: '2026-12-17T00:00:00Z',
      wells: [
        // 共享 IRC 校准孔
        makeWell({ well: 'H01', gene: 'Actin', group: 'IRC', bioRep: '1', role: 'irc', sampleName: 'IRC_1', cq: 20.0 + shift }),
        makeWell({ well: 'H02', gene: 'Target1', group: 'IRC', bioRep: '1', role: 'irc', sampleName: 'IRC_1', cq: 24.0 + shift }),
        ...groups.flatMap(([grp, br, refCq, tgtCq], i) => [
          makeWell({ well: `A${String(i * 2 + 1).padStart(2, '0')}`, gene: 'Actin', group: grp, bioRep: br, techRep: '1', cq: refCq + shift }),
          makeWell({ well: `A${String(i * 2 + 2).padStart(2, '0')}`, gene: 'Actin', group: grp, bioRep: br, techRep: '2', cq: refCq + shift + 0.08 }),
          makeWell({ well: `B${String(i * 2 + 1).padStart(2, '0')}`, gene: 'Target1', group: grp, bioRep: br, techRep: '1', cq: tgtCq + shift }),
          makeWell({ well: `B${String(i * 2 + 2).padStart(2, '0')}`, gene: 'Target1', group: grp, bioRep: br, techRep: '2', cq: tgtCq + shift + 0.1 }),
        ]),
      ],
    });

    const p1 = makePlate('plate1', 0.0, [
      ['Ctrl', '1', 20.0, 25.0],
      ['Ctrl', '2', 20.2, 25.1],
      ['Ctrl', '3', 19.9, 24.9],
    ]);
    const p2 = makePlate('plate2', 0.8, [
      ['Trt', '1', 20.0, 23.0],
      ['Trt', '2', 20.1, 23.1],
      ['Trt', '3', 19.8, 22.9],
    ]);

    const irc = applyInterRunCalibration([p1, p2]);
    expect(irc.shifts.length).toBeGreaterThanOrEqual(2);
    // 消除 +0.8 偏移后，Trt 相对 Ctrl 恰好上调约 2 个循环（4 倍，当 E=2 时）
    const baseCfg: AnalysisConfig = {
      method: 'qbase_cnrq',
      referenceGenes: ['Actin'],
      controlGroup: 'Ctrl',
      statMethod: 'welch_t',
      statScale: 'log2_dct',
      pAdjustMethod: 'holm',
      alpha: 0.05,
      removeOutliers: false,
      techRepAggregation: 'mean',
      techRepSdThreshold: 0.5,
      undeterminedPolicy: 'omit',
      cycleCap: 40,
      useGeneLibraryEfficiency: true,
      rqpcrCalibrationMode: 'paired_by_biorep',
      enableIrcCalibration: true,
    };

    const lib = {
      Actin: { gene: 'Actin', amplificationFactor: 1.95, efficiency: 0.95, source: 'standard_curve' as const },
      Target1: { gene: 'Target1', amplificationFactor: 1.90, efficiency: 0.90, source: 'standard_curve' as const },
    };

    const cnrq = calculateExpression(p1.wells, baseCfg, lib, { allExpressionPlates: [p1, p2] });
    const trtCnrq = cnrq.summary.find((r) => r.group === 'Trt')!;
    // E_target = 1.90, ΔCq_target = 2.0, ΔCq_ref = 20.0333 - 19.9667 = 1/15 -> 1.90^2 / 1.95^(1/15) ≈ 3.452801
    expect(trtCnrq.geoMean!).toBeCloseTo(Math.pow(1.9, 2) / Math.pow(1.95, 1 / 15), 6);
    expect(cnrq.bioReps.every((b) => b.propagatedSe !== null && b.propagatedSe! > 0)).toBe(true);
    expect(cnrq.bioReps[0].techRepValues?.length).toBe(2);

    const wdct = calculateExpression(p1.wells, { ...baseCfg, method: 'common_base_wdct' }, lib, {
      allExpressionPlates: [p1, p2],
    });
    const trtWdct = wdct.summary.find((r) => r.group === 'Trt')!;
    expect(trtWdct.geoMean!).toBeCloseTo(trtCnrq.geoMean!, 6);
  });

  it('normalizes high-throughput arrays (global_mean, quantile, rank_invariant) and imputes MNAR non-detects deterministically', () => {
    const items = [
      { gene: 'G1', group: 'Ctrl', bioRep: '1', meanCq: 20, sdCq: 0.1, nTechReps: 2 },
      { gene: 'G2', group: 'Ctrl', bioRep: '1', meanCq: 24, sdCq: 0.1, nTechReps: 2 },
      { gene: 'G3', group: 'Ctrl', bioRep: '1', meanCq: 28, sdCq: 0.1, nTechReps: 2 },
      { gene: 'G1', group: 'Trt', bioRep: '1', meanCq: 22, sdCq: 0.1, nTechReps: 2 },
      { gene: 'G2', group: 'Trt', bioRep: '1', meanCq: 26, sdCq: 0.1, nTechReps: 2 },
      { gene: 'G3', group: 'Trt', bioRep: '1', meanCq: 30, sdCq: 0.1, nTechReps: 2 },
    ];
    const qNorm = normalizeArrayCqMatrix(items, 'quantile');
    const gNorm = normalizeArrayCqMatrix(items, 'global_mean');
    const rNorm = normalizeArrayCqMatrix(items, 'rank_invariant');
    // 样本 2 整体高 2 Cq，三种归一化后样本间偏移均应被消除（G1 归为 21）
    expect(qNorm.find((x) => x.gene === 'G1' && x.group === 'Trt')!.meanCq).toBeCloseTo(21, 10);
    expect(gNorm.find((x) => x.gene === 'G1' && x.group === 'Trt')!.meanCq).toBeCloseTo(21, 10);
    expect(rNorm.find((x) => x.gene === 'G1' && x.group === 'Trt')!.meanCq).toBeCloseTo(21, 10);

    // MNAR 多重插补确定性与避免坍缩验证
    const ndWells: WellRecord[] = [
      makeWell({ well: 'A01', gene: 'LowG', group: 'Ctrl', bioRep: '1', cq: 35.1 }),
      makeWell({ well: 'A02', gene: 'LowG', group: 'Ctrl', bioRep: '2', cq: null }),
      makeWell({ well: 'A03', gene: 'LowG', group: 'Trt', bioRep: '1', cq: null }),
      makeWell({ well: 'A04', gene: 'LowG', group: 'Trt', bioRep: '2', cq: null }),
    ];
    const cfg = createDemoWorkbenchProject('rice_stress').analysisConfig;
    const mi1 = imputeNonDetectsMnar(ndWells, { ...cfg, undeterminedPolicy: 'mnar_mi', mnarImputations: 10, mnarSeed: 202604 });
    const mi2 = imputeNonDetectsMnar(ndWells, { ...cfg, undeterminedPolicy: 'mnar_mi', mnarImputations: 10, mnarSeed: 202604 });
    expect(mi1.imputedWellsCount).toBe(3);
    expect(mi1.pooledWells[1].cq).toBeCloseTo(mi2.pooledWells[1].cq!, 12);
    expect(mi1.pooledWells[2].cq).toBeGreaterThanOrEqual(35.1);
    expect(mi1.pooledWells[2].cq).not.toBe(mi1.pooledWells[3].cq);
  });

  it('computes Shapiro-Wilk, Levene, ANCOVA (efficiency-mismatch invariant) and renders SuperPlots / Volcano / Diagnostics SVGs', () => {
    const sw = shapiroWilkTest([1.1, 1.4, 1.5, 1.8, 2.0, 2.3, 2.5, 2.9]);
    expect(sw.w).toBeGreaterThan(0.9);
    expect(sw.pValue).toBeGreaterThan(0.1);

    const lev = leveneTest([
      [10, 10.1, 9.9, 10.2],
      [10, 14, 6, 15],
    ]);
    expect(lev.pValue).toBeLessThan(0.05);

    const chk = evaluateAssumptions('G1', [
      { group: 'Ctrl', values: [1, 1.1, 0.9, 1.05] },
      { group: 'Trt', values: [1, 1, 1, 50] },
    ]);
    expect(chk.allNormal).toBe(false);
    expect(chk.recommendedMethod).toBe('wilcoxon');

    const ancova = runAncovaForGene({
      gene: 'G1',
      controlGroup: 'Ctrl',
      groups: ['Ctrl', 'Trt'],
      alpha: 0.05,
      pAdjustMethod: 'holm',
      rows: [
        { group: 'Ctrl', bioRep: '1', targetCq: 25.0, refCq: 20.0 },
        { group: 'Ctrl', bioRep: '2', targetCq: 26.2, refCq: 21.0 },
        { group: 'Ctrl', bioRep: '3', targetCq: 24.1, refCq: 19.2 },
        { group: 'Ctrl', bioRep: '4', targetCq: 25.5, refCq: 20.4 },
        { group: 'Trt', bioRep: '1', targetCq: 22.0, refCq: 20.1 },
        { group: 'Trt', bioRep: '2', targetCq: 23.1, refCq: 21.0 },
        { group: 'Trt', bioRep: '3', targetCq: 21.2, refCq: 19.3 },
        { group: 'Trt', bioRep: '4', targetCq: 22.4, refCq: 20.4 },
      ],
    });
    expect(ancova).not.toBeNull();
    expect(ancova!.diagnostics.overallGroupP).toBeLessThan(0.001);
    expect(ancova!.diagnostics.residuals.length).toBe(8);

    const diagSvg = renderResidualDiagnosticsSvg(ancova!.diagnostics);
    expect(diagSvg).toContain('Normal Q-Q');
    expect(diagSvg).toContain('Scale-Location');

    // 验证新图表渲染无报错且含预期语义标签
    const demo = createDemoWorkbenchProject('rice_stress');
    const exprPlate = demo.plates.find((p) => p.kind === 'expression')!;
    const res = calculateExpression(exprPlate.wells, { ...demo.analysisConfig, statMethod: 'ancova' }, demo.geneLibrary);
    expect(res.ancovaDiagnostics).toBeDefined();

    const spSvg = renderExpressionSvg(res, { ...demo.chartStyle, chartType: 'superplot', yScale: 'log2', log2FoldLabels: true });
    expect(spSvg).toContain('data-superplot-biorep');
    expect(spSvg).toContain('data-superplot-tech');

    const vspSvg = renderExpressionSvg(res, { ...demo.chartStyle, chartType: 'violin_superplot' });
    expect(vspSvg).toContain('<polygon');

    const volcSvg = renderExpressionSvg(res, { ...demo.chartStyle, chartType: 'volcano', title: '' });
    expect(volcSvg).toContain('Volcano Plot');
    expect(volcSvg).toContain('-log10(Adjusted P)');

    const colors = resolveGroupColors(['CK', 'Salt'], 'CK', 'okabe_ito');
    const refSvg = renderRefTransparencySvg(exprPlate.wells, res.referenceGenesUsed, res.controlGroupUsed, demo.chartStyle, colors);
    expect(refSvg).toContain('[REF]');
  });
});
