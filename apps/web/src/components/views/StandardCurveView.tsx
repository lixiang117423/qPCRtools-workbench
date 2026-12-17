import React, { useMemo } from 'react';
import { CheckCircle2, RefreshCw, XCircle } from 'lucide-react';
import { renderStandardCurveSvg } from '@qpcrtools/core';
import { useWorkbenchStore } from '../../store/workbenchStore';
import { t } from '../../i18n';

export const StandardCurveView: React.FC = () => {
  const scConfig = useWorkbenchStore((s) => s.project.standardCurveConfig);
  const curves = useWorkbenchStore((s) => s.derived.standardCurves);
  const locale = useWorkbenchStore((s) => s.locale);
  const updateScConfig = useWorkbenchStore((s) => s.updateStandardCurveConfig);
  const syncEfficiencies = useWorkbenchStore((s) => s.syncStandardCurvesToLibrary);

  const svgHtml = useMemo(() => renderStandardCurveSvg(curves, 17, 10.5), [curves]);

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* 参数控制条 */}
      <div
        className="px-3 py-2 border-b flex flex-wrap items-center justify-between gap-3 shrink-0"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center gap-3 text-[13px]">
          <label className="flex items-center gap-1.5">
            <span style={{ color: 'var(--text-muted)' }}>Dilution:</span>
            <input
              type="number"
              min={2}
              step={1}
              value={scConfig.dilution}
              onChange={(e) => updateScConfig({ dilution: Math.max(2, Number(e.target.value) || 4) })}
              className="w-14 px-1.5 py-0.5 rounded border tabular-nums"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            />
          </label>
          <label className="flex items-center gap-1.5">
            <span style={{ color: 'var(--text-muted)' }}>Min Conc:</span>
            <input
              type="number"
              value={scConfig.lowestConcen}
              onChange={(e) => updateScConfig({ lowestConcen: Number(e.target.value) || 0 })}
              className="w-20 px-1.5 py-0.5 rounded border tabular-nums"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            />
          </label>
          <label className="flex items-center gap-1.5">
            <span style={{ color: 'var(--text-muted)' }}>Max Conc:</span>
            <input
              type="number"
              value={scConfig.highestConcen}
              onChange={(e) => updateScConfig({ highestConcen: Number(e.target.value) || 4096 })}
              className="w-20 px-1.5 py-0.5 rounded border tabular-nums"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            />
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={scConfig.byMean}
              onChange={(e) => updateScConfig({ byMean: e.target.checked })}
            />
            <span>Fit by concentration mean</span>
          </label>
          <label className="flex items-center gap-1.5">
            <span style={{ color: 'var(--text-muted)' }}>Regression:</span>
            <select
              value={scConfig.regressionMode ?? 'ols'}
              onChange={(e) => updateScConfig({ regressionMode: e.target.value as 'ols' | 'wls' })}
              className="px-2 py-0.5 rounded border text-xs"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <option value="ols">OLS (Standard)</option>
              <option value="wls">WLS (Tellinghuisen 2014)</option>
            </select>
          </label>
        </div>

        <button
          type="button"
          onClick={syncEfficiencies}
          disabled={curves.length === 0}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[13px] font-medium text-white disabled:opacity-40"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{t(locale, 'syncEfficiencies')}</span>
        </button>
      </div>

      {/* 主内容：上方多面板矢量图 + 下方拟合明细表 */}
      <div className="flex-1 overflow-auto p-3 space-y-3">
        <div
          className="rounded-lg border p-3 flex justify-center overflow-x-auto"
          style={{ backgroundColor: '#FFFFFF', borderColor: 'var(--border-subtle)' }}
          dangerouslySetInnerHTML={{ __html: svgHtml }}
        />

        <div
          className="rounded-lg border overflow-hidden"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <table className="w-full text-[13px] border-collapse">
            <thead style={{ backgroundColor: 'var(--bg-elevated)' }}>
              <tr className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <th className="text-left px-3 py-2 font-semibold">Gene</th>
                <th className="text-right px-3 py-2 font-semibold">Slope</th>
                <th className="text-right px-3 py-2 font-semibold">Intercept</th>
                <th className="text-right px-3 py-2 font-semibold">R²</th>
                <th className="text-right px-3 py-2 font-semibold">Efficiency (%)</th>
                <th className="text-right px-3 py-2 font-semibold">Amp Factor</th>
                <th className="text-right px-3 py-2 font-semibold">Quad P (Δχ²)</th>
                <th className="text-right px-3 py-2 font-semibold">LoD / LoQ</th>
                <th className="text-left px-3 py-2 font-semibold">Formula</th>
                <th className="text-left px-3 py-2 font-semibold">MIQE QC</th>
              </tr>
            </thead>
            <tbody>
              {curves.map((c) => {
                const pass = c.passR2 && c.passEfficiency;
                return (
                  <tr key={c.gene} className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                    <td className="px-3 py-2 italic font-medium">{c.gene}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{c.slope.toFixed(4)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{c.intercept.toFixed(3)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{c.rSquared.toFixed(4)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{(c.efficiency * 100).toFixed(2)}%</td>
                    <td className="px-3 py-2 text-right tabular-nums">{c.amplificationFactor.toFixed(4)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {c.quadraticPValue !== null && c.quadraticPValue !== undefined
                        ? `${c.quadraticPValue < 0.001 ? '<0.001' : c.quadraticPValue.toFixed(3)} (${(c.nonlinearityChiSq ?? 0).toFixed(2)})`
                        : '—'}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-xs">
                      {c.lod !== null && c.lod !== undefined ? `${c.lod}` : '—'}
                      {' / '}
                      {c.loqLow !== null && c.loqHigh !== null ? `${c.loqLow}–${c.loqHigh}` : '—'}
                    </td>
                    <td className="px-3 py-2 tabular-nums">{c.formula}</td>
                    <td className="px-3 py-2">
                      {pass ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--success)' }}>
                          <CheckCircle2 className="w-3.5 h-3.5" /> PASS
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--danger)' }}>
                          <XCircle className="w-3.5 h-3.5" /> {!c.passR2 ? 'Low R²' : 'Eff Out of Range'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
