/** Cluster centres: means, medians, and medoids (`getclustercentroids`, `getclustermedoids`). */
import type { Mask, Matrix } from "./metrics.js";
import { median } from "./stats.js";

/** A matrix that is written to: rows of numbers. */
export type OutMatrix = { [i: number]: number }[];

/** Each cluster's mean over its members' present entries; `cmask` says which entries had any member present. */
function getclustermeans(nclusters: number, nrows: number, ncolumns: number, data: Matrix, mask: Mask, clusterid: ArrayLike<number>, cdata: OutMatrix, cmask: OutMatrix, transpose: number): void {
  let i: number, j: number, k: number;
  if (transpose === 0) {
    for (i = 0; i < nclusters; i++) for (j = 0; j < ncolumns; j++) { cmask[i]![j] = 0; cdata[i]![j] = 0; }
    for (k = 0; k < nrows; k++) {
      i = clusterid[k]!;
      for (j = 0; j < ncolumns; j++) {
        if (mask[k]![j]! !== 0) { cdata[i]![j]! += data[k]![j]!; cmask[i]![j]!++; }
      }
    }
    for (i = 0; i < nclusters; i++) {
      for (j = 0; j < ncolumns; j++) {
        if (cmask[i]![j]! > 0) { cdata[i]![j]! /= cmask[i]![j]!; cmask[i]![j] = 1; }
      }
    }
  } else {
    for (i = 0; i < nrows; i++) for (j = 0; j < nclusters; j++) { cdata[i]![j] = 0; cmask[i]![j] = 0; }
    for (k = 0; k < ncolumns; k++) {
      i = clusterid[k]!;
      for (j = 0; j < nrows; j++) {
        if (mask[j]![k]! !== 0) { cdata[j]![i]! += data[j]![k]!; cmask[j]![i]!++; }
      }
    }
    for (i = 0; i < nrows; i++) {
      for (j = 0; j < nclusters; j++) {
        if (cmask[i]![j]! > 0) { cdata[i]![j]! /= cmask[i]![j]!; cmask[i]![j] = 1; }
      }
    }
  }
}

/** Each cluster's median over its members' present entries. */
function getclustermedians(nclusters: number, nrows: number, ncolumns: number, data: Matrix, mask: Mask, clusterid: ArrayLike<number>, cdata: OutMatrix, cmask: OutMatrix, transpose: number, cache: Float64Array): void {
  let i: number, j: number, k: number;
  if (transpose === 0) {
    for (i = 0; i < nclusters; i++) {
      for (j = 0; j < ncolumns; j++) {
        let count = 0;
        for (k = 0; k < nrows; k++) {
          if (i === clusterid[k]! && mask[k]![j]!) { cache[count] = data[k]![j]!; count++; }
        }
        if (count > 0) { cdata[i]![j] = median(count, cache); cmask[i]![j] = 1; }
        else { cdata[i]![j] = 0; cmask[i]![j] = 0; }
      }
    }
  } else {
    for (i = 0; i < nclusters; i++) {
      for (j = 0; j < nrows; j++) {
        let count = 0;
        for (k = 0; k < ncolumns; k++) {
          if (i === clusterid[k]! && mask[j]![k]!) { cache[count] = data[j]![k]!; count++; }
        }
        if (count > 0) { cdata[j]![i] = median(count, cache); cmask[j]![i] = 1; }
        else { cdata[j]![i] = 0; cmask[j]![i] = 0; }
      }
    }
  }
}

/**
 * The centre of each cluster.
 *
 * @param nclusters - How many clusters.
 * @param nrows - Rows of `data`.
 * @param ncolumns - Columns of `data`.
 * @param data - The data.
 * @param mask - Which data are present.
 * @param clusterid - Each row's cluster (each column's, if `transpose`).
 * @param cdata - Receives the centres: `nclusters` x `ncolumns`, or `nrows` x `nclusters` if `transpose`.
 * @param cmask - Receives 1 where a centre entry could be computed, 0 where every member was missing.
 * @param transpose - 0 to cluster rows, otherwise columns.
 * @param method - `a` for the mean, `m` for the median.
 * @returns False for any other method, with nothing written.
 */
export function getclustercentroids(nclusters: number, nrows: number, ncolumns: number, data: Matrix, mask: Mask, clusterid: ArrayLike<number>, cdata: OutMatrix, cmask: OutMatrix, transpose: number, method: string): boolean {
  switch (method) {
    case "m": {
      const nelements = transpose === 0 ? nrows : ncolumns;
      getclustermedians(nclusters, nrows, ncolumns, data, mask, clusterid, cdata, cmask, transpose, new Float64Array(nelements));
      return true;
    }
    case "a":
      getclustermeans(nclusters, nrows, ncolumns, data, mask, clusterid, cdata, cmask, transpose);
      return true;
  }
  return false;
}

/**
 * Each cluster's medoid: the member with the smallest summed distance to the other members.
 *
 * @param nclusters - How many clusters.
 * @param nelements - How many items.
 * @param distance - The lower-triangular distance matrix: `distance[i][j]` for `j < i`.
 * @param clusterid - Each item's cluster.
 * @param centroids - Receives each cluster's medoid.
 * @param errors - Receives each cluster's summed distance to its medoid.
 */
export function getclustermedoids(nclusters: number, nelements: number, distance: Matrix, clusterid: ArrayLike<number>, centroids: Int32Array, errors: Float64Array): void {
  for (let j = 0; j < nclusters; j++) errors[j] = Number.MAX_VALUE;
  for (let i = 0; i < nelements; i++) {
    let d = 0.0;
    const j = clusterid[i]!;
    for (let k = 0; k < nelements; k++) {
      if (i === k || clusterid[k]! !== j) continue;
      d += i < k ? distance[k]![i]! : distance[i]![k]!;
      if (d > errors[j]!) break;
    }
    if (d < errors[j]!) { errors[j] = d; centroids[j] = i; }
  }
}
