/**
 * The eight distance measures of the C Clustering Library, each between one row (or column) of one matrix
 * and one row (or column) of another, over the entries present in both.
 */
import { getrank } from "./sort.js";

/** A data matrix: rows of numbers. */
export type Matrix = ArrayLike<ArrayLike<number>>;

/** A mask matrix: rows of integers, zero where the datum is missing. */
export type Mask = ArrayLike<ArrayLike<number>>;

/**
 * A distance measure.
 *
 * @param n - How many entries each vector has.
 * @param data1 - The matrix holding the first vector.
 * @param data2 - The matrix holding the second vector.
 * @param mask1 - Which entries of `data1` are present.
 * @param mask2 - Which entries of `data2` are present.
 * @param weight - A weight for each entry.
 * @param index1 - The first vector's row (its column, if `transpose`).
 * @param index2 - The second vector's row (its column, if `transpose`).
 * @param transpose - 0 to compare rows, anything else to compare columns.
 */
export type Metric = (n: number, data1: Matrix, data2: Matrix, mask1: Mask, mask2: Mask, weight: ArrayLike<number>, index1: number, index2: number, transpose: number) => number;

/** Entry `i` of vector `index` of a matrix, by row or by column. */
const at = (m: Matrix, index: number, i: number, transpose: number): number => (transpose === 0 ? m[index]![i]! : m[i]![index]!);

/** Weighted mean squared difference (not its root); 0 when nothing is present in both. */
const euclid: Metric = (n, data1, data2, mask1, mask2, weight, index1, index2, transpose) => {
  let result = 0.0;
  let tweight = 0;
  for (let i = 0; i < n; i++) {
    if (at(mask1, index1, i, transpose) && at(mask2, index2, i, transpose)) {
      const term = at(data1, index1, i, transpose) - at(data2, index2, i, transpose);
      result += weight[i]! * term * term;
      tweight += weight[i]!;
    }
  }
  if (!tweight) return 0;
  result /= tweight;
  return result;
};

/** Weighted mean absolute difference. */
const cityblock: Metric = (n, data1, data2, mask1, mask2, weight, index1, index2, transpose) => {
  let result = 0;
  let tweight = 0;
  for (let i = 0; i < n; i++) {
    if (at(mask1, index1, i, transpose) && at(mask2, index2, i, transpose)) {
      const term = at(data1, index1, i, transpose) - at(data2, index2, i, transpose);
      result = result + weight[i]! * Math.abs(term);
      tweight += weight[i]!;
    }
  }
  if (!tweight) return 0;
  result /= tweight;
  return result;
};

/** The sums the two centered correlations share: `[result, denom1, denom2]` after centering, or null if no weight is present in both. */
function centered(n: number, data1: Matrix, data2: Matrix, mask1: Mask, mask2: Mask, weight: ArrayLike<number>, index1: number, index2: number, transpose: number): [number, number, number] | null {
  let result = 0, sum1 = 0, sum2 = 0, denom1 = 0, denom2 = 0, tweight = 0;
  for (let i = 0; i < n; i++) {
    if (at(mask1, index1, i, transpose) && at(mask2, index2, i, transpose)) {
      const term1 = at(data1, index1, i, transpose);
      const term2 = at(data2, index2, i, transpose);
      const w = weight[i]!;
      sum1 += w * term1;
      sum2 += w * term2;
      result += w * term1 * term2;
      denom1 += w * term1 * term1;
      denom2 += w * term2 * term2;
      tweight += w;
    }
  }
  if (!tweight) return null;
  result -= (sum1 * sum2) / tweight;
  denom1 -= (sum1 * sum1) / tweight;
  denom2 -= (sum2 * sum2) / tweight;
  return [result, denom1, denom2];
}

/** One minus the Pearson correlation; 1 when either vector has no variance, 0 when nothing is present in both. */
const correlation: Metric = (...a) => {
  const sums = centered(...a);
  if (sums === null) return 0;
  const [result, denom1, denom2] = sums;
  if (denom1 <= 0) return 1;
  if (denom2 <= 0) return 1;
  return 1 - result / Math.sqrt(denom1 * denom2);
};

/** One minus the absolute Pearson correlation. */
const acorrelation: Metric = (...a) => {
  const sums = centered(...a);
  if (sums === null) return 0;
  const [result, denom1, denom2] = sums;
  if (denom1 <= 0) return 1;
  if (denom2 <= 0) return 1;
  return 1 - Math.abs(result) / Math.sqrt(denom1 * denom2);
};

/** The sums the two uncentered correlations share: `[result, denom1, denom2, any entry present]`. */
function uncentered(n: number, data1: Matrix, data2: Matrix, mask1: Mask, mask2: Mask, weight: ArrayLike<number>, index1: number, index2: number, transpose: number): [number, number, number, boolean] {
  let result = 0, denom1 = 0, denom2 = 0, flag = false;
  for (let i = 0; i < n; i++) {
    if (at(mask1, index1, i, transpose) && at(mask2, index2, i, transpose)) {
      const term1 = at(data1, index1, i, transpose);
      const term2 = at(data2, index2, i, transpose);
      const w = weight[i]!;
      result += w * term1 * term2;
      denom1 += w * term1 * term1;
      denom2 += w * term2 * term2;
      flag = true;
    }
  }
  return [result, denom1, denom2, flag];
}

/** One minus the uncentered correlation (the cosine of the angle); 0 when nothing is present in both. */
const ucorrelation: Metric = (...a) => {
  const [result, denom1, denom2, flag] = uncentered(...a);
  if (!flag) return 0;
  if (denom1 === 0) return 1;
  if (denom2 === 0) return 1;
  return 1 - result / Math.sqrt(denom1 * denom2);
};

/** One minus the absolute uncentered correlation. */
const uacorrelation: Metric = (...a) => {
  const [result, denom1, denom2, flag] = uncentered(...a);
  if (!flag) return 0;
  if (denom1 === 0) return 1;
  if (denom2 === 0) return 1;
  return 1 - Math.abs(result) / Math.sqrt(denom1 * denom2);
};

/**
 * One minus Spearman's rank correlation.
 *
 * As in the C library, the weights are read by position among the entries present in both vectors, not by
 * the entries' own positions, so with missing data the weights slide down onto the wrong entries.
 */
const spearman: Metric = (n, data1, data2, mask1, mask2, weight, index1, index2, transpose) => {
  let m = 0;
  let result = 0, denom1 = 0, denom2 = 0, sum1 = 0, sum2 = 0, totalweight = 0;
  const tdata1 = new Float64Array(n);
  const tdata2 = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (at(mask1, index1, i, transpose) && at(mask2, index2, i, transpose)) {
      tdata1[m] = at(data1, index1, i, transpose);
      tdata2[m] = at(data2, index2, i, transpose);
      m++;
    }
  }
  if (m === 0) return 0;
  const rank1 = getrank(m, tdata1, weight);
  const rank2 = getrank(m, tdata2, weight);
  for (let i = 0; i < m; i++) {
    const term1 = rank1[i]!;
    const term2 = rank2[i]!;
    const w = weight[i]!;
    sum1 += term1 * w;
    sum2 += term2 * w;
    result += term1 * term2 * w;
    denom1 += term1 * term1 * w;
    denom2 += term2 * term2 * w;
    totalweight += w;
  }
  if (!totalweight) return 0;
  result -= (sum1 * sum2) / totalweight;
  denom1 -= (sum1 * sum1) / totalweight;
  denom2 -= (sum2 * sum2) / totalweight;
  if (denom1 <= 0) return 1;
  if (denom2 <= 0) return 1;
  return 1 - result / Math.sqrt(denom1 * denom2);
};

/** One minus Kendall's tau, with pairs weighted by the product of their weights. */
const kendall: Metric = (n, data1, data2, mask1, mask2, weight, index1, index2, transpose) => {
  let con = 0, dis = 0, exx = 0, exy = 0, flag = false;
  for (let i = 0; i < n; i++) {
    if (at(mask1, index1, i, transpose) && at(mask2, index2, i, transpose)) {
      for (let j = 0; j < i; j++) {
        if (at(mask1, index1, j, transpose) && at(mask2, index2, j, transpose)) {
          const x1 = at(data1, index1, i, transpose);
          const x2 = at(data1, index1, j, transpose);
          const y1 = at(data2, index2, i, transpose);
          const y2 = at(data2, index2, j, transpose);
          const w = weight[i]! * weight[j]!;
          if (x1 < x2 && y1 < y2) con += w;
          else if (x1 > x2 && y1 > y2) con += w;
          else if (x1 < x2 && y1 > y2) dis += w;
          else if (x1 > x2 && y1 < y2) dis += w;
          else if (x1 === x2 && y1 !== y2) exx += w;
          else if (x1 !== x2 && y1 === y2) exy += w;
          flag = true;
        }
      }
    }
  }
  if (!flag) return 0;
  const denomx = con + dis + exx;
  const denomy = con + dis + exy;
  if (denomx === 0) return 1;
  if (denomy === 0) return 1;
  const tau = (con - dis) / Math.sqrt(denomx * denomy);
  return 1 - tau;
};

/**
 * The measure a letter names: `e` Euclidean, `b` city-block, `c` correlation, `a` absolute correlation,
 * `u` uncentered correlation, `x` absolute uncentered correlation, `s` Spearman, `k` Kendall. Any other
 * letter gives Euclidean, as in C.
 */
export function setmetric(dist: string): Metric {
  switch (dist) {
    case "e": return euclid;
    case "b": return cityblock;
    case "c": return correlation;
    case "a": return acorrelation;
    case "u": return ucorrelation;
    case "x": return uacorrelation;
    case "s": return spearman;
    case "k": return kendall;
    default: return euclid;
  }
}
