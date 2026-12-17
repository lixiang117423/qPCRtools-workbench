import { describe, expect, it } from 'vitest';
import {
  analyzeMeltCurve,
  analyzePlateKinetics,
  applyMeltDeconvolution,
  computeCurveDerivatives,
  computeCy0FromRichards,
  computeLimitingComponentNcopy,
  createDemoWorkbenchProject,
  detectHookEffect,
  exportRdmlZipBytes,
  exportRdesTsv,
  fitRichards5P,
  parseRdmlBytes,
  parseRdesTsv,
  renderKineticsDualScaleSvg,
  renderMeltCurveSvg,
  runRandomInterceptLmm,
  runTwoWayAnova,
} from '../index.js';

describe('Phase 2 (v2.2.0) Raw Fluorescence Kinetics, RDML/RDES, Melt & LMM', () => {
  it('roundtrips RDML v1.3 ZIP and RDES TSV with negative-fluorescence warning detection', async () => {
    const demo = createDemoWorkbenchProject('raw_kinetics_rdml');
    const plate = demo.plates[0];

    // RDML v1.3 ZIP 往返
    const zipBytes = exportRdmlZipBytes(plate, ['OsACT1']);
    const parsedRdml = await parseRdmlBytes(zipBytes);
    expect(parsedRdml.instrument).toBe('rdml_v13');
    expect(parsedRdml.wells.length).toBe(plate.wells.length);
    expect(parsedRdml.detectedRefGenes).toContain('OsACT1');
    expect(parsedRdml.hasNegativeRawFluorescence).toBe(false);
    expect(parsedRdml.wells[0].amplificationCurve?.cycles.length).toBe(45);
    expect(parsedRdml.wells[0].meltCurve?.temperatures.length).toBe(61);

    // RDES 扩增 + 熔解合并往返
    const rdesAmp = exportRdesTsv(plate, 'amplification', ['OsACT1']);
    const rdesMelt = exportRdesTsv(plate, 'melt', ['OsACT1']);
    const parsedAmp = parseRdesTsv(rdesAmp);
    const merged = parseRdesTsv(rdesMelt, parsedAmp.wells);
    expect(merged.wells.length).toBe(plate.wells.length);
    expect(merged.wells[0].amplificationCurve?.cycles.length).toBe(45);
    expect(merged.wells[0].meltCurve?.temperatures.length).toBe(61);

    // 负荧光值基线篡改告警
    const badRdes = rdesAmp.replace(/\t180\b/, '\t-12.5');
    const badParsed = parseRdesTsv(badRdes);
    expect(badParsed.hasNegativeRawFluorescence).toBe(true);
    expect(badParsed.warnings.some((w) => w.includes('Negative raw fluorescence'))).toBe(true);
  });

  it('extracts scale-invariant TD0 & Cy0, recovers LinRegPCR efficiency, detects Hook Effect & KOD/SOD', () => {
    const cycles = Array.from({ length: 45 }, (_, i) => i + 1);
    // 理想指数→平台 S 型曲线（E ≈ 1.92 -> slope = ln(1.92) ≈ 0.6523）
    const flu1 = cycles.map((c) => 150 + 3800 / (1 + Math.exp(-0.6523 * (c - 25.0))));
    const flu5x = flu1.map((v) => v * 5);

    const d1 = computeCurveDerivatives(cycles, flu1);
    const d5 = computeCurveDerivatives(cycles, flu5x);
    expect(d1.td0).not.toBeNull();
    expect(d5.td0).not.toBeNull();
    // 荧光放大 5 倍后，TD0 与 Cy0 严格尺度不变
    expect(d5.td0!).toBeCloseTo(d1.td0!, 6);

    const r1 = fitRichards5P(cycles, flu1, d1.fdm!)!;
    const r5 = fitRichards5P(cycles, flu5x, d5.fdm!)!;
    expect(r1.rSquared).toBeGreaterThan(0.999);
    expect(computeCy0FromRichards(r5)).toBeCloseTo(computeCy0FromRichards(r1), 3);

    // Hook Effect 检验：正常平台不误报，晚期下坠曲线精准命中
    const hookNorm = detectHookEffect(cycles, flu1, d1.fdm);
    expect(hookNorm.isHookEffect).toBe(false);
    const fluHook = cycles.map((c, idx) => (c > 30 ? flu1[idx] - 55 * (c - 30) : flu1[idx]));
    const hookPos = detectHookEffect(cycles, fluHook, d1.fdm);
    expect(hookPos.isHookEffect).toBe(true);
    expect(hookPos.pValue!).toBeLessThan(0.0025);

    // 内置 24 孔原始曲线 Demo 全板分析
    const demo = createDemoWorkbenchProject('raw_kinetics_rdml');
    const report = analyzePlateKinetics(demo.plates[0].wells, {
      cqMethod: 'linreg_wol',
      enableMeltDeconvolution: true,
      limitingComponent: {
        enabled: true,
        componentType: 'primer',
        concentrationMolar: 2e-7,
        reactionVolumeUl: 20,
        ampliconLengthBp: 150,
      },
    });
    expect(report.wells.length).toBe(24);
    expect(report.wells.find((w) => w.well === 'D06')!.isHookEffect).toBe(true);
    expect(report.wells.find((w) => w.well === 'C06')!.isKineticOutlier).toBe(true);
    const c02 = report.wells.find((w) => w.well === 'C02')!;
    expect(c02.meltTargetFraction!).toBeLessThan(0.85);
    expect(c02.meltCorrectedCq!).toBeGreaterThan(c02.selectedCq!);
    expect(c02.nCopy!).toBeGreaterThan(0);

    const ampSvg = renderKineticsDualScaleSvg(demo.plates[0].wells, report);
    const meltSvg = renderMeltCurveSvg(demo.plates[0].wells, report);
    expect(ampSvg).toContain('Log10 Scale');
    expect(meltSvg).toContain('Melt Curve Derivative');
  });

  it('analyzes melt curves, deconvolves artifact fraction, and computes limiting-component Ncopy', () => {
    const temps = Array.from({ length: 61 }, (_, i) => 65 + i * 0.5);
    const flu = temps.map(
      (t) => 120 + 2400 / (1 + Math.exp((t - 85.0) / 0.8)) + 800 / (1 + Math.exp((t - 74.0) / 0.8))
    );
    const m = analyzeMeltCurve(temps, flu, { expectedTm: 85.0, toleranceC: 1.5 });
    expect(m.peaks.length).toBe(2);
    expect(m.primaryTm!).toBeCloseTo(85.0, 0);
    expect(m.targetAreaFraction!).toBeCloseTo(0.75, 1);

    const dec = applyMeltDeconvolution(24.0, 1e-4, 2.0, 0.5);
    expect(dec.correctedF0).toBeCloseTo(5e-5, 12);
    expect(dec.correctedCq).toBeCloseTo(25.0, 10);

    const n1 = computeLimitingComponentNcopy(1e-5, 4000, {
      enabled: true,
      componentType: 'primer',
      concentrationMolar: 2e-7,
      reactionVolumeUl: 20,
      ampliconLengthBp: 150,
    })!;
    const n2 = computeLimitingComponentNcopy(2e-5, 4000, {
      enabled: true,
      componentType: 'primer',
      concentrationMolar: 2e-7,
      reactionVolumeUl: 20,
      ampliconLengthBp: 150,
    })!;
    expect(n2 / n1).toBeCloseTo(2.0, 10);
  });

  it('computes 2-way factorial ANOVA and random-intercept REML LMM', () => {
    // 2×2 析因设计（含显著主效应与交互作用）
    const rows2w = [
      { factor1: 'WT', factor2: '0h', value: 1.0 },
      { factor1: 'WT', factor2: '0h', value: 1.1 },
      { factor1: 'WT', factor2: '0h', value: 0.9 },
      { factor1: 'WT', factor2: '6h', value: 4.1 },
      { factor1: 'WT', factor2: '6h', value: 3.9 },
      { factor1: 'WT', factor2: '6h', value: 4.0 },
      { factor1: 'Mut', factor2: '0h', value: 1.0 },
      { factor1: 'Mut', factor2: '0h', value: 1.2 },
      { factor1: 'Mut', factor2: '0h', value: 0.8 },
      { factor1: 'Mut', factor2: '6h', value: 1.5 },
      { factor1: 'Mut', factor2: '6h', value: 1.4 },
      { factor1: 'Mut', factor2: '6h', value: 1.6 },
    ];
    const tw = runTwoWayAnova({ gene: 'G1', rows: rows2w, factor1Name: 'Genotype', factor2Name: 'Time' })!;
    expect(tw.pFactor1).toBeLessThan(0.001);
    expect(tw.pFactor2).toBeLessThan(0.001);
    expect(tw.pInteraction).toBeLessThan(0.001);

    // 随机截距 LMM（4 个区组存在明显区组基线偏移 + 处理效应 +2.0）
    const lmmRows = [
      { group: 'Ctrl', block: 'B1', value: 10.0 },
      { group: 'Trt', block: 'B1', value: 12.1 },
      { group: 'Ctrl', block: 'B2', value: 13.0 },
      { group: 'Trt', block: 'B2', value: 14.9 },
      { group: 'Ctrl', block: 'B3', value: 8.2 },
      { group: 'Trt', block: 'B3', value: 10.3 },
      { group: 'Ctrl', block: 'B4', value: 15.1 },
      { group: 'Trt', block: 'B4', value: 17.0 },
    ];
    const lmm = runRandomInterceptLmm({ gene: 'G1', rows: lmmRows, controlGroup: 'Ctrl' })!;
    expect(lmm.converged).toBe(true);
    expect(lmm.icc).toBeGreaterThan(0.95);
    expect(lmm.fixedEffects[0].estimate).toBeCloseTo(2.0, 1);
    expect(lmm.fixedEffects[0].pValue).toBeLessThan(0.001);
  });
});
