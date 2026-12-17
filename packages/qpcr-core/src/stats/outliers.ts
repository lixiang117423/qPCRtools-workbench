/**
 * R quantile(..., type = 7) 线性插值分位数与 IQR 离群值检测
 */
export function quantileType7(values: number[], prob: number): number {
  const valid = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const n = valid.length;
  if (n === 0) return Number.NaN;
  if (n === 1) return valid[0];
  const h = (n - 1) * prob;
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  const frac = h - lo;
  return valid[lo] + frac * (valid[hi] - valid[lo]);
}

export interface IqrOutlierResult {
  keptIndices: number[];
  removedIndices: number[];
  q1: number;
  q3: number;
  lowerFence: number;
  upperFence: number;
}

/**
 * 使用 1.5 × IQR 规则识别异常值（对应 R CalExp2ddCt / boxplot.stats 语义）
 * 样本数 < 4 时不剔除，保留全部值。
 */
export function detectIqrOutliers(values: number[], multiplier = 1.5): IqrOutlierResult {
  const q1 = quantileType7(values, 0.25);
  const q3 = quantileType7(values, 0.75);
  const iqr = q3 - q1;
  const lowerFence = q1 - multiplier * iqr;
  const upperFence = q3 + multiplier * iqr;

  if (values.length < 4 || !Number.isFinite(iqr)) {
    return {
      keptIndices: values.map((_, i) => i),
      removedIndices: [],
      q1,
      q3,
      lowerFence,
      upperFence,
    };
  }

  const keptIndices: number[] = [];
  const removedIndices: number[] = [];
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i];
    if (v >= lowerFence && v <= upperFence) {
      keptIndices.push(i);
    } else {
      removedIndices.push(i);
    }
  }
  return { keptIndices, removedIndices, q1, q3, lowerFence, upperFence };
}
