import React, { useEffect, useMemo, useState } from 'react';
import { BookmarkPlus, Palette, Sliders, SquareMousePointer } from 'lucide-react';
import {
  buildAutoReplicateUpdates,
  buildDilutionSeriesUpdates,
  uniqueOrdered,
  type ArrayNormalizationMode,
  type ChartType,
  type ColorPaletteId,
  type ErrorBarMode,
  type ErrorBarType,
  type PAdjustMethod,
  type QuantMethod,
  type SeriesFillDirection,
  type SignificanceDisplay,
  type StatScale,
  type StatTestMethod,
  type UndeterminedPolicy,
  type WellRole,
} from '@qpcrtools/core';
import { useWorkbenchStore, type InspectorTab } from '../../store/workbenchStore';
import { t } from '../../i18n';

export const RightInspectorPanel: React.FC = () => {
  const project = useWorkbenchStore((s) => s.project);
  const plate = useWorkbenchStore((s) => s.derived.expressionPlate);
  const expressionResult = useWorkbenchStore((s) => s.derived.expressionResult);
  const inspectorTab = useWorkbenchStore((s) => s.inspectorTab);
  const selectedWellIds = useWorkbenchStore((s) => s.selectedWellIds);
  const locale = useWorkbenchStore((s) => s.locale);

  const setInspectorTab = useWorkbenchStore((s) => s.setInspectorTab);
  const updateAnalysisConfig = useWorkbenchStore((s) => s.updateAnalysisConfig);
  const updateChartStyle = useWorkbenchStore((s) => s.updateChartStyle);
  const updateWellsBatch = useWorkbenchStore((s) => s.updateWellsBatch);
  const updateWellsIndividual = useWorkbenchStore((s) => s.updateWellsIndividual);
  const saveAnalysisSnapshot = useWorkbenchStore((s) => s.saveAnalysisSnapshot);

  const [batchGene, setBatchGene] = useState('');
  const [batchGroup, setBatchGroup] = useState('');
  const [batchBioRep, setBatchBioRep] = useState('');
  const [batchTechRep, setBatchTechRep] = useState('');
  const [batchSampleName, setBatchSampleName] = useState('');
  const [batchConc, setBatchConc] = useState('');
  const [batchFactor2, setBatchFactor2] = useState('');
  const [batchBlockId, setBatchBlockId] = useState('');
  const [batchRole, setBatchRole] = useState<WellRole>('unknown');
  const [excludeReason, setExcludeReason] = useState('');
  const [showAdvancedNorm, setShowAdvancedNorm] = useState(false);

  // 自动递增填充状态（BioRep × TechRep 与标曲稀释梯度）
  const [seriesStartBio, setSeriesStartBio] = useState(1);
  const [seriesTechCount, setSeriesTechCount] = useState(3);
  const [seriesDir, setSeriesDir] = useState<SeriesFillDirection>('row_major');
  const [seriesPrefix, setSeriesPrefix] = useState('');
  const [dilStartConc, setDilStartConc] = useState(10000);
  const [dilFactor, setDilFactor] = useState(4);
  const [dilTechCount, setDilTechCount] = useState(3);

  // 选中单个孔位时自动回填所有字段，方便直接修改并保存
  useEffect(() => {
    if (!plate || selectedWellIds.length !== 1) return;
    const w = plate.wells.find((x) => x.well === selectedWellIds[0]);
    if (!w) return;
    setBatchGene(w.gene);
    setBatchGroup(w.group);
    setBatchBioRep(w.bioRep);
    setBatchTechRep(w.techRep);
    setBatchSampleName(w.sampleName ?? '');
    setBatchRole(w.role);
    setBatchConc(w.concentration !== null && w.concentration !== undefined ? String(w.concentration) : '');
    setBatchFactor2(w.factor2 ?? '');
    setBatchBlockId(w.blockId ?? '');
  }, [plate, selectedWellIds]);

  const assumptionSummary = useMemo(() => {
    const checks = Object.values(expressionResult?.assumptionChecks ?? {});
    if (checks.length === 0) return null;
    const violated = checks.filter((c) => !c.allNormal || !c.equalVariance);
    return {
      total: checks.length,
      violatedCount: violated.length,
      recommended: (violated[0] ?? checks[0]).recommendedMethod,
      rationale: (violated[0] ?? checks[0]).rationale,
    };
  }, [expressionResult]);

  const { allGenes, allGroups, hasFactor2 } = useMemo(() => {
    const wells = plate?.wells.filter((w) => !w.excluded && w.role === 'unknown') ?? [];
    return {
      allGenes: uniqueOrdered(wells.map((w) => w.gene).filter(Boolean)),
      allGroups: uniqueOrdered(wells.map((w) => w.group).filter(Boolean)),
      hasFactor2: wells.some((w) => Boolean(w.factor2?.trim())),
    };
  }, [plate]);

  const cfg = project.analysisConfig;
  const style = project.chartStyle;

  const toggleRefGene = (gene: string) => {
    const exists = cfg.referenceGenes.includes(gene);
    const next = exists
      ? cfg.referenceGenes.filter((g) => g !== gene)
      : [...cfg.referenceGenes, gene];
    updateAnalysisConfig({ referenceGenes: next });
  };

  const tabs: Array<{ id: InspectorTab; key: string; Icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'method', key: 'methodStats', Icon: Sliders },
    { id: 'plot', key: 'plotStyle', Icon: Palette },
    { id: 'well', key: 'wellInspector', Icon: SquareMousePointer },
  ];

  const inputCls = 'w-full px-2.5 py-1.5 rounded-md border text-[13px] outline-none';
  const inputStyle = {
    backgroundColor: 'var(--bg-elevated)',
    borderColor: 'var(--border-subtle)',
    color: 'var(--text-primary)',
  };

  return (
    <aside
      className="w-80 shrink-0 flex flex-col border-l overflow-hidden select-none"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      {/* Inspector Tab 栏 */}
      <div className="flex border-b text-xs font-medium" style={{ borderColor: 'var(--border-subtle)' }}>
        {tabs.map(({ id, key, Icon }) => {
          const active = inspectorTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setInspectorTab(id)}
              className="flex-1 py-2.5 flex items-center justify-center gap-1 border-b-2 transition-colors"
              style={{
                borderColor: active ? 'var(--accent)' : 'transparent',
                color: active ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t(locale, key)}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-[13px]">
        {inspectorTab === 'method' && (
          <>
            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Quantification Method
              </label>
              <select
                value={cfg.method}
                onChange={(e) => updateAnalysisConfig({ method: e.target.value as QuantMethod })}
                className={inputCls}
                style={inputStyle}
              >
                <option value="delta_delta_ct">2^-ΔΔCt (Livak &amp; Schmittgen)</option>
                <option value="pfaffl">Pfaffl (Efficiency-Corrected)</option>
                <option value="qbase_cnrq">qBase / CNRQ (Taylor Error Prop.)</option>
                <option value="common_base_wdct">Common Base (wΔCq = log10(E)·Cq)</option>
                <option value="rqpcr">RqPCR (Hilliou &amp; Tran Efficiency)</option>
                <option value="delta_ct">2^-ΔCt (Direct Relative)</option>
                <option value="standard_curve_abs">Standard Curve Absolute (CalExpCurve)</option>
              </select>
            </div>

            {cfg.method !== 'standard_curve_abs' && (
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Reference Gene(s) — Multi-Ref Geometric Mean
                </label>
                <div className="flex flex-wrap gap-1">
                  {allGenes.map((g) => {
                    const checked = cfg.referenceGenes.includes(g);
                    return (
                      <button
                        key={g}
                        type="button"
                        onClick={() => toggleRefGene(g)}
                        className="px-2.5 py-1 rounded-full text-xs italic border transition-colors"
                        style={{
                          backgroundColor: checked ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                          borderColor: checked ? 'var(--accent)' : 'var(--border-subtle)',
                          color: checked ? 'var(--accent)' : 'var(--text-secondary)',
                        }}
                      >
                        {g}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Control / Calibrator Group
              </label>
              <select
                value={cfg.controlGroup}
                onChange={(e) => updateAnalysisConfig({ controlGroup: e.target.value })}
                className={inputCls}
                style={inputStyle}
              >
                {allGroups.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>

            {cfg.method === 'rqpcr' && (
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  RqPCR Calibration Design
                </label>
                <select
                  value={cfg.rqpcrCalibrationMode}
                  onChange={(e) =>
                    updateAnalysisConfig({
                      rqpcrCalibrationMode: e.target.value as 'paired_by_biorep' | 'global_min_group',
                    })
                  }
                  className={inputCls}
                  style={inputStyle}
                >
                  <option value="paired_by_biorep">Paired by BioRep (Block Design)</option>
                  <option value="global_min_group">Global Min Cq (Independent Groups)</option>
                </select>
              </div>
            )}

            <div className="pt-2 border-t space-y-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Statistical Test
                </label>
                <select
                  value={cfg.statMethod}
                  onChange={(e) => updateAnalysisConfig({ statMethod: e.target.value as StatTestMethod })}
                  className={inputCls}
                  style={inputStyle}
                >
                  <option value="welch_t">Welch&apos;s t-test (vs Control)</option>
                  <option value="student_t">Student&apos;s t-test (Equal Var)</option>
                  <option value="paired_t">Paired t-test (vs Control)</option>
                  <option value="wilcoxon">Exact Wilcoxon Rank-Sum</option>
                  <option value="anova_tukey">One-way ANOVA + Tukey HSD (CLD)</option>
                  <option value="anova_dunnett">One-way ANOVA + Dunnett (vs Control)</option>
                  <option value="kruskal_dunn">Kruskal-Wallis + Dunn (CLD)</option>
                  <option value="ancova">ANCOVA (Ref as Covariate, Hampton 2025)</option>
                </select>
              </div>

              {hasFactor2 && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                      Factor 1 Name
                    </label>
                    <input
                      type="text"
                      value={cfg.factor1Name ?? 'Group'}
                      onChange={(e) => updateAnalysisConfig({ factor1Name: e.target.value })}
                      className={inputCls}
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                      Factor 2 Name
                    </label>
                    <input
                      type="text"
                      value={cfg.factor2Name ?? 'Factor2'}
                      onChange={(e) => updateAnalysisConfig({ factor2Name: e.target.value })}
                      className={inputCls}
                      style={inputStyle}
                    />
                  </div>
                </div>
              )}

              {assumptionSummary && (
                <div
                  className="rounded-md border p-2 text-[11px] space-y-1"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: assumptionSummary.violatedCount > 0 ? 'var(--warning)' : 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold">
                      {assumptionSummary.violatedCount === 0
                        ? `Assumptions OK (${assumptionSummary.total} genes)`
                        : `Assumption alert (${assumptionSummary.violatedCount}/${assumptionSummary.total} genes)`}
                    </span>
                    {assumptionSummary.recommended !== cfg.statMethod && (
                      <button
                        type="button"
                        onClick={() => updateAnalysisConfig({ statMethod: assumptionSummary.recommended })}
                        className="px-1.5 py-0.5 rounded text-[10px] font-medium text-white shrink-0"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        Apply {assumptionSummary.recommended}
                      </button>
                    )}
                  </div>
                  <div style={{ color: 'var(--text-muted)' }}>{assumptionSummary.rationale}</div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Test Scale
                  </label>
                  <select
                    value={cfg.statScale}
                    onChange={(e) => updateAnalysisConfig({ statScale: e.target.value as StatScale })}
                    className={inputCls}
                    style={inputStyle}
                  >
                    <option value="linear">Linear Expr</option>
                    <option value="log2_dct">ΔCt / log2</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    P Adjustment
                  </label>
                  <select
                    value={cfg.pAdjustMethod}
                    onChange={(e) => updateAnalysisConfig({ pAdjustMethod: e.target.value as PAdjustMethod })}
                    className={inputCls}
                    style={inputStyle}
                  >
                    <option value="holm">Holm</option>
                    <option value="bh">BH (FDR)</option>
                    <option value="bonferroni">Bonferroni</option>
                    <option value="none">None</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    TechRep Agg
                  </label>
                  <select
                    value={cfg.techRepAggregation}
                    onChange={(e) =>
                      updateAnalysisConfig({ techRepAggregation: e.target.value as 'mean' | 'median' })
                    }
                    className={inputCls}
                    style={inputStyle}
                  >
                    <option value="mean">Mean</option>
                    <option value="median">Median</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Tech SD Warn
                  </label>
                  <input
                    type="number"
                    step={0.05}
                    min={0.1}
                    max={2}
                    value={cfg.techRepSdThreshold}
                    onChange={(e) =>
                      updateAnalysisConfig({ techRepSdThreshold: Number(e.target.value) || 0.5 })
                    }
                    className={`${inputCls} tabular-nums`}
                    style={inputStyle}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Undetermined Policy
                  </label>
                  <select
                    value={cfg.undeterminedPolicy}
                    onChange={(e) =>
                      updateAnalysisConfig({ undeterminedPolicy: e.target.value as UndeterminedPolicy })
                    }
                    className={inputCls}
                    style={inputStyle}
                  >
                    <option value="omit">Omit</option>
                    <option value="mnar_mi">MNAR Multi-Impute</option>
                    <option value="cap_cycles">Cap at Cycle ({cfg.cycleCap})</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                    Cycle Cap
                  </label>
                  <input
                    type="number"
                    min={30}
                    max={50}
                    value={cfg.cycleCap}
                    onChange={(e) => updateAnalysisConfig({ cycleCap: Number(e.target.value) || 40 })}
                    className={`${inputCls} tabular-nums`}
                    style={inputStyle}
                  />
                </div>
              </div>

              <div className="rounded-md border p-2" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}>
                <button
                  type="button"
                  onClick={() => setShowAdvancedNorm((v) => !v)}
                  className="w-full flex items-center justify-between text-xs font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span>Advanced: Array Norm &amp; Multi-Plate IRC</span>
                  <span>{showAdvancedNorm ? '▾' : '▸'}</span>
                </button>
                {showAdvancedNorm && (
                  <div className="mt-2 space-y-2">
                    <div>
                      <label className="block text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                        Array Normalization (≥50 genes)
                      </label>
                      <select
                        value={cfg.arrayNormalization ?? 'reference_genes'}
                        onChange={(e) =>
                          updateAnalysisConfig({ arrayNormalization: e.target.value as ArrayNormalizationMode })
                        }
                        className={inputCls}
                        style={inputStyle}
                      >
                        <option value="reference_genes">Reference Genes (Default)</option>
                        <option value="global_mean">Global Mean (Mestdagh 2009)</option>
                        <option value="quantile">Quantile Norm (Mar 2009)</option>
                        <option value="rank_invariant">Rank-Invariant Set</option>
                      </select>
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={cfg.enableIrcCalibration ?? false}
                        onChange={(e) => updateAnalysisConfig({ enableIrcCalibration: e.target.checked })}
                      />
                      <span>Enable Multi-Plate IRC Calibration</span>
                    </label>
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.removeOutliers}
                  onChange={(e) => updateAnalysisConfig({ removeOutliers: e.target.checked })}
                />
                <span>Remove BioRep IQR outliers (1.5×IQR)</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.useGeneLibraryEfficiency}
                  onChange={(e) => updateAnalysisConfig({ useGeneLibraryEfficiency: e.target.checked })}
                />
                <span>Use Gene Library efficiencies</span>
              </label>

              <button
                type="button"
                onClick={() => saveAnalysisSnapshot()}
                className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-md border font-medium hover:opacity-90"
                style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-elevated)' }}
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>{t(locale, 'saveSnapshot')}</span>
              </button>
            </div>
          </>
        )}

        {inspectorTab === 'plot' && (
          <>
            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Chart Type
              </label>
              <select
                value={style.chartType}
                onChange={(e) => updateChartStyle({ chartType: e.target.value as ChartType })}
                className={inputCls}
                style={inputStyle}
              >
                <option value="bar_points">Bar + Replicate Points</option>
                <option value="superplot">SuperPlots (Tech + BioRep Layers)</option>
                <option value="violin_superplot">Violin SuperPlots</option>
                <option value="box_points">Boxplot + Replicate Points</option>
                <option value="violin_points">Violin + Replicate Points</option>
                <option value="heatmap_log2fc">log2(FC) Heatmap</option>
                <option value="volcano">Volcano Plot (log2FC vs -log10 P)</option>
                <option value="ref_transparency">Ref &amp; Target Raw Cq Transparency</option>
              </select>
            </div>

            {style.chartType === 'volcano' && allGroups.length > 2 && (
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Volcano Comparison Group (vs {cfg.controlGroup})
                </label>
                <select
                  value={style.volcanoControlCompareGroup ?? allGroups.find((g) => g !== cfg.controlGroup) ?? ''}
                  onChange={(e) => updateChartStyle({ volcanoControlCompareGroup: e.target.value })}
                  className={inputCls}
                  style={inputStyle}
                >
                  {allGroups
                    .filter((g) => g !== cfg.controlGroup)
                    .map((g) => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Y Scale
                </label>
                <select
                  value={style.yScale}
                  onChange={(e) =>
                    updateChartStyle({ yScale: e.target.value as 'linear' | 'log2' | 'log10' })
                  }
                  className={inputCls}
                  style={inputStyle}
                >
                  <option value="linear">Linear</option>
                  <option value="log2">log2</option>
                  <option value="log10">log10</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Error Bar
                </label>
                <select
                  value={style.errorBar}
                  onChange={(e) => updateChartStyle({ errorBar: e.target.value as ErrorBarType })}
                  className={inputCls}
                  style={inputStyle}
                >
                  <option value="sd">SD</option>
                  <option value="se">SE</option>
                  <option value="ci95">95% CI</option>
                  <option value="none">None</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Error Bar Scale
                </label>
                <select
                  value={style.errorBarMode ?? 'asymmetric_log'}
                  onChange={(e) => updateChartStyle({ errorBarMode: e.target.value as ErrorBarMode })}
                  className={inputCls}
                  style={inputStyle}
                >
                  <option value="asymmetric_log">Asymmetric (Log-Back)</option>
                  <option value="symmetric_linear">Symmetric Linear</option>
                </select>
              </div>
              <label className="flex items-center gap-1.5 cursor-pointer text-xs pt-5">
                <input
                  type="checkbox"
                  checked={style.log2FoldLabels !== false}
                  onChange={(e) => updateChartStyle({ log2FoldLabels: e.target.checked })}
                />
                <span>Log2 Fold Ticks (1/2, 1, 2)</span>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Palette (Ctrl=#999)
                </label>
                <select
                  value={style.palette}
                  onChange={(e) => updateChartStyle({ palette: e.target.value as ColorPaletteId })}
                  className={inputCls}
                  style={inputStyle}
                >
                  <option value="okabe_ito">Okabe-Ito (Safe)</option>
                  <option value="nature">Nature / NPG</option>
                  <option value="hundred">Hundred (Crimson)</option>
                  <option value="fifty">Fifty (Forest)</option>
                  <option value="twenty">Twenty (Earth)</option>
                  <option value="five">Five (Violet)</option>
                  <option value="one">One (Olive)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Significance
                </label>
                <select
                  value={style.significanceDisplay}
                  onChange={(e) =>
                    updateChartStyle({ significanceDisplay: e.target.value as SignificanceDisplay })
                  }
                  className={inputCls}
                  style={inputStyle}
                >
                  <option value="stars">Stars (* / ** / ***)</option>
                  <option value="exact_p">Exact Adj P</option>
                  <option value="letters">CLD Letters (a/b)</option>
                  <option value="none">Hidden</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Width (cm)
                </label>
                <input
                  type="number"
                  min={8}
                  max={30}
                  step={0.5}
                  value={style.widthCm}
                  onChange={(e) => updateChartStyle({ widthCm: Number(e.target.value) || 16 })}
                  className={`${inputCls} tabular-nums`}
                  style={inputStyle}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  Height (cm)
                </label>
                <input
                  type="number"
                  min={6}
                  max={25}
                  step={0.5}
                  value={style.heightCm}
                  onChange={(e) => updateChartStyle({ heightCm: Number(e.target.value) || 10.5 })}
                  className={`${inputCls} tabular-nums`}
                  style={inputStyle}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                Figure Title (English)
              </label>
              <input
                type="text"
                value={style.title}
                onChange={(e) => updateChartStyle({ title: e.target.value })}
                className={inputCls}
                style={inputStyle}
              />
            </div>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={style.showPoints}
                onChange={(e) => updateChartStyle({ showPoints: e.target.checked })}
              />
              <span>Overlay individual BioRep points</span>
            </label>
          </>
        )}

        {inspectorTab === 'well' && (
          <div className="space-y-3">
            {!plate || selectedWellIds.length === 0 ? (
              <div className="text-xs py-6 text-center" style={{ color: 'var(--text-muted)' }}>
                Select one or more wells on the Plate canvas to edit annotations or exclude bad replicates.
              </div>
            ) : (
              <>
                <div className="p-2 rounded-md border" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
                  <div className="font-semibold mb-0.5">
                    {selectedWellIds.length} well{selectedWellIds.length > 1 ? 's' : ''} selected
                  </div>
                  <div className="text-[11px] tabular-nums break-all" style={{ color: 'var(--text-muted)' }}>
                    {selectedWellIds.join(', ')}
                  </div>
                </div>

                <div className="space-y-2">
                  <div>
                    <label className="block text-xs mb-1" style={{ color: 'var(--text-muted)' }}>
                      Assign Gene
                    </label>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        value={batchGene}
                        onChange={(e) => setBatchGene(e.target.value)}
                        placeholder="e.g. OsWRKY45"
                        className={inputCls}
                        style={inputStyle}
                      />
                      <button
                        type="button"
                        onClick={() => batchGene.trim() && updateWellsBatch(plate.id, selectedWellIds, { gene: batchGene.trim() })}
                        className="px-2.5 rounded-md text-white text-xs shrink-0"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        Apply
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs mb-1" style={{ color: 'var(--text-muted)' }}>
                      Assign Group
                    </label>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        value={batchGroup}
                        onChange={(e) => setBatchGroup(e.target.value)}
                        placeholder="e.g. Treated"
                        className={inputCls}
                        style={inputStyle}
                      />
                      <button
                        type="button"
                        onClick={() => batchGroup.trim() && updateWellsBatch(plate.id, selectedWellIds, { group: batchGroup.trim() })}
                        className="px-2.5 rounded-md text-white text-xs shrink-0"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        Apply
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs mb-1" style={{ color: 'var(--text-muted)' }}>
                      Assign Role
                    </label>
                    <div className="flex gap-1">
                      <select
                        value={batchRole}
                        onChange={(e) => setBatchRole(e.target.value as WellRole)}
                        className={inputCls}
                        style={inputStyle}
                      >
                        <option value="unknown">Unknown Sample</option>
                        <option value="standard">Standard</option>
                        <option value="ntc">NTC (No Template)</option>
                        <option value="no_rt">-RT Control</option>
                        <option value="positive_ctrl">Positive Control</option>
                        <option value="irc">IRC (Inter-Run Calibrator)</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => updateWellsBatch(plate.id, selectedWellIds, { role: batchRole })}
                        className="px-2.5 rounded-md text-white text-xs shrink-0"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        Apply
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs mb-1" style={{ color: 'var(--text-muted)' }}>
                      Assign Factor 2 (2-Way ANOVA)
                    </label>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        value={batchFactor2}
                        onChange={(e) => setBatchFactor2(e.target.value)}
                        placeholder="e.g. 0h / 6h / DoseA"
                        className={inputCls}
                        style={inputStyle}
                      />
                      <button
                        type="button"
                        onClick={() => updateWellsBatch(plate.id, selectedWellIds, { factor2: batchFactor2.trim() || undefined })}
                        className="px-2.5 rounded-md text-white text-xs shrink-0"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        Apply
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs mb-1" style={{ color: 'var(--text-muted)' }}>
                      Assign Block / Batch ID (REML LMM)
                    </label>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        value={batchBlockId}
                        onChange={(e) => setBatchBlockId(e.target.value)}
                        placeholder="e.g. Block1 / BatchA"
                        className={inputCls}
                        style={inputStyle}
                      />
                      <button
                        type="button"
                        onClick={() => updateWellsBatch(plate.id, selectedWellIds, { blockId: batchBlockId.trim() || undefined })}
                        className="px-2.5 rounded-md text-white text-xs shrink-0"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        Apply
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="block text-xs mb-1" style={{ color: 'var(--text-muted)' }}>
                        BioRep
                      </label>
                      <div className="flex gap-1">
                        <input
                          type="text"
                          value={batchBioRep}
                          onChange={(e) => setBatchBioRep(e.target.value)}
                          placeholder="1"
                          className={inputCls}
                          style={inputStyle}
                        />
                        <button
                          type="button"
                          onClick={() => batchBioRep.trim() && updateWellsBatch(plate.id, selectedWellIds, { bioRep: batchBioRep.trim() })}
                          className="px-2 rounded-md text-white text-[11px] shrink-0"
                          style={{ backgroundColor: 'var(--accent)' }}
                        >
                          Set
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs mb-1" style={{ color: 'var(--text-muted)' }}>
                        TechRep
                      </label>
                      <div className="flex gap-1">
                        <input
                          type="text"
                          value={batchTechRep}
                          onChange={(e) => setBatchTechRep(e.target.value)}
                          placeholder="1"
                          className={inputCls}
                          style={inputStyle}
                        />
                        <button
                          type="button"
                          onClick={() => batchTechRep.trim() && updateWellsBatch(plate.id, selectedWellIds, { techRep: batchTechRep.trim() })}
                          className="px-2 rounded-md text-white text-[11px] shrink-0"
                          style={{ backgroundColor: 'var(--accent)' }}
                        >
                          Set
                        </button>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs mb-1" style={{ color: 'var(--text-muted)' }}>
                      Sample Name / Concentration
                    </label>
                    <div className="grid grid-cols-2 gap-1">
                      <input
                        type="text"
                        value={batchSampleName}
                        onChange={(e) => setBatchSampleName(e.target.value)}
                        placeholder="Sample ID"
                        className={inputCls}
                        style={inputStyle}
                      />
                      <input
                        type="number"
                        step="any"
                        value={batchConc}
                        onChange={(e) => setBatchConc(e.target.value)}
                        placeholder="Std Conc"
                        className={inputCls}
                        style={inputStyle}
                      />
                    </div>
                  </div>

                  {selectedWellIds.length === 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const concNum = batchConc.trim() ? Number(batchConc.trim()) : null;
                        updateWellsBatch(plate.id, selectedWellIds, {
                          gene: batchGene.trim() || 'Unassigned',
                          group: batchGroup.trim() || 'Unassigned',
                          bioRep: batchBioRep.trim() || '1',
                          techRep: batchTechRep.trim() || '1',
                          sampleName: batchSampleName.trim() || undefined,
                          role: batchRole,
                          concentration: concNum !== null && Number.isFinite(concNum) ? concNum : null,
                          factor2: batchFactor2.trim() || undefined,
                          blockId: batchBlockId.trim() || undefined,
                        });
                      }}
                      className="w-full py-1.5 rounded-md text-xs font-semibold text-white"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      Save All Fields for {selectedWellIds[0]}
                    </button>
                  )}

                  {/* 自动递增填充：BioRep × TechRep */}
                  {selectedWellIds.length >= 2 && (
                    <div className="pt-2 border-t space-y-2" style={{ borderColor: 'var(--border-subtle)' }}>
                      <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                        Auto-Fill BioRep × TechRep Series
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <div>
                          <label className="block text-[11px] mb-0.5" style={{ color: 'var(--text-muted)' }}>Start BioRep</label>
                          <input
                            type="number"
                            min={1}
                            value={seriesStartBio}
                            onChange={(e) => setSeriesStartBio(Math.max(1, Number(e.target.value) || 1))}
                            className={inputCls}
                            style={inputStyle}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] mb-0.5" style={{ color: 'var(--text-muted)' }}>TechReps / Bio</label>
                          <input
                            type="number"
                            min={1}
                            value={seriesTechCount}
                            onChange={(e) => setSeriesTechCount(Math.max(1, Number(e.target.value) || 1))}
                            className={inputCls}
                            style={inputStyle}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] mb-0.5" style={{ color: 'var(--text-muted)' }}>Fill Order</label>
                          <select
                            value={seriesDir}
                            onChange={(e) => setSeriesDir(e.target.value as SeriesFillDirection)}
                            className={inputCls}
                            style={inputStyle}
                          >
                            <option value="row_major">Row-major (A1→A12)</option>
                            <option value="col_major">Col-major (A1→H1)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] mb-0.5" style={{ color: 'var(--text-muted)' }}>Sample Prefix</label>
                          <input
                            type="text"
                            value={seriesPrefix}
                            onChange={(e) => setSeriesPrefix(e.target.value)}
                            placeholder="e.g. Ctrl_"
                            className={inputCls}
                            style={inputStyle}
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const updates = buildAutoReplicateUpdates(plate.wells, selectedWellIds, {
                            startBioRep: seriesStartBio,
                            techRepsPerBioRep: seriesTechCount,
                            direction: seriesDir,
                            samplePrefix: seriesPrefix,
                            gene: batchGene.trim() || undefined,
                            group: batchGroup.trim() || undefined,
                          });
                          updateWellsIndividual(
                            plate.id,
                            updates,
                            `Auto-filled BioRep × TechRep across ${selectedWellIds.length} wells`
                          );
                        }}
                        className="w-full py-1.5 rounded-md text-xs font-medium text-white"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        Auto-Fill Replicates ({selectedWellIds.length} wells)
                      </button>

                      <div className="pt-2 border-t space-y-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
                        <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                          Auto-Fill Standard Dilution Series
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          <input
                            type="number"
                            value={dilStartConc}
                            onChange={(e) => setDilStartConc(Math.max(1e-6, Number(e.target.value) || 1000))}
                            placeholder="Start"
                            title="Starting Concentration"
                            className={inputCls}
                            style={inputStyle}
                          />
                          <input
                            type="number"
                            min={1.1}
                            step={0.5}
                            value={dilFactor}
                            onChange={(e) => setDilFactor(Math.max(1.1, Number(e.target.value) || 4))}
                            placeholder="Fold"
                            title="Dilution Fold (e.g. 4 or 10)"
                            className={inputCls}
                            style={inputStyle}
                          />
                          <input
                            type="number"
                            min={1}
                            value={dilTechCount}
                            onChange={(e) => setDilTechCount(Math.max(1, Number(e.target.value) || 3))}
                            placeholder="Reps"
                            title="TechReps per Dilution"
                            className={inputCls}
                            style={inputStyle}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const updates = buildDilutionSeriesUpdates(plate.wells, selectedWellIds, {
                              startConcentration: dilStartConc,
                              dilutionFactor: dilFactor,
                              techRepsPerStep: dilTechCount,
                              direction: seriesDir,
                              gene: batchGene.trim() || undefined,
                            });
                            updateWellsIndividual(
                              plate.id,
                              updates,
                              `Auto-filled ${dilFactor}x standard curve dilutions across ${selectedWellIds.length} wells`
                            );
                          }}
                          className="w-full py-1.5 rounded-md text-xs font-medium border"
                          style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
                        >
                          Fill Standard Dilution ({dilStartConc} ÷ {dilFactor}×)
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="pt-2 border-t space-y-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
                    <label className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Non-destructive QC Exclusion
                    </label>
                    <input
                      type="text"
                      value={excludeReason}
                      onChange={(e) => setExcludeReason(e.target.value)}
                      placeholder="Audit reason (e.g. abnormal melt peak)"
                      className={inputCls}
                      style={inputStyle}
                    />
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateWellsBatch(plate.id, selectedWellIds, {
                            excluded: true,
                            excludeReason: excludeReason || 'Excluded in Well Inspector',
                          })
                        }
                        className="flex-1 py-1.5 rounded-md text-xs font-medium"
                        style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
                      >
                        Exclude
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateWellsBatch(plate.id, selectedWellIds, {
                            excluded: false,
                            excludeReason: '',
                          })
                        }
                        className="flex-1 py-1.5 rounded-md text-xs font-medium"
                        style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}
                      >
                        Restore
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
