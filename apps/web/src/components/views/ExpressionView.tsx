import React, { useMemo, useState } from 'react';
import {
  renderExpressionSvg,
  renderRefTransparencySvg,
  renderResidualDiagnosticsSvg,
  resolveGroupColors,
  uniqueOrdered,
} from '@qpcrtools/core';
import { useWorkbenchStore } from '../../store/workbenchStore';
import { t } from '../../i18n';

function fmtP(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return '—';
  if (v < 0.0001) return v.toExponential(2);
  return v.toFixed(4);
}

export const ExpressionView: React.FC = () => {
  const result = useWorkbenchStore((s) => s.derived.expressionResult);
  const expressionPlate = useWorkbenchStore((s) => s.derived.expressionPlate);
  const chartStyle = useWorkbenchStore((s) => s.project.chartStyle);
  const locale = useWorkbenchStore((s) => s.locale);
  const highlightedGene = useWorkbenchStore((s) => s.highlightedGene);
  const setHighlightedGene = useWorkbenchStore((s) => s.setHighlightedGene);
  const updateChartStyle = useWorkbenchStore((s) => s.updateChartStyle);
  const updateAnalysisConfig = useWorkbenchStore((s) => s.updateAnalysisConfig);
  const loadDemoPreset = useWorkbenchStore((s) => s.loadDemoPreset);
  const [tableTab, setTableTab] = useState<'summary' | 'bioreps' | 'pairwise' | 'multifactor' | 'diagnostics'>('summary');
  const [selectedGenes, setSelectedGenes] = useState<string[]>([]);
  const [diagGene, setDiagGene] = useState<string>('');

  const allTargetGenes = useMemo(
    () => uniqueOrdered((result?.summary ?? []).map((r) => r.gene)),
    [result]
  );

  const filteredResult = useMemo(() => {
    if (!result || selectedGenes.length === 0) return result;
    const keep = new Set(selectedGenes);
    return {
      ...result,
      summary: result.summary.filter((r) => keep.has(r.gene)),
      bioReps: result.bioReps.filter((b) => keep.has(b.gene)),
      pairwiseStats: result.pairwiseStats.filter((p) => keep.has(p.gene)),
    };
  }, [result, selectedGenes]);

  const svgHtml = useMemo(() => {
    if (!filteredResult) return '';
    if (chartStyle.chartType === 'ref_transparency' && expressionPlate) {
      const groups = uniqueOrdered(filteredResult.summary.map((r) => r.group));
      const colors = resolveGroupColors(groups, filteredResult.controlGroupUsed, chartStyle.palette);
      return renderRefTransparencySvg(
        expressionPlate.wells,
        filteredResult.referenceGenesUsed,
        filteredResult.controlGroupUsed,
        chartStyle,
        colors
      );
    }
    return renderExpressionSvg(filteredResult, chartStyle);
  }, [filteredResult, chartStyle, expressionPlate]);

  const ancovaGenes = useMemo(
    () => Object.keys(result?.ancovaDiagnostics ?? {}),
    [result]
  );
  const activeDiagGene = ancovaGenes.includes(diagGene) ? diagGene : (ancovaGenes[0] ?? '');
  const residualSvgHtml = useMemo(() => {
    const diag = activeDiagGene ? result?.ancovaDiagnostics?.[activeDiagGene] : undefined;
    return diag ? renderResidualDiagnosticsSvg(diag) : '';
  }, [result, activeDiagGene]);

  const toggleGeneFilter = (gene: string) => {
    setSelectedGenes((prev) =>
      prev.includes(gene) ? prev.filter((g) => g !== gene) : [...prev, gene]
    );
  };

  if (!result) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm" style={{ color: 'var(--text-muted)' }}>
        No expression results available.
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* 上半区：出版级真矢量 SVG 图（>6 基因时显示基因子集筛选与热图快切条） */}
      <div
        className="p-3 border-b shrink-0 overflow-x-auto flex flex-col items-center gap-2"
        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        {allTargetGenes.length > 6 && (
          <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setSelectedGenes([])}
                className="px-2 py-0.5 rounded-full border font-medium"
                style={{
                  backgroundColor: selectedGenes.length === 0 ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  borderColor: selectedGenes.length === 0 ? 'var(--accent)' : 'var(--border-subtle)',
                  color: selectedGenes.length === 0 ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                All ({allTargetGenes.length})
              </button>
              {allTargetGenes.map((g) => {
                const active = selectedGenes.includes(g);
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => toggleGeneFilter(g)}
                    className="px-2 py-0.5 rounded-full border italic"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                      borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                      color: active ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    {g}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() =>
                updateChartStyle({
                  chartType: chartStyle.chartType === 'heatmap_log2fc' ? 'bar_points' : 'heatmap_log2fc',
                })
              }
              className="px-2.5 py-1 rounded-md border font-medium shrink-0"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--accent)',
              }}
            >
              {chartStyle.chartType === 'heatmap_log2fc' ? 'Switch to Bar+Points' : 'Switch to log2(FC) Heatmap'}
            </button>
          </div>
        )}
        <div
          className="rounded-lg border p-2 shadow-xs max-w-full overflow-x-auto"
          style={{ backgroundColor: '#FFFFFF', borderColor: 'var(--border-subtle)' }}
          dangerouslySetInnerHTML={{ __html: svgHtml }}
        />
        <div className="mt-2 text-xs flex flex-wrap gap-3 tabular-nums" style={{ color: 'var(--text-muted)' }}>
          <span>Method: <strong>{result.method}</strong></span>
          <span>Ref: <strong className="italic">{result.referenceGenesUsed.join(', ') || 'None'}</strong></span>
          <span>Control: <strong>{result.controlGroupUsed}</strong></span>
          <span>Stat: <strong>{result.statMethod}</strong> ({result.statScale}, adj={result.pAdjustMethod})</span>
        </div>
      </div>

      {/* 下半区：结果明细表 Tab */}
      <div className="flex-1 flex flex-col min-h-0" style={{ backgroundColor: 'var(--bg-surface)' }}>
        <div className="px-3 pt-2 border-b flex items-center gap-5 text-[13px] shrink-0" style={{ borderColor: 'var(--border-subtle)' }}>
          {(
            [
              ['summary', t(locale, 'summaryTable'), result.summary.length],
              ['bioreps', t(locale, 'bioRepTable'), result.bioReps.length],
              ['pairwise', t(locale, 'pairwiseTable'), result.pairwiseStats.length],
              [
                'multifactor',
                t(locale, 'multifactorTable'),
                Object.keys(result.twoWayAnova ?? {}).length + Object.keys(result.lmmResults ?? {}).length,
              ],
              ['diagnostics', 'Diagnostics', Object.keys(result.assumptionChecks ?? {}).length],
            ] as const
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTableTab(id)}
              className="pb-1.5 border-b-2 font-medium transition-colors"
              style={{
                borderColor: tableTab === id ? 'var(--accent)' : 'transparent',
                color: tableTab === id ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              {label} ({count})
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-auto">
          {tableTab === 'summary' && (
            <table className="w-full text-[13px] border-collapse">
              <thead className="sticky top-0" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <th className="text-left px-3 py-1.5 font-semibold">Gene</th>
                  <th className="text-left px-3 py-1.5 font-semibold">Group</th>
                  <th className="text-right px-3 py-1.5 font-semibold">n</th>
                  <th className="text-right px-3 py-1.5 font-semibold">Mean</th>
                  <th className="text-right px-3 py-1.5 font-semibold">SD</th>
                  <th className="text-right px-3 py-1.5 font-semibold">SE</th>
                  <th className="text-right px-3 py-1.5 font-semibold">Raw P</th>
                  <th className="text-right px-3 py-1.5 font-semibold">Adj P</th>
                  <th className="text-left px-3 py-1.5 font-semibold">Sig / CLD</th>
                </tr>
              </thead>
              <tbody>
                {result.summary.map((r) => (
                  <tr
                    key={`${r.gene}_${r.group}`}
                    onMouseEnter={() => setHighlightedGene(r.gene)}
                    onMouseLeave={() => setHighlightedGene(null)}
                    className="border-b"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      backgroundColor: highlightedGene === r.gene ? 'var(--bg-hover)' : 'transparent',
                    }}
                  >
                    <td className="px-3 py-2 italic font-medium">{r.gene}</td>
                    <td className="px-3 py-2">{r.group}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.n}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.mean.toFixed(4)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.sd.toFixed(4)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.se.toFixed(4)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtP(r.rawPValue)}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium">{fmtP(r.adjustedPValue)}</td>
                    <td className="px-3 py-2 font-semibold">{r.significance || r.letterGroup || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tableTab === 'bioreps' && (
            <table className="w-full text-[13px] border-collapse">
              <thead className="sticky top-0" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <th className="text-left px-3 py-1.5 font-semibold">Gene</th>
                  <th className="text-left px-3 py-1.5 font-semibold">Group</th>
                  <th className="text-left px-3 py-1.5 font-semibold">BioRep</th>
                  <th className="text-right px-3 py-1.5 font-semibold">Mean Cq</th>
                  <th className="text-right px-3 py-1.5 font-semibold">Tech SD</th>
                  <th className="text-right px-3 py-1.5 font-semibold">ΔCt</th>
                  <th className="text-right px-3 py-1.5 font-semibold">Expression</th>
                  <th className="text-right px-3 py-1.5 font-semibold">log2(Expr)</th>
                </tr>
              </thead>
              <tbody>
                {result.bioReps.map((b, i) => (
                  <tr key={`${b.gene}_${b.group}_${b.bioRep}_${i}`} className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                    <td className="px-3 py-2 italic font-medium">{b.gene}</td>
                    <td className="px-3 py-2">{b.group}</td>
                    <td className="px-3 py-2 tabular-nums">{b.bioRep}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{b.meanCq.toFixed(3)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{b.sdCq.toFixed(3)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{b.deltaCt !== null ? b.deltaCt.toFixed(3) : '—'}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium">{b.expression.toFixed(4)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{b.log2Expression !== null ? b.log2Expression.toFixed(3) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tableTab === 'pairwise' && (
            <table className="w-full text-[13px] border-collapse">
              <thead className="sticky top-0" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <th className="text-left px-3 py-1.5 font-semibold">Gene</th>
                  <th className="text-left px-3 py-1.5 font-semibold">Comparison</th>
                  <th className="text-left px-3 py-1.5 font-semibold">Test</th>
                  <th className="text-left px-3 py-1.5 font-semibold">Scale</th>
                  <th className="text-right px-3 py-1.5 font-semibold">Stat</th>
                  <th className="text-right px-3 py-1.5 font-semibold">Raw P</th>
                  <th className="text-right px-3 py-1.5 font-semibold">Adj P</th>
                  <th className="text-left px-3 py-1.5 font-semibold">Sig</th>
                </tr>
              </thead>
              <tbody>
                {result.pairwiseStats.map((s, i) => (
                  <tr key={`${s.gene}_${s.group1}_${s.group2}_${i}`} className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                    <td className="px-3 py-2 italic font-medium">{s.gene}</td>
                    <td className="px-3 py-2">{s.group2} vs {s.group1}</td>
                    <td className="px-3 py-2">{s.testName}</td>
                    <td className="px-3 py-2">{s.statScale}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{Number.isFinite(s.statistic) ? s.statistic.toFixed(3) : '—'}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtP(s.rawPValue)}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium">{fmtP(s.adjustedPValue)}</td>
                    <td className="px-3 py-2 font-semibold">{s.significance}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tableTab === 'multifactor' && (
            <div className="p-3 space-y-4">
              {Object.keys(result.twoWayAnova ?? {}).length === 0 && Object.keys(result.lmmResults ?? {}).length === 0 ? (
                <div
                  className="rounded-lg border p-5 text-center space-y-2.5 text-xs"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  <div className="font-semibold text-[13px]" style={{ color: 'var(--text-primary)' }}>
                    No 2-Way Factor or Random Block Metadata Assigned Yet
                  </div>
                  <p>
                    Assign <strong>Factor 2</strong> (e.g., Timepoint/Dose) or <strong>Block / Batch ID</strong> in the Well Inspector (or import columns named <code>Factor2</code> / <code>Block</code>) to automatically fit Type-II 2-Way ANOVA and REML Random-Intercept LMM.
                  </p>
                  <button
                    type="button"
                    onClick={() => loadDemoPreset('factorial_lmm_2x2')}
                    className="px-3 py-1.5 rounded-md text-xs font-medium text-white"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    Load 2×2 Factorial &amp; Block LMM Demo
                  </button>
                </div>
              ) : (
                <>
                  {Object.keys(result.twoWayAnova ?? {}).length > 0 && (
                    <div className="rounded-md border overflow-hidden" style={{ borderColor: 'var(--border-subtle)' }}>
                      <div className="px-3 py-1.5 text-xs font-semibold border-b" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
                        2-Way Factorial ANOVA (Type-II Sums of Squares, Scale: {result.statScale})
                      </div>
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                            <th className="text-left px-3 py-1.5">Gene</th>
                            <th className="text-right px-3 py-1.5">Factor 1 F (P)</th>
                            <th className="text-right px-3 py-1.5">Factor 2 F (P)</th>
                            <th className="text-right px-3 py-1.5">Interaction F (P)</th>
                            <th className="text-right px-3 py-1.5">df Error</th>
                            <th className="text-right px-3 py-1.5">R²</th>
                          </tr>
                        </thead>
                        <tbody>
                          {Object.values(result.twoWayAnova ?? {}).map((tw) => (
                            <tr key={tw.gene} className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                              <td className="px-3 py-2 italic font-medium">{tw.gene}</td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                <span style={{ color: 'var(--text-muted)' }}>{tw.factor1Name}: </span>
                                {tw.fFactor1.toFixed(2)} (P={fmtP(tw.pFactor1)})
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                <span style={{ color: 'var(--text-muted)' }}>{tw.factor2Name}: </span>
                                {tw.fFactor2.toFixed(2)} (P={fmtP(tw.pFactor2)})
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums font-medium" style={{ color: tw.pInteraction < 0.05 ? 'var(--accent)' : 'var(--text-primary)' }}>
                                {tw.fInteraction.toFixed(2)} (P={fmtP(tw.pInteraction)})
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">{tw.dfError}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{tw.rSquared.toFixed(4)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {Object.keys(result.lmmResults ?? {}).length > 0 && (
                    <div className="space-y-3">
                      {Object.values(result.lmmResults ?? {}).map((lmm) => (
                        <div key={lmm.gene} className="rounded-md border overflow-hidden" style={{ borderColor: 'var(--border-subtle)' }}>
                          <div className="px-3 py-1.5 text-xs font-semibold border-b flex flex-wrap items-center justify-between gap-2" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
                            <span>
                              Random-Intercept REML LMM — <em className="not-italic font-bold italic">{lmm.gene}</em> (vs {lmm.controlGroup})
                            </span>
                            <span className="font-normal tabular-nums" style={{ color: 'var(--text-muted)' }}>
                              ICC = {(lmm.icc * 100).toFixed(1)}% · σ²_block = {lmm.sigmaBlockSq.toFixed(4)} · σ²_resid = {lmm.sigmaResidSq.toFixed(4)} · Blocks = {lmm.nBlocks} · REML logLik = {lmm.remlLogLik.toFixed(2)}
                            </span>
                          </div>
                          <table className="w-full text-xs border-collapse">
                            <thead>
                              <tr className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                                <th className="text-left px-3 py-1.5">Fixed Effect</th>
                                <th className="text-right px-3 py-1.5">Estimate</th>
                                <th className="text-right px-3 py-1.5">SE</th>
                                <th className="text-right px-3 py-1.5">t</th>
                                <th className="text-right px-3 py-1.5">df</th>
                                <th className="text-right px-3 py-1.5">P-value</th>
                              </tr>
                            </thead>
                            <tbody>
                              {lmm.fixedEffects.map((fe) => (
                                <tr key={`${lmm.gene}_${fe.group}`} className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                                  <td className="px-3 py-1.5 font-medium">{fe.group} vs {lmm.controlGroup}</td>
                                  <td className="px-3 py-1.5 text-right tabular-nums">{fe.estimate.toFixed(4)}</td>
                                  <td className="px-3 py-1.5 text-right tabular-nums">{fe.se.toFixed(4)}</td>
                                  <td className="px-3 py-1.5 text-right tabular-nums">{fe.tStatistic.toFixed(3)}</td>
                                  <td className="px-3 py-1.5 text-right tabular-nums">{fe.df.toFixed(1)}</td>
                                  <td className="px-3 py-1.5 text-right tabular-nums font-medium">{fmtP(fe.pValue)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {tableTab === 'diagnostics' && (
            <div className="p-3 space-y-4">
              {result.imputationNote && (result.imputedWellsCount ?? 0) > 0 && (
                <div className="rounded-md border px-3 py-2 text-xs" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
                  <strong>MNAR Imputation:</strong> {result.imputationNote}
                </div>
              )}

              {result.ircShifts && result.ircShifts.length > 0 && (
                <div className="rounded-md border overflow-hidden" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="px-3 py-1.5 text-xs font-semibold border-b" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
                    Cross-Plate Inter-Run Calibration (IRC) Shifts
                  </div>
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                        <th className="text-left px-3 py-1.5">Plate</th>
                        <th className="text-left px-3 py-1.5">Gene</th>
                        <th className="text-right px-3 py-1.5">Shift (Cq)</th>
                        <th className="text-right px-3 py-1.5">Calibrators</th>
                        <th className="text-left px-3 py-1.5">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.ircShifts.map((s, i) => (
                        <tr key={`${s.plateId}_${s.gene}_${i}`} className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                          <td className="px-3 py-1.5">{s.plateName ?? s.plateId}</td>
                          <td className="px-3 py-1.5 italic">{s.gene}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{s.shiftCq.toFixed(4)}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{s.nCalibrators}</td>
                          <td className="px-3 py-1.5 font-medium" style={{ color: s.exceedsThreshold ? 'var(--danger)' : 'var(--success)' }}>
                            {s.exceedsThreshold ? '> 0.5 Cq Drift' : 'OK'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* 假设检验前置诊断表 */}
              <div className="rounded-md border overflow-hidden" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="px-3 py-1.5 text-xs font-semibold border-b" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
                  Parametric Assumption Checks (Shapiro-Wilk Normality &amp; Brown-Forsythe Levene)
                </div>
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                      <th className="text-left px-3 py-1.5">Gene</th>
                      <th className="text-left px-3 py-1.5">Normality (Shapiro-Wilk)</th>
                      <th className="text-right px-3 py-1.5">Levene P</th>
                      <th className="text-left px-3 py-1.5">Recommended</th>
                      <th className="text-left px-3 py-1.5">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.values(result.assumptionChecks ?? {}).map((chk) => (
                      <tr key={chk.gene} className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                        <td className="px-3 py-1.5 italic font-medium">{chk.gene}</td>
                        <td className="px-3 py-1.5">
                          <span style={{ color: chk.allNormal ? 'var(--success)' : 'var(--danger)' }}>
                            {chk.allNormal ? 'PASS' : 'FAIL'}
                          </span>
                          {' '}
                          <span style={{ color: 'var(--text-muted)' }}>
                            ({chk.normality.map((n) => `${n.group}:${Number.isFinite(n.pValue) ? n.pValue.toFixed(3) : 'n<3'}`).join(', ')})
                          </span>
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums">
                          {chk.levenePValue !== null ? chk.levenePValue.toFixed(4) : '—'}
                        </td>
                        <td className="px-3 py-1.5 font-medium">{chk.recommendedMethod}</td>
                        <td className="px-3 py-1.5">
                          <button
                            type="button"
                            onClick={() => updateAnalysisConfig({ statMethod: chk.recommendedMethod })}
                            className="px-2 py-0.5 rounded text-[11px] font-medium text-white"
                            style={{ backgroundColor: 'var(--accent)' }}
                          >
                            Apply
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* ANCOVA 残差 Q-Q 与 Scale-Location 诊断 */}
              {ancovaGenes.length > 0 && activeDiagGene && result.ancovaDiagnostics?.[activeDiagGene] && (
                <div className="rounded-md border p-3 space-y-2" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="font-semibold">
                      ANCOVA Model &amp; Residual Diagnostics (Hampton et al., 2025)
                    </div>
                    <div className="flex items-center gap-2">
                      <span>Gene:</span>
                      <select
                        value={activeDiagGene}
                        onChange={(e) => setDiagGene(e.target.value)}
                        className="px-2 py-0.5 rounded border text-xs italic"
                        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                      >
                        {ancovaGenes.map((g) => (
                          <option key={g} value={g}>{g}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="text-xs flex flex-wrap gap-4 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    <span>Group F({result.ancovaDiagnostics[activeDiagGene].df1}, {result.ancovaDiagnostics[activeDiagGene].df2}) = <strong>{result.ancovaDiagnostics[activeDiagGene].overallGroupF.toFixed(3)}</strong> (P = {fmtP(result.ancovaDiagnostics[activeDiagGene].overallGroupP)})</span>
                    <span>Covariate β_ref = <strong>{result.ancovaDiagnostics[activeDiagGene].covariateSlope.toFixed(3)}</strong> (P = {fmtP(result.ancovaDiagnostics[activeDiagGene].covariateP)})</span>
                    <span>R² = <strong>{result.ancovaDiagnostics[activeDiagGene].rSquared.toFixed(4)}</strong></span>
                  </div>
                  <div
                    className="rounded border p-2 overflow-x-auto flex justify-center"
                    style={{ backgroundColor: '#FFFFFF', borderColor: 'var(--border-subtle)' }}
                    dangerouslySetInnerHTML={{ __html: residualSvgHtml }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
