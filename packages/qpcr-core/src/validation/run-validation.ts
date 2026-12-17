import fs from 'node:fs';
import path from 'node:path';
import {
  calculateExpression,
  calculateStandardCurves,
  createDefaultAnalysisConfig,
  mergeClassicQpcrTables,
  rowsToCsv,
} from '../index.js';

const repoRoot = path.resolve(import.meta.dirname, '../../../..');
const codeDir = path.join(repoRoot, 'code');
const resultsDir = path.join(codeDir, 'validation', 'results');
fs.mkdirSync(resultsDir, { recursive: true });

function readUtf8(relPath: string): string {
  return fs.readFileSync(path.join(codeDir, relPath), 'utf8');
}

// 1. Delta-Delta-Ct (Holm / Raw / ANOVA+Tukey / Delta-Ct scale)
const ddctPlate = mergeClassicQpcrTables(
  readUtf8('examples/cq.csv'),
  readUtf8('examples/design.csv'),
  'expression',
  'ddct_validation'
);

const ddctHolmCfg = {
  ...createDefaultAnalysisConfig(),
  method: 'delta_delta_ct' as const,
  referenceGenes: ['Beta Actin'],
  controlGroup: '0',
  statMethod: 'welch_t' as const,
  statScale: 'linear' as const,
  pAdjustMethod: 'holm' as const,
};
const ddctHolm = calculateExpression(ddctPlate.wells, ddctHolmCfg);
fs.writeFileSync(
  path.join(resultsDir, 'ts_deltadeltaCt_holm_v2.csv'),
  rowsToCsv(
    ['Gene', 'Group', 'Mean', 'SD', 'SE', 'RawPValue', 'AdjustedPValue', 'PAdjustMethod', 'Significance'],
    ddctHolm.summary.map((r) => ({
      Gene: r.gene,
      Group: r.group,
      Mean: r.mean,
      SD: r.sd,
      SE: r.se,
      RawPValue: r.rawPValue,
      AdjustedPValue: r.adjustedPValue,
      PAdjustMethod: r.pAdjustMethod,
      Significance: r.significance,
    }))
  ),
  'utf8'
);

const ddctRaw = calculateExpression(ddctPlate.wells, { ...ddctHolmCfg, pAdjustMethod: 'none' });
fs.writeFileSync(
  path.join(resultsDir, 'ts_deltadeltaCt_raw_v2.csv'),
  rowsToCsv(
    ['Gene', 'Group', 'Mean', 'SD', 'RawPValue', 'AdjustedPValue', 'Significance'],
    ddctRaw.summary.map((r) => ({
      Gene: r.gene,
      Group: r.group,
      Mean: r.mean,
      SD: r.sd,
      RawPValue: r.rawPValue,
      AdjustedPValue: r.adjustedPValue,
      Significance: r.significance,
    }))
  ),
  'utf8'
);

const ddctAnova = calculateExpression(ddctPlate.wells, {
  ...ddctHolmCfg,
  statMethod: 'anova_tukey',
});
fs.writeFileSync(
  path.join(resultsDir, 'ts_deltadeltaCt_anova_v2.csv'),
  rowsToCsv(
    ['Gene', 'Group', 'Mean', 'SD', 'PValue', 'LetterGroup'],
    ddctAnova.summary.map((r) => ({
      Gene: r.gene,
      Group: r.group,
      Mean: r.mean,
      SD: r.sd,
      PValue: r.rawPValue,
      LetterGroup: r.letterGroup,
    }))
  ),
  'utf8'
);

const ddctDctScale = calculateExpression(ddctPlate.wells, {
  ...ddctHolmCfg,
  statScale: 'log2_dct',
  pAdjustMethod: 'holm',
});
fs.writeFileSync(
  path.join(resultsDir, 'ts_deltadeltaCt_dct_scale_v2.csv'),
  rowsToCsv(
    ['Gene', 'Group', 'RawPValue', 'AdjustedPValue'],
    ddctDctScale.summary.map((r) => ({
      Gene: r.gene,
      Group: r.group,
      RawPValue: r.rawPValue,
      AdjustedPValue: r.adjustedPValue,
    }))
  ),
  'utf8'
);

// 2. RqPCR (efficiency method)
const rqpcrPlate = mergeClassicQpcrTables(
  readUtf8('examples/rqpcr_cq.csv'),
  readUtf8('examples/rqpcr_design.csv'),
  'expression',
  'rqpcr_validation'
);
const rqpcrHolm = calculateExpression(rqpcrPlate.wells, {
  ...createDefaultAnalysisConfig(),
  method: 'rqpcr',
  referenceGenes: [],
  controlGroup: 'CK',
  statMethod: 'welch_t',
  statScale: 'linear',
  pAdjustMethod: 'holm',
  useGeneLibraryEfficiency: false,
  rqpcrCalibrationMode: 'paired_by_biorep',
});
fs.writeFileSync(
  path.join(resultsDir, 'ts_rqpcr_holm_v2.csv'),
  rowsToCsv(
    ['Gene', 'Group', 'Mean', 'SD', 'SE', 'RawPValue', 'AdjustedPValue', 'Significance'],
    rqpcrHolm.summary.map((r) => ({
      Gene: r.gene,
      Group: r.group,
      Mean: r.mean,
      SD: r.sd,
      SE: r.se,
      RawPValue: r.rawPValue,
      AdjustedPValue: r.adjustedPValue,
      Significance: r.significance,
    }))
  ),
  'utf8'
);

// 3. Standard curve (real_workflow 01_standard_curve_*)
const scPlate = mergeClassicQpcrTables(
  readUtf8('examples/real_workflow/01_standard_curve_cq.csv'),
  readUtf8('examples/real_workflow/01_standard_curve_concentration.csv'),
  'standard_curve',
  'sc_validation'
);
const scResults = calculateStandardCurves(scPlate.wells, {
  lowestConcen: 4,
  highestConcen: 4096,
  dilution: 4,
  byMean: true,
});
fs.writeFileSync(
  path.join(resultsDir, 'ts_standardcurve_v2.csv'),
  rowsToCsv(
    ['Gene', 'Slope', 'Intercept', 'R2', 'Efficiency'],
    scResults.map((r) => ({
      Gene: r.gene,
      Slope: r.slope,
      Intercept: r.intercept,
      R2: r.rSquared,
      Efficiency: r.efficiency,
    }))
  ),
  'utf8'
);

console.log('Generated TypeScript v2 validation outputs in', resultsDir);
