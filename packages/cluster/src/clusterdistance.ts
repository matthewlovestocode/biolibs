/** The distance between two clusters of rows or columns (`clusterdistance`). */
import { setmetric, type Mask, type Matrix } from "./metrics.js";
import { median } from "./stats.js";

/**
 * The distance between two clusters.
 *
 * @param nrows - Rows of `data`.
 * @param ncolumns - Columns of `data`.
 * @param data - The data.
 * @param mask - Which data are present.
 * @param weight - A weight for each column (each row, if `transpose`).
 * @param index1 - The rows (columns, if `transpose`) in the first cluster.
 * @param index2 - Those in the second.
 * @param dist - The distance measure's letter.
 * @param method - `a` between the clusters' means, `m` between their medians, `s` the smallest pairwise
 * distance, `x` the largest, `v` the average.
 * @param transpose - 0 for clusters of rows, otherwise of columns.
 * @returns The distance; -1 if a cluster is empty or an index is out of range, -2 for an unknown method.
 */
export function clusterdistance(nrows: number, ncolumns: number, data: Matrix, mask: Mask, weight: ArrayLike<number>, index1: ArrayLike<number>, index2: ArrayLike<number>, dist: string, method: string, transpose: number): number {
  const metric = setmetric(dist);
  const n1 = index1.length, n2 = index2.length;
  if (n1 < 1 || n2 < 1) return -1.0;
  const limit = transpose === 0 ? nrows : ncolumns;
  for (let i = 0; i < n1; i++) if (index1[i]! < 0 || index1[i]! >= limit) return -1.0;
  for (let i = 0; i < n2; i++) if (index2[i]! < 0 || index2[i]! >= limit) return -1.0;
  const n = transpose === 0 ? ncolumns : nrows;
  /** Datum `j` of item `k`, and whether it is present. */
  const value = (k: number, j: number): number => (transpose === 0 ? data[k]![j]! : data[j]![k]!);
  const present = (k: number, j: number): number => (transpose === 0 ? mask[k]![j]! : mask[j]![k]!);
  switch (method) {
    case "a":
    case "m": {
      // The two centres, as the rows of a 2 x n matrix or, transposed, the columns of an n x 2 one.
      const centre = [new Float64Array(n), new Float64Array(n)];
      const cmask = [new Int32Array(n), new Int32Array(n)];
      if (method === "a") {
        const count = [new Int32Array(n), new Int32Array(n)];
        [index1, index2].forEach((index, c) => {
          for (let i = 0; i < index.length; i++) {
            const k = index[i]!;
            for (let j = 0; j < n; j++) if (present(k, j) !== 0) { centre[c]![j]! += value(k, j); count[c]![j]!++; }
          }
        });
        for (let c = 0; c < 2; c++) {
          for (let j = 0; j < n; j++) {
            if (count[c]![j]! > 0) { centre[c]![j]! /= count[c]![j]!; cmask[c]![j] = 1; }
            else cmask[c]![j] = 0;
          }
        }
      } else {
        const temp = new Float64Array(transpose === 0 ? nrows : ncolumns);
        [index1, index2].forEach((index, c) => {
          for (let j = 0; j < n; j++) {
            let count = 0;
            for (let k = 0; k < index.length; k++) {
              const i = index[k]!;
              if (present(i, j)) { temp[count] = value(i, j); count++; }
            }
            if (count > 0) { centre[c]![j] = median(count, temp); cmask[c]![j] = 1; }
            else { centre[c]![j] = 0; cmask[c]![j] = 0; }
          }
        });
      }
      return metric(n, centre, centre, cmask, cmask, weight, 0, 1, 0);
    }
    case "s": {
      let mindistance = Number.MAX_VALUE;
      for (let i1 = 0; i1 < n1; i1++) {
        for (let i2 = 0; i2 < n2; i2++) {
          const distance = metric(n, data, data, mask, mask, weight, index1[i1]!, index2[i2]!, transpose);
          if (distance < mindistance) mindistance = distance;
        }
      }
      return mindistance;
    }
    case "x": {
      let maxdistance = 0;
      for (let i1 = 0; i1 < n1; i1++) {
        for (let i2 = 0; i2 < n2; i2++) {
          const distance = metric(n, data, data, mask, mask, weight, index1[i1]!, index2[i2]!, transpose);
          if (distance > maxdistance) maxdistance = distance;
        }
      }
      return maxdistance;
    }
    case "v": {
      let distance = 0;
      for (let i1 = 0; i1 < n1; i1++) {
        for (let i2 = 0; i2 < n2; i2++) distance += metric(n, data, data, mask, mask, weight, index1[i1]!, index2[i2]!, transpose);
      }
      distance /= n1 * n2;
      return distance;
    }
  }
  return -2.0;
}
