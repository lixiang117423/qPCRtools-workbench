import React, { useMemo, useState } from 'react';
import { Bot, Calculator, Copy, Download, FileCode2, Grid3X3, Upload } from 'lucide-react';
import {
  analyzePoissonAndVarPcr,
  buildMcmcQpcrInputCsv,
  buildMcmcQpcrScript,
  calculateTwoGroupPower,
  comparePlateLayoutStrategies,
  DEFAULT_MCMC_QPCR_CONFIG,
  parseMcmcQpcrResultsCsv,
  renderMcmcForestSvg,
  renderPoissonDesignSvg,
  type McmcQpcrConfig,
  type McmcQpcrModelType,
} from '@qpcrtools/core';
import { useWorkbenchStore } from '../../store/workbenchStore';
import { saveTextFile } from '../../lib/platform';

const SAMPLE_MCMC_CSV = `Gene,Contrast,Log2FC,Lower95,Upper95,pMCMC
OsPR1a,SA_6h,3.12,2.45,3.81,0.0002
OsWRKY45,SA_6h,2.24,1.61,2.89,0.0008
OsNAC4,SA_6h,0.42,-0.18,1.03,0.164
OsPR1a,Mock_6h,0.11,-0.45,0.68,0.682`;

export const DesignBridgeView: React.FC = () => {
  const project = useWorkbenchStore((s) => s.project);
  const expressionPlate = useWorkbenchStore((s) => s.derived.expressionPlate);
  const mcmcImportedRows = useWorkbenchStore((s) => s.mcmcImportedRows);
  const setMcmcImportedRows = useWorkbenchStore((s) => s.setMcmcImportedRows);
  const showToast = useWorkbenchStore((s) => s.showToast);

  const [subTab, setSubTab] = useState<'planner' | 'mcmc' | 'mcp'>('planner');

  // Poisson / varPCR 参数
  const [meanCopies, setMeanCopies] = useState(10);
  const [efficiencyPct, setEfficiencyPct] = useState(98);
  const [nTechReps, setNTechReps] = useState(3);
  const [observedCqSd, setObservedCqSd] = useState(0.45);
  const [assayFloorCqSd, setAssayFloorCqSd] = useState(0.05);

  // 功效计算器参数
  const [targetLog2Fc, setTargetLog2Fc] = useState(1.0);
  const [bioSdLog2, setBioSdLog2] = useState(0.45);
  const [alpha, setAlpha] = useState(0.05);
  const [targetPower, setTargetPower] = useState(0.8);

  // 孔板布局规划参数
  const [nGroups, setNGroups] = useState(4);
  const [nBioRepsPerGroup, setNBioRepsPerGroup] = useState(4);
  const [planTechReps, setPlanTechReps] = useState(3);
  const [nTargetGenes, setNTargetGenes] = useState(6);
  const [nRefGenes, setNRefGenes] = useState(2);
  const [plateFormat, setPlateFormat] = useState<96 | 384>(96);
  const [includeNtc, setIncludeNtc] = useState(true);
  const [includeNoRt, setIncludeNoRt] = useState(false);
  const [nIrcWells, setNIrcWells] = useState(2);

  // MCMC.qpcr 配置
  const [mcmcCfg, setMcmcCfg] = useState<McmcQpcrConfig>(DEFAULT_MCMC_QPCR_CONFIG);

  const poissonRes = useMemo(
    () =>
      analyzePoissonAndVarPcr({
        meanCopies,
        efficiency: efficiencyPct / 100,
        nTechReps,
        observedCqSd,
        assayFloorCqSd,
      }),
    [meanCopies, efficiencyPct, nTechReps, observedCqSd, assayFloorCqSd]
  );

  const poissonSvg = useMemo(() => renderPoissonDesignSvg(poissonRes), [poissonRes]);

  const powerRes = useMemo(
    () =>
      calculateTwoGroupPower({
        targetLog2Fc,
        bioSdLog2,
        alpha,
        targetPower,
      }),
    [targetLog2Fc, bioSdLog2, alpha, targetPower]
  );

  const platePlan = useMemo(
    () =>
      comparePlateLayoutStrategies({
        nGroups,
        nBioRepsPerGroup,
        nTechReps: planTechReps,
        nTargetGenes,
        nRefGenes,
        plateFormat,
        includeNtcPerGene: includeNtc,
        includeNoRtPerSample: includeNoRt,
        nIrcWellsPerGene: nIrcWells,
      }),
    [nGroups, nBioRepsPerGroup, planTechReps, nTargetGenes, nRefGenes, plateFormat, includeNtc, includeNoRt, nIrcWells]
  );

  const mcmcScript = useMemo(() => {
    if (!expressionPlate) return '# No active expression plate loaded.';
    return buildMcmcQpcrScript({ project, plate: expressionPlate, config: mcmcCfg });
  }, [project, expressionPlate, mcmcCfg]);

  const mcmcForestSvg = useMemo(() => renderMcmcForestSvg(mcmcImportedRows), [mcmcImportedRows]);

  const baseName = project.name.replace(/[^\w.-]+/g, '_').slice(0, 36) || 'qpcr_project';
  const inputCls = 'w-full px-2 py-1 rounded border text-xs tabular-nums outline-none';
  const inputStyle = {
    backgroundColor: 'var(--bg-elevated)',
    borderColor: 'var(--border-subtle)',
    color: 'var(--text-primary)',
  };

  const handleImportMcmcFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then((text) => {
      const parsed = parseMcmcQpcrResultsCsv(text);
      if (parsed.length === 0) {
        showToast('No valid MCMC.qpcr rows detected (expected Gene, Contrast, Log2FC, Lower95, Upper95, pMCMC).');
        return;
      }
      setMcmcImportedRows(parsed);
      showToast(`Imported ${parsed.length} MCMC.qpcr posterior rows.`);
    });
    e.target.value = '';
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* 顶部子模式切换 */}
      <div
        className="px-4 py-2 border-b flex items-center justify-between gap-3 shrink-0"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('planner')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors"
            style={{
              backgroundColor: subTab === 'planner' ? 'var(--accent-soft)' : 'var(--bg-elevated)',
              borderColor: subTab === 'planner' ? 'var(--accent)' : 'var(--border-subtle)',
              color: subTab === 'planner' ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>Poisson / varPCR &amp; Plate Planner</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('mcmc')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors"
            style={{
              backgroundColor: subTab === 'mcmc' ? 'var(--accent-soft)' : 'var(--bg-elevated)',
              borderColor: subTab === 'mcmc' ? 'var(--accent)' : 'var(--border-subtle)',
              color: subTab === 'mcmc' ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            <FileCode2 className="w-3.5 h-3.5" />
            <span>MCMC.qpcr Local R Bridge</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('mcp')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors"
            style={{
              backgroundColor: subTab === 'mcp' ? 'var(--accent-soft)' : 'var(--bg-elevated)',
              borderColor: subTab === 'mcp' ? 'var(--accent)' : 'var(--border-subtle)',
              color: subTab === 'mcp' ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            <Bot className="w-3.5 h-3.5" />
            <span>AI Agent MCP</span>
          </button>
        </div>
        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
          MIQE 2.0 Experimental Design · Power &amp; Bayesian HPD Workflow
        </div>
      </div>

      {/* 内容区 */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {subTab === 'planner' ? (
          <>
            {/* 第一块：Poisson 低拷贝 & varPCR 理论诊断 + Power */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div
                className="lg:col-span-4 rounded-xl border p-3.5 space-y-3"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                  Low-Copy Poisson &amp; varPCR Parameters
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div>
                    <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>Mean Copies (λ)</label>
                    <input
                      type="number"
                      min={0.5}
                      step={0.5}
                      value={meanCopies}
                      onChange={(e) => setMeanCopies(Math.max(0.5, Number(e.target.value) || 1))}
                      className={inputCls}
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>Efficiency E (%)</label>
                    <input
                      type="number"
                      min={50}
                      max={120}
                      step={1}
                      value={efficiencyPct}
                      onChange={(e) => setEfficiencyPct(Math.min(120, Math.max(50, Number(e.target.value) || 100)))}
                      className={inputCls}
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>Tech Replicates</label>
                    <input
                      type="number"
                      min={1}
                      max={12}
                      value={nTechReps}
                      onChange={(e) => setNTechReps(Math.max(1, Math.round(Number(e.target.value) || 1)))}
                      className={inputCls}
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>Observed Cq SD</label>
                    <input
                      type="number"
                      min={0}
                      step={0.05}
                      value={observedCqSd}
                      onChange={(e) => setObservedCqSd(Math.max(0, Number(e.target.value) || 0))}
                      className={inputCls}
                      style={inputStyle}
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>Assay Floor Cq SD (Pipetting / Instrument)</label>
                    <input
                      type="number"
                      min={0}
                      step={0.01}
                      value={assayFloorCqSd}
                      onChange={(e) => setAssayFloorCqSd(Math.max(0, Number(e.target.value) || 0))}
                      className={inputCls}
                      style={inputStyle}
                    />
                  </div>
                </div>

                <div className="pt-2.5 border-t space-y-2" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                    Two-Group BioRep Power Calculator
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>Target |log2FC|</label>
                      <input
                        type="number"
                        min={0.1}
                        step={0.1}
                        value={targetLog2Fc}
                        onChange={(e) => setTargetLog2Fc(Math.max(0.1, Number(e.target.value) || 1))}
                        className={inputCls}
                        style={inputStyle}
                      />
                    </div>
                    <div>
                      <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>Bio SD (log2)</label>
                      <input
                        type="number"
                        min={0.05}
                        step={0.05}
                        value={bioSdLog2}
                        onChange={(e) => setBioSdLog2(Math.max(0.05, Number(e.target.value) || 0.5))}
                        className={inputCls}
                        style={inputStyle}
                      />
                    </div>
                    <div>
                      <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>Alpha (2-sided)</label>
                      <select
                        value={alpha}
                        onChange={(e) => setAlpha(Number(e.target.value))}
                        className={inputCls}
                        style={inputStyle}
                      >
                        <option value={0.05}>0.05</option>
                        <option value={0.01}>0.01</option>
                        <option value={0.001}>0.001</option>
                      </select>
                    </div>
                    <div>
                      <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>Target Power</label>
                      <select
                        value={targetPower}
                        onChange={(e) => setTargetPower(Number(e.target.value))}
                        className={inputCls}
                        style={inputStyle}
                      >
                        <option value={0.8}>80%</option>
                        <option value={0.9}>90%</option>
                        <option value={0.95}>95%</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-8 space-y-3">
                {/* KPI 卡片 */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <div className="rounded-lg border p-2.5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>LoD95 (1 well)</div>
                    <div className="text-base font-semibold tabular-nums">{poissonRes.lod95SingleWell.toFixed(2)}</div>
                    <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {poissonRes.lod95MultiRep.toFixed(2)} / {nTechReps} reps
                    </div>
                  </div>
                  <div className="rounded-lg border p-2.5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>P(Detect)</div>
                    <div className="text-base font-semibold tabular-nums">{(poissonRes.pDetectSingleWell * 100).toFixed(1)}%</div>
                    <div className="text-[11px] tabular-nums" style={{ color: 'var(--success)' }}>
                      ≥1/{nTechReps}: {(poissonRes.pDetectAnyRep * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-lg border p-2.5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Poisson Cq SD</div>
                    <div className="text-base font-semibold tabular-nums">{poissonRes.poissonCqSd.toFixed(3)}</div>
                    <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      CV = {(poissonRes.poissonCvSingle * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-lg border p-2.5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>varPCR λ̂ (Diag)</div>
                    <div className="text-base font-semibold tabular-nums">
                      {poissonRes.varPcrEstimatedCopies !== null ? poissonRes.varPcrEstimatedCopies.toFixed(1) : '—'}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>copies / rxn</div>
                  </div>
                  <div className="rounded-lg border p-2.5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Required BioReps</div>
                    <div className="text-base font-semibold tabular-nums" style={{ color: 'var(--accent)' }}>
                      n = {powerRes.nPerGroup} / grp
                    </div>
                    <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      Power {(powerRes.achievedPower * 100).toFixed(1)}%
                    </div>
                  </div>
                </div>

                {/* 双面板 SVG 曲线 */}
                <div
                  className="rounded-xl border p-3 flex justify-center overflow-x-auto"
                  style={{ backgroundColor: '#FFFFFF', borderColor: 'var(--border-subtle)' }}
                  dangerouslySetInnerHTML={{ __html: poissonSvg }}
                />

                <div
                  className="rounded-lg border px-3 py-2 text-[11px]"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                >
                  <strong>Theoretical Caveat (Kubista et al., 2026):</strong> The varPCR variance-to-mean copy estimator (λ̂) is provided solely as an experimental-design and low-copy stochasticity diagnostic, not as a replacement for standard curves or relative quantification.
                </div>
              </div>
            </div>

            {/* 第二块：Sample Maximization vs Gene Maximization 孔板规划 */}
            <div
              className="rounded-xl border p-4 space-y-3"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                  <Grid3X3 className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                  <span>MIQE 2.0 Plate Layout Planner — Sample Maximization vs Gene Maximization</span>
                </div>
                <div className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {platePlan.totalBiologicalSamples} biological samples × {platePlan.totalGenes} total genes
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
                <div>
                  <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>Groups</label>
                  <input type="number" min={1} value={nGroups} onChange={(e) => setNGroups(Math.max(1, Number(e.target.value) || 1))} className={inputCls} style={inputStyle} />
                </div>
                <div>
                  <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>BioReps/Grp</label>
                  <input type="number" min={1} value={nBioRepsPerGroup} onChange={(e) => setNBioRepsPerGroup(Math.max(1, Number(e.target.value) || 1))} className={inputCls} style={inputStyle} />
                </div>
                <div>
                  <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>TechReps</label>
                  <input type="number" min={1} value={planTechReps} onChange={(e) => setPlanTechReps(Math.max(1, Number(e.target.value) || 1))} className={inputCls} style={inputStyle} />
                </div>
                <div>
                  <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>Target Genes</label>
                  <input type="number" min={1} value={nTargetGenes} onChange={(e) => setNTargetGenes(Math.max(1, Number(e.target.value) || 1))} className={inputCls} style={inputStyle} />
                </div>
                <div>
                  <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>Ref Genes</label>
                  <input type="number" min={0} value={nRefGenes} onChange={(e) => setNRefGenes(Math.max(0, Number(e.target.value) || 0))} className={inputCls} style={inputStyle} />
                </div>
                <div>
                  <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>Plate Format</label>
                  <select value={plateFormat} onChange={(e) => setPlateFormat(Number(e.target.value) as 96 | 384)} className={inputCls} style={inputStyle}>
                    <option value={96}>96-well</option>
                    <option value={384}>384-well</option>
                  </select>
                </div>
                <div>
                  <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>IRC Wells/Gene</label>
                  <input type="number" min={0} value={nIrcWells} onChange={(e) => setNIrcWells(Math.max(0, Number(e.target.value) || 0))} className={inputCls} style={inputStyle} />
                </div>
                <label className="flex items-center gap-1.5 pt-4 cursor-pointer">
                  <input type="checkbox" checked={includeNtc} onChange={(e) => setIncludeNtc(e.target.checked)} />
                  <span>Include NTC</span>
                </label>
                <label className="flex items-center gap-1.5 pt-4 cursor-pointer">
                  <input type="checkbox" checked={includeNoRt} onChange={(e) => setIncludeNoRt(e.target.checked)} />
                  <span>Include -RT</span>
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                {[platePlan.sampleMax, platePlan.geneMax].map((st) => {
                  const isRec = platePlan.recommended === st.strategy;
                  const title =
                    st.strategy === 'sample_maximization'
                      ? 'Sample Maximization (All Samples / Gene on Same Plate)'
                      : 'Gene Maximization (All Genes / Sample on Same Plate)';
                  return (
                    <div
                      key={st.strategy}
                      className="rounded-lg border p-3 space-y-2 text-xs"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: isRec ? 'var(--accent)' : 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[13px]">{title}</span>
                        {isRec && (
                          <span
                            className="px-2 py-0.5 rounded-full text-[10px] font-semibold text-white shrink-0"
                            style={{ backgroundColor: 'var(--accent)' }}
                          >
                            Recommended
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-4 gap-2 tabular-nums">
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>Plates</div>
                          <div className="font-semibold text-sm">{st.platesNeeded}</div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>Wells Used</div>
                          <div className="font-semibold text-sm">{st.wellsUsed}</div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>Utilization</div>
                          <div className="font-semibold text-sm">{st.utilizationPct.toFixed(1)}%</div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>IRC Needed</div>
                          <div
                            className="font-semibold text-sm"
                            style={{ color: st.ircRequired ? 'var(--warning)' : 'var(--success)' }}
                          >
                            {st.ircRequired ? `Yes (+${st.ircWellsAdded})` : 'No'}
                          </div>
                        </div>
                      </div>
                      <div style={{ color: 'var(--text-muted)' }}>{st.notes}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        ) : subTab === 'mcmc' ? (
          /* Tab 2: MCMC.qpcr Local R Bridge */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div
              className="lg:col-span-4 rounded-xl border p-3.5 space-y-3"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                MCMC.qpcr Bayesian Configuration
              </div>
              <div className="space-y-2.5 text-xs">
                <div>
                  <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>Normalization Prior Model</label>
                  <select
                    value={mcmcCfg.modelType}
                    onChange={(e) => setMcmcCfg({ ...mcmcCfg, modelType: e.target.value as McmcQpcrModelType })}
                    className={inputCls}
                    style={inputStyle}
                  >
                    <option value="informed">Informed (Soft Reference Priors — Recommended)</option>
                    <option value="naive">Naive (No Reference Genes Required)</option>
                    <option value="classic">Classic (Fixed Reference Genes)</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>Single-Molecule Cq1</label>
                    <input
                      type="number"
                      min={30}
                      max={45}
                      step={0.5}
                      value={mcmcCfg.cq1}
                      onChange={(e) => setMcmcCfg({ ...mcmcCfg, cq1: Number(e.target.value) || 37 })}
                      className={inputCls}
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>MCMC Iterations (nitt)</label>
                    <input
                      type="number"
                      min={2000}
                      step={1000}
                      value={mcmcCfg.nitt}
                      onChange={(e) => setMcmcCfg({ ...mcmcCfg, nitt: Math.max(2000, Number(e.target.value) || 13000) })}
                      className={inputCls}
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>Burn-in</label>
                    <input
                      type="number"
                      min={500}
                      step={500}
                      value={mcmcCfg.burnin}
                      onChange={(e) => setMcmcCfg({ ...mcmcCfg, burnin: Math.max(500, Number(e.target.value) || 3000) })}
                      className={inputCls}
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label className="block mb-1" style={{ color: 'var(--text-muted)' }}>Thinning</label>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={mcmcCfg.thin}
                      onChange={(e) => setMcmcCfg({ ...mcmcCfg, thin: Math.max(1, Number(e.target.value) || 10) })}
                      className={inputCls}
                      style={inputStyle}
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={mcmcCfg.includeBlockRandom}
                    onChange={(e) => setMcmcCfg({ ...mcmcCfg, includeBlockRandom: e.target.checked })}
                  />
                  <span>Include Block / Batch as Random Effect</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={mcmcCfg.embedDataInline}
                    onChange={(e) => setMcmcCfg({ ...mcmcCfg, embedDataInline: e.target.checked })}
                  />
                  <span>Embed Plate Cq Data Inline (1-File Script)</span>
                </label>

                <div className="pt-2 border-t space-y-2" style={{ borderColor: 'var(--border-subtle)' }}>
                  <button
                    type="button"
                    disabled={!expressionPlate}
                    onClick={() =>
                      saveTextFile(`${baseName}_mcmc_qpcr.R`, mcmcScript).then((ok) => {
                        if (ok) showToast(`Saved ${baseName}_mcmc_qpcr.R`);
                      })
                    }
                    className="w-full py-1.5 px-3 rounded-md text-xs font-medium text-white flex items-center justify-center gap-1.5"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Runnable .R Script</span>
                  </button>

                  {!mcmcCfg.embedDataInline && expressionPlate && (
                    <button
                      type="button"
                      onClick={async () => {
                        const { dataCsv, efficiencyCsv } = buildMcmcQpcrInputCsv(expressionPlate, project.geneLibrary);
                        await saveTextFile('mcmc_qpcr_input.csv', dataCsv, 'text/csv;charset=utf-8');
                        await saveTextFile('mcmc_qpcr_efficiencies.csv', efficiencyCsv, 'text/csv;charset=utf-8');
                        showToast('Saved mcmc_qpcr_input.csv & mcmc_qpcr_efficiencies.csv');
                      }}
                      className="w-full py-1.5 px-3 rounded-md text-xs font-medium border flex items-center justify-center gap-1.5"
                      style={{ borderColor: 'var(--border-strong)' }}
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Input &amp; Efficiency CSVs</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(`Rscript "${baseName}_mcmc_qpcr.R"`);
                      showToast('Copied Rscript command to clipboard');
                    }}
                    className="w-full py-1.5 px-3 rounded-md text-xs font-medium border flex items-center justify-center gap-1.5"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Rscript Command</span>
                  </button>

                  <label
                    className="w-full py-1.5 px-3 rounded-md text-xs font-medium border flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import mcmc_qpcr_results.csv</span>
                    <input type="file" accept=".csv,.tsv,.txt" className="hidden" onChange={handleImportMcmcFile} />
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      setMcmcImportedRows(parseMcmcQpcrResultsCsv(SAMPLE_MCMC_CSV));
                      showToast('Loaded sample MCMC.qpcr posterior output preview');
                    }}
                    className="w-full py-1 px-2 rounded text-[11px] hover:underline"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Load Sample MCMC.qpcr Output Preview
                  </button>
                </div>
              </div>
            </div>

            <div className="lg:col-span-8 space-y-3">
              {mcmcImportedRows.length > 0 && (
                <div
                  className="rounded-xl border p-3.5 space-y-3"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">Imported MCMC.qpcr Posterior Results ({mcmcImportedRows.length} rows)</span>
                    <button
                      type="button"
                      onClick={() => setMcmcImportedRows([])}
                      className="text-[11px] hover:underline"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Clear
                    </button>
                  </div>
                  <div
                    className="rounded-lg border p-2 flex justify-center overflow-x-auto"
                    style={{ backgroundColor: '#FFFFFF', borderColor: 'var(--border-subtle)' }}
                    dangerouslySetInnerHTML={{ __html: mcmcForestSvg }}
                  />
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                          <th className="text-left px-2.5 py-1.5">Gene</th>
                          <th className="text-left px-2.5 py-1.5">Contrast</th>
                          <th className="text-right px-2.5 py-1.5">Posterior Log2FC</th>
                          <th className="text-right px-2.5 py-1.5">95% HPD Interval</th>
                          <th className="text-right px-2.5 py-1.5">pMCMC</th>
                          <th className="text-left px-2.5 py-1.5">Sig</th>
                        </tr>
                      </thead>
                      <tbody>
                        {mcmcImportedRows.map((row, idx) => (
                          <tr key={`${row.gene}_${row.contrast}_${idx}`} className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                            <td className="px-2.5 py-1.5 italic font-medium">{row.gene}</td>
                            <td className="px-2.5 py-1.5">{row.contrast}</td>
                            <td className="px-2.5 py-1.5 text-right tabular-nums">{row.log2Fc.toFixed(3)}</td>
                            <td className="px-2.5 py-1.5 text-right tabular-nums">
                              [{row.lower95.toFixed(3)}, {row.upper95.toFixed(3)}]
                            </td>
                            <td className="px-2.5 py-1.5 text-right tabular-nums">
                              {Number.isFinite(row.pMcmc) ? row.pMcmc.toFixed(4) : '—'}
                            </td>
                            <td className="px-2.5 py-1.5 font-semibold">{row.significance}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div
                className="rounded-xl border overflow-hidden"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div
                  className="px-3 py-2 border-b text-xs font-semibold flex items-center justify-between"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  <span>Generated R Script Preview ({baseName}_mcmc_qpcr.R)</span>
                  <span style={{ color: 'var(--text-muted)' }}>Matz et al., 2013 · Poisson-Lognormal GLMM</span>
                </div>
                <pre
                  className="p-3 text-[11px] font-mono overflow-auto max-h-[380px] leading-relaxed"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {mcmcScript}
                </pre>
              </div>
            </div>
          </div>
        ) : (
          /* Tab 3: AI Agent MCP Interface */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div
              className="lg:col-span-5 rounded-xl border p-4 space-y-3"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                  Model Context Protocol (MCP) Client Setup
                </div>
                <span className="text-[11px] px-2 py-0.5 rounded-full font-medium" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                  stdio JSON-RPC 2.0
                </span>
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Connect <strong>Antigravity</strong>, <strong>Claude Desktop</strong>, <strong>Cursor</strong>, or <strong>Codex CLI</strong> directly to the local <code>@qpcrtools/mcp</code> server so AI agents can parse raw Cq files, annotate 96/384-well plates, run MIQE 2.0 quantification &amp; statistics, and export publication reports.
              </p>
              <pre
                className="p-3 rounded-lg border text-[11px] font-mono overflow-x-auto leading-relaxed"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              >{`{
  "mcpServers": {
    "qpcrtools": {
      "command": "node",
      "args": ["/path/to/qPCRtools-workbench/packages/qpcr-mcp/dist/server.js"]
    }
  }
}`}</pre>
              <button
                type="button"
                onClick={() => {
                  const cfg = JSON.stringify(
                    {
                      mcpServers: {
                        qpcrtools: {
                          command: 'node',
                          args: ['/path/to/qPCRtools-workbench/packages/qpcr-mcp/dist/server.js'],
                        },
                      },
                    },
                    null,
                    2
                  );
                  navigator.clipboard?.writeText(cfg);
                  showToast('Copied MCP server config JSON to clipboard');
                }}
                className="w-full py-1.5 px-3 rounded-md text-xs font-medium text-white flex items-center justify-center gap-1.5"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy mcp_config.json Snippet</span>
              </button>
            </div>

            <div
              className="lg:col-span-7 rounded-xl border overflow-hidden"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="px-3.5 py-2.5 border-b text-xs font-semibold" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
                Exposed AI Agent Tools (8) &amp; Resources (3)
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                      <th className="text-left px-3 py-2 font-semibold">MCP Tool</th>
                      <th className="text-left px-3 py-2 font-semibold">Capability</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ['qpcr_parse_plate', 'Parse raw Cq CSV/TSV/matrix, Excel, RDML v1.3, or RDES into a structured .qpcrproj'],
                      ['qpcr_edit_wells', 'Batch-edit Gene/Group/BioRep/TechRep/Sample/Role/Factor2/Block or auto-fill replicate/dilution series'],
                      ['qpcr_analyze_kinetics', 'Run LinRegPCR, TD0, Richards 5P/Cy0, hookreg, KOD/SOD, melt deconvolution & Ncopy'],
                      ['qpcr_standard_curve', 'Fit OLS/WLS standard curves, quadratic nonlinearity F-test, LoD/LoQ & sync efficiencies'],
                      ['qpcr_ref_stability', 'Evaluate efficiency-aware geNorm, NormFinder, BestKeeper & Comparative ΔCt rankings'],
                      ['qpcr_quantify_expression', 'Run 7 quantification methods, IRC/array norm, MNAR MI, assumptions, ANCOVA, 2-Way ANOVA & REML LMM'],
                      ['qpcr_design_planner', 'Compute Poisson LoD95, varPCR diagnostic, two-group power & Sample vs Gene Maximization layout'],
                      ['qpcr_export_report', 'Export SVG, Apple HIG HTML report, Excel .xlsx, RDML, RDES, R/MCMC.qpcr scripts & layout CSV'],
                    ].map(([tool, desc]) => (
                      <tr key={tool} className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                        <td className="px-3 py-2 font-mono font-medium whitespace-nowrap" style={{ color: 'var(--accent)' }}>{tool}</td>
                        <td className="px-3 py-2" style={{ color: 'var(--text-secondary)' }}>{desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
