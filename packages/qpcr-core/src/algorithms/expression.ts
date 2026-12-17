import type {
  AnalysisConfig,
  AncovaGeneDiagnostics,
  ArrayNormalizationMode,
  AssumptionCheckReport,
  AsymmetricBounds,
  BioRepExpressionRow,
  ExpressionAnalysisResult,
  GeneEfficiencyEntry,
  GroupSummaryRow,
  IrcShiftEntry,
  PairwiseStatResult,
  PlateData,
  RandomInterceptLmmResult,
  TechRepPoint,
  TwoWayAnovaResult,
  WellRecord,
} from '../types/index.js';
import { adjustPValues } from '../stats/adjustments.js';
import { runAncovaForGene } from '../stats/ancova.js';
import { evaluateAssumptions } from '../stats/assumptions.js';
import { tTwoSidedCritical } from '../stats/distributions.js';
import { runRandomInterceptLmm, runTwoWayAnova } from '../stats/multifactor.js';
import { detectIqrOutliers, quantileType7 } from '../stats/outliers.js';
import {
  confidenceIntervalMean,
  dunnettTest,
  formatSignificance,
  generateLetterGroups,
  geometricMean,
  kruskalWallisDunn,
  mean,
  median,
  oneWayAnova,
  pairedTTest,
  sampleStdDev,
  tTest,
  tukeyHSD,
  wilcoxonTest,
} from '../stats/tests.js';
import { applyInterRunCalibration, normalizeArrayCqMatrix } from './normalization.js';
import { imputeNonDetectsMnar } from './nondetects.js';
import { evaluateReferenceStability } from './ref-stability.js';
import { uniqueOrdered } from '../parsers/plate-utils.js';

interface AggregatedSampleCq {
  gene: string;
  group: string;
  bioRep: string;
  meanCq: number;
  sdCq: number;
  nTechReps: number;
  techReps: Array<{ well: string; techRep: string; cq: number }>;
  isImputed?: boolean;
  imputedSd?: number | null;
  factor2?: string;
  blockId?: string;
}

function resolveCq(w: WellRecord, config: AnalysisConfig): number | null {
  if (w.excluded || w.role !== 'unknown') return null;
  if (w.cq !== null && Number.isFinite(w.cq)) return w.cq;
  if (config.undeterminedPolicy === 'cap_cycles') return config.cycleCap;
  return null;
}

/** 按样本身份（Group|BioRep|TechRep|Gene|Cq）去重并聚合技术重复，同时保留单孔技术重复用于 SuperPlots */
function aggregateTechnicalReplicates(
  wells: WellRecord[],
  config: AnalysisConfig,
  imputedKeySd?: Map<string, number>
): { aggregated: AggregatedSampleCq[]; excludedCount: number } {
  let excludedCount = 0;
  const groupsMap = new Map<
    string,
    {
      gene: string;
      group: string;
      bioRep: string;
      cqs: number[];
      techReps: Array<{ well: string; techRep: string; cq: number }>;
      seen: Set<string>;
      factor2?: string;
      blockId?: string;
    }
  >();

  for (const w of wells) {
    if (w.excluded) {
      excludedCount += 1;
      continue;
    }
    const cq = resolveCq(w, config);
    if (cq === null || !w.gene.trim() || !w.group.trim()) continue;

    const bucketKey = `${w.group}\x1f${w.bioRep}\x1f${w.gene}`;
    let bucket = groupsMap.get(bucketKey);
    if (!bucket) {
      bucket = {
        gene: w.gene,
        group: w.group,
        bioRep: w.bioRep,
        cqs: [],
        techReps: [],
        seen: new Set<string>(),
      };
      groupsMap.set(bucketKey, bucket);
    }

    const rowIdentity = `${w.group}|${w.bioRep}|${w.techRep}|${w.gene}|${cq.toPrecision(15)}`;
    if (bucket.seen.has(rowIdentity)) continue;
    bucket.seen.add(rowIdentity);
    bucket.cqs.push(cq);
    bucket.techReps.push({ well: w.well, techRep: w.techRep, cq });
    if (!bucket.factor2 && w.factor2?.trim()) bucket.factor2 = w.factor2.trim();
    if (!bucket.blockId && w.blockId?.trim()) bucket.blockId = w.blockId.trim();
  }

  const aggregated: AggregatedSampleCq[] = [];
  for (const [key, b] of groupsMap.entries()) {
    const aggCq = config.techRepAggregation === 'median' ? median(b.cqs) : mean(b.cqs);
    const impSd = imputedKeySd?.get(key);
    aggregated.push({
      gene: b.gene,
      group: b.group,
      bioRep: b.bioRep,
      meanCq: aggCq,
      sdCq: b.cqs.length >= 2 ? sampleStdDev(b.cqs) : 0,
      nTechReps: b.cqs.length,
      techReps: b.techReps,
      isImputed: impSd !== undefined,
      imputedSd: impSd ?? null,
      factor2: b.factor2,
      blockId: b.blockId,
    });
  }

  return { aggregated, excludedCount };
}

function resolveGeneEfficiencyFactor(
  gene: string,
  wells: WellRecord[],
  geneLibrary: Record<string, GeneEfficiencyEntry>,
  useLibrary: boolean
): number {
  if (useLibrary && geneLibrary[gene] && Number.isFinite(geneLibrary[gene].amplificationFactor)) {
    const f = geneLibrary[gene].amplificationFactor;
    if (f > 1) return f;
  }
  for (const w of wells) {
    if (w.gene === gene && w.efficiency !== null && w.efficiency !== undefined && Number.isFinite(w.efficiency) && w.efficiency > 0) {
      // 兼容输入为 1.95（扩增因子）或 0.95（小数效率）
      return w.efficiency > 1 ? w.efficiency : 1 + w.efficiency;
    }
  }
  return 2.0;
}

/**
 * 统一 RT-qPCR 表达量定量与统计检验入口
 * 支持：
 *  1. delta_ct (2^-ΔCt，支持多内参均值)
 *  2. delta_delta_ct (2^-ΔΔCt，对照组校准，支持多内参均值)
 *  3. pfaffl (Pfaffl 2001 多内参效率校正相对定量)
 *  4. qbase_cnrq (Hellemans 2007 qBase/CNRQ + Taylor 误差传播)
 *  5. common_base_wdct (效率加权共同底数法 wΔCq = log10(E)·Cq)
 *  6. rqpcr (Hilliou & Tran 2013 效率法，支持 paired_by_biorep 与 global_min_group)
 *  7. standard_curve_abs (CalExpCurve 斜率/截距绝对定量)
 *  并支持跨板 IRC 校准、高通量阵列归一化、MNAR 多重插补、假设检验树与 ANCOVA。
 */
export function calculateExpression(
  wells: WellRecord[],
  config: AnalysisConfig,
  geneLibrary: Record<string, GeneEfficiencyEntry> = {},
  options: { allExpressionPlates?: PlateData[] } = {}
): ExpressionAnalysisResult {
  const warnings: string[] = [];
  let workingWells = wells;
  let ircShifts: IrcShiftEntry[] | undefined;

  if (config.enableIrcCalibration && options.allExpressionPlates && options.allExpressionPlates.length >= 2) {
    const ircOut = applyInterRunCalibration(options.allExpressionPlates);
    workingWells = ircOut.calibratedWells;
    ircShifts = ircOut.shifts;
    if (ircOut.shifts.length === 0) {
      warnings.push('IRC calibration enabled, but no shared calibrators (role="irc" or overlapping samples) were found across plates.');
    }
  }

  let imputedWellsCount = 0;
  let imputationNote: string | undefined;
  let imputedKeySd: Map<string, number> | undefined;
  if (config.undeterminedPolicy === 'mnar_mi') {
    const mi = imputeNonDetectsMnar(workingWells, config);
    workingWells = mi.pooledWells;
    imputedWellsCount = mi.imputedWellsCount;
    imputationNote = mi.imputationNote;
    imputedKeySd = mi.imputedKeySd;
  }

  const { aggregated: rawAggregated, excludedCount } = aggregateTechnicalReplicates(
    workingWells,
    config,
    imputedKeySd
  );

  const arrayNorm: ArrayNormalizationMode = config.arrayNormalization ?? 'reference_genes';
  const aggregated =
    arrayNorm !== 'reference_genes'
      ? normalizeArrayCqMatrix(rawAggregated, arrayNorm)
      : rawAggregated;

  const allGenes = uniqueOrdered(aggregated.map((a) => a.gene));
  const allGroups = uniqueOrdered(aggregated.map((a) => a.group));
  const allBioReps = uniqueOrdered(aggregated.map((a) => a.bioRep));

  let refGenes =
    arrayNorm !== 'reference_genes'
      ? []
      : config.referenceGenes.filter((g) => allGenes.includes(g));
  if (arrayNorm === 'reference_genes' && config.method !== 'standard_curve_abs' && refGenes.length === 0) {
    if (config.method === 'rqpcr' && allGenes.length >= 2) {
      const ge = evaluateReferenceStability(workingWells, geneLibrary, {
        useEfficiency: config.refStabilityUseEfficiency ?? true,
      });
      refGenes = ge.recommendedPair;
      warnings.push(`No reference gene specified; geNorm automatically selected: ${refGenes.join(', ')}`);
    } else if (allGenes.length > 0) {
      refGenes = [allGenes[0]];
      warnings.push(`No reference gene specified; defaulted to ${refGenes[0]}.`);
    }
  }

  const refSet = new Set(refGenes);
  const targetGenes =
    config.method === 'standard_curve_abs' || arrayNorm !== 'reference_genes'
      ? allGenes
      : allGenes.filter((g) => !refSet.has(g));

  const controlGroup =
    config.controlGroup && allGroups.includes(config.controlGroup)
      ? config.controlGroup
      : (allGroups[0] ?? '');

  // 建立 (group, bioRep, gene) -> AggregatedSampleCq 索引
  const aggIndex = new Map<string, AggregatedSampleCq>();
  for (const item of aggregated) {
    aggIndex.set(`${item.group}\x1f${item.bioRep}\x1f${item.gene}`, item);
  }

  const efficienciesUsed: Record<string, number> = {};
  for (const g of allGenes) {
    efficienciesUsed[g] = resolveGeneEfficiencyFactor(
      g,
      workingWells,
      geneLibrary,
      config.useGeneLibraryEfficiency
    );
  }

  let bioReps: BioRepExpressionRow[] = [];

  if (arrayNorm !== 'reference_genes') {
    // 高通量数据驱动归一化后，以对照组归一化 Cq 均值作校准
    for (const gene of targetGenes) {
      const eTarget =
        config.method === 'pfaffl' || config.method === 'qbase_cnrq' || config.method === 'common_base_wdct'
          ? (efficienciesUsed[gene] ?? 2.0)
          : 2.0;
      const geneItems = aggregated.filter((a) => a.gene === gene);
      const ctrlCqs = geneItems.filter((a) => a.group === controlGroup).map((a) => a.meanCq);
      const calCq = ctrlCqs.length > 0 ? mean(ctrlCqs) : geneItems.length > 0 ? mean(geneItems.map((a) => a.meanCq)) : 0;

      for (const item of geneItems) {
        const ddct = item.meanCq - calCq;
        const expression = Math.pow(eTarget, -ddct);
        const techRepValues: TechRepPoint[] = item.techReps.map((tr) => {
          const shift = tr.cq - item.meanCq;
          const trExpr = Math.pow(eTarget, -(ddct + shift));
          return {
            well: tr.well,
            techRep: tr.techRep,
            cq: tr.cq,
            expression: trExpr,
            log2Expression: trExpr > 0 ? Math.log2(trExpr) : null,
          };
        });
        bioReps.push({
          gene,
          group: item.group,
          bioRep: item.bioRep,
          meanCq: item.meanCq,
          sdCq: item.sdCq,
          nTechReps: item.nTechReps,
          deltaCt: item.meanCq,
          deltaDeltaCt: ddct,
          expression,
          log2Expression: expression > 0 ? Math.log2(expression) : null,
          isImputed: item.isImputed,
          imputedSd: item.imputedSd,
          techRepValues,
        });
      }
    }
  } else if (config.method === 'delta_ct' || config.method === 'delta_delta_ct') {
    // 预先按基因计算对照组校准均值 ΔCt（与 C++ / base-R 完全一致）
    const calibratorDctByGene = new Map<string, number>();

    for (const gene of targetGenes) {
      const perSample: BioRepExpressionRow[] = [];
      for (const group of allGroups) {
        const repsInGroup = uniqueOrdered(
          aggregated.filter((a) => a.group === group && (a.gene === gene || refSet.has(a.gene))).map((a) => a.bioRep)
        );
        for (const bioRep of repsInGroup) {
          const targetItem = aggIndex.get(`${group}\x1f${bioRep}\x1f${gene}`);
          const refItems = refGenes
            .map((rg) => aggIndex.get(`${group}\x1f${bioRep}\x1f${rg}`))
            .filter((x): x is AggregatedSampleCq => x !== undefined);
          if (!targetItem || refItems.length !== refGenes.length) continue;

          // 多内参 Cq 算术均值等价于相对量几何均值
          const refMeanCq = mean(refItems.map((r) => r.meanCq));
          const deltaCt = targetItem.meanCq - refMeanCq;
          const techRepValues: TechRepPoint[] = targetItem.techReps.map((tr) => {
            const trDct = tr.cq - refMeanCq;
            return {
              well: tr.well,
              techRep: tr.techRep,
              cq: tr.cq,
              expression: Math.pow(2, -trDct),
              log2Expression: -trDct,
            };
          });
          perSample.push({
            gene,
            group,
            bioRep,
            meanCq: targetItem.meanCq,
            sdCq: targetItem.sdCq,
            nTechReps: targetItem.nTechReps,
            deltaCt,
            deltaDeltaCt: null,
            expression: Math.pow(2, -deltaCt),
            log2Expression: -deltaCt,
            isImputed: targetItem.isImputed,
            imputedSd: targetItem.imputedSd,
            techRepValues,
          });
        }
      }

      if (config.method === 'delta_delta_ct') {
        const ctrlDcts = perSample
          .filter((r) => r.group === controlGroup && r.deltaCt !== null)
          .map((r) => r.deltaCt as number);
        const calDct =
          ctrlDcts.length > 0
            ? mean(ctrlDcts)
            : perSample.length > 0
              ? mean(perSample.map((r) => r.deltaCt as number))
              : 0;
        if (ctrlDcts.length === 0 && perSample.length > 0) {
          warnings.push(`Control group "${controlGroup}" lacks data for ${gene}; fell back to overall mean ΔCt.`);
        }
        calibratorDctByGene.set(gene, calDct);
        for (const row of perSample) {
          const ddct = (row.deltaCt as number) - calDct;
          row.deltaDeltaCt = ddct;
          row.expression = Math.pow(2, -ddct);
          row.log2Expression = -ddct;
          if (row.techRepValues) {
            const refMeanForRow = row.meanCq - (row.deltaCt as number);
            row.techRepValues = row.techRepValues.map((tr) => {
              const trDdct = tr.cq - refMeanForRow - calDct;
              return {
                ...tr,
                expression: Math.pow(2, -trDdct),
                log2Expression: -trDdct,
              };
            });
          }
        }
      }

      bioReps.push(...perSample);
    }
  } else if (config.method === 'pfaffl') {
    // Pfaffl (2001) + 多内参几何均值（Hellemans qBase 推广）:
    // Ratio = E_target^(Cq_ctrl_target - Cq_sample_target) / GeoMean_r(E_r^(Cq_ctrl_r - Cq_sample_r))
    const ctrlMeanCqByGene = new Map<string, number>();
    for (const g of allGenes) {
      const ctrlCqs = aggregated.filter((a) => a.gene === g && a.group === controlGroup).map((a) => a.meanCq);
      if (ctrlCqs.length > 0) ctrlMeanCqByGene.set(g, mean(ctrlCqs));
    }

    for (const gene of targetGenes) {
      const eTarget = efficienciesUsed[gene] ?? 2.0;
      const ctrlTargetCq = ctrlMeanCqByGene.get(gene);
      if (ctrlTargetCq === undefined) {
        warnings.push(`Pfaffl method: control group "${controlGroup}" has no Cq for ${gene}.`);
        continue;
      }

      for (const group of allGroups) {
        for (const bioRep of allBioReps) {
          const targetItem = aggIndex.get(`${group}\x1f${bioRep}\x1f${gene}`);
          const refItems = refGenes
            .map((rg) => aggIndex.get(`${group}\x1f${bioRep}\x1f${rg}`))
            .filter((x): x is AggregatedSampleCq => x !== undefined);
          if (!targetItem || refItems.length !== refGenes.length) continue;

          const num = Math.pow(eTarget, ctrlTargetCq - targetItem.meanCq);
          const refFactors: number[] = [];
          let validRef = true;
          for (const ri of refItems) {
            const ctrlRefCq = ctrlMeanCqByGene.get(ri.gene);
            if (ctrlRefCq === undefined) {
              validRef = false;
              break;
            }
            const eRef = efficienciesUsed[ri.gene] ?? 2.0;
            refFactors.push(Math.pow(eRef, ctrlRefCq - ri.meanCq));
          }
          if (!validRef || refFactors.length === 0) continue;

          const denom = geometricMean(refFactors);
          const expression = denom > 0 ? num / denom : Number.NaN;
          const refMeanCq = mean(refItems.map((r) => r.meanCq));
          const techRepValues: TechRepPoint[] = targetItem.techReps.map((tr) => {
            const trExpr = denom > 0 ? Math.pow(eTarget, ctrlTargetCq - tr.cq) / denom : Number.NaN;
            return {
              well: tr.well,
              techRep: tr.techRep,
              cq: tr.cq,
              expression: Number.isFinite(trExpr) ? trExpr : null,
              log2Expression: Number.isFinite(trExpr) && trExpr > 0 ? Math.log2(trExpr) : null,
            };
          });

          bioReps.push({
            gene,
            group,
            bioRep,
            meanCq: targetItem.meanCq,
            sdCq: targetItem.sdCq,
            nTechReps: targetItem.nTechReps,
            deltaCt: targetItem.meanCq - refMeanCq,
            deltaDeltaCt: Number.isFinite(expression) && expression > 0 ? -Math.log2(expression) : null,
            expression,
            log2Expression: Number.isFinite(expression) && expression > 0 ? Math.log2(expression) : null,
            isImputed: targetItem.isImputed,
            imputedSd: targetItem.imputedSd,
            techRepValues,
          });
        }
      }
    }
  } else if (config.method === 'qbase_cnrq') {
    // Hellemans et al. (2007) qBase / CNRQ：
    // RQ_{g,s} = E_g^(meanCq_g - Cq_{g,s}), NF_s = GeoMean_r(RQ_{r,s}), NRQ = RQ / NF,
    // 再按对照组 NRQ 几何均值定标得到 CNRQ，并用泰勒级数传播技术重复与效率误差。
    const meanCqByGene = new Map<string, number>();
    for (const g of allGenes) {
      const cqs = aggregated.filter((a) => a.gene === g).map((a) => a.meanCq);
      if (cqs.length > 0) meanCqByGene.set(g, mean(cqs));
    }

    for (const gene of targetGenes) {
      const eTarget = efficienciesUsed[gene] ?? 2.0;
      const geneMeanCq = meanCqByGene.get(gene);
      if (geneMeanCq === undefined) continue;
      const seEffTarget = 0; // 标曲 SE 若后续扩展至 geneLibrary 可直接接入

      const nrqRows: Array<{
        row: BioRepExpressionRow;
        relSeCombined: number;
        nfVal: number;
      }> = [];

      for (const group of allGroups) {
        for (const bioRep of allBioReps) {
          const targetItem = aggIndex.get(`${group}\x1f${bioRep}\x1f${gene}`);
          const refItems = refGenes
            .map((rg) => aggIndex.get(`${group}\x1f${bioRep}\x1f${rg}`))
            .filter((x): x is AggregatedSampleCq => x !== undefined);
          if (!targetItem || refItems.length !== refGenes.length) continue;

          const dCqTarget = geneMeanCq - targetItem.meanCq;
          const rqTarget = Math.pow(eTarget, dCqTarget);
          const seCqTarget = targetItem.nTechReps > 0 ? targetItem.sdCq / Math.sqrt(targetItem.nTechReps) : 0;
          const relSeTarget = Math.sqrt(
            Math.pow(Math.log(eTarget) * seCqTarget, 2) + Math.pow((dCqTarget * seEffTarget) / eTarget, 2)
          );

          const refRqs: number[] = [];
          let sumRefRelSeSq = 0;
          let validRef = true;
          for (const ri of refItems) {
            const rMean = meanCqByGene.get(ri.gene);
            if (rMean === undefined) {
              validRef = false;
              break;
            }
            const eRef = efficienciesUsed[ri.gene] ?? 2.0;
            const dCqRef = rMean - ri.meanCq;
            refRqs.push(Math.pow(eRef, dCqRef));
            const seCqRef = ri.nTechReps > 0 ? ri.sdCq / Math.sqrt(ri.nTechReps) : 0;
            const relSeRef = Math.log(eRef) * seCqRef;
            sumRefRelSeSq += relSeRef * relSeRef;
          }
          if (!validRef || refRqs.length === 0) continue;

          const nf = geometricMean(refRqs);
          const nrq = nf > 0 ? rqTarget / nf : Number.NaN;
          const relSeNf = Math.sqrt(sumRefRelSeSq) / refRqs.length;
          const relSeCombined = Math.sqrt(relSeTarget * relSeTarget + relSeNf * relSeNf);
          const refMeanCq = mean(refItems.map((r) => r.meanCq));

          nrqRows.push({
            nfVal: nf,
            relSeCombined,
            row: {
              gene,
              group,
              bioRep,
              meanCq: targetItem.meanCq,
              sdCq: targetItem.sdCq,
              nTechReps: targetItem.nTechReps,
              deltaCt: targetItem.meanCq - refMeanCq,
              deltaDeltaCt: null,
              expression: nrq,
              log2Expression: nrq > 0 ? Math.log2(nrq) : null,
              isImputed: targetItem.isImputed,
              imputedSd: targetItem.imputedSd,
              techRepValues: targetItem.techReps.map((tr) => ({
                well: tr.well,
                techRep: tr.techRep,
                cq: tr.cq,
                expression: nf > 0 ? Math.pow(eTarget, geneMeanCq - tr.cq) / nf : null,
                log2Expression: null,
              })),
            },
          });
        }
      }

      const ctrlNrqs = nrqRows
        .filter((x) => x.row.group === controlGroup && Number.isFinite(x.row.expression) && x.row.expression > 0)
        .map((x) => x.row.expression);
      const calFactor = ctrlNrqs.length > 0 ? geometricMean(ctrlNrqs) : 1;

      for (const item of nrqRows) {
        const cnrq = calFactor > 0 ? item.row.expression / calFactor : item.row.expression;
        item.row.expression = cnrq;
        item.row.log2Expression = cnrq > 0 ? Math.log2(cnrq) : null;
        item.row.deltaDeltaCt = cnrq > 0 ? -Math.log2(cnrq) : null;
        item.row.propagatedSe = Number.isFinite(cnrq) ? cnrq * item.relSeCombined : null;
        if (item.row.techRepValues) {
          item.row.techRepValues = item.row.techRepValues.map((tr) => {
            const trCnrq = tr.expression !== null && calFactor > 0 ? tr.expression / calFactor : null;
            return {
              ...tr,
              expression: trCnrq,
              log2Expression: trCnrq !== null && trCnrq > 0 ? Math.log2(trCnrq) : null,
            };
          });
        }
        bioReps.push(item.row);
      }
    }
  } else if (config.method === 'common_base_wdct') {
    // 效率加权共同底数法（Ganger 2017 / Mirzaghaderi 2025 rtpcr）
    // wCq = log10(E) * Cq, wΔCq = wCq_GOI - mean(wCq_ref), Expression = 10^(-wΔΔCq)
    const log2Of10 = Math.log2(10);
    for (const gene of targetGenes) {
      const eTarget = efficienciesUsed[gene] ?? 2.0;
      const log10ETarget = Math.log10(eTarget);
      const perSample: Array<{ row: BioRepExpressionRow; wRefMean: number; techCqs: Array<{ well: string; techRep: string; cq: number }> }> = [];

      for (const group of allGroups) {
        for (const bioRep of allBioReps) {
          const targetItem = aggIndex.get(`${group}\x1f${bioRep}\x1f${gene}`);
          const refItems = refGenes
            .map((rg) => aggIndex.get(`${group}\x1f${bioRep}\x1f${rg}`))
            .filter((x): x is AggregatedSampleCq => x !== undefined);
          if (!targetItem || refItems.length !== refGenes.length) continue;

          const wTarget = log10ETarget * targetItem.meanCq;
          const wRefMean = mean(refItems.map((ri) => Math.log10(efficienciesUsed[ri.gene] ?? 2.0) * ri.meanCq));
          const wDct = wTarget - wRefMean;

          perSample.push({
            wRefMean,
            techCqs: targetItem.techReps,
            row: {
              gene,
              group,
              bioRep,
              meanCq: targetItem.meanCq,
              sdCq: targetItem.sdCq,
              nTechReps: targetItem.nTechReps,
              deltaCt: wDct * log2Of10, // 等价 log2 尺度，便于统一对数检验
              deltaDeltaCt: null,
              expression: Math.pow(10, -wDct),
              log2Expression: -wDct * log2Of10,
              isImputed: targetItem.isImputed,
              imputedSd: targetItem.imputedSd,
            },
          });
        }
      }

      const ctrlWdcts = perSample
        .filter((x) => x.row.group === controlGroup && x.row.deltaCt !== null)
        .map((x) => (x.row.deltaCt as number) / log2Of10);
      const calWdct =
        ctrlWdcts.length > 0
          ? mean(ctrlWdcts)
          : perSample.length > 0
            ? mean(perSample.map((x) => (x.row.deltaCt as number) / log2Of10))
            : 0;

      for (const item of perSample) {
        const wDct = (item.row.deltaCt as number) / log2Of10;
        const wDdct = wDct - calWdct;
        item.row.deltaDeltaCt = wDdct * log2Of10;
        item.row.expression = Math.pow(10, -wDdct);
        item.row.log2Expression = -wDdct * log2Of10;
        item.row.techRepValues = item.techCqs.map((tr) => {
          const trWdct = log10ETarget * tr.cq - item.wRefMean;
          const trWddct = trWdct - calWdct;
          return {
            well: tr.well,
            techRep: tr.techRep,
            cq: tr.cq,
            expression: Math.pow(10, -trWddct),
            log2Expression: -trWddct * log2Of10,
          };
        });
        bioReps.push(item.row);
      }
    }
  } else if (config.method === 'rqpcr') {
    // Hilliou & Tran (2013) RqPCR 效率法（完全对齐 reference_base_r.R 与 C++ 1.3.1）
    const qcqMap = new Map<string, number>();

    for (const g of allGenes) {
      const eff = efficienciesUsed[g] ?? 2.0;
      if (config.rqpcrCalibrationMode === 'paired_by_biorep') {
        for (const bioRep of allBioReps) {
          const items = aggregated.filter((a) => a.gene === g && a.bioRep === bioRep);
          if (items.length === 0) continue;
          const minMeanCq = Math.min(...items.map((x) => x.meanCq));
          for (const item of items) {
            qcqMap.set(`${item.group}\x1f${item.bioRep}\x1f${item.gene}`, Math.pow(eff, minMeanCq - item.meanCq));
          }
        }
      } else {
        const items = aggregated.filter((a) => a.gene === g);
        if (items.length === 0) continue;
        const minMeanCq = Math.min(...items.map((x) => x.meanCq));
        for (const item of items) {
          qcqMap.set(`${item.group}\x1f${item.bioRep}\x1f${item.gene}`, Math.pow(eff, minMeanCq - item.meanCq));
        }
      }
    }

    // 计算参考基因归一化因子（每个 group × bioRep 的参考基因 QCq 几何均值）
    const nfMap = new Map<string, number>();
    for (const group of allGroups) {
      for (const bioRep of allBioReps) {
        const refVals: number[] = [];
        for (const rg of refGenes) {
          const q = qcqMap.get(`${group}\x1f${bioRep}\x1f${rg}`);
          if (q !== undefined && Number.isFinite(q) && q > 0) refVals.push(q);
        }
        if (refVals.length > 0) {
          nfMap.set(`${group}\x1f${bioRep}`, geometricMean(refVals));
        }
      }
    }

    // 相对量 = QCq / NF，再按基因内最小组均值归一化（对齐 v1.3.1）
    for (const gene of targetGenes) {
      const unnormRows: BioRepExpressionRow[] = [];
      for (const group of allGroups) {
        for (const bioRep of allBioReps) {
          const item = aggIndex.get(`${group}\x1f${bioRep}\x1f${gene}`);
          const q = qcqMap.get(`${group}\x1f${bioRep}\x1f${gene}`);
          const nf = nfMap.get(`${group}\x1f${bioRep}`);
          if (!item || q === undefined || nf === undefined || !(nf > 0)) continue;
          const relExp = q / nf;
          unnormRows.push({
            gene,
            group,
            bioRep,
            meanCq: item.meanCq,
            sdCq: item.sdCq,
            nTechReps: item.nTechReps,
            deltaCt: null,
            deltaDeltaCt: null,
            expression: relExp,
            log2Expression: relExp > 0 ? Math.log2(relExp) : null,
          });
        }
      }

      // 计算基因内最小组均值作为归一化因子
      const groupMeans: number[] = [];
      for (const group of allGroups) {
        const vals = unnormRows.filter((r) => r.group === group).map((r) => r.expression);
        if (vals.length > 0) groupMeans.push(mean(vals));
      }
      const minGroupMean = groupMeans.length > 0 ? Math.min(...groupMeans) : 1;
      const normFactor = minGroupMean > 0 ? minGroupMean : 1;
      for (const r of unnormRows) {
        r.expression /= normFactor;
        r.log2Expression = r.expression > 0 ? Math.log2(r.expression) : null;
      }
      bioReps.push(...unnormRows);
    }
  } else if (config.method === 'standard_curve_abs') {
    // CalExpCurve：绝对定量 / 标准曲线斜率截距法
    // log_d(Qty) = (Cq - intercept) / slope => Qty = d^((Cq - intercept) / slope)
    for (const gene of targetGenes) {
      const entry = geneLibrary[gene];
      if (
        !entry ||
        entry.slope === undefined ||
        entry.intercept === undefined ||
        !Number.isFinite(entry.slope) ||
        entry.slope === 0
      ) {
        warnings.push(`Standard Curve Absolute method requires fitted slope/intercept for ${gene}.`);
        continue;
      }
      const dilution = entry.dilution ?? 4;
      for (const group of allGroups) {
        for (const bioRep of allBioReps) {
          const item = aggIndex.get(`${group}\x1f${bioRep}\x1f${gene}`);
          if (!item) continue;
          const logQty = (item.meanCq - entry.intercept) / entry.slope;
          const qty = Math.pow(dilution, logQty);
          const outOfRange =
            (entry.minCq !== undefined && item.meanCq < entry.minCq) ||
            (entry.maxCq !== undefined && item.meanCq > entry.maxCq);
          bioReps.push({
            gene,
            group,
            bioRep,
            meanCq: item.meanCq,
            sdCq: item.sdCq,
            nTechReps: item.nTechReps,
            deltaCt: null,
            deltaDeltaCt: null,
            expression: qty,
            log2Expression: qty > 0 ? Math.log2(qty) : null,
            outOfCurveRange: outOfRange,
          });
        }
      }
    }
  }

  // 可选：按 (gene, group) 进行 IQR 异常值过滤
  if (config.removeOutliers) {
    const filtered: BioRepExpressionRow[] = [];
    for (const gene of targetGenes) {
      for (const group of allGroups) {
        const subset = bioReps.filter((r) => r.gene === gene && r.group === group);
        if (subset.length === 0) continue;
        const vals = subset.map((r) => r.expression);
        const iqr = detectIqrOutliers(vals);
        const removedSet = new Set(iqr.removedIndices);
        subset.forEach((row, idx) => {
          row.isOutlier = removedSet.has(idx);
          if (!row.isOutlier) filtered.push(row);
        });
      }
    }
    bioReps = filtered;
  }

  // 回填 factor2 与 blockId 元数据（覆盖全部 7 种定量分支）
  for (const row of bioReps) {
    const agg = aggIndex.get(`${row.group}\x1f${row.bioRep}\x1f${row.gene}`);
    if (agg?.factor2) row.factor2 = agg.factor2;
    if (agg?.blockId) row.blockId = agg.blockId;
  }

  // 统计检验与汇总表生成
  const summary: GroupSummaryRow[] = [];
  const pairwiseStats: PairwiseStatResult[] = [];
  const anovaOverall: Record<string, { statistic: number; df1: number; df2: number; pValue: number }> = {};
  const assumptionChecks: Record<string, AssumptionCheckReport> = {};
  const ancovaDiagnostics: Record<string, AncovaGeneDiagnostics> = {};
  const twoWayAnova: Record<string, TwoWayAnovaResult> = {};
  const lmmResults: Record<string, RandomInterceptLmmResult> = {};

  const extractStatValue = (row: BioRepExpressionRow): number => {
    if (config.statScale === 'log2_dct') {
      if (row.deltaCt !== null && Number.isFinite(row.deltaCt)) return -row.deltaCt;
      if (row.log2Expression !== null && Number.isFinite(row.log2Expression)) return row.log2Expression;
      return Math.log2(Math.max(1e-15, row.expression));
    }
    return row.expression;
  };

  for (const gene of targetGenes) {
    const geneRows = bioReps.filter((r) => r.gene === gene);
    const presentGroups = allGroups.filter((g) => geneRows.some((r) => r.group === g));
    if (presentGroups.length === 0) continue;

    const statValuesByGroup = new Map<string, number[]>();
    const exprValuesByGroup = new Map<string, number[]>();
    const log2ValuesByGroup = new Map<string, number[]>();

    for (const grp of presentGroups) {
      const sub = geneRows.filter((r) => r.group === grp);
      statValuesByGroup.set(grp, sub.map(extractStatValue));
      exprValuesByGroup.set(grp, sub.map((r) => r.expression));
      log2ValuesByGroup.set(
        grp,
        sub.map((r) => r.log2Expression).filter((v): v is number => v !== null && Number.isFinite(v))
      );
    }

    // 运行正态性（Shapiro-Wilk）与方差齐性（Brown-Forsythe Levene）前置诊断
    assumptionChecks[gene] = evaluateAssumptions(
      gene,
      presentGroups.map((g) => ({ group: g, values: statValuesByGroup.get(g) ?? [] })),
      { alpha: config.alpha, preferDunnett: config.statMethod === 'anova_dunnett' }
    );

    // 若样本标注了 factor2（≥2 水平），自动计算双因素析因方差分析（Type-II SS）
    const rowsWithFactor2 = geneRows
      .filter((r) => Boolean(r.factor2?.trim()))
      .map((r) => ({
        factor1: r.group,
        factor2: r.factor2!.trim(),
        value: extractStatValue(r),
      }));
    if (
      rowsWithFactor2.length >= 4 &&
      uniqueOrdered(rowsWithFactor2.map((r) => r.factor1)).length >= 2 &&
      uniqueOrdered(rowsWithFactor2.map((r) => r.factor2)).length >= 2
    ) {
      const tw = runTwoWayAnova({
        gene,
        rows: rowsWithFactor2,
        factor1Name: config.factor1Name?.trim() || 'Group',
        factor2Name: config.factor2Name?.trim() || 'Factor2',
      });
      if (tw) twoWayAnova[gene] = tw;
    }

    // 若样本标注了 blockId（≥2 随机区组），自动计算随机截距 REML 线性混合效应模型
    const rowsWithBlock = geneRows
      .filter((r) => Boolean(r.blockId?.trim()))
      .map((r) => ({
        group: r.group,
        block: r.blockId!.trim(),
        value: extractStatValue(r),
      }));
    if (
      rowsWithBlock.length >= 4 &&
      uniqueOrdered(rowsWithBlock.map((r) => r.group)).length >= 2 &&
      uniqueOrdered(rowsWithBlock.map((r) => r.block)).length >= 2
    ) {
      const lmm = runRandomInterceptLmm({
        gene,
        rows: rowsWithBlock,
        controlGroup,
      });
      if (lmm) lmmResults[gene] = lmm;
    }

    const summaryByGroup = new Map<string, GroupSummaryRow>();
    for (const grp of presentGroups) {
      const vals = exprValuesByGroup.get(grp) ?? [];
      const log2Vals = log2ValuesByGroup.get(grp) ?? [];
      const n = vals.length;
      const m = mean(vals);
      const sd = n >= 2 ? sampleStdDev(vals) : 0;
      const se = n > 0 ? sd / Math.sqrt(n) : 0;
      const [ciLower, ciUpper] = confidenceIntervalMean(vals, 1 - config.alpha);

      // 对数空间几何均值与非对称误差上下限（2^(meanLog2 ± errLog2)）
      const meanLog2 = log2Vals.length > 0 ? mean(log2Vals) : null;
      const sdLog2 = log2Vals.length >= 2 ? sampleStdDev(log2Vals) : null;
      const seLog2 = sdLog2 !== null && log2Vals.length > 0 ? sdLog2 / Math.sqrt(log2Vals.length) : null;
      const geoMean = meanLog2 !== null ? Math.pow(2, meanLog2) : null;
      let asymBounds: AsymmetricBounds | undefined;
      if (meanLog2 !== null) {
        const tCritLog = log2Vals.length >= 2 ? tTwoSidedCritical(config.alpha, log2Vals.length - 1) : Number.NaN;
        asymBounds = {
          sd: sdLog2 !== null ? [Math.pow(2, meanLog2 - sdLog2), Math.pow(2, meanLog2 + sdLog2)] : null,
          se: seLog2 !== null ? [Math.pow(2, meanLog2 - seLog2), Math.pow(2, meanLog2 + seLog2)] : null,
          ci95:
            seLog2 !== null && Number.isFinite(tCritLog)
              ? [Math.pow(2, meanLog2 - tCritLog * seLog2), Math.pow(2, meanLog2 + tCritLog * seLog2)]
              : null,
        };
      }

      summaryByGroup.set(grp, {
        gene,
        group: grp,
        n,
        mean: m,
        sd,
        se,
        ciLower,
        ciUpper,
        median: median(vals),
        q1: quantileType7(vals, 0.25),
        q3: quantileType7(vals, 0.75),
        meanLog2,
        sdLog2,
        geoMean,
        asymBounds,
        rawPValue: null,
        adjustedPValue: null,
        pAdjustMethod: config.pAdjustMethod,
        statMethod: config.statMethod,
        statScale: config.statScale,
        statistic: null,
        df: null,
        effectSize: null,
        significance: grp === controlGroup ? '' : 'NS',
        letterGroup: '',
      });
    }

    if (config.statMethod === 'ancova') {
      // 多变量协方差分析（Hampton et al., 2025）：直接以稳定内参 Cq 均值为协变量拟合 Cq_GOI ~ Group + Cq_Ref
      const ancovaRows = geneRows
        .map((r) => {
          const refCqs = refGenes
            .map((rg) => aggIndex.get(`${r.group}\x1f${r.bioRep}\x1f${rg}`)?.meanCq)
            .filter((v): v is number => v !== undefined && Number.isFinite(v));
          if (refCqs.length === 0) return null;
          return {
            group: r.group,
            bioRep: r.bioRep,
            targetCq: r.meanCq,
            refCq: mean(refCqs),
          };
        })
        .filter((x): x is { group: string; bioRep: string; targetCq: number; refCq: number } => x !== null);

      const ancovaRes = runAncovaForGene({
        gene,
        rows: ancovaRows,
        controlGroup,
        groups: presentGroups,
        alpha: config.alpha,
        pAdjustMethod: config.pAdjustMethod,
      });

      if (!ancovaRes) {
        warnings.push(`ANCOVA could not be fitted for ${gene} (requires ≥1 reference gene and N > G + 1 non-collinear samples).`);
      } else {
        ancovaDiagnostics[gene] = ancovaRes.diagnostics;
        anovaOverall[gene] = {
          statistic: ancovaRes.diagnostics.overallGroupF,
          df1: ancovaRes.diagnostics.df1,
          df2: ancovaRes.diagnostics.df2,
          pValue: ancovaRes.diagnostics.overallGroupP,
        };
        pairwiseStats.push(...ancovaRes.pairwise);
        for (const [grp, st] of ancovaRes.treatedStats.entries()) {
          const row = summaryByGroup.get(grp);
          if (row) {
            row.rawPValue = st.rawP;
            row.adjustedPValue = st.adjP;
            row.statistic = st.statistic;
            row.df = st.df;
            row.effectSize = st.effectSize;
            row.significance = st.significance;
          }
        }
      }
    } else if (config.statMethod === 'anova_tukey') {
      const grpArrays = presentGroups.map((g) => statValuesByGroup.get(g) ?? []);
      const anova = oneWayAnova(grpArrays);
      anovaOverall[gene] = {
        statistic: anova.fStatistic,
        df1: anova.dfBetween,
        df2: anova.dfWithin,
        pValue: anova.pValue,
      };
      const tukey = tukeyHSD(grpArrays, presentGroups, config.alpha);
      const groupMeansForLetters: Record<string, number> = {};
      for (const g of presentGroups) {
        groupMeansForLetters[g] = mean(statValuesByGroup.get(g) ?? []);
      }
      const letters = generateLetterGroups(groupMeansForLetters, tukey, config.alpha);
      for (const pair of tukey) {
        pairwiseStats.push({
          gene,
          group1: pair.group1Name ?? '',
          group2: pair.group2Name ?? '',
          testName: pair.testName,
          statScale: config.statScale,
          statistic: pair.statistic,
          df: pair.df,
          rawPValue: pair.pValue,
          adjustedPValue: pair.pValue,
          pAdjustMethod: 'none',
          significance: pair.significance,
          effectSize: pair.effectSize,
          ciLower: pair.ciLower,
          ciUpper: pair.ciUpper,
        });
      }
      for (const g of presentGroups) {
        const row = summaryByGroup.get(g)!;
        row.rawPValue = anova.pValue;
        row.adjustedPValue = anova.pValue;
        row.statistic = anova.fStatistic;
        row.df = anova.dfWithin;
        row.letterGroup = letters[g] ?? 'a';
        row.significance = letters[g] ?? 'a';
      }
    } else if (config.statMethod === 'anova_dunnett') {
      const grpArrays = presentGroups.map((g) => statValuesByGroup.get(g) ?? []);
      const ctrlIdx = presentGroups.indexOf(controlGroup);
      const anova = oneWayAnova(grpArrays);
      anovaOverall[gene] = {
        statistic: anova.fStatistic,
        df1: anova.dfBetween,
        df2: anova.dfWithin,
        pValue: anova.pValue,
      };
      const dunnett = dunnettTest(grpArrays, presentGroups, ctrlIdx >= 0 ? ctrlIdx : 0, config.alpha);
      for (const pair of dunnett) {
        pairwiseStats.push({
          gene,
          group1: pair.group1Name ?? controlGroup,
          group2: pair.group2Name ?? '',
          testName: pair.testName,
          statScale: config.statScale,
          statistic: pair.statistic,
          df: pair.df,
          rawPValue: pair.pValue,
          adjustedPValue: pair.pValue,
          pAdjustMethod: 'none',
          significance: formatSignificance(pair.pValue),
          effectSize: pair.effectSize,
          ciLower: pair.ciLower,
          ciUpper: pair.ciUpper,
        });
        const row = summaryByGroup.get(pair.group2Name ?? '');
        if (row) {
          row.rawPValue = pair.pValue;
          row.adjustedPValue = pair.pValue;
          row.statistic = pair.statistic;
          row.df = pair.df;
          row.effectSize = pair.effectSize;
          row.significance = formatSignificance(pair.pValue);
        }
      }
    } else if (config.statMethod === 'kruskal_dunn') {
      const grpArrays = presentGroups.map((g) => statValuesByGroup.get(g) ?? []);
      const kw = kruskalWallisDunn(grpArrays, presentGroups, config.pAdjustMethod);
      anovaOverall[gene] = {
        statistic: kw.hStatistic,
        df1: kw.df,
        df2: 0,
        pValue: kw.pValue,
      };
      const groupMediansForLetters: Record<string, number> = {};
      for (const g of presentGroups) {
        groupMediansForLetters[g] = median(statValuesByGroup.get(g) ?? []);
      }
      const letters = generateLetterGroups(groupMediansForLetters, kw.dunnPairs, config.alpha);
      for (const pair of kw.dunnPairs) {
        pairwiseStats.push({
          gene,
          group1: pair.group1Name ?? '',
          group2: pair.group2Name ?? '',
          testName: pair.testName,
          statScale: config.statScale,
          statistic: pair.statistic,
          df: pair.df,
          rawPValue: pair.pValue,
          adjustedPValue: pair.pValue,
          pAdjustMethod: config.pAdjustMethod,
          significance: pair.significance,
          effectSize: null,
          ciLower: null,
          ciUpper: null,
        });
      }
      for (const g of presentGroups) {
        const row = summaryByGroup.get(g)!;
        row.rawPValue = kw.pValue;
        row.adjustedPValue = kw.pValue;
        row.statistic = kw.hStatistic;
        row.df = kw.df;
        row.letterGroup = letters[g] ?? 'a';
        row.significance = letters[g] ?? 'a';
      }
    } else {
      // 两两比较（所有处理组 vs 对照组）+ 基因内多重校正
      const ctrlVals = statValuesByGroup.get(controlGroup) ?? [];
      const treatedGroups = presentGroups.filter((g) => g !== controlGroup);
      const rawResults = treatedGroups.map((grp) => {
        const testVals = statValuesByGroup.get(grp) ?? [];
        const res =
          config.statMethod === 'wilcoxon'
            ? wilcoxonTest(ctrlVals, testVals)
            : config.statMethod === 'student_t'
              ? tTest(testVals, ctrlVals, true, config.alpha)
              : config.statMethod === 'paired_t'
                ? pairedTTest(testVals, ctrlVals, config.alpha)
                : tTest(testVals, ctrlVals, false, config.alpha);
        return { grp, res };
      });

      const adjusted = adjustPValues(
        rawResults.map((x) => x.res.pValue),
        config.pAdjustMethod
      );

      rawResults.forEach(({ grp, res }, idx) => {
        const adjP = adjusted[idx];
        const sig = formatSignificance(adjP);
        pairwiseStats.push({
          gene,
          group1: controlGroup,
          group2: grp,
          testName: res.testName,
          statScale: config.statScale,
          statistic: res.statistic,
          df: res.df,
          rawPValue: res.pValue,
          adjustedPValue: adjP,
          pAdjustMethod: config.pAdjustMethod,
          significance: sig,
          effectSize: res.effectSize,
          ciLower: res.ciLower,
          ciUpper: res.ciUpper,
        });
        const row = summaryByGroup.get(grp);
        if (row) {
          row.rawPValue = res.pValue;
          row.adjustedPValue = adjP;
          row.statistic = res.statistic;
          row.df = res.df;
          row.effectSize = res.effectSize;
          row.significance = sig;
        }
      });
    }

    for (const g of presentGroups) {
      summary.push(summaryByGroup.get(g)!);
    }
  }

  return {
    method: config.method,
    statMethod: config.statMethod,
    statScale: config.statScale,
    pAdjustMethod: config.pAdjustMethod,
    referenceGenesUsed: refGenes,
    controlGroupUsed: controlGroup,
    efficienciesUsed,
    summary,
    bioReps,
    pairwiseStats,
    anovaOverall,
    excludedWellsCount: excludedCount,
    warnings,
    arrayNormalizationUsed: arrayNorm,
    imputedWellsCount,
    imputationNote,
    ircShifts,
    assumptionChecks,
    ancovaDiagnostics: Object.keys(ancovaDiagnostics).length > 0 ? ancovaDiagnostics : undefined,
    twoWayAnova: Object.keys(twoWayAnova).length > 0 ? twoWayAnova : undefined,
    lmmResults: Object.keys(lmmResults).length > 0 ? lmmResults : undefined,
  };
}
