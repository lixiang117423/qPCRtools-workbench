import React from 'react';
import { Check, ShieldCheck } from 'lucide-react';
import { useWorkbenchStore } from '../../store/workbenchStore';
import { t } from '../../i18n';

export const RefStabilityView: React.FC = () => {
  const report = useWorkbenchStore((s) => s.derived.refStability);
  const useEff = useWorkbenchStore((s) => s.project.analysisConfig.refStabilityUseEfficiency ?? true);
  const locale = useWorkbenchStore((s) => s.locale);
  const updateAnalysisConfig = useWorkbenchStore((s) => s.updateAnalysisConfig);
  const showToast = useWorkbenchStore((s) => s.showToast);

  if (!report || report.genes.length < 2) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm" style={{ color: 'var(--text-muted)' }}>
        At least 2 candidate genes are required for reference gene stability evaluation.
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-auto p-3 space-y-3">
      {/* 推荐结论横幅 */}
      <div
        className="rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-[15px]">
            <ShieldCheck className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <span>Reference Gene Stability Suite (geNorm + NormFinder + BestKeeper + ΔCt)</span>
          </div>
          <div className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            geNorm recommended pair: <strong className="italic">{report.recommendedPair.join(' + ')}</strong>
            {report.normFinderBestPair && (
              <>
                {' '}· NormFinder best pair: <strong className="italic">{report.normFinderBestPair.join(' + ')}</strong>{' '}
                (ρ = {report.normFinderBestPairStability?.toFixed(3)})
              </>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-md border cursor-pointer" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
            <input
              type="checkbox"
              checked={useEff}
              onChange={(e) => updateAnalysisConfig({ refStabilityUseEfficiency: e.target.checked })}
            />
            <span>{useEff ? 'Efficiency-Aware (MIQE 2.0)' : 'Assume E=2 (RefFinder-like)'}</span>
          </label>
          <button
            type="button"
            onClick={() => {
              updateAnalysisConfig({ referenceGenes: report.recommendedPair });
              showToast(`Applied reference genes: ${report.recommendedPair.join(', ')}`);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[13px] font-medium text-white"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Check className="w-3.5 h-3.5" />
            <span>{t(locale, 'applyRefPair')}</span>
          </button>
        </div>
      </div>

      {/* 综合排名表 */}
      <div
        className="rounded-lg border overflow-hidden"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="px-3 py-2 border-b text-[13px] font-semibold" style={{ borderColor: 'var(--border-subtle)' }}>
          Comprehensive Stability Ranking (Lower = More Stable)
        </div>
        <div className="overflow-x-auto">
        <table className="w-full text-[13px] border-collapse whitespace-nowrap">
          <thead style={{ backgroundColor: 'var(--bg-elevated)' }}>
            <tr className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <th className="text-left px-3 py-2 font-semibold">Rank</th>
              <th className="text-left px-3 py-2 font-semibold">Gene</th>
              <th className="text-right px-3 py-2 font-semibold">Eff (E)</th>
              <th className="text-right px-3 py-2 font-semibold">GeoMean Rank</th>
              <th className="text-right px-3 py-2 font-semibold">geNorm M</th>
              <th className="text-right px-3 py-2 font-semibold">NormFinder ρ</th>
              <th className="text-right px-3 py-2 font-semibold">ΔCt Mean SD</th>
              <th className="text-right px-3 py-2 font-semibold">BestKeeper SD</th>
              <th className="text-right px-3 py-2 font-semibold">BestKeeper CV%</th>
              <th className="text-right px-3 py-2 font-semibold">BK r (P)</th>
            </tr>
          </thead>
          <tbody>
            {report.genes.map((g) => (
              <tr key={g.gene} className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <td className="px-3 py-2 tabular-nums font-semibold">#{g.comprehensiveRank}</td>
                <td className="px-3 py-2 italic font-medium">{g.gene}</td>
                <td className="px-3 py-2 text-right tabular-nums">{(report.efficienciesUsed[g.gene] ?? 2).toFixed(3)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{g.comprehensiveGeoMeanRank.toFixed(2)}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {Number.isFinite(g.geNormM) ? g.geNormM.toFixed(4) : '—'}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {Number.isFinite(g.normFinderStability) ? g.normFinderStability.toFixed(4) : '—'}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {Number.isFinite(g.deltaCtMeanSd) ? g.deltaCtMeanSd.toFixed(4) : '—'}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{g.bestKeeperSd.toFixed(4)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{g.bestKeeperCv.toFixed(2)}%</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {Number.isFinite(g.bestKeeperR)
                    ? `${g.bestKeeperR.toFixed(3)} (${g.bestKeeperP < 0.001 ? '<0.001' : g.bestKeeperP.toFixed(3)})`
                    : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {/* geNorm 逐步剔除路径 */}
      <div
        className="rounded-lg border overflow-hidden"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="px-3 py-2 border-b text-[13px] font-semibold" style={{ borderColor: 'var(--border-subtle)' }}>
          geNorm Stepwise Elimination &amp; Pairwise Variation (V_n/n+1; MIQE threshold &lt; 0.15)
        </div>
        <div className="overflow-x-auto">
        <table className="w-full text-[13px] border-collapse">
          <thead style={{ backgroundColor: 'var(--bg-elevated)' }}>
            <tr className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <th className="text-left px-3 py-1.5 font-semibold">Step</th>
              <th className="text-left px-3 py-1.5 font-semibold">Remaining Genes</th>
              <th className="text-left px-3 py-1.5 font-semibold">Eliminated</th>
              <th className="text-right px-3 py-1.5 font-semibold">Avg M</th>
              <th className="text-right px-3 py-1.5 font-semibold">Pairwise V</th>
            </tr>
          </thead>
          <tbody>
            {report.geNormSteps.map((st) => (
              <tr key={st.step} className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <td className="px-3 py-2 tabular-nums">{st.step}</td>
                <td className="px-3 py-2 italic">{st.remainingGenes.join(', ')}</td>
                <td className="px-3 py-2 italic" style={{ color: st.eliminatedGene ? 'var(--danger)' : 'var(--success)' }}>
                  {st.eliminatedGene ?? 'Final Pair'}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{st.averageM.toFixed(4)}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {st.pairwiseV !== null && st.pairwiseV !== undefined ? st.pairwiseV.toFixed(4) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
};
