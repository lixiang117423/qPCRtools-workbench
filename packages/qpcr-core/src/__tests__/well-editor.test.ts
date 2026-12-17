import { describe, expect, it } from 'vitest';
import {
  applyPerWellUpdates,
  buildAutoReplicateUpdates,
  buildDilutionSeriesUpdates,
  calculateExpression,
  createDefaultAnalysisConfig,
  expandWellRange,
  exportPlateLayoutCsv,
  parseInstrumentText,
} from '../index.js';

describe('Well annotation & raw Cq-only workflow', () => {
  it('expands single wells, comma lists, rectangular ranges, rows, and columns', () => {
    expect(expandWellRange('A1,A2,B1', 96)).toEqual(['A01', 'A02', 'B01']);
    expect(expandWellRange('A01:B03', 96)).toEqual(['A01', 'A02', 'A03', 'B01', 'B02', 'B03']);
    expect(expandWellRange('row:A', 96)).toHaveLength(12);
    expect(expandWellRange('col:1-2', 96)).toHaveLength(16);
    expect(expandWellRange('A01:A24', 384)).toHaveLength(24);
  });

  it('imports raw Cq-only Well,Cq table, annotates via auto BioRep×TechRep series, and quantifies', () => {
    const rawCsv = [
      'Position,Cq',
      'A01,18.2', 'A02,18.3', 'A03,18.1', 'A04,18.25', 'A05,18.22', 'A06,18.28',
      'A07,18.15', 'A08,18.24', 'A09,18.19', 'A10,18.21', 'A11,18.27', 'A12,18.20',
      'B01,24.1', 'B02,24.2', 'B03,24.0', 'B04,24.15', 'B05,24.05', 'B06,24.25',
      'B07,21.1', 'B08,21.2', 'B09,21.0', 'B10,21.15', 'B11,21.05', 'B12,21.25',
    ].join('\n');

    const parsed = parseInstrumentText(rawCsv);
    expect(parsed.wells).toHaveLength(24);
    expect(parsed.wells[0].gene).toBe('Unassigned');
    expect(parsed.warnings.some((w) => w.includes('Raw Cq-only'))).toBe(true);

    // Annotate Row A = Actin (A01:A06 Ctrl, A07:A12 Treated), Row B = OsPR1 (B01:B06 Ctrl, B07:B12 Treated)
    // 3 BioReps × 2 TechReps each
    let wells = parsed.wells;
    wells = applyPerWellUpdates(
      wells,
      buildAutoReplicateUpdates(wells, expandWellRange('A01:A06', 96), {
        startBioRep: 1,
        techRepsPerBioRep: 2,
        gene: 'Actin',
        group: 'Ctrl',
        samplePrefix: 'Ctrl_',
      })
    );
    wells = applyPerWellUpdates(
      wells,
      buildAutoReplicateUpdates(wells, expandWellRange('A07:A12', 96), {
        startBioRep: 1,
        techRepsPerBioRep: 2,
        gene: 'Actin',
        group: 'Treated',
        samplePrefix: 'Trt_',
      })
    );
    wells = applyPerWellUpdates(
      wells,
      buildAutoReplicateUpdates(wells, expandWellRange('B01:B06', 96), {
        startBioRep: 1,
        techRepsPerBioRep: 2,
        gene: 'OsPR1',
        group: 'Ctrl',
        samplePrefix: 'Ctrl_',
      })
    );
    wells = applyPerWellUpdates(
      wells,
      buildAutoReplicateUpdates(wells, expandWellRange('B07:B12', 96), {
        startBioRep: 1,
        techRepsPerBioRep: 2,
        gene: 'OsPR1',
        group: 'Treated',
        samplePrefix: 'Trt_',
      })
    );

    expect(wells.find((w) => w.well === 'A03')?.bioRep).toBe('2');
    expect(wells.find((w) => w.well === 'A03')?.techRep).toBe('1');
    expect(wells.find((w) => w.well === 'A03')?.sampleName).toBe('Ctrl_2');

    const cfg = createDefaultAnalysisConfig();
    cfg.method = 'delta_delta_ct';
    cfg.referenceGenes = ['Actin'];
    cfg.controlGroup = 'Ctrl';
    const res = calculateExpression(wells, cfg);
    const trt = res.summary.find((s) => s.gene === 'OsPR1' && s.group === 'Treated');
    expect(trt).toBeDefined();
    // ~3 Cq lower -> ~8x upregulation
    expect(trt!.mean).toBeGreaterThan(7);
    expect(trt!.mean).toBeLessThan(9);

    const layoutCsv = exportPlateLayoutCsv({
      id: 'p1',
      name: 'RawEdited',
      kind: 'expression',
      format: 96,
      instrument: 'qpcrtools_classic',
      importedAt: new Date().toISOString(),
      wells,
    });
    expect(layoutCsv).toContain('Well,Gene,Group,BioRep,TechRep,SampleName');
    expect(layoutCsv).toContain('B07,OsPR1,Treated,1,1,Trt_1');
  });

  it('generates geometric standard curve dilution series', () => {
    const ids = expandWellRange('A01:A06', 96);
    const updates = buildDilutionSeriesUpdates([], ids, {
      startConcentration: 10000,
      dilutionFactor: 10,
      techRepsPerStep: 2,
      gene: 'OsWRKY45',
    });
    expect(updates.A01.concentration).toBe(10000);
    expect(updates.A02.concentration).toBe(10000);
    expect(updates.A03.concentration).toBe(1000);
    expect(updates.A05.concentration).toBe(100);
    expect(updates.A05.role).toBe('standard');
  });
});
