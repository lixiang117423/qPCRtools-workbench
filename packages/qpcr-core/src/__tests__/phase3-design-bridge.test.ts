import { describe, expect, it } from 'vitest';
import {
  analyzePoissonAndVarPcr,
  buildMcmcQpcrScript,
  calculateExpression,
  calculateTwoGroupPower,
  comparePlateLayoutStrategies,
  createDemoWorkbenchProject,
  parseInstrumentText,
  parseMcmcQpcrResultsCsv,
  renderMcmcForestSvg,
  renderPoissonDesignSvg,
} from '../index.js';

describe('Phase 3: Multifactor/LMM wiring, Poisson/varPCR design planner, and MCMC.qpcr bridge', () => {
  it('wires 2-Way ANOVA and REML LMM into calculateExpression for factorial_lmm_2x2 preset', () => {
    const project = createDemoWorkbenchProject('factorial_lmm_2x2');
    const plate = project.plates[0];
    const res = calculateExpression(plate.wells, project.analysisConfig, project.geneLibrary);

    expect(res.twoWayAnova).toBeDefined();
    expect(res.lmmResults).toBeDefined();
    expect(res.twoWayAnova?.OsPR1).toBeDefined();
    expect(res.twoWayAnova?.OsPR1.factor1Name).toBe('Genotype');
    expect(res.twoWayAnova?.OsPR1.factor2Name).toBe('Timepoint');
    // OsPR1 has strong Genotype × Timepoint interaction
    expect(res.twoWayAnova!.OsPR1.pInteraction).toBeLessThan(0.01);
    expect(res.twoWayAnova!.OsPR1.rSquared).toBeGreaterThan(0.9);

    // REML LMM has 3 blocks and positive ICC
    expect(res.lmmResults?.OsPR1).toBeDefined();
    expect(res.lmmResults!.OsPR1.nBlocks).toBe(3);
    expect(res.lmmResults!.OsPR1.converged).toBe(true);
    expect(res.lmmResults!.OsWRKY45.icc).toBeGreaterThan(0);
  });

  it('auto-detects Factor2 and Block columns in instrument table parser', () => {
    const csv = [
      'Well,Gene,Group,BioRep,TechRep,Cq,Timepoint,Block',
      'A01,Actin,WT,1,1,18.1,0h,B1',
      'A02,GeneA,WT,1,1,24.2,0h,B1',
      'B01,Actin,Mut,1,1,18.2,6h,B2',
      'B02,GeneA,Mut,1,1,21.5,6h,B2',
    ].join('\n');
    const parsed = parseInstrumentText(csv);
    expect(parsed.suggestedMapping.factor2).toBe('Timepoint');
    expect(parsed.suggestedMapping.blockId).toBe('Block');
    expect(parsed.wells[0].factor2).toBe('0h');
    expect(parsed.wells[0].blockId).toBe('B1');
    expect(parsed.wells[2].factor2).toBe('6h');
    expect(parsed.wells[2].blockId).toBe('B2');
  });

  it('computes exact Poisson LoD95, Cq SD, varPCR estimator, and SVG curve', () => {
    const res = analyzePoissonAndVarPcr({
      meanCopies: 10,
      efficiency: 1.0,
      nTechReps: 3,
      observedCqSd: 0.45,
      assayFloorCqSd: 0.05,
    });
    expect(res.lod95SingleWell).toBeCloseTo(-Math.log(0.05), 10);
    expect(res.pDetectSingleWell).toBeCloseTo(1 - Math.exp(-10), 10);
    expect(res.pDetectAnyRep).toBeCloseTo(1 - Math.exp(-30), 10);
    expect(res.poissonCqSd).toBeCloseTo(1 / (Math.LN2 * Math.sqrt(10)), 10);

    // Round-trip varPCR check: feed exact poissonCqSd with floor=0 -> recovers meanCopies = 10
    const roundTrip = analyzePoissonAndVarPcr({
      meanCopies: 10,
      efficiency: 1.0,
      nTechReps: 3,
      observedCqSd: res.poissonCqSd,
      assayFloorCqSd: 0,
    });
    expect(roundTrip.varPcrEstimatedCopies).toBeCloseTo(10, 8);

    const svg = renderPoissonDesignSvg(res);
    expect(svg).toContain('<svg');
    expect(svg).toContain('LoD95');
  });

  it('compares Sample Maximization vs Gene Maximization and calculates two-sample power', () => {
    const plan = comparePlateLayoutStrategies({
      nGroups: 4,
      nBioRepsPerGroup: 4,
      nTechReps: 3,
      nTargetGenes: 6,
      nRefGenes: 2,
      plateFormat: 96,
      includeNtcPerGene: true,
      includeNoRtPerSample: false,
      nIrcWellsPerGene: 2,
    });
    expect(plan.totalBiologicalSamples).toBe(16);
    expect(plan.totalGenes).toBe(8);
    expect(plan.sampleMax.ircRequired).toBe(false);
    expect(plan.geneMax.ircRequired).toBe(true);
    expect(plan.recommended).toBe('sample_maximization');

    const pwr = calculateTwoGroupPower({
      targetLog2Fc: 1.0,
      bioSdLog2: 0.5,
      alpha: 0.05,
      targetPower: 0.8,
    });
    // R power.t.test(delta=1, sd=0.5, sig.level=0.05, power=0.8) -> n = 5.09 -> ceiling = 6
    expect(pwr.nPerGroup).toBe(6);
    expect(pwr.achievedPower).toBeGreaterThanOrEqual(0.8);
  });

  it('generates valid MCMC.qpcr R script, parses HPD CSV, and renders forest SVG', () => {
    const project = createDemoWorkbenchProject('factorial_lmm_2x2');
    const script = buildMcmcQpcrScript({
      project,
      plate: project.plates[0],
      config: { modelType: 'informed', embedDataInline: true, includeBlockRandom: true },
    });
    expect(script).toContain('MCMC.qpcr::cq2counts');
    expect(script).toContain('MCMC.qpcr::mcmc.qpcr');
    expect(script).toContain('random = "block"');
    expect(script).toContain('controls = c("Actin")');

    const csv = `Gene,Contrast,Log2FC,Lower95,Upper95,pMCMC\nOsPR1,Mut,2.15,1.40,2.90,0.0004\nOsWRKY45,Mut,-0.32,-0.85,0.22,0.241\n`;
    const rows = parseMcmcQpcrResultsCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0].significance).toBe('***');
    expect(rows[1].significance).toBe('NS');

    const forest = renderMcmcForestSvg(rows);
    expect(forest).toContain('<svg');
    expect(forest).toContain('OsPR1');
  });
});
