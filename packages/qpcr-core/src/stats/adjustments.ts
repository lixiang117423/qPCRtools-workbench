import type { PAdjustMethod } from '../types/index.js';

/**
 * 多重比较 P 值校正（与 R stats::p.adjust 精确一致）
 * 忽略 NaN，保留原索引位置。
 */
export function adjustPValues(pValues: number[], method: PAdjustMethod): number[] {
  const n = pValues.length;
  const out = pValues.slice();
  if (method === 'none' || n <= 1) return out;

  const validIndices: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (Number.isFinite(pValues[i])) validIndices.push(i);
  }
  const m = validIndices.length;
  if (m <= 1) return out;

  if (method === 'bonferroni') {
    for (const idx of validIndices) {
      out[idx] = Math.min(1, pValues[idx] * m);
    }
    return out;
  }

  if (method === 'holm') {
    const sorted = validIndices.slice().sort((a, b) => pValues[a] - pValues[b]);
    let runningMax = 0;
    for (let rank = 0; rank < m; rank += 1) {
      const idx = sorted[rank];
      const candidate = Math.min(1, (m - rank) * pValues[idx]);
      runningMax = Math.max(runningMax, candidate);
      out[idx] = runningMax;
    }
    return out;
  }

  if (method === 'bh') {
    const sorted = validIndices.slice().sort((a, b) => pValues[a] - pValues[b]);
    let runningMin = 1;
    for (let rank = m - 1; rank >= 0; rank -= 1) {
      const idx = sorted[rank];
      const candidate = Math.min(1, (m / (rank + 1)) * pValues[idx]);
      runningMin = Math.min(runningMin, candidate);
      out[idx] = runningMin;
    }
    return out;
  }

  return out;
}
