import type { ArrayNormalizationMode, IrcShiftEntry, PlateData, WellRecord } from '../types/index.js';
import { mean, median, sampleStdDev } from '../stats/tests.js';
import { uniqueOrdered } from '../parsers/plate-utils.js';

export interface IrcCalibrationOutput {
  calibratedWells: WellRecord[];
  shifts: IrcShiftEntry[];
}

/**
 * 跨板板间校准（IRC / IPC / Factor-qPCR 联合加性 Cq 偏移校正，Hellemans 2007 / Ruijter 2015）
 * 优先使用 role === 'irc' 孔；若板间无显式 irc 孔，则自动检测跨板共享的 (gene, group, bioRep) 重叠校准样本。
 */
export function applyInterRunCalibration(plates: PlateData[]): IrcCalibrationOutput {
  if (plates.length < 2) {
    const single = plates[0]
      ? plates[0].wells.map((w) => ({ ...w, plateId: w.plateId ?? plates[0].id }))
      : [];
    return { calibratedWells: single, shifts: [] };
  }

  const taggedPlates = plates.map((p) => ({
    id: p.id,
    name: p.name,
    wells: p.wells.map((w) => ({ ...w, plateId: w.plateId ?? p.id })),
  }));

  const hasExplicitIrc = taggedPlates.some((p) =>
    p.wells.some((w) => !w.excluded && w.role === 'irc' && w.cq !== null && Number.isFinite(w.cq))
  );

  // 按基因收集各板上的校准样本均值：gene -> calKey -> plateId -> meanCq
  const calMap = new Map<string, Map<string, Map<string, number[]>>>();

  for (const plate of taggedPlates) {
    for (const w of plate.wells) {
      if (w.excluded || w.cq === null || !Number.isFinite(w.cq) || !w.gene.trim()) continue;
      if (hasExplicitIrc) {
        if (w.role !== 'irc') continue;
      } else {
        if (w.role !== 'unknown') continue;
      }
      const calKey = hasExplicitIrc
        ? (w.sampleName?.trim() || `${w.group}\x1f${w.bioRep}` || 'IRC')
        : `${w.group}\x1f${w.bioRep}`;
      let geneEntry = calMap.get(w.gene);
      if (!geneEntry) {
        geneEntry = new Map();
        calMap.set(w.gene, geneEntry);
      }
      let keyEntry = geneEntry.get(calKey);
      if (!keyEntry) {
        keyEntry = new Map();
        geneEntry.set(calKey, keyEntry);
      }
      const list = keyEntry.get(plate.id) ?? [];
      list.push(w.cq);
      keyEntry.set(plate.id, list);
    }
  }

  // 计算每板每基因的偏移量 shiftCq = mean_over_shared_calibrators(plateMean - globalMean)
  const shiftLookup = new Map<string, number>();
  const shifts: IrcShiftEntry[] = [];
  const plateNameById = new Map(taggedPlates.map((p) => [p.id, p.name]));

  for (const [gene, keyMap] of calMap.entries()) {
    const plateDiffs = new Map<string, number[]>();
    for (const [, perPlate] of keyMap.entries()) {
      if (perPlate.size < 2) continue;
      const plateMeans: Array<[string, number]> = [];
      for (const [pid, vals] of perPlate.entries()) {
        plateMeans.push([pid, mean(vals)]);
      }
      const globalMean = mean(plateMeans.map((x) => x[1]));
      for (const [pid, pm] of plateMeans) {
        const arr = plateDiffs.get(pid) ?? [];
        arr.push(pm - globalMean);
        plateDiffs.set(pid, arr);
      }
    }

    for (const [pid, diffs] of plateDiffs.entries()) {
      const shiftCq = mean(diffs);
      shiftLookup.set(`${pid}\x1f${gene}`, shiftCq);
      shifts.push({
        plateId: pid,
        plateName: plateNameById.get(pid),
        gene,
        shiftCq,
        nCalibrators: diffs.length,
        exceedsThreshold: Math.abs(shiftCq) > 0.5,
      });
    }
  }

  const calibratedWells: WellRecord[] = [];
  for (const plate of taggedPlates) {
    for (const w of plate.wells) {
      const shift = shiftLookup.get(`${plate.id}\x1f${w.gene}`) ?? 0;
      if (!w.excluded && w.cq !== null && Number.isFinite(w.cq) && shift !== 0) {
        calibratedWells.push({
          ...w,
          cq: w.cq - shift,
        });
      } else {
        calibratedWells.push({ ...w });
      }
    }
  }

  return { calibratedWells, shifts };
}

export interface SampleGeneCqItem {
  gene: string;
  group: string;
  bioRep: string;
  meanCq: number;
  sdCq: number;
  nTechReps: number;
}

/**
 * 高通量 qPCR 阵列数据驱动归一化（Global Mean / Quantile / Rank-Invariant）
 * 返回归一化后的 Cq 列表（保持在 Cq 尺度，不修改原数组）。
 */
export function normalizeArrayCqMatrix<T extends SampleGeneCqItem>(
  items: T[],
  mode: ArrayNormalizationMode
): T[] {
  if (mode === 'reference_genes' || items.length === 0) {
    return items.map((x) => ({ ...x }));
  }

  const genes = uniqueOrdered(items.map((x) => x.gene));
  const sampleKeys = uniqueOrdered(items.map((x) => `${x.group}\x1f${x.bioRep}`));
  const nGenes = genes.length;
  const nSamples = sampleKeys.length;
  if (nGenes < 2 || nSamples < 2) {
    return items.map((x) => ({ ...x }));
  }

  const geneIdx = new Map(genes.map((g, i) => [g, i]));
  const sampleIdx = new Map(sampleKeys.map((s, i) => [s, i]));

  // matrix[sample][gene] = meanCq or NaN
  const mat: number[][] = Array.from({ length: nSamples }, () => new Array<number>(nGenes).fill(Number.NaN));
  for (const item of items) {
    const s = sampleIdx.get(`${item.group}\x1f${item.bioRep}`)!;
    const g = geneIdx.get(item.gene)!;
    mat[s][g] = item.meanCq;
  }

  const normMat: number[][] = mat.map((row) => row.slice());

  if (mode === 'global_mean') {
    // Mestdagh et al. (2009): 每样本减去该样本全部检出靶标均值，再加回总均值保持 Cq 尺度
    const sampleMeans = mat.map((row) => {
      const finite = row.filter((v) => Number.isFinite(v));
      return finite.length > 0 ? mean(finite) : Number.NaN;
    });
    const grandMean = mean(sampleMeans.filter((v) => Number.isFinite(v)));
    for (let s = 0; s < nSamples; s += 1) {
      if (!Number.isFinite(sampleMeans[s])) continue;
      const offset = sampleMeans[s] - grandMean;
      for (let g = 0; g < nGenes; g += 1) {
        if (Number.isFinite(mat[s][g])) {
          normMat[s][g] = mat[s][g] - offset;
        }
      }
    }
  } else if (mode === 'quantile') {
    // Bolstad / Mar et al. (2009) 精确分位数归一化（支持并列平均与缺失值线性网格插值）
    const sortedCols: Array<Array<{ g: number; v: number }>> = mat.map((row) =>
      row
        .map((v, g) => ({ g, v }))
        .filter((x) => Number.isFinite(x.v))
        .sort((a, b) => a.v - b.v)
    );
    const allComplete = sortedCols.every((col) => col.length === nGenes);

    if (allComplete) {
      const rankMeans = new Array<number>(nGenes).fill(0);
      for (let r = 0; r < nGenes; r += 1) {
        let sum = 0;
        for (let s = 0; s < nSamples; s += 1) sum += sortedCols[s][r].v;
        rankMeans[r] = sum / nSamples;
      }
      for (let s = 0; s < nSamples; s += 1) {
        const col = sortedCols[s];
        let i = 0;
        while (i < col.length) {
          let j = i;
          while (j + 1 < col.length && Math.abs(col[j + 1].v - col[i].v) < 1e-12) j += 1;
          let avgTarget = 0;
          for (let k = i; k <= j; k += 1) avgTarget += rankMeans[k];
          avgTarget /= j - i + 1;
          for (let k = i; k <= j; k += 1) normMat[s][col[k].g] = avgTarget;
          i = j + 1;
        }
      }
    } else {
      // 存在缺失基因时，在 [0, 1] 统一分位网格上插值求经验参考分布
      const gridSize = nGenes;
      const refGrid = new Array<number>(gridSize).fill(0);
      const gridCounts = new Array<number>(gridSize).fill(0);
      for (let s = 0; s < nSamples; s += 1) {
        const col = sortedCols[s];
        if (col.length === 0) continue;
        for (let r = 0; r < gridSize; r += 1) {
          const pos = col.length === 1 ? 0 : (r / (gridSize - 1)) * (col.length - 1);
          const lo = Math.floor(pos);
          const hi = Math.min(col.length - 1, Math.ceil(pos));
          const frac = pos - lo;
          const val = col[lo].v * (1 - frac) + col[hi].v * frac;
          refGrid[r] += val;
          gridCounts[r] += 1;
        }
      }
      for (let r = 0; r < gridSize; r += 1) {
        refGrid[r] = gridCounts[r] > 0 ? refGrid[r] / gridCounts[r] : Number.NaN;
      }
      for (let s = 0; s < nSamples; s += 1) {
        const col = sortedCols[s];
        const m = col.length;
        if (m === 0) continue;
        for (let k = 0; k < m; k += 1) {
          const pos = m === 1 ? 0 : (k / (m - 1)) * (gridSize - 1);
          const lo = Math.floor(pos);
          const hi = Math.min(gridSize - 1, Math.ceil(pos));
          const frac = pos - lo;
          normMat[s][col[k].g] = refGrid[lo] * (1 - frac) + refGrid[hi] * frac;
        }
      }
    }
  } else if (mode === 'rank_invariant') {
    // 秩不变集归一化（Mar et al. 2009）：选取跨样本秩标准差最低的 20% 基因（至少 3 个）拟合校准偏移
    const sampleRanks: number[][] = mat.map((row) => {
      const pairs = row.map((v, g) => ({ g, v })).filter((x) => Number.isFinite(x.v));
      pairs.sort((a, b) => a.v - b.v);
      const ranks = new Array<number>(nGenes).fill(Number.NaN);
      const denom = Math.max(1, pairs.length - 1);
      pairs.forEach((p, idx) => {
        ranks[p.g] = idx / denom;
      });
      return ranks;
    });

    const geneRankSd = genes.map((_, g) => {
      const rs = sampleRanks.map((sr) => sr[g]).filter((v) => Number.isFinite(v));
      return { g, sd: rs.length >= 2 ? sampleStdDev(rs) : Number.POSITIVE_INFINITY };
    });
    geneRankSd.sort((a, b) => a.sd - b.sd);
    const invCount = Math.min(nGenes, Math.max(3, Math.ceil(nGenes * 0.2)));
    const invGenes = geneRankSd.slice(0, invCount).map((x) => x.g);

    // 参考伪样本：各秩不变基因在跨样本上的中位数 Cq
    const refProfile = new Map<number, number>();
    for (const g of invGenes) {
      const vals = mat.map((r) => r[g]).filter((v) => Number.isFinite(v));
      if (vals.length > 0) refProfile.set(g, median(vals));
    }

    for (let s = 0; s < nSamples; s += 1) {
      const diffs: number[] = [];
      for (const g of invGenes) {
        const refVal = refProfile.get(g);
        if (refVal !== undefined && Number.isFinite(mat[s][g])) {
          diffs.push(mat[s][g] - refVal);
        }
      }
      const shift = diffs.length > 0 ? median(diffs) : 0;
      for (let g = 0; g < nGenes; g += 1) {
        if (Number.isFinite(mat[s][g])) {
          normMat[s][g] = mat[s][g] - shift;
        }
      }
    }
  }

  return items.map((item) => {
    const s = sampleIdx.get(`${item.group}\x1f${item.bioRep}`)!;
    const g = geneIdx.get(item.gene)!;
    return {
      ...item,
      meanCq: normMat[s][g],
    };
  });
}
