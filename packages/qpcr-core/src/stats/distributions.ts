/**
 * 高精度无依赖统计分布函数（IEEE 754 float64）
 * 精确对齐 code/src/Core/StatisticalTest.cpp 与 base-R 分布函数。
 */

const INV_SQRT2 = Math.SQRT1_2;
const INV_SQRT2PI = 0.3989422804014327;
const LN_SQRT2PI = 0.9189385332046727;

/** Lanczos 近似 ln(Gamma(z))，精度 ~1e-15 */
export function lgamma(z: number): number {
  if (z <= 0) return Number.NaN;
  const g = 7;
  const p = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - lgamma(1 - z);
  }
  const zm1 = z - 1;
  let x = p[0];
  for (let i = 1; i < p.length; i += 1) {
    x += p[i] / (zm1 + i);
  }
  const t = zm1 + g + 0.5;
  return LN_SQRT2PI + (zm1 + 0.5) * Math.log(t) - t + Math.log(x);
}

/** 高精度 erfc(x)（Abramowitz & Stegun / Chebyshev 有理逼近，精度 ~1.2e-7 -> 改用 Winitzki/Cody 高精度版 ~1e-15） */
export function erfc(x: number): number {
  if (Number.isNaN(x)) return Number.NaN;
  if (x === 0) return 1;
  if (x < 0) return 2 - erfc(-x);
  if (x > 27) return 0;

  // Cody (1969) 有理切比雪夫近似（与 libm erfc 精度相当，约 1e-15）
  if (x <= 0.46875) {
    return 1 - erfSmall(x);
  }
  if (x <= 4.0) {
    const c = [
      5.64188496988670089e-1, 8.88314979438837594e0, 6.61191906371416295e1,
      2.98635138197400131e2, 8.8195222124176909e2, 1.71204761263407058e3,
      2.05107837782607147e3, 1.23033935479799725e3, 2.15311535474403846e-8,
    ];
    const d = [
      1.57449261107098347e1, 1.17693950891312499e2, 5.37181101862009858e2,
      1.62138957456669019e3, 3.29079923573345963e3, 4.36261909014324716e3,
      3.43936767414372164e3, 1.23033935480374942e3,
    ];
    let num = c[8] * x;
    let den = x;
    for (let i = 0; i < 7; i += 1) {
      num = (num + c[i]) * x;
      den = (den + d[i]) * x;
    }
    const res = (num + c[7]) / (den + d[7]);
    const xsq = Math.floor(x * 16) / 16;
    const del = (x - xsq) * (x + xsq);
    return Math.exp(-xsq * xsq) * Math.exp(-del) * res;
  }

  const p = [
    3.05326634961232344e-1, 3.60344899949804439e-1, 1.25781726111229246e-1,
    1.60837851487422766e-2, 6.58749161529837803e-4, 1.63153871373020978e-2,
  ];
  const q = [
    2.56852019228982242e0, 1.87295284992346047e0, 5.27905102951428412e-1,
    6.05183413124413191e-2, 2.33520497626869185e-3,
  ];
  const ysq = 1 / (x * x);
  let num = p[5] * ysq;
  let den = ysq;
  for (let i = 0; i < 4; i += 1) {
    num = (num + p[i]) * ysq;
    den = (den + q[i]) * ysq;
  }
  const res = (ysq * (num + p[4])) / (den + q[4]);
  const val = (0.56418958354775628695 - res) / x;
  const xsq = Math.floor(x * 16) / 16;
  const del = (x - xsq) * (x + xsq);
  return Math.exp(-xsq * xsq) * Math.exp(-del) * val;
}

function erfSmall(x: number): number {
  const a = [
    3.1611237438705656, 1.13864154151050156e2, 3.77485237685302021e2,
    3.20937758913846947e3, 1.85777706184603153e-1,
  ];
  const b = [
    2.36012909523441209e1, 2.44024637934444173e2, 1.28261652607737228e3,
    2.84423683643967166e3,
  ];
  const ysq = x * x;
  let num = a[4] * ysq;
  let den = ysq;
  for (let i = 0; i < 3; i += 1) {
    num = (num + a[i]) * ysq;
    den = (den + b[i]) * ysq;
  }
  return (x * (num + a[3])) / (den + b[3]);
}

export function erf(x: number): number {
  if (Number.isNaN(x)) return Number.NaN;
  if (x === 0) return 0;
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  if (ax <= 0.46875) return sign * erfSmall(ax);
  return sign * (1 - erfc(ax));
}

export function normalCDF(z: number): number {
  return 0.5 * erfc(-z * INV_SQRT2);
}

/** Acklam 标准正态逆 CDF */
export function inverseNormalCDF(p: number): number {
  if (!(p > 0 && p < 1)) {
    if (p === 0) return -Infinity;
    if (p === 1) return Infinity;
    return Number.NaN;
  }
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.38357751867269e2, -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996,
    3.754408661907416,
  ];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;

  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return (
    -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  );
}

/** 正则化不完全 Beta 连分数（Lentz 算法） */
function betaContinuedFraction(a: number, b: number, x: number): number {
  const maxIter = 200;
  const eps = 3.0e-12;
  const fpMin = 1.0e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpMin) d = fpMin;
  d = 1 / d;
  let h = d;

  for (let m = 1; m <= maxIter; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    h *= d * c;

    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return h;
}

/** 正则化不完全 Beta 函数 I_x(a, b) */
export function incompleteBeta(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log1p(-x)
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betaContinuedFraction(a, b, x)) / a;
  }
  return 1 - (bt * betaContinuedFraction(b, a, 1 - x)) / b;
}

export function incompleteBetaInverse(p: number, a: number, b: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 200; i += 1) {
    const mid = 0.5 * (lo + hi);
    if (incompleteBeta(a, b, mid) < p) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

/** 正则化上不完全 Gamma Q(a, x) = P(chi2_{2a} > 2x) */
export function regularizedGammaQ(a: number, x: number): number {
  if (!(a > 0) || x < 0) return Number.NaN;
  if (x === 0) return 1;
  const eps = 3.0e-12;
  const fpMin = 1.0e-300;
  const gln = lgamma(a);

  if (x < a + 1) {
    // 级数求 P(a, x)
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= 300; n += 1) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * eps) break;
    }
    const pVal = sum * Math.exp(-x + a * Math.log(x) - gln);
    return Math.max(0, Math.min(1, 1 - pVal));
  }

  // Lentz 连分数求 Q(a, x)
  let b = x + 1 - a;
  let c = 1 / fpMin;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 300; i += 1) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = b + an / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return Math.max(0, Math.min(1, Math.exp(-x + a * Math.log(x) - gln) * h));
}

export function tTwoSidedP(t: number, df: number): number {
  if (!(df > 0) || Number.isNaN(t)) return Number.NaN;
  const x = df / (df + t * t);
  return incompleteBeta(df / 2, 0.5, x);
}

export function tTwoSidedCritical(alpha: number, df: number): number {
  if (!(df > 0) || !(alpha > 0 && alpha < 1)) return Number.NaN;
  const x = incompleteBetaInverse(alpha, df / 2, 0.5);
  return Math.sqrt(df * (1 / x - 1));
}

export function fUpperTailP(f: number, df1: number, df2: number): number {
  if (!(f >= 0) || !(df1 > 0) || !(df2 > 0)) return Number.NaN;
  return incompleteBeta(df2 / 2, df1 / 2, df2 / (df2 + df1 * f));
}

export function chiSquareUpperTailP(chi2: number, df: number): number {
  if (!(chi2 >= 0) || !(df > 0)) return Number.NaN;
  return regularizedGammaQ(df / 2, chi2 / 2);
}

/** Gauss-Legendre 求积节点与权重 */
function gaussLegendreRule(n: number): { nodes: number[]; weights: number[] } {
  const nodes = new Array<number>(n);
  const weights = new Array<number>(n);
  for (let i = 0; i < n; i += 1) {
    let x = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5));
    let derivative = 1;
    for (let iter = 0; iter < 100; iter += 1) {
      let p0 = 1;
      let p1 = x;
      for (let j = 2; j <= n; j += 1) {
        const p2 = ((2 * j - 1) * x * p1 - (j - 1) * p0) / j;
        p0 = p1;
        p1 = p2;
      }
      derivative = (n * (x * p1 - p0)) / (x * x - 1);
      const dx = p1 / derivative;
      x -= dx;
      if (Math.abs(dx) < 1e-15) break;
    }
    nodes[i] = x;
    weights[i] = 2 / ((1 - x * x) * derivative * derivative);
  }
  return { nodes, weights };
}

let cachedNormalRangeRule: Array<[number, number]> | null = null;

function getNormalRangeQuadrature(): Array<[number, number]> {
  if (cachedNormalRangeRule) return cachedNormalRangeRule;
  const panelEdges = [-12, -5, -2, 0, 2, 5, 12];
  const nodesPerPanel = 16;
  const { nodes, weights } = gaussLegendreRule(nodesPerPanel);
  const out: Array<[number, number]> = [];
  for (let p = 0; p < panelEdges.length - 1; p += 1) {
    const a = panelEdges[p];
    const b = panelEdges[p + 1];
    const half = 0.5 * (b - a);
    const mid = 0.5 * (a + b);
    for (let i = 0; i < nodesPerPanel; i += 1) {
      out.push([mid + half * nodes[i], half * weights[i]]);
    }
  }
  cachedNormalRangeRule = out;
  return out;
}

function intPower(base: number, exponent: number): number {
  let result = 1;
  let factor = base;
  let e = exponent;
  while (e > 0) {
    if (e & 1) result *= factor;
    factor *= factor;
    e >>= 1;
  }
  return result;
}

function normalIntervalProbability(z: number, t: number): number {
  if (z >= 0) {
    return 0.5 * (erfc(z * INV_SQRT2) - erfc((z + t) * INV_SQRT2));
  }
  if (z + t <= 0) {
    return 0.5 * (erfc(-(z + t) * INV_SQRT2) - erfc(-z * INV_SQRT2));
  }
  return 0.5 * erf(-z * INV_SQRT2) + 0.5 * erf((z + t) * INV_SQRT2);
}

function rangeUpperTailInner(t: number, k: number): number {
  const rule = getNormalRangeQuadrature();
  const exponent = k - 1;
  let total = 0;
  for (let i = 0; i < rule.length; i += 1) {
    const [z, w] = rule[i];
    const a = normalIntervalProbability(z, t);
    const powered = exponent === 0 ? 1 : intPower(a, exponent);
    total += w * (INV_SQRT2PI * Math.exp(-0.5 * z * z)) * (1 - k * powered);
  }
  return total;
}

/** 学生化极差分布上尾 P(Q > q; k, df)，对齐 R ptukey(..., lower.tail = FALSE) */
export function studentizedRangeUpperTail(q: number, k: number, df: number): number {
  if (k < 2 || !(q > 0)) return 1;
  if (!(df > 0)) return Number.NaN;
  if (df >= 1e5) return Math.min(1, Math.max(0, rangeUpperTailInner(q, k)));

  const m = 0.5 * df;
  const logNorm = -lgamma(m);
  const scale = Math.sqrt(2 / df);
  const yMax = Math.sqrt(m + 20 * Math.sqrt(m) + 60);

  const nodesPerPanel = 12;
  const panelWidth = 0.6;
  const { nodes, weights } = gaussLegendreRule(nodesPerPanel);
  const panelCount = Math.max(4, Math.ceil(yMax / panelWidth));

  let total = 0;
  for (let p = 0; p < panelCount; p += 1) {
    const a = (yMax * p) / panelCount;
    const b = (yMax * (p + 1)) / panelCount;
    const half = 0.5 * (b - a);
    const mid = 0.5 * (a + b);
    for (let i = 0; i < nodesPerPanel; i += 1) {
      const y = mid + half * nodes[i];
      if (!(y > 0)) continue;
      const logDensity = (2 * m - 1) * Math.log(y) - y * y + logNorm;
      const density = 2 * Math.exp(logDensity);
      if (!(density > 0)) continue;
      total += half * weights[i] * density * rangeUpperTailInner(q * scale * y, k);
    }
  }
  if (!(total > 0)) return 0;
  return Math.min(1, total);
}

/**
 * 双侧 Dunnett 检验精确 p 值（单因素多处理组 vs 共同对照）
 * 基于等价相关多元 t 分布的一维积分表示（等样本或不等样本权重 rho_i = n_i / (n_i + n_0)）。
 */
export function dunnettTwoSidedP(absT: number, df: number, rhos: number[]): number {
  if (!(absT >= 0) || !(df > 0) || rhos.length === 0) return Number.NaN;
  if (absT === 0) return 1;
  if (rhos.length === 1) return tTwoSidedP(absT, df);

  const zRule = getNormalRangeQuadrature();
  const inner = (c: number): number => {
    let prob = 0;
    for (let i = 0; i < zRule.length; i += 1) {
      const [z, w] = zRule[i];
      let prod = 1;
      for (let j = 0; j < rhos.length; j += 1) {
        const rho = rhos[j];
        const denom = Math.sqrt(Math.max(1e-12, 1 - rho));
        const sqRho = Math.sqrt(Math.max(0, rho));
        const hi = (c + sqRho * z) / denom;
        const lo = (-c + sqRho * z) / denom;
        prod *= Math.max(0, normalCDF(hi) - normalCDF(lo));
      }
      prob += w * (INV_SQRT2PI * Math.exp(-0.5 * z * z)) * prod;
    }
    return 1 - Math.min(1, Math.max(0, prob));
  };

  if (df >= 1e5) return inner(absT);

  const m = 0.5 * df;
  const logNorm = -lgamma(m);
  const scale = Math.sqrt(2 / df);
  const yMax = Math.sqrt(m + 18 * Math.sqrt(m) + 50);
  const nodesPerPanel = 12;
  const { nodes, weights } = gaussLegendreRule(nodesPerPanel);
  const panelCount = Math.max(4, Math.ceil(yMax / 0.6));

  let total = 0;
  for (let p = 0; p < panelCount; p += 1) {
    const a = (yMax * p) / panelCount;
    const b = (yMax * (p + 1)) / panelCount;
    const half = 0.5 * (b - a);
    const mid = 0.5 * (a + b);
    for (let i = 0; i < nodesPerPanel; i += 1) {
      const y = mid + half * nodes[i];
      if (!(y > 0)) continue;
      const density = 2 * Math.exp((2 * m - 1) * Math.log(y) - y * y + logNorm);
      if (!(density > 0)) continue;
      total += half * weights[i] * density * inner(absT * scale * y);
    }
  }
  return Math.min(1, Math.max(0, total));
}

/**
 * 标准正态分位数 qnorm(p)（Acklam 有理逼近 + Halley 精化至 float64 精度）
 */
export function normalQuantile(p: number): number {
  if (!Number.isFinite(p) || p < 0 || p > 1) return Number.NaN;
  if (p === 0) return Number.NEGATIVE_INFINITY;
  if (p === 1) return Number.POSITIVE_INFINITY;
  if (p === 0.5) return 0;

  const a1 = -3.969683028665376e1;
  const a2 = 2.209460984245205e2;
  const a3 = -2.759285104469687e2;
  const a4 = 1.38357751867269e2;
  const a5 = -3.066479806614716e1;
  const a6 = 2.506628277459239;

  const b1 = -5.447609879822406e1;
  const b2 = 1.615858368580409e2;
  const b3 = -1.556989798598866e2;
  const b4 = 6.680131188771972e1;
  const b5 = -1.328068155288572e1;

  const c1 = -7.784894002430293e-3;
  const c2 = -3.223964580411365e-1;
  const c3 = -2.400758277161838;
  const c4 = -2.549732539343734;
  const c5 = 4.374664141464968;
  const c6 = 2.938163982698783;

  const d1 = 7.784695709041462e-3;
  const d2 = 3.224671290700398e-1;
  const d3 = 2.445134137142996;
  const d4 = 3.754408661907416;

  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  let x: number;

  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) /
      ((((d1 * q + d2) * q + d3) * q + d4) * q + 1);
  } else if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    x = (((((a1 * r + a2) * r + a3) * r + a4) * r + a5) * r + a6) * q /
      (((((b1 * r + b2) * r + b3) * r + b4) * r + b5) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) /
      ((((d1 * q + d2) * q + d3) * q + d4) * q + 1);
  }

  // 一阶 Halley 精化，达到近机器精度
  const e = normalCDF(x) - p;
  const u = e * Math.sqrt(2 * Math.PI) * Math.exp(0.5 * x * x);
  x = x - u / (1 + 0.5 * x * u);
  return x;
}
