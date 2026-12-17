import React, { useMemo, useState } from 'react';
import { Activity, AlertTriangle, Check, RefreshCw, Upload } from 'lucide-react';
import {
  DEFAULT_KINETICS_CONFIG,
  renderKineticsDualScaleSvg,
  renderMeltCurveSvg,
  type CqExtractionMethod,
  type CurveSmoothingMethod,
} from '@qpcrtools/core';
import { useWorkbenchStore } from '../../store/workbenchStore';

export const KineticsView: React.FC = () => {
  const plate = useWorkbenchStore((s) => s.derived.expressionPlate);
  const report = useWorkbenchStore((s) => s.derived.kineticsReport);
  const kinCfg = useWorkbenchStore((s) => s.project.kineticsConfig ?? DEFAULT_KINETICS_CONFIG);
  const updateKineticsConfig = useWorkbenchStore((s) => s.updateKineticsConfig);
  const applyKineticsCqToPlate = useWorkbenchStore((s) => s.applyKineticsCqToPlate);
  const syncKineticsEfficienciesToLibrary = useWorkbenchStore((s) => s.syncKineticsEfficienciesToLibrary);
  const loadDemoPreset = useWorkbenchStore((s) => s.loadDemoPreset);
  const setImportModalOpen = useWorkbenchStore((s) => s.setImportModalOpen);

  const [plotMode, setPlotMode] = useState<'amp' | 'melt'>('amp');
  const [selectedGene, setSelectedGene] = useState<string>('');

  const svgHtml = useMemo(() => {
    if (!plate || !report) return '';
    return plotMode === 'amp'
      ? renderKineticsDualScaleSvg(plate.wells, report, { selectedGene: selectedGene || undefined })
      : renderMeltCurveSvg(plate.wells, report, { selectedGene: selectedGene || undefined });
  }, [plate, report, plotMode, selectedGene]);

  if (!plate || !report) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3">
        <Activity className="w-10 h-10" style={{ color: 'var(--accent)' }} />
        <div className="text-base font-semibold">Raw Fluorescence Kinetics &amp; Melt Lab (MIQE 2.0)</div>
        <p className="text-xs max-w-md" style={{ color: 'var(--text-muted)' }}>
          The active plate contains Cq values only. Import an RDML v1.3 (<code>.rdml</code> / <code>.xml</code>) or
          RDES (<code>.tsv</code>) file with raw fluorescence traces, or load the built-in Raw Kinetics demo to test
          LinRegPCR, TD0, Cy0, Hook Effect, KOD/SOD, Melt Deconvolution, and Ncopy.
        </p>
        <div className="flex flex-wrap gap-2 mt-1">
          <button
            type="button"
            onClick={() => loadDemoPreset('raw_kinetics_rdml')}
            className="px-3.5 py-2 rounded-md text-xs font-medium text-white"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            Load Raw Kinetics Demo (RDML v1.3)
          </button>
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="px-3.5 py-2 rounded-md text-xs font-medium border flex items-center gap-1.5"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import RDML / RDES</span>
          </button>
        </div>
      </div>
    );
  }

  const limEnabled = kinCfg.limitingComponent?.enabled ?? false;

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* 控制条 */}
      <div
        className="px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex items-center gap-1">
            <span style={{ color: 'var(--text-muted)' }}>Cq Method:</span>
            <select
              value={kinCfg.cqMethod}
              onChange={(e) => updateKineticsConfig({ cqMethod: e.target.value as CqExtractionMethod })}
              className="px-2 py-1 rounded border"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <option value="linreg_wol">LinRegPCR (W-o-L)</option>
              <option value="td0">TD0 (3rd Deriv Zero, 2026)</option>
              <option value="cy0">Cy0 (5P Richards)</option>
              <option value="cy0_corrected">Cy0 Corrected (Inhibition)</option>
              <option value="sdm">SDM (2nd Deriv Max)</option>
              <option value="fdm">FDM (1st Deriv Max)</option>
            </select>
          </label>

          <label className="flex items-center gap-1">
            <span style={{ color: 'var(--text-muted)' }}>Smooth:</span>
            <select
              value={kinCfg.smoothing}
              onChange={(e) => updateKineticsConfig({ smoothing: e.target.value as CurveSmoothingMethod })}
              className="px-2 py-1 rounded border"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <option value="none">None (MIQE Default)</option>
              <option value="median3">Median-3 (Spike)</option>
              <option value="moving_avg3">Moving Avg-3</option>
              <option value="savitzky_golay5">Savitzky-Golay-5</option>
            </select>
          </label>

          <label className="flex items-center gap-1">
            <span style={{ color: 'var(--text-muted)' }}>Gene:</span>
            <select
              value={selectedGene}
              onChange={(e) => setSelectedGene(e.target.value)}
              className="px-2 py-1 rounded border italic"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <option value="">All ({report.byTarget.length})</option>
              {report.byTarget.map((t) => (
                <option key={t.gene} value={t.gene}>{t.gene}</option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={kinCfg.enableMeltDeconvolution}
              onChange={(e) => updateKineticsConfig({ enableMeltDeconvolution: e.target.checked })}
            />
            <span>Melt Deconvolution</span>
          </label>

          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={limEnabled}
              onChange={(e) =>
                updateKineticsConfig({
                  limitingComponent: {
                    ...(kinCfg.limitingComponent ?? DEFAULT_KINETICS_CONFIG.limitingComponent!),
                    enabled: e.target.checked,
                  },
                })
              }
            />
            <span>Ncopy (200 nM Primer)</span>
          </label>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={syncKineticsEfficienciesToLibrary}
            className="px-2.5 py-1 rounded border font-medium flex items-center gap-1"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-strong)' }}
          >
            <RefreshCw className="w-3 h-3" />
            <span>Sync Mean E</span>
          </button>
          <button
            type="button"
            onClick={applyKineticsCqToPlate}
            className="px-2.5 py-1 rounded text-white font-medium flex items-center gap-1"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Check className="w-3 h-3" />
            <span>Apply Cq to Plate</span>
          </button>
        </div>
      </div>

      {/* 主体：曲线视图 + 靶标/孔级动力学表 */}
      <div className="flex-1 overflow-auto p-3 space-y-3">
        {report.warnings.length > 0 && (
          <div className="rounded-md border px-3 py-2 text-xs space-y-1" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--warning)' }}>
            {report.warnings.map((w, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--warning)' }} />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        <div className="rounded-lg border overflow-hidden" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
          <div className="px-3 py-1.5 border-b flex items-center justify-between text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-3 font-medium">
              <button
                type="button"
                onClick={() => setPlotMode('amp')}
                className="pb-1 border-b-2"
                style={{
                  borderColor: plotMode === 'amp' ? 'var(--accent)' : 'transparent',
                  color: plotMode === 'amp' ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                Amplification (Linear + Log10)
              </button>
              <button
                type="button"
                onClick={() => setPlotMode('melt')}
                className="pb-1 border-b-2"
                style={{
                  borderColor: plotMode === 'melt' ? 'var(--accent)' : 'transparent',
                  color: plotMode === 'melt' ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                Melt Derivative (-dF/dT)
              </button>
            </div>
            <span style={{ color: 'var(--text-muted)' }}>Red dashed = Hook Effect · Amber = KOD/SOD Outlier</span>
          </div>
          <div className="p-2 flex justify-center overflow-x-auto" style={{ backgroundColor: '#FFFFFF' }} dangerouslySetInnerHTML={{ __html: svgHtml }} />
        </div>

        {/* 靶标级汇总 */}
        <div className="rounded-lg border overflow-hidden" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
          <div className="px-3 py-1.5 border-b text-xs font-semibold" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
            Target Amplicon Kinetics Summary (Clean Mean Efficiency)
          </div>
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <th className="text-left px-3 py-1.5">Gene</th>
                <th className="text-right px-3 py-1.5">Positive / Total</th>
                <th className="text-right px-3 py-1.5">Mean E</th>
                <th className="text-right px-3 py-1.5">Eff CV%</th>
                <th className="text-right px-3 py-1.5">Hook</th>
                <th className="text-right px-3 py-1.5">Outliers</th>
                <th className="text-right px-3 py-1.5">Mean Tm (°C)</th>
              </tr>
            </thead>
            <tbody>
              {report.byTarget.map((t) => (
                <tr key={t.gene} className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <td className="px-3 py-1.5 italic font-medium">{t.gene}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{t.nPositive} / {t.nTotal}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums font-semibold">
                    {t.meanEfficiency !== null ? t.meanEfficiency.toFixed(4) : '—'}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {t.cvEfficiency !== null ? `${t.cvEfficiency.toFixed(2)}%` : '—'}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: t.nHook > 0 ? 'var(--danger)' : undefined }}>{t.nHook}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: t.nOutliers > 0 ? 'var(--warning)' : undefined }}>{t.nOutliers}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{t.meanTm !== null ? t.meanTm.toFixed(2) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* 孔级动力学明细 */}
        <div className="rounded-lg border overflow-hidden" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
          <div className="px-3 py-1.5 border-b text-xs font-semibold" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
            Per-Well Kinetics, QC &amp; Quantification ({report.wells.length} wells)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <th className="text-left px-2.5 py-1.5">Well</th>
                  <th className="text-left px-2.5 py-1.5">Gene</th>
                  <th className="text-left px-2.5 py-1.5">Status</th>
                  <th className="text-right px-2.5 py-1.5">LinReg Cq</th>
                  <th className="text-right px-2.5 py-1.5">TD0</th>
                  <th className="text-right px-2.5 py-1.5">Cy0</th>
                  <th className="text-right px-2.5 py-1.5">Ind. E</th>
                  <th className="text-right px-2.5 py-1.5">Melt Target%</th>
                  <th className="text-right px-2.5 py-1.5">Selected Cq</th>
                  {limEnabled && <th className="text-right px-2.5 py-1.5">Ncopy</th>}
                </tr>
              </thead>
              <tbody>
                {report.wells
                  .filter((w) => !selectedGene || w.gene === selectedGene)
                  .map((w) => (
                    <tr key={`${w.well}_${w.gene}`} className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                      <td className="px-2.5 py-1.5 tabular-nums font-medium">{w.well}</td>
                      <td className="px-2.5 py-1.5 italic">{w.gene}</td>
                      <td className="px-2.5 py-1.5">
                        <span
                          className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                          style={{
                            backgroundColor:
                              w.ampStatus === 'hook_effect'
                                ? 'rgba(220,38,38,0.14)'
                                : w.ampStatus === 'kinetic_outlier'
                                  ? 'rgba(217,119,6,0.14)'
                                  : 'rgba(16,185,129,0.12)',
                            color:
                              w.ampStatus === 'hook_effect'
                                ? 'var(--danger)'
                                : w.ampStatus === 'kinetic_outlier'
                                  ? 'var(--warning)'
                                  : 'var(--success)',
                          }}
                        >
                          {w.ampStatus}
                        </span>
                      </td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{w.cqLinReg !== null ? w.cqLinReg.toFixed(2) : '—'}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{w.cqTd0 !== null ? w.cqTd0.toFixed(2) : '—'}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{w.cqCy0 !== null ? w.cqCy0.toFixed(2) : '—'}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{w.individualEfficiency !== null ? w.individualEfficiency.toFixed(3) : '—'}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">
                        {w.meltTargetFraction !== null && w.meltTargetFraction !== undefined
                          ? `${(w.meltTargetFraction * 100).toFixed(1)}%`
                          : '—'}
                      </td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums font-semibold">
                        {kinCfg.enableMeltDeconvolution && w.meltCorrectedCq !== null && w.meltCorrectedCq !== undefined
                          ? w.meltCorrectedCq.toFixed(2)
                          : w.selectedCq !== null
                            ? w.selectedCq.toFixed(2)
                            : '—'}
                      </td>
                      {limEnabled && (
                        <td className="px-2.5 py-1.5 text-right tabular-nums">
                          {w.nCopy !== null ? w.nCopy.toExponential(2) : '—'}
                        </td>
                      )}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
