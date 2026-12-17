import type {
  AnalysisConfig,
  ChartStyleConfig,
  GeneEfficiencyEntry,
  QpcrProject,
} from '../types/index.js';
import { mergeClassicQpcrTables } from '../parsers/instruments.js';

export function createDefaultAnalysisConfig(): AnalysisConfig {
  return {
    method: 'delta_delta_ct',
    referenceGenes: [],
    controlGroup: '',
    statMethod: 'welch_t',
    statScale: 'linear',
    pAdjustMethod: 'holm',
    alpha: 0.05,
    removeOutliers: false,
    techRepAggregation: 'mean',
    techRepSdThreshold: 0.5,
    undeterminedPolicy: 'omit',
    cycleCap: 40,
    useGeneLibraryEfficiency: true,
    rqpcrCalibrationMode: 'paired_by_biorep',
  };
}

export function createDefaultChartStyle(): ChartStyleConfig {
  return {
    chartType: 'bar_points',
    yScale: 'linear',
    errorBar: 'sd',
    showPoints: true,
    significanceDisplay: 'stars',
    palette: 'okabe_ito',
    widthCm: 16,
    heightCm: 10.5,
    fontSizePt: 11,
    legendPosition: 'top',
    yAxisLabel: 'Relative Expression',
    title: '',
  };
}

// 内置真实示例 1：经典 ΔΔCt（与 code/examples/cq.csv & design.csv 完全同源）
const CLASSIC_DDCT_CQ = `Position,Cq
A1,18.23
A2,18.31
A3,18.19
A4,22.45
A5,22.52
A6,22.38
B1,18.15
B2,18.28
B3,18.22
B4,20.12
B5,20.05
B6,20.18
C1,18.30
C2,18.25
C3,18.35
C4,19.45
C5,19.52
C6,19.38
D1,18.20
D2,18.18
D3,18.26
D4,22.40
D5,22.48
D6,22.35
E1,18.22
E2,18.19
E3,18.28
E4,20.08
E5,20.15
E6,20.02
F1,18.28
F2,18.32
F3,18.24
F4,19.42
F5,19.48
F6,19.35`;

const CLASSIC_DDCT_DESIGN = `Position,Group,Gene,BioRep,TechRep
A1,0,Beta Actin,1,1
A2,0,Beta Actin,1,2
A3,0,Beta Actin,1,3
A4,0,fos-glo-myc,1,1
A5,0,fos-glo-myc,1,2
A6,0,fos-glo-myc,1,3
B1,24,Beta Actin,1,1
B2,24,Beta Actin,1,2
B3,24,Beta Actin,1,3
B4,24,fos-glo-myc,1,1
B5,24,fos-glo-myc,1,2
B6,24,fos-glo-myc,1,3
C1,48,Beta Actin,1,1
C2,48,Beta Actin,1,2
C3,48,Beta Actin,1,3
C4,48,fos-glo-myc,1,1
C5,48,fos-glo-myc,1,2
C6,48,fos-glo-myc,1,3
D1,0,Beta Actin,2,1
D2,0,Beta Actin,2,2
D3,0,Beta Actin,2,3
D4,0,fos-glo-myc,2,1
D5,0,fos-glo-myc,2,2
D6,0,fos-glo-myc,2,3
E1,24,Beta Actin,2,1
E2,24,Beta Actin,2,2
E3,24,Beta Actin,2,3
E4,24,fos-glo-myc,2,1
E5,24,fos-glo-myc,2,2
E6,24,fos-glo-myc,2,3
F1,48,Beta Actin,2,1
F2,48,Beta Actin,2,2
F3,48,Beta Actin,2,3
F4,48,fos-glo-myc,2,1
F5,48,fos-glo-myc,2,2
F6,48,fos-glo-myc,2,3`;

// 内置真实示例 2：标准曲线 4 基因 4 倍稀释（含 Gene1 R²=0.75 质控反例）
const DEMO_SC_CQ = `Position,Cq
A1,16.12
A2,16.20
A3,18.08
A4,18.14
A5,20.05
A6,20.11
A7,22.02
A8,22.10
A9,24.08
A10,24.15
B1,17.05
B2,17.11
B3,19.12
B4,19.18
B5,21.22
B6,21.28
B7,23.30
B8,23.38
B9,25.41
B10,25.48
C1,18.40
C2,18.46
C3,20.72
C4,20.80
C5,23.08
C6,23.16
C7,25.44
C8,25.52
C9,27.80
C10,27.88
D1,19.10
D2,19.15
D3,23.50
D4,20.10
D5,22.05
D6,22.12
D7,26.80
D8,24.20
D9,25.90
D10,26.05`;

const DEMO_SC_CONC = `Position,Gene,Conc
A1,OsUBQ,4096
A2,OsUBQ,4096
A3,OsUBQ,1024
A4,OsUBQ,1024
A5,OsUBQ,256
A6,OsUBQ,256
A7,OsUBQ,64
A8,OsUBQ,64
A9,OsUBQ,16
A10,OsUBQ,16
B1,OsWRKY45,4096
B2,OsWRKY45,4096
B3,OsWRKY45,1024
B4,OsWRKY45,1024
B5,OsWRKY45,256
B6,OsWRKY45,256
B7,OsWRKY45,64
B8,OsWRKY45,64
B9,OsWRKY45,16
B10,OsWRKY45,16
C1,OsPR1a,4096
C2,OsPR1a,4096
C3,OsPR1a,1024
C4,OsPR1a,1024
C5,OsPR1a,256
C6,OsPR1a,256
C7,OsPR1a,64
C8,OsPR1a,64
C9,OsPR1a,16
C10,OsPR1a,16
D1,Gene1_LowR2,4096
D2,Gene1_LowR2,4096
D3,Gene1_LowR2,1024
D4,Gene1_LowR2,1024
D5,Gene1_LowR2,256
D6,Gene1_LowR2,256
D7,Gene1_LowR2,64
D8,Gene1_LowR2,64
D9,Gene1_LowR2,16
D10,Gene1_LowR2,16`;

// 内置真实示例 3：多基因多内参水稻胁迫响应板（含 3 个生物重复 × 2 技术重复 + 1 组 NTC）
const DEMO_MULTI_GENE_CQ = `Position,Cq
A1,19.12
A2,19.18
A3,19.25
A4,19.20
A5,19.08
A6,19.15
A7,19.16
A8,19.22
A9,19.29
A10,19.24
A11,19.10
A12,19.14
B1,20.45
B2,20.51
B3,20.38
B4,20.44
B5,20.52
B6,20.48
B7,20.49
B8,20.55
B9,20.41
B10,20.47
B11,20.56
B12,20.50
C1,24.80
C2,24.88
C3,24.92
C4,24.85
C5,24.75
C6,24.82
C7,22.10
C8,22.18
C9,22.25
C10,22.19
C11,22.05
C12,22.12
D1,26.15
D2,26.22
D3,26.08
D4,26.18
D5,26.25
D6,26.19
D7,23.02
D8,23.11
D9,22.95
D10,23.05
D11,23.14
D12,23.08
E1,23.40
E2,23.48
E3,23.52
E4,23.45
E5,23.38
E6,23.44
E7,25.60
E8,25.68
E9,25.55
E10,25.62
E11,25.70
E12,25.64
H1,
H2,37.8`;

const DEMO_MULTI_GENE_DESIGN = `Position,Group,Gene,BioRep,TechRep,Eff
A1,CK,OsUBQ,1,1,2.00
A2,CK,OsUBQ,1,2,2.00
A3,CK,OsUBQ,2,1,2.00
A4,CK,OsUBQ,2,2,2.00
A5,CK,OsUBQ,3,1,2.00
A6,CK,OsUBQ,3,2,2.00
A7,Treated,OsUBQ,1,1,2.00
A8,Treated,OsUBQ,1,2,2.00
A9,Treated,OsUBQ,2,1,2.00
A10,Treated,OsUBQ,2,2,2.00
A11,Treated,OsUBQ,3,1,2.00
A12,Treated,OsUBQ,3,2,2.00
B1,CK,OsActin,1,1,1.98
B2,CK,OsActin,1,2,1.98
B3,CK,OsActin,2,1,1.98
B4,CK,OsActin,2,2,1.98
B5,CK,OsActin,3,1,1.98
B6,CK,OsActin,3,2,1.98
B7,Treated,OsActin,1,1,1.98
B8,Treated,OsActin,1,2,1.98
B9,Treated,OsActin,2,1,1.98
B10,Treated,OsActin,2,2,1.98
B11,Treated,OsActin,3,1,1.98
B12,Treated,OsActin,3,2,1.98
C1,CK,OsWRKY45,1,1,1.94
C2,CK,OsWRKY45,1,2,1.94
C3,CK,OsWRKY45,2,1,1.94
C4,CK,OsWRKY45,2,2,1.94
C5,CK,OsWRKY45,3,1,1.94
C6,CK,OsWRKY45,3,2,1.94
C7,Treated,OsWRKY45,1,1,1.94
C8,Treated,OsWRKY45,1,2,1.94
C9,Treated,OsWRKY45,2,1,1.94
C10,Treated,OsWRKY45,2,2,1.94
C11,Treated,OsWRKY45,3,1,1.94
C12,Treated,OsWRKY45,3,2,1.94
D1,CK,OsPR1a,1,1,1.87
D2,CK,OsPR1a,1,2,1.87
D3,CK,OsPR1a,2,1,1.87
D4,CK,OsPR1a,2,2,1.87
D5,CK,OsPR1a,3,1,1.87
D6,CK,OsPR1a,3,2,1.87
D7,Treated,OsPR1a,1,1,1.87
D8,Treated,OsPR1a,1,2,1.87
D9,Treated,OsPR1a,2,1,1.87
D10,Treated,OsPR1a,2,2,1.87
D11,Treated,OsPR1a,3,1,1.87
D12,Treated,OsPR1a,3,2,1.87
E1,CK,OsNAC4,1,1,1.96
E2,CK,OsNAC4,1,2,1.96
E3,CK,OsNAC4,2,1,1.96
E4,CK,OsNAC4,2,2,1.96
E5,CK,OsNAC4,3,1,1.96
E6,CK,OsNAC4,3,2,1.96
E7,Treated,OsNAC4,1,1,1.96
E8,Treated,OsNAC4,1,2,1.96
E9,Treated,OsNAC4,2,1,1.96
E10,Treated,OsNAC4,2,2,1.96
E11,Treated,OsNAC4,3,1,1.96
E12,Treated,OsNAC4,3,2,1.96
H1,NTC,OsUBQ,1,1,2.00
H2,NTC,OsPR1a,1,1,1.87`;

export type DemoPresetId =
  | 'rice_stress'
  | 'classic_ddct'
  | 'high_throughput_384'
  | 'quadrant_384'
  | 'raw_kinetics_rdml'
  | 'factorial_lmm_2x2';

export interface DemoPresetMeta {
  id: DemoPresetId;
  format: 96 | 384;
  title: string;
  subtitle: string;
}

export const DEMO_PRESET_CATALOG: DemoPresetMeta[] = [
  {
    id: 'rice_stress',
    format: 96,
    title: 'Rice Defense (Dual-Plate)',
    subtitle: '96-well · Pfaffl + Std Curve + QC',
  },
  {
    id: 'classic_ddct',
    format: 96,
    title: 'Classic Time-Course (0/24/48h)',
    subtitle: '96-well · 2^-ΔΔCt · Base-R Ref',
  },
  {
    id: 'high_throughput_384',
    format: 384,
    title: 'Pathway Screening (12 Genes)',
    subtitle: '384-well Dual-Plate · Dunnett + Std Curve',
  },
  {
    id: 'quadrant_384',
    format: 384,
    title: '4×96 Quadrant Time-Course',
    subtitle: '384/384 Full Plate · Q1–Q4 = 0/6/12/24h',
  },
  {
    id: 'raw_kinetics_rdml',
    format: 96,
    title: 'Raw Fluorescence & Melt (RDML)',
    subtitle: '96-well · LinRegPCR / TD0 / Cy0 / Hook & Melt QC',
  },
  {
    id: 'factorial_lmm_2x2',
    format: 96,
    title: '2×2 Factorial & Block LMM',
    subtitle: '96-well · Genotype × Timepoint + REML Blocks',
  },
];

export const IMPORT_SNIPPET_SAMPLES: Record<
  'cfx_96' | 'quantstudio_384' | 'matrix_96' | 'matrix_384',
  { label: string; format: 96 | 384; content: string }
> = {
  cfx_96: {
    label: 'Bio-Rad CFX (96)',
    format: 96,
    content: [
      'Bio-Rad CFX96 Real-Time System',
      'Well,Fluor,Target,Content,Sample,Cq',
      'A01,SYBR,Beta Actin,Unkn,Ctrl_1,18.23',
      'A02,SYBR,Beta Actin,Unkn,Ctrl_1,18.31',
      'A03,SYBR,fos-glo-myc,Unkn,Ctrl_1,22.45',
      'A04,SYBR,fos-glo-myc,Unkn,Ctrl_1,22.52',
      'B01,SYBR,Beta Actin,Unkn,Treated_1,18.18',
      'B02,SYBR,Beta Actin,Unkn,Treated_1,18.24',
      'B03,SYBR,fos-glo-myc,Unkn,Treated_1,20.08',
      'B04,SYBR,fos-glo-myc,Unkn,Treated_1,20.14',
      'H01,SYBR,Beta Actin,NTC,Water,NaN',
    ].join('\n'),
  },
  quantstudio_384: {
    label: 'QuantStudio (384)',
    format: 384,
    content: [
      '* Block Type = 384-Well Block',
      '* Instrument Name = QuantStudio 7 Flex',
      'Well Position\tSample Name\tTarget Name\tTask\tCT',
      'A1\tCtrl_1\tActin\tUNKNOWN\t18.42',
      'A2\tCtrl_1\tActin\tUNKNOWN\t18.38',
      'A13\tDrugA_1\tActin\tUNKNOWN\t18.45',
      'A14\tDrugA_1\tActin\tUNKNOWN\t18.40',
      'C1\tCtrl_1\tIL6\tUNKNOWN\t25.18',
      'C2\tCtrl_1\tIL6\tUNKNOWN\t25.24',
      'C13\tDrugA_1\tIL6\tUNKNOWN\t23.35',
      'C14\tDrugA_1\tIL6\tUNKNOWN\t23.41',
      'O24\tNTC\tIL6\tNTC\tUndetermined',
    ].join('\n'),
  },
  matrix_96: {
    label: '96-well Matrix',
    format: 96,
    content: [
      ',1,2,3,4,5,6',
      'A,18.21,18.26,18.19,22.42,22.50,22.39',
      'B,18.15,18.24,18.20,20.11,20.06,20.17',
      'C,18.30,18.25,18.33,19.44,19.51,19.37',
      'D,18.22,18.18,18.27,22.38,22.46,22.34',
    ].join('\n'),
  },
  matrix_384: {
    label: '384-well Matrix',
    format: 384,
    content: [
      ',1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16',
      'A,18.4,18.3,18.5,18.4,18.4,18.5,18.5,18.4,18.3,18.4,18.4,18.5,18.4,18.4,18.5,18.3',
      'B,19.1,19.2,19.0,19.1,19.1,19.2,19.0,19.1,19.2,19.1,19.0,19.1,19.1,19.2,19.1,19.0',
      'I,25.2,25.1,25.3,25.2,23.4,23.5,23.3,23.4,24.3,24.2,24.4,24.3,22.3,22.4,22.2,22.3',
      'J,24.6,24.5,24.7,24.6,23.2,23.1,23.3,23.2,23.5,23.4,23.6,23.5,22.1,22.0,22.2,22.1',
    ].join('\n'),
  },
};

export function createDemoWorkbenchProject(
  preset: DemoPresetId = 'rice_stress'
): QpcrProject {
  const now = new Date().toISOString();

  if (preset === 'factorial_lmm_2x2') {
    // 2×2 析因设计（Genotype: WT/Mut × Timepoint: 0h/6h）+ 3 随机区组（Block1..Block3），2 靶基因 + 1 内参
    const genotypes = ['WT', 'Mut'] as const;
    const timepoints = ['0h', '6h'] as const;
    const blocks = ['Block1', 'Block2', 'Block3'] as const;
    const blockOffsets: Record<string, number> = { Block1: -1.15, Block2: 0.0, Block3: 1.25 };
    const genes = ['Actin', 'OsPR1', 'OsWRKY45'] as const;
    const baseCq: Record<string, Record<string, number>> = {
      Actin: { WT_0h: 18.2, WT_6h: 18.25, Mut_0h: 18.18, Mut_6h: 18.22 },
      // OsPR1：强烈 Genotype × Timepoint 交互（WT 6h 上调 ~8 倍，Mut 6h 仅 ~1.6 倍）
      OsPR1: { WT_0h: 24.4, WT_6h: 21.45, Mut_0h: 24.35, Mut_6h: 23.75 },
      // OsWRKY45：主要为 Timepoint 主效应（两基因型 6h 均上调 ~4 倍）
      OsWRKY45: { WT_0h: 23.8, WT_6h: 21.82, Mut_0h: 23.6, Mut_6h: 21.65 },
    };
    const wellId = (r: number, c: number) => `${String.fromCharCode(65 + r)}${String(c + 1).padStart(2, '0')}`;
    const wells: QpcrProject['plates'][number]['wells'] = [];
    let idx = 0;

    for (const gene of genes) {
      for (const geno of genotypes) {
        for (const tp of timepoints) {
          for (let bIdx = 0; bIdx < blocks.length; bIdx += 1) {
            const block = blocks[bIdx];
            // OsPR1 保持低区组噪声以展示显著 2-Way 交互；OsWRKY45 叠加明显区组效应以展示 REML LMM 非零 ICC
            const blockShift =
              gene === 'Actin'
                ? blockOffsets[block] * 0.15
                : gene === 'OsPR1'
                  ? blockOffsets[block] * 0.22
                  : blockOffsets[block] * 1.25;
            const meanCq = baseCq[gene][`${geno}_${tp}`] + blockShift;
            const bioRep = `${tp}_${block}`;
            for (let tRep = 0; tRep < 2; tRep += 1) {
              const r = Math.floor(idx / 12);
              const c = idx % 12;
              idx += 1;
              const jitter = (tRep === 0 ? -0.04 : 0.04) + ((bIdx - 1) * 0.015);
              const cq = Number((meanCq + jitter).toFixed(3));
              wells.push({
                well: wellId(r, c),
                row: r,
                col: c,
                gene,
                group: geno,
                bioRep,
                techRep: String(tRep + 1),
                cq,
                rawCqText: cq.toFixed(3),
                role: 'unknown',
                factor2: tp,
                blockId: block,
              });
            }
          }
        }
      }
    }

    const expPlate = {
      id: 'plate_factorial_lmm',
      name: '2×2 Factorial + Block LMM Plate',
      kind: 'expression' as const,
      format: 96 as const,
      instrument: 'generic_table' as const,
      importedAt: now,
      wells,
    };

    const cfg = createDefaultAnalysisConfig();
    cfg.method = 'delta_delta_ct';
    cfg.referenceGenes = ['Actin'];
    cfg.controlGroup = 'WT';
    cfg.statMethod = 'welch_t';
    cfg.statScale = 'log2_dct';
    cfg.pAdjustMethod = 'holm';
    cfg.factor1Name = 'Genotype';
    cfg.factor2Name = 'Timepoint';

    return {
      schemaVersion: '2.0.0',
      id: 'proj_factorial_lmm',
      name: '2×2 Genotype × Timepoint + Block LMM',
      description: 'Randomized complete block 2×2 factorial RT-qPCR experiment demonstrating Type-II 2-Way ANOVA interaction and REML random-intercept LMM.',
      createdAt: now,
      updatedAt: now,
      plates: [expPlate],
      activeExpressionPlateId: expPlate.id,
      activeStandardCurvePlateId: null,
      geneLibrary: {},
      standardCurveConfig: { plateId: '', lowestConcen: 16, highestConcen: 4096, dilution: 4, byMean: true },
      analysisConfig: cfg,
      chartStyle: { ...createDefaultChartStyle(), title: 'Genotype × Timepoint Expression (Block Design)' },
      notes: '# 2×2 Factorial + Randomized Block Design\n\n- Factor 1 (`Group`): `WT` vs `Mut`\n- Factor 2 (`factor2`): `0h` vs `6h`\n- Random Block (`blockId`): `Block1`, `Block2`, `Block3`\n- *OsPR1* exhibits strong Genotype × Timepoint interaction; *OsWRKY45* responds mainly to Timepoint.',
      snapshots: [],
    };
  }

  if (preset === 'raw_kinetics_rdml') {
    // 24 孔原始扩增+熔解荧光曲线示例（含 1 个钩状效应孔、1 个动力学抑制离群孔与 1 个引物二聚体熔解伪影孔）
    const cycles = Array.from({ length: 45 }, (_, i) => i + 1);
    const temps = Array.from({ length: 61 }, (_, i) => Number((65 + i * 0.5).toFixed(1)));

    const makeAmp = (cMid: number, slope: number, fBase: number, fMax: number, hookSlope = 0) =>
      cycles.map((c) => {
        const sig = fBase + (fMax - fBase) / (1 + Math.exp(-slope * (c - cMid)));
        const hook = hookSlope < 0 && c > cMid + 5 ? hookSlope * (c - (cMid + 5)) : 0;
        return Number(Math.max(10, sig + hook).toFixed(2));
      });

    const makeMelt = (tmMain: number, ampMain: number, tmArt = 0, ampArt = 0) =>
      temps.map((t) => {
        const sMain = ampMain / (1 + Math.exp((t - tmMain) / 0.85));
        const sArt = ampArt > 0 ? ampArt / (1 + Math.exp((t - tmArt) / 0.9)) : 0;
        return Number((180 + sMain + sArt + (95 - t) * 1.2).toFixed(2));
      });

    const specs: Array<{
      well: string; row: number; col: number; gene: string; group: string; bioRep: string; techRep: string;
      cMid: number; slope: number; fMax: number; tm: number; hook?: number; artAmp?: number;
    }> = [
      // OsACT1 (内参, E≈1.94, Tm≈84.5°C)
      { well: 'A01', row: 0, col: 0, gene: 'OsACT1', group: 'CK', bioRep: '1', techRep: '1', cMid: 23.0, slope: 0.663, fMax: 4200, tm: 84.5 },
      { well: 'A02', row: 0, col: 1, gene: 'OsACT1', group: 'CK', bioRep: '1', techRep: '2', cMid: 23.1, slope: 0.660, fMax: 4150, tm: 84.5 },
      { well: 'A03', row: 0, col: 2, gene: 'OsACT1', group: 'CK', bioRep: '2', techRep: '1', cMid: 22.9, slope: 0.665, fMax: 4300, tm: 84.6 },
      { well: 'A04', row: 0, col: 3, gene: 'OsACT1', group: 'CK', bioRep: '2', techRep: '2', cMid: 23.0, slope: 0.661, fMax: 4220, tm: 84.5 },
      { well: 'A05', row: 0, col: 4, gene: 'OsACT1', group: 'CK', bioRep: '3', techRep: '1', cMid: 23.2, slope: 0.659, fMax: 4100, tm: 84.4 },
      { well: 'A06', row: 0, col: 5, gene: 'OsACT1', group: 'CK', bioRep: '3', techRep: '2', cMid: 23.1, slope: 0.664, fMax: 4180, tm: 84.5 },
      { well: 'B01', row: 1, col: 0, gene: 'OsACT1', group: 'Salt', bioRep: '1', techRep: '1', cMid: 23.1, slope: 0.662, fMax: 4250, tm: 84.5 },
      { well: 'B02', row: 1, col: 1, gene: 'OsACT1', group: 'Salt', bioRep: '1', techRep: '2', cMid: 23.0, slope: 0.660, fMax: 4200, tm: 84.5 },
      { well: 'B03', row: 1, col: 2, gene: 'OsACT1', group: 'Salt', bioRep: '2', techRep: '1', cMid: 22.9, slope: 0.664, fMax: 4120, tm: 84.6 },
      { well: 'B04', row: 1, col: 3, gene: 'OsACT1', group: 'Salt', bioRep: '2', techRep: '2', cMid: 23.2, slope: 0.658, fMax: 4190, tm: 84.5 },
      { well: 'B05', row: 1, col: 4, gene: 'OsACT1', group: 'Salt', bioRep: '3', techRep: '1', cMid: 23.0, slope: 0.663, fMax: 4260, tm: 84.5 },
      { well: 'B06', row: 1, col: 5, gene: 'OsACT1', group: 'Salt', bioRep: '3', techRep: '2', cMid: 23.1, slope: 0.661, fMax: 4210, tm: 84.5 },
      // OsDREB2A (盐胁迫上调目的基因, E≈1.90, Tm≈86.2°C；含 1 钩状孔、1 抑制离群孔、1 引物二聚体孔)
      { well: 'C01', row: 2, col: 0, gene: 'OsDREB2A', group: 'CK', bioRep: '1', techRep: '1', cMid: 29.0, slope: 0.642, fMax: 3900, tm: 86.2 },
      { well: 'C02', row: 2, col: 1, gene: 'OsDREB2A', group: 'CK', bioRep: '1', techRep: '2', cMid: 29.1, slope: 0.640, fMax: 3850, tm: 86.2, artAmp: 1200 },
      { well: 'C03', row: 2, col: 2, gene: 'OsDREB2A', group: 'CK', bioRep: '2', techRep: '1', cMid: 28.9, slope: 0.644, fMax: 3920, tm: 86.1 },
      { well: 'C04', row: 2, col: 3, gene: 'OsDREB2A', group: 'CK', bioRep: '2', techRep: '2', cMid: 29.0, slope: 0.638, fMax: 3880, tm: 86.2 },
      { well: 'C05', row: 2, col: 4, gene: 'OsDREB2A', group: 'CK', bioRep: '3', techRep: '1', cMid: 29.2, slope: 0.641, fMax: 3810, tm: 86.2 },
      { well: 'C06', row: 2, col: 5, gene: 'OsDREB2A', group: 'CK', bioRep: '3', techRep: '2', cMid: 29.1, slope: 0.440, fMax: 2950, tm: 86.2 }, // 动力学抑制离群孔
      { well: 'D01', row: 3, col: 0, gene: 'OsDREB2A', group: 'Salt', bioRep: '1', techRep: '1', cMid: 26.2, slope: 0.642, fMax: 4100, tm: 86.2 },
      { well: 'D02', row: 3, col: 1, gene: 'OsDREB2A', group: 'Salt', bioRep: '1', techRep: '2', cMid: 26.3, slope: 0.640, fMax: 4050, tm: 86.2 },
      { well: 'D03', row: 3, col: 2, gene: 'OsDREB2A', group: 'Salt', bioRep: '2', techRep: '1', cMid: 26.0, slope: 0.645, fMax: 4150, tm: 86.3 },
      { well: 'D04', row: 3, col: 3, gene: 'OsDREB2A', group: 'Salt', bioRep: '2', techRep: '2', cMid: 26.1, slope: 0.641, fMax: 4080, tm: 86.2 },
      { well: 'D05', row: 3, col: 4, gene: 'OsDREB2A', group: 'Salt', bioRep: '3', techRep: '1', cMid: 26.2, slope: 0.643, fMax: 4120, tm: 86.2 },
      { well: 'D06', row: 3, col: 5, gene: 'OsDREB2A', group: 'Salt', bioRep: '3', techRep: '2', cMid: 26.1, slope: 0.642, fMax: 4100, tm: 86.2, hook: -65 }, // 钩状效应孔
    ];

    const wells = specs.map((s) => ({
      well: s.well,
      row: s.row,
      col: s.col,
      gene: s.gene,
      group: s.group,
      bioRep: s.bioRep,
      techRep: s.techRep,
      cq: Number((s.cMid - 2.6).toFixed(3)),
      rawCqText: (s.cMid - 2.6).toFixed(3),
      role: 'unknown' as const,
      fluor: 'SYBR',
      sampleName: `${s.group}_${s.bioRep}`,
      amplificationCurve: {
        cycles,
        fluorescence: makeAmp(s.cMid, s.slope, 180, s.fMax, s.hook ?? 0),
      },
      meltCurve: {
        temperatures: temps,
        fluorescence: makeMelt(s.tm, 2600, s.artAmp ? 73.5 : 0, s.artAmp ?? 0),
      },
    }));

    const plateKin = {
      id: 'plate_raw_kinetics_rdml',
      name: 'Raw Fluorescence & Melt Plate (RDML v1.3)',
      kind: 'expression' as const,
      format: 96 as const,
      instrument: 'rdml_v13' as const,
      importedAt: now,
      wells,
    };

    const cfg = createDefaultAnalysisConfig();
    cfg.method = 'qbase_cnrq';
    cfg.referenceGenes = ['OsACT1'];
    cfg.controlGroup = 'CK';
    cfg.statMethod = 'welch_t';
    cfg.statScale = 'log2_dct';

    return {
      schemaVersion: '2.0.0',
      id: 'proj_raw_kinetics_rdml',
      name: 'Raw Fluorescence Kinetics & Melt QC (RDML v1.3)',
      description: '24-well unsubtracted amplification + melt curves with intentional Hook Effect (D06), kinetic outlier (C06), and primer-dimer melt artifact (C02).',
      createdAt: now,
      updatedAt: now,
      plates: [plateKin],
      activeExpressionPlateId: plateKin.id,
      activeStandardCurvePlateId: null,
      geneLibrary: {},
      standardCurveConfig: { plateId: '', lowestConcen: 16, highestConcen: 4096, dilution: 4, byMean: true },
      analysisConfig: cfg,
      chartStyle: { ...createDefaultChartStyle(), chartType: 'superplot', yScale: 'log2', log2FoldLabels: true, title: 'OsDREB2A Salt Stress (SuperPlot from Raw Kinetics)' },
      notes: '# Raw Kinetics Demo (RDML v1.3)\n\n- **D06**: Intentional late Hook Effect (`hookreg` P < 0.0025)\n- **C06**: Intentional inhibited slope outlier (`KOD`/`SOD`)\n- **C02**: Intentional primer-dimer melt peak at 73.5°C (enable Melt Deconvolution to inspect corrected Cq)',
      snapshots: [],
    };
  }

  if (preset === 'quadrant_384') {
    // 384/384 满板四象限交错布局：Q1(偶行偶列)=0h, Q2(偶行奇列)=6h, Q3(奇行偶列)=12h, Q4(奇行奇列)=24h
    // 每象限 96 孔 = 8 基因（2 内参 + 6 胁迫基因）× 4 生物重复 × 3 技术重复
    const genes = ['UBQ10', 'EF1a', 'DREB1A', 'RD29A', 'COR15A', 'KIN1', 'RAB18', 'P5CS1'];
    const baseCq: Record<string, number> = {
      UBQ10: 19.2, EF1a: 18.8, DREB1A: 26.4, RD29A: 25.8,
      COR15A: 25.1, KIN1: 26.0, RAB18: 25.5, P5CS1: 24.4,
    };
    const timeEffects: Record<string, [number, number, number, number]> = {
      UBQ10: [0, 0.03, -0.02, 0.04],
      EF1a: [0, -0.02, 0.03, -0.01],
      DREB1A: [0, -3.2, -2.4, -1.1],
      RD29A: [0, -1.6, -3.1, -2.8],
      COR15A: [0, -1.2, -2.6, -3.4],
      KIN1: [0, -0.9, -2.2, -2.9],
      RAB18: [0, -1.4, -2.9, -3.1],
      P5CS1: [0, -0.7, -1.8, -2.5],
    };
    const quadrants: Array<{ group: string; rowMod: number; colMod: number; tIdx: number }> = [
      { group: '0h', rowMod: 0, colMod: 0, tIdx: 0 },
      { group: '6h', rowMod: 0, colMod: 1, tIdx: 1 },
      { group: '12h', rowMod: 1, colMod: 0, tIdx: 2 },
      { group: '24h', rowMod: 1, colMod: 1, tIdx: 3 },
    ];
    const ROW_LETTERS = 'ABCDEFGHIJKLMNOP';
    const wells: QpcrProject['plates'][number]['wells'] = [];

    for (const q of quadrants) {
      for (let gIdx = 0; gIdx < 8; gIdx += 1) {
        const gene = genes[gIdx];
        const r = gIdx * 2 + q.rowMod;
        for (let cSub = 0; cSub < 12; cSub += 1) {
          const c = cSub * 2 + q.colMod;
          const bioRep = Math.floor(cSub / 3) + 1;
          const techRep = (cSub % 3) + 1;
          const bioNoise = (bioRep - 2.5) * 0.12 + (gIdx % 2 === 0 ? 0.02 : -0.02);
          const techNoise = (techRep - 2) * 0.05;
          const cq = baseCq[gene] + timeEffects[gene][q.tIdx] + bioNoise + techNoise;
          wells.push({
            well: `${ROW_LETTERS[r]}${String(c + 1).padStart(2, '0')}`,
            row: r,
            col: c,
            gene,
            group: q.group,
            bioRep: String(bioRep),
            techRep: String(techRep),
            cq: Number(cq.toFixed(3)),
            rawCqText: cq.toFixed(3),
            role: 'unknown',
          });
        }
      }
    }

    wells.sort((a, b) => (a.row !== b.row ? a.row - b.row : a.col - b.col));

    const plateQuad = {
      id: 'plate_384_quadrant',
      name: '384-Well 4×96 Quadrant Cold-Stress Plate',
      kind: 'expression' as const,
      format: 384 as const,
      instrument: 'biorad_cfx' as const,
      importedAt: now,
      wells,
    };

    const cfg = createDefaultAnalysisConfig();
    cfg.method = 'delta_delta_ct';
    cfg.referenceGenes = ['UBQ10', 'EF1a'];
    cfg.controlGroup = '0h';
    cfg.statMethod = 'anova_tukey';
    cfg.statScale = 'log2_dct';
    cfg.pAdjustMethod = 'holm';

    return {
      schemaVersion: '2.0.0',
      id: 'proj_384_quadrant',
      name: '384-Well 4×96 Quadrant Time-Course (0/6/12/24h)',
      description: 'Full 384/384 plate interleaved from four 96-well timepoint sub-plates (Q1=0h, Q2=6h, Q3=12h, Q4=24h).',
      createdAt: now,
      updatedAt: now,
      plates: [plateQuad],
      activeExpressionPlateId: plateQuad.id,
      activeStandardCurvePlateId: null,
      geneLibrary: {},
      standardCurveConfig: { plateId: '', lowestConcen: 16, highestConcen: 4096, dilution: 4, byMean: true },
      analysisConfig: cfg,
      chartStyle: { ...createDefaultChartStyle(), widthCm: 18, heightCm: 11, significanceDisplay: 'letters', title: 'Cold-Stress Time-Course (4×96 Quadrant 384-Well)' },
      notes: '# 384-Well 4×96 Quadrant Layout\n\n- **Q1** (odd rows/cols): `0h` (96 wells)\n- **Q2** (odd rows/even cols): `6h` (96 wells)\n- **Q3** (even rows/odd cols): `12h` (96 wells)\n- **Q4** (even rows/even cols): `24h` (96 wells)\n- Click `Q1`–`Q4` in PlateView toolbar to select each sub-plate instantaneously.',
      snapshots: [],
    };
  }

  if (preset === 'high_throughput_384') {
    const refGenes = ['Actin', 'GAPDH'];
    const targetGenes = [
      'IL6', 'TNFa', 'IFNg', 'CXCL10', 'STAT1',
      'NFKB1', 'MYC', 'TP53', 'VEGFA', 'BCL2',
    ];
    const allGenes = [...refGenes, ...targetGenes]; // 12 基因，每行 1 个基因 × 24 列 = 288 孔（行 A..L）
    const groups = ['Ctrl', 'DrugA', 'DrugB', 'Combo'];
    // 每个目标基因在各处理组下的确定性 ΔCq 效应（负值表示上调）
    const deltaMap: Record<string, [number, number, number, number]> = {
      Actin: [0, 0.04, -0.03, 0.02],
      GAPDH: [0, -0.02, 0.05, -0.01],
      IL6: [0, -1.8, -0.9, -2.9],
      TNFa: [0, -1.4, -1.1, -2.5],
      IFNg: [0, -0.6, -1.9, -2.4],
      CXCL10: [0, -2.1, -1.5, -3.2],
      STAT1: [0, -0.9, -1.2, -1.8],
      NFKB1: [0, -1.2, -0.5, -1.6],
      MYC: [0, 0.8, 1.3, 2.1],
      TP53: [0, -0.5, -0.7, -1.3],
      VEGFA: [0, 0.9, 0.4, 1.5],
      BCL2: [0, 1.1, 1.4, 2.3],
    };
    const baseCq: Record<string, number> = {
      Actin: 18.4, GAPDH: 19.1, IL6: 25.2, TNFa: 24.6, IFNg: 26.0, CXCL10: 25.8,
      STAT1: 22.9, NFKB1: 23.5, MYC: 21.8, TP53: 23.1, VEGFA: 22.4, BCL2: 24.0,
    };

    const wells: QpcrProject['plates'][number]['wells'] = [];
    const ROW_LETTERS = 'ABCDEFGHIJKLMNOP';
    const wellId = (r: number, c: number) => `${ROW_LETTERS[r]}${String(c + 1).padStart(2, '0')}`;

    // A..L 行（12 基因 × 24 列：4 组 × 3 BioRep × 2 TechRep = 288 孔）
    allGenes.forEach((gene, r) => {
      let c = 0;
      groups.forEach((group, gIdx) => {
        for (let bio = 1; bio <= 3; bio += 1) {
          for (let tech = 1; tech <= 2; tech += 1) {
            const bioNoise = ((bio - 2) * 0.14) + ((r % 3) - 1) * 0.03;
            const techNoise = tech === 1 ? -0.04 : 0.04;
            let cq = baseCq[gene] + deltaMap[gene][gIdx] + bioNoise + techNoise;
            // 在 C06 (IL6 / Ctrl / BioRep 3 / TechRep 2) 刻意埋入一个离群技术重复用于演示 MIQE QuickFix
            if (r === 2 && c === 5) cq += 1.45;
            wells.push({
              well: wellId(r, c),
              row: r,
              col: c,
              gene,
              group,
              bioRep: String(bio),
              techRep: String(tech),
              cq: Number(cq.toFixed(3)),
              rawCqText: cq.toFixed(3),
              role: 'unknown',
            });
            c += 1;
          }
        }
      });
    });

    // O 行：12 个基因的 NTC 与 -RT 对照（24 孔）
    allGenes.forEach((gene, idx) => {
      const cNtc = idx * 2;
      const cNoRt = idx * 2 + 1;
      wells.push({
        well: wellId(14, cNtc),
        row: 14,
        col: cNtc,
        gene,
        group: 'NTC',
        bioRep: '1',
        techRep: '1',
        cq: null,
        rawCqText: 'Undetermined',
        role: 'ntc',
      });
      wells.push({
        well: wellId(14, cNoRt),
        row: 14,
        col: cNoRt,
        gene,
        group: '-RT',
        bioRep: '1',
        techRep: '1',
        cq: idx === 0 ? 37.9 : null,
        rawCqText: idx === 0 ? '37.9' : 'Undetermined',
        role: 'no_rt',
      });
    });

    // P 行：额外 12 个高 Cq 低丰度验证孔（演示 384 孔高 Cq 预警）
    for (let c = 0; c < 12; c += 1) {
      const cqVal = 35.6 + (c % 3) * 0.4;
      wells.push({
        well: wellId(15, c),
        row: 15,
        col: c,
        gene: targetGenes[c % targetGenes.length],
        group: 'LowCopy',
        bioRep: String((c % 3) + 1),
        techRep: '1',
        cq: Number(cqVal.toFixed(2)),
        rawCqText: cqVal.toFixed(2),
        role: 'positive_ctrl',
      });
    }

    const plate384 = {
      id: 'plate_384_screening',
      name: '384-Well Cytokine & Pathway Panel',
      kind: 'expression' as const,
      format: 384 as const,
      instrument: 'abi_quantstudio' as const,
      importedAt: now,
      wells,
    };

    // 配套 384 孔标准曲线板：12 基因 × 5 个 4 倍稀释梯度 × 2 技术重复 = 120 孔（行 A..L，列 1..10）
    const scConcs = [4096, 1024, 256, 64, 16];
    const geneSlopes: Record<string, number> = {
      Actin: -2.01, GAPDH: -2.04, IL6: -2.06, TNFa: -2.02, IFNg: -2.08, CXCL10: -2.03,
      STAT1: -2.05, NFKB1: -1.99, MYC: -2.07, TP53: -2.01, VEGFA: -2.28, BCL2: -2.04,
    };
    const scWells: QpcrProject['plates'][number]['wells'] = [];
    allGenes.forEach((gene, r) => {
      const slope = geneSlopes[gene] ?? -2.0;
      const intercept = 29.0 + (r % 4) * 0.6;
      scConcs.forEach((conc, sIdx) => {
        const log4c = Math.log(conc) / Math.log(4);
        const pred = slope * log4c + intercept;
        for (let rep = 0; rep < 2; rep += 1) {
          const c = sIdx * 2 + rep;
          const cqVal = pred + (rep === 0 ? -0.04 : 0.04);
          scWells.push({
            well: wellId(r, c),
            row: r,
            col: c,
            gene,
            group: 'Standard',
            bioRep: '1',
            techRep: String(rep + 1),
            cq: Number(cqVal.toFixed(3)),
            rawCqText: cqVal.toFixed(3),
            role: 'standard',
            concentration: conc,
          });
        }
      });
    });

    const scPlate384 = {
      id: 'plate_384_stdcurve',
      name: '384-Well 12-Gene Standard Curve Plate',
      kind: 'standard_curve' as const,
      format: 384 as const,
      instrument: 'abi_quantstudio' as const,
      importedAt: now,
      wells: scWells,
    };

    const cfg = createDefaultAnalysisConfig();
    cfg.method = 'delta_delta_ct';
    cfg.referenceGenes = ['Actin', 'GAPDH'];
    cfg.controlGroup = 'Ctrl';
    cfg.statMethod = 'anova_dunnett';
    cfg.statScale = 'log2_dct';
    cfg.pAdjustMethod = 'bh';

    return {
      schemaVersion: '2.0.0',
      id: 'proj_384_screening',
      name: '384-Well High-Throughput Panel (12 Genes × 4 Groups)',
      description: 'Dual 384-well plates: 324-well expression panel + 120-well 12-gene standard curve plate (VEGFA low-efficiency QC alert).',
      createdAt: now,
      updatedAt: now,
      plates: [plate384, scPlate384],
      activeExpressionPlateId: plate384.id,
      activeStandardCurvePlateId: scPlate384.id,
      geneLibrary: {},
      standardCurveConfig: { plateId: scPlate384.id, lowestConcen: 16, highestConcen: 4096, dilution: 4, byMean: true },
      analysisConfig: cfg,
      chartStyle: { ...createDefaultChartStyle(), widthCm: 20, heightCm: 11.5, title: '384-Well Pathway Expression Panel' },
      notes: '# 384-Well High-Throughput Screening\n\n- Expression plate: Rows A–L (12 genes × 24 cols = 288 sample wells), Row O (NTC / -RT), Row P (Low-copy controls).\n- Standard curve plate: 12 genes × 5 four-fold dilutions × 2 reps (`VEGFA` intentionally ~84% efficiency).\n- Reference genes: *Actin* + *GAPDH*; intentional outlier at `C06` (`IL6`, Ctrl BioRep 3).',
      snapshots: [],
    };
  }

  if (preset === 'classic_ddct') {
    const expPlate = mergeClassicQpcrTables(
      CLASSIC_DDCT_CQ,
      CLASSIC_DDCT_DESIGN,
      'expression',
      'Classic_ddCt_96Well'
    );
    const cfg = createDefaultAnalysisConfig();
    cfg.method = 'delta_delta_ct';
    cfg.referenceGenes = ['Beta Actin'];
    cfg.controlGroup = '0';
    cfg.statMethod = 'welch_t';
    return {
      schemaVersion: '2.0.0',
      id: 'proj_classic_ddct',
      name: 'Classic 2^-ΔΔCt Time-Course (0h / 24h / 48h)',
      description: 'Reference time-course dataset matching qPCRtools base-R validation.',
      createdAt: now,
      updatedAt: now,
      plates: [expPlate],
      activeExpressionPlateId: expPlate.id,
      activeStandardCurvePlateId: null,
      geneLibrary: {},
      standardCurveConfig: {
        plateId: '',
        lowestConcen: 16,
        highestConcen: 4096,
        dilution: 4,
        byMean: true,
      },
      analysisConfig: cfg,
      chartStyle: { ...createDefaultChartStyle(), title: 'fos-glo-myc Relative Expression' },
      notes: '# Classic ΔΔCt Example\n\nReference gene: *Beta Actin*, calibrator group: `0`.',
      snapshots: [],
    };
  }

  const expPlate = mergeClassicQpcrTables(
    DEMO_MULTI_GENE_CQ,
    DEMO_MULTI_GENE_DESIGN,
    'expression',
    'Rice_Defense_Expression_Plate'
  );
  // 标注 H01/H02 为 NTC 孔
  for (const w of expPlate.wells) {
    if (w.group === 'NTC') w.role = 'ntc';
  }

  const scPlate = mergeClassicQpcrTables(
    DEMO_SC_CQ,
    DEMO_SC_CONC,
    'standard_curve',
    'Rice_Defense_StandardCurve_Plate'
  );

  const geneLibrary: Record<string, GeneEfficiencyEntry> = {
    OsUBQ: { gene: 'OsUBQ', amplificationFactor: 2.0, efficiency: 1.0, source: 'imported' },
    OsActin: { gene: 'OsActin', amplificationFactor: 1.98, efficiency: 0.98, source: 'imported' },
    OsWRKY45: { gene: 'OsWRKY45', amplificationFactor: 1.94, efficiency: 0.94, source: 'imported' },
    OsPR1a: { gene: 'OsPR1a', amplificationFactor: 1.87, efficiency: 0.87, source: 'imported' },
    OsNAC4: { gene: 'OsNAC4', amplificationFactor: 1.96, efficiency: 0.96, source: 'imported' },
  };

  const cfg = createDefaultAnalysisConfig();
  cfg.method = 'pfaffl';
  cfg.referenceGenes = ['OsUBQ', 'OsActin'];
  cfg.controlGroup = 'CK';
  cfg.statMethod = 'welch_t';
  cfg.statScale = 'linear';
  cfg.pAdjustMethod = 'holm';

  return {
    schemaVersion: '2.0.0',
    id: 'proj_rice_defense',
    name: 'Oryza sativa Defense RT-qPCR Workbench',
    description: 'End-to-end dual-plate workflow: 4-fold standard curve + multi-reference Pfaffl quantification + MIQE 2.0 QC.',
    createdAt: now,
    updatedAt: now,
    plates: [expPlate, scPlate],
    activeExpressionPlateId: expPlate.id,
    activeStandardCurvePlateId: scPlate.id,
    geneLibrary,
    standardCurveConfig: {
      plateId: scPlate.id,
      lowestConcen: 16,
      highestConcen: 4096,
      dilution: 4,
      byMean: true,
    },
    analysisConfig: cfg,
    chartStyle: { ...createDefaultChartStyle(), title: 'Defense-Related Gene Expression (Pfaffl)' },
    notes: '# Experiment Notes\n\n- Species: *Oryza sativa*\n- Reference genes: *OsUBQ* + *OsActin* (geometric mean)\n- Standard curve dilution: 4-fold (16–4096)\n- Note: `Gene1_LowR2` is an intentional low-R² QC example.',
    snapshots: [],
  };
}

export function serializeProject(project: QpcrProject): string {
  return JSON.stringify(project, null, 2);
}

export function deserializeProject(json: string): QpcrProject {
  const parsed = JSON.parse(json) as QpcrProject;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.plates)) {
    throw new Error('Invalid .qpcrproj project file format.');
  }
  return {
    ...parsed,
    schemaVersion: '2.0.0',
    analysisConfig: { ...createDefaultAnalysisConfig(), ...(parsed.analysisConfig ?? {}) },
    chartStyle: { ...createDefaultChartStyle(), ...(parsed.chartStyle ?? {}) },
    geneLibrary: parsed.geneLibrary ?? {},
    snapshots: parsed.snapshots ?? [],
    notes: parsed.notes ?? '',
  };
}
