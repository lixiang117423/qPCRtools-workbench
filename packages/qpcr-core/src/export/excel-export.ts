import ExcelJS from 'exceljs';
import type {
  ExpressionAnalysisResult,
  PlateData,
  QcDiagnostic,
  QpcrProject,
  RefStabilityReport,
  StandardCurveResult,
} from '../types/index.js';

function styleHeaderRow(sheet: ExcelJS.Worksheet, colCount: number): void {
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: 'FF1E293B' }, name: 'Arial', size: 10 };
  header.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE2E8F0' },
  };
  header.alignment = { vertical: 'middle', horizontal: 'left' };
  header.height = 22;
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  if (colCount > 0) {
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: colCount },
    };
  }
}

function autoFitColumns(sheet: ExcelJS.Worksheet): void {
  sheet.columns.forEach((col) => {
    let maxLen = 10;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const len = String(cell.value ?? '').length;
      if (len > maxLen) maxLen = len;
    });
    col.width = Math.min(36, maxLen + 3);
  });
}

/**
 * 导出规范多 Sheet Excel 工作簿（冻结首行、开启自动筛选、低饱和表头、无合并数据单元格、含“说明”页）
 */
export async function buildExcelWorkbookBytes(params: {
  project: QpcrProject;
  expressionPlate: PlateData | null;
  expressionResult: ExpressionAnalysisResult | null;
  standardCurves: StandardCurveResult[];
  refStability: RefStabilityReport | null;
  diagnostics: QcDiagnostic[];
}): Promise<Uint8Array> {
  const { project, expressionPlate, expressionResult, standardCurves, refStability, diagnostics } = params;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'qPCRtools Workbench 2.0.0';
  wb.created = new Date();

  // 1. Summary
  const summarySheet = wb.addWorksheet('Summary');
  summarySheet.addRow([
    'Gene', 'Group', 'N', 'Mean', 'SD', 'SE', 'CI95_Lower', 'CI95_Upper',
    'Median', 'Mean_Log2', 'SD_Log2', 'Stat_Method', 'Stat_Scale',
    'Raw_PValue', 'Adjusted_PValue', 'P_Adjust_Method', 'Significance', 'Letter_Group',
  ]);
  for (const r of expressionResult?.summary ?? []) {
    summarySheet.addRow([
      r.gene, r.group, r.n, r.mean, r.sd, r.se, r.ciLower, r.ciUpper,
      r.median, r.meanLog2, r.sdLog2, r.statMethod, r.statScale,
      r.rawPValue, r.adjustedPValue, r.pAdjustMethod, r.significance, r.letterGroup,
    ]);
  }
  styleHeaderRow(summarySheet, 18);
  autoFitColumns(summarySheet);

  // 2. BioRep_Raw
  const rawSheet = wb.addWorksheet('BioRep_Raw');
  rawSheet.addRow([
    'Gene', 'Group', 'BioRep', 'Mean_Cq', 'SD_Cq', 'N_TechReps',
    'DeltaCt', 'DeltaDeltaCt', 'Expression', 'Log2_Expression', 'OutOfCurveRange',
  ]);
  for (const r of expressionResult?.bioReps ?? []) {
    rawSheet.addRow([
      r.gene, r.group, r.bioRep, r.meanCq, r.sdCq, r.nTechReps,
      r.deltaCt, r.deltaDeltaCt, r.expression, r.log2Expression, Boolean(r.outOfCurveRange),
    ]);
  }
  styleHeaderRow(rawSheet, 11);
  autoFitColumns(rawSheet);

  // 3. Pairwise_Statistics
  const statSheet = wb.addWorksheet('Statistics_Detail');
  statSheet.addRow([
    'Gene', 'Group1', 'Group2', 'Test_Name', 'Stat_Scale', 'Statistic', 'DF',
    'Raw_PValue', 'Adjusted_PValue', 'P_Adjust_Method', 'Significance', 'Effect_Size',
  ]);
  for (const s of expressionResult?.pairwiseStats ?? []) {
    statSheet.addRow([
      s.gene, s.group1, s.group2, s.testName, s.statScale, s.statistic, s.df,
      s.rawPValue, s.adjustedPValue, s.pAdjustMethod, s.significance, s.effectSize,
    ]);
  }
  styleHeaderRow(statSheet, 12);
  autoFitColumns(statSheet);

  // 4. Standard_Curves
  const scSheet = wb.addWorksheet('Standard_Curves');
  scSheet.addRow([
    'Gene', 'Slope', 'Intercept', 'R_Squared', 'P_Value',
    'Efficiency_Pct', 'Amplification_Factor', 'Min_Cq', 'Max_Cq', 'Dilution', 'Formula', 'Pass_QC',
  ]);
  for (const sc of standardCurves) {
    scSheet.addRow([
      sc.gene, sc.slope, sc.intercept, sc.rSquared, sc.pValue,
      sc.efficiency * 100, sc.amplificationFactor, sc.minCq, sc.maxCq,
      sc.dilution, sc.formula, sc.passEfficiency && sc.passR2,
    ]);
  }
  styleHeaderRow(scSheet, 12);
  autoFitColumns(scSheet);

  // 5. RefGene_Stability
  const refSheet = wb.addWorksheet('RefGene_Stability');
  refSheet.addRow([
    'Comprehensive_Rank', 'Gene', 'geNorm_M', 'geNorm_Rank',
    'NormFinder_Stability', 'NormFinder_Rank',
    'BestKeeper_SD', 'BestKeeper_CV_Pct', 'BestKeeper_r', 'BestKeeper_P', 'BestKeeper_Rank',
  ]);
  for (const e of refStability?.genes ?? []) {
    refSheet.addRow([
      e.comprehensiveRank, e.gene, e.geNormM, e.geNormRank,
      e.normFinderStability, e.normFinderRank,
      e.bestKeeperSd, e.bestKeeperCv, e.bestKeeperR, e.bestKeeperP, e.bestKeeperRank,
    ]);
  }
  styleHeaderRow(refSheet, 11);
  autoFitColumns(refSheet);

  // 6. Well_QC_Log
  const wellSheet = wb.addWorksheet('Well_QC_Log');
  wellSheet.addRow(['Well', 'Gene', 'Group', 'BioRep', 'TechRep', 'Role', 'Cq', 'Excluded', 'Exclude_Reason']);
  for (const w of expressionPlate?.wells ?? []) {
    wellSheet.addRow([
      w.well, w.gene, w.group, w.bioRep, w.techRep, w.role, w.cq, Boolean(w.excluded), w.excludeReason ?? '',
    ]);
  }
  styleHeaderRow(wellSheet, 9);
  autoFitColumns(wellSheet);

  // 7. MIQE_Parameters & Diagnostics
  const miqeSheet = wb.addWorksheet('MIQE_Parameters');
  miqeSheet.addRow(['Parameter', 'Value']);
  const cfg = project.analysisConfig;
  const kv: Array<[string, string]> = [
    ['Software', 'qPCRtools Workbench 2.0.0'],
    ['Project_Name', project.name],
    ['Quantification_Method', cfg.method],
    ['Reference_Genes', (expressionResult?.referenceGenesUsed ?? cfg.referenceGenes).join(', ')],
    ['Control_Group', expressionResult?.controlGroupUsed ?? cfg.controlGroup],
    ['Statistical_Test', cfg.statMethod],
    ['Statistical_Scale', cfg.statScale],
    ['P_Adjust_Method', cfg.pAdjustMethod],
    ['Alpha', String(cfg.alpha)],
    ['Remove_Outliers_IQR', String(cfg.removeOutliers)],
    ['TechRep_Aggregation', cfg.techRepAggregation],
    ['TechRep_SD_Threshold', String(cfg.techRepSdThreshold)],
    ['Undetermined_Policy', cfg.undeterminedPolicy],
    ['Diagnostics_Count', String(diagnostics.length)],
  ];
  for (const [k, v] of kv) miqeSheet.addRow([k, v]);
  styleHeaderRow(miqeSheet, 2);
  autoFitColumns(miqeSheet);

  // 8. 说明页
  const readmeSheet = wb.addWorksheet('说明');
  readmeSheet.addRow(['Sheet', 'Description']);
  readmeSheet.addRow(['Summary', '按基因与分组汇总的表达量均值、SD、SE、95% CI 及原始/多重校正后 P 值']);
  readmeSheet.addRow(['BioRep_Raw', '每个生物学重复的聚合 Cq、ΔCt/ΔΔCt 与相对/绝对表达量']);
  readmeSheet.addRow(['Statistics_Detail', '所有组间两两比较的检验统计量、自由度、效应量与校正前后 P 值']);
  readmeSheet.addRow(['Standard_Curves', '标准曲线回归斜率、截距、R²、扩增效率(%)与合格状态']);
  readmeSheet.addRow(['RefGene_Stability', 'geNorm、NormFinder、BestKeeper 三法内参稳定性评估与综合排名']);
  readmeSheet.addRow(['Well_QC_Log', '全部孔位原始记录及非破坏性排除日志（含排除原因）']);
  readmeSheet.addRow(['MIQE_Parameters', '本次分析的完整 MIQE 2.0 方法学参数快照']);
  styleHeaderRow(readmeSheet, 2);
  autoFitColumns(readmeSheet);

  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}
