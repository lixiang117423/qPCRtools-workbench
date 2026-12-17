import type {
  AnalysisConfig,
  ExpressionAnalysisResult,
  PlateData,
  QcDiagnostic,
  StandardCurveResult,
} from '../types/index.js';
import { mean, sampleStdDev } from '../stats/tests.js';

/**
 * 实时 MIQE 2.0 质控诊断引擎（对应 pStash BioDiagnosticsBar 的诊断驱动模型）
 * 输出带关联孔位、基因与可执行 QuickFix 的结构化诊断列表。
 */
export function runMiqeDiagnostics(params: {
  expressionPlate: PlateData | null;
  standardCurvePlate: PlateData | null;
  standardCurves: StandardCurveResult[];
  analysisConfig: AnalysisConfig;
  expressionResult: ExpressionAnalysisResult | null;
}): QcDiagnostic[] {
  const { expressionPlate, standardCurves, analysisConfig, expressionResult } = params;
  const diags: QcDiagnostic[] = [];
  let seq = 1;
  const nextId = () => `diag_${seq++}`;

  // 1. 标准曲线质控（R² < 0.98 或效率不在 90%-110%）
  for (const sc of standardCurves) {
    if (!sc.passR2) {
      diags.push({
        id: nextId(),
        code: 'SC_LOW_R2',
        severity: 'error',
        title: `Standard curve R² below 0.98 (${sc.gene})`,
        message: `${sc.gene} fitted R² = ${sc.rSquared.toFixed(4)} (< 0.98). Check dilution series linearity or exclude outlier standard wells before trusting efficiency.`,
        plateId: params.standardCurvePlate?.id,
        affectedGenes: [sc.gene],
        affectedWellIds: sc.points.flatMap((p) => p.wellIds),
      });
    }
    if (!sc.passEfficiency) {
      const pct = (sc.efficiency * 100).toFixed(1);
      diags.push({
        id: nextId(),
        code: 'SC_EFFICIENCY_RANGE',
        severity: 'warning',
        title: `Amplification efficiency outside 90–110% (${sc.gene}: ${pct}%)`,
        message: `${sc.gene} efficiency is ${pct}% (slope ${sc.slope.toFixed(3)}). Equal-efficiency 2^-ΔΔCt assumes ~100%; consider efficiency-corrected Pfaffl or RqPCR.`,
        plateId: params.standardCurvePlate?.id,
        affectedGenes: [sc.gene],
        quickFix:
          analysisConfig.method === 'delta_delta_ct' || analysisConfig.method === 'delta_ct'
            ? { kind: 'switch_method', label: 'Switch to Pfaffl efficiency method', method: 'pfaffl' }
            : undefined,
      });
    }
  }

  if (!expressionPlate) return diags;

  const activeWells = expressionPlate.wells.filter((w) => !w.excluded);

  // 2. NTC / -RT 污染检测
  const ntcAmplified = activeWells.filter(
    (w) => (w.role === 'ntc' || w.role === 'no_rt') && w.cq !== null && w.cq < 35
  );
  if (ntcAmplified.length > 0) {
    diags.push({
      id: nextId(),
      code: 'NTC_CONTAMINATION',
      severity: 'error',
      title: `NTC / -RT amplification detected (${ntcAmplified.length} well${ntcAmplified.length > 1 ? 's' : ''})`,
      message: `Control wells ${ntcAmplified.map((w) => `${w.well} (Cq=${w.cq?.toFixed(1)})`).join(', ')} show Cq < 35, indicating potential primer-dimer or template contamination.`,
      plateId: expressionPlate.id,
      affectedWellIds: ntcAmplified.map((w) => w.well),
      quickFix: {
        kind: 'focus_wells',
        label: 'Focus affected NTC wells',
        plateId: expressionPlate.id,
        wellIds: ntcAmplified.map((w) => w.well),
      },
    });
  }

  // 3. Undetermined / 高 Cq (> 35) 预警
  const undetWells = activeWells.filter((w) => w.role === 'unknown' && w.cq === null);
  if (undetWells.length > 0) {
    diags.push({
      id: nextId(),
      code: 'UNDETERMINED_CQ',
      severity: 'warning',
      title: `${undetWells.length} Undetermined well${undetWells.length > 1 ? 's' : ''}`,
      message: `Wells ${undetWells.slice(0, 8).map((w) => w.well).join(', ')}${undetWells.length > 8 ? '…' : ''} have no Cq value (policy: ${analysisConfig.undeterminedPolicy}).`,
      plateId: expressionPlate.id,
      affectedWellIds: undetWells.map((w) => w.well),
      quickFix: {
        kind: 'focus_wells',
        label: 'Inspect wells',
        plateId: expressionPlate.id,
        wellIds: undetWells.map((w) => w.well),
      },
    });
  }

  const highCqWells = activeWells.filter(
    (w) => w.role === 'unknown' && w.cq !== null && w.cq > 35
  );
  if (highCqWells.length > 0) {
    diags.push({
      id: nextId(),
      code: 'HIGH_CQ_LOW_COPY',
      severity: 'warning',
      title: `${highCqWells.length} well${highCqWells.length > 1 ? 's' : ''} with Cq > 35`,
      message: `High Cq values (> 35) fall near single-copy Poisson noise and have elevated technical variance: ${highCqWells.slice(0, 6).map((w) => `${w.well}(${w.cq?.toFixed(1)})`).join(', ')}.`,
      plateId: expressionPlate.id,
      affectedWellIds: highCqWells.map((w) => w.well),
      quickFix: {
        kind: 'focus_wells',
        label: 'Focus high-Cq wells',
        plateId: expressionPlate.id,
        wellIds: highCqWells.map((w) => w.well),
      },
    });
  }

  // 4. 技术重复 SD 偏大检测（附一键排除最离群单孔的 QuickFix）
  const techBuckets = new Map<string, typeof activeWells>();
  for (const w of activeWells) {
    if (w.role !== 'unknown' || w.cq === null) continue;
    const key = `${w.group}\x1f${w.bioRep}\x1f${w.gene}`;
    const list = techBuckets.get(key) ?? [];
    list.push(w);
    techBuckets.set(key, list);
  }

  for (const list of techBuckets.values()) {
    if (list.length < 2) continue;
    const cqs = list.map((w) => w.cq as number);
    const sd = sampleStdDev(cqs);
    if (sd > analysisConfig.techRepSdThreshold) {
      const m = mean(cqs);
      let worst = list[0];
      let maxDev = -1;
      for (const w of list) {
        const dev = Math.abs((w.cq as number) - m);
        if (dev > maxDev) {
          maxDev = dev;
          worst = w;
        }
      }
      diags.push({
        id: nextId(),
        code: 'HIGH_TECH_REP_SD',
        severity: 'warning',
        title: `Technical replicate SD = ${sd.toFixed(2)} Cq (${list[0].gene} / ${list[0].group} #${list[0].bioRep})`,
        message: `Exceeds threshold ${analysisConfig.techRepSdThreshold} Cq across wells ${list.map((w) => `${w.well}(${w.cq?.toFixed(2)})`).join(', ')}.`,
        plateId: expressionPlate.id,
        affectedWellIds: list.map((w) => w.well),
        affectedGenes: [list[0].gene],
        quickFix:
          list.length >= 3
            ? {
                kind: 'exclude_wells',
                label: `Exclude outlier well ${worst.well}`,
                plateId: expressionPlate.id,
                wellIds: [worst.well],
                reason: `Technical replicate outlier (SD=${sd.toFixed(2)} Cq)`,
              }
            : {
                kind: 'focus_wells',
                label: 'Focus replicate wells',
                plateId: expressionPlate.id,
                wellIds: list.map((w) => w.well),
              },
      });
    }
  }

  // 5. 生物学重复样本量 n < 3 提示
  if (expressionResult) {
    const lowN = expressionResult.summary.filter((r) => r.n < 3);
    if (lowN.length > 0) {
      diags.push({
        id: nextId(),
        code: 'LOW_BIOREP_N',
        severity: 'info',
        title: `Biological replicate count n < 3 in ${lowN.length} group(s)`,
        message: `Groups with n < 3 (${lowN.slice(0, 4).map((r) => `${r.gene}:${r.group}(n=${r.n})`).join(', ')}) have limited statistical power for parametric or non-parametric inference.`,
        affectedGenes: Array.from(new Set(lowN.map((r) => r.gene))),
      });
    }

    // 6. 线性尺度统计检验提示（MIQE 2.0 建议）
    if (
      analysisConfig.statScale === 'linear' &&
      (analysisConfig.method === 'delta_ct' || analysisConfig.method === 'delta_delta_ct')
    ) {
      diags.push({
        id: nextId(),
        code: 'STAT_SCALE_LINEAR_INFO',
        severity: 'info',
        title: 'Statistics currently evaluated on linear expression scale',
        message:
          'Relative expression (2^-ΔΔCt) is right-skewed. MIQE 2.0 often recommends testing on the ΔCt / log2 scale for normality and homoscedasticity.',
        quickFix: {
          kind: 'switch_stat_scale',
          label: 'Switch statistical tests to ΔCt / log2 scale',
          scale: 'log2_dct',
        },
      });
    }

    // 6b. 未检出值填固定周期上限偏倚预警（McCall 2014 / Sherina 2020）
    if (expressionPlate && analysisConfig.undeterminedPolicy === 'cap_cycles') {
      const undetCount = expressionPlate.wells.filter(
        (w) => !w.excluded && w.role === 'unknown' && (w.cq === null || !Number.isFinite(w.cq))
      ).length;
      if (undetCount > 0) {
        diags.push({
          id: nextId(),
          code: 'CAP_CYCLES_BIAS',
          severity: 'warning',
          title: `${undetCount} Undetermined well(s) capped at Cq = ${analysisConfig.cycleCap}`,
          message:
            'Replacing non-detects with a fixed cycle cap introduces MNAR bias and can collapse ΔΔCq toward 0. Consider MNAR Multiple Imputation (Rubin rules).',
          quickFix: {
            kind: 'switch_undetermined_policy',
            label: 'Switch to MNAR Multiple Imputation',
            policy: 'mnar_mi',
          },
        });
      }
    }

    // 6c. 统计假设前置检验提示（Shapiro-Wilk / Levene）
    if (expressionResult.assumptionChecks && analysisConfig.statMethod !== 'ancova') {
      const checks = Object.values(expressionResult.assumptionChecks);
      const violated = checks.filter(
        (c) => (!c.allNormal || !c.equalVariance) && c.recommendedMethod !== analysisConfig.statMethod
      );
      if (violated.length > 0) {
        const topRec = violated[0].recommendedMethod;
        diags.push({
          id: nextId(),
          code: 'ASSUMPTION_VIOLATION_HINT',
          severity: 'warning',
          title: `Parametric assumption violation in ${violated.length} gene(s)`,
          message: `${violated.slice(0, 3).map((v) => v.gene).join(', ')}: ${violated[0].rationale}`,
          affectedGenes: violated.map((v) => v.gene),
          quickFix: {
            kind: 'switch_stat_method',
            label: `Switch to ${topRec}`,
            statMethod: topRec,
          },
        });
      }
    }

    // 6d. 高通量阵列归一化适用条件提示（Mar et al., 2009）
    const totalGenesCount = new Set(
      (expressionPlate?.wells ?? []).filter((w) => !w.excluded && w.role === 'unknown' && w.gene.trim()).map((w) => w.gene)
    ).size;
    const arrayNorm = analysisConfig.arrayNormalization ?? 'reference_genes';
    if (arrayNorm !== 'reference_genes' && totalGenesCount > 0 && totalGenesCount < 30) {
      diags.push({
        id: nextId(),
        code: 'HIGH_THROUGHPUT_NORM_SMALL_PANEL',
        severity: 'warning',
        title: `Data-driven normalization (${arrayNorm}) applied to ${totalGenesCount} genes (<30)`,
        message:
          'Quantile, Global Mean, and Rank-Invariant normalization assume a large panel (≥50 targets). For small gene panels, validated reference genes are recommended.',
        quickFix: {
          kind: 'switch_array_normalization',
          label: 'Return to Reference Genes normalization',
          mode: 'reference_genes',
        },
      });
    } else if (arrayNorm === 'reference_genes' && totalGenesCount >= 50) {
      diags.push({
        id: nextId(),
        code: 'HIGH_THROUGHPUT_NORM_HINT',
        severity: 'info',
        title: `High-throughput panel detected (${totalGenesCount} targets)`,
        message:
          'Panels with ≥50 targets can benefit from data-driven Quantile or Global Mean normalization (Mar 2009 / Mestdagh 2009).',
        quickFix: {
          kind: 'switch_array_normalization',
          label: 'Try Quantile Normalization',
          mode: 'quantile',
        },
      });
    }

    // 6e. 跨板 IRC 偏移超 0.5 Cq 预警（Nordgård 2006 / MIQE 2.0）
    const badIrc = (expressionResult.ircShifts ?? []).filter((s) => s.exceedsThreshold);
    if (badIrc.length > 0) {
      diags.push({
        id: nextId(),
        code: 'IRC_SHIFT_EXCEEDED',
        severity: 'warning',
        title: `Inter-run calibrator shift > 0.5 Cq on ${badIrc.length} plate-gene pair(s)`,
        message: `Large inter-plate drift detected (${badIrc.slice(0, 3).map((s) => `${s.gene}: ${s.shiftCq.toFixed(2)} Cq`).join(', ')}). IRC calibration was applied, but verify plate thermal uniformity.`,
        affectedGenes: Array.from(new Set(badIrc.map((s) => s.gene))),
      });
    }
  }

  // 6f. 标准曲线二次非线性失真预警（Tellinghuisen & Spiess 2014）
  const nonlinearCurves = standardCurves.filter(
    (c) => c.quadraticPValue !== null && c.quadraticPValue !== undefined && c.quadraticPValue < 0.05
  );
  if (nonlinearCurves.length > 0) {
    diags.push({
      id: nextId(),
      code: 'SC_NONLINEARITY_DETECTED',
      severity: 'warning',
      title: `Quadratic nonlinearity detected in ${nonlinearCurves.length} standard curve(s)`,
      message: `${nonlinearCurves.map((c) => `${c.gene} (P=${c.quadraticPValue?.toFixed(4)})`).join(', ')} show significant curvature; consider trimming extreme dilution points or using WLS regression.`,
      affectedGenes: nonlinearCurves.map((c) => c.gene),
    });
  }

  // 7. RqPCR 配对区组设计前提提示
  if (
    analysisConfig.method === 'rqpcr' &&
    analysisConfig.rqpcrCalibrationMode === 'paired_by_biorep'
  ) {
    diags.push({
      id: nextId(),
      code: 'RQPCR_BLOCK_ASSUMPTION',
      severity: 'info',
      title: 'RqPCR paired BioRep block calibration active',
      message:
        'Each BioRep is calibrated across groups independently (Hilliou & Tran 2013). If groups are independent unblocked samples, switch calibration mode to Global Min Group in the Inspector.',
    });
  }

  return diags;
}
