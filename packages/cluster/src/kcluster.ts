/** k-means, k-medians and k-medoids clustering, and the distance matrix (`kcluster`, `kmedoids`, `distancematrix`). */
import { getclustercentroids, getclustermedoids, type OutMatrix } from "./centroids.js";
import { setmetric, type Mask, type Matrix } from "./metrics.js";
import { randomassign } from "./random.js";

const INT_MAX = 2147483647;

/** What a clustering run reports besides the assignment: the within-cluster sum of distances, and how many passes found the best solution. */
export interface Found {
  /** Sum of the distances of the items to their cluster centres, for the solution kept. */
  error: number;
  /** How many times that solution was found; 0 if there are more clusters than items. */
  ifound: number;
}

/**
 * k-means (`method` `a`) or k-medians (`m`) clustering of the rows of a matrix (its columns, if `transpose`).
 *
 * With `npass` 0 the clustering starts from `clusterid` as given and runs once; otherwise it runs `npass`
 * times from random starts and keeps the solution with the smallest error.
 *
 * @param nclusters - How many clusters.
 * @param nrows - Rows of `data`.
 * @param ncolumns - Columns of `data`.
 * @param data - The data.
 * @param mask - Which data are present.
 * @param weight - A weight for each column (each row, if `transpose`).
 * @param transpose - 0 to cluster rows, otherwise columns.
 * @param npass - How many random starts; 0 to start from `clusterid`.
 * @param method - `a` for means, `m` for medians.
 * @param dist - The distance measure's letter.
 * @param clusterid - The starting assignment if `npass` is 0; receives the solution.
 * @returns The solution's error and how often it was found.
 */
export function kcluster(nclusters: number, nrows: number, ncolumns: number, data: Matrix, mask: Mask, weight: ArrayLike<number>, transpose: number, npass: number, method: string, dist: string, clusterid: Int32Array): Found {
  const nelements = transpose === 0 ? nrows : ncolumns;
  const ndata = transpose === 0 ? ncolumns : nrows;
  if (nelements < nclusters) return { error: 0, ifound: 0 };
  const counts = new Int32Array(nclusters);
  let tclusterid = clusterid;
  const mapping = new Int32Array(nclusters);
  if (npass > 1) {
    tclusterid = new Int32Array(nelements);
    // Every pass is compared with this all-zero assignment until one is kept.
    for (let i = 0; i < nelements; i++) clusterid[i] = 0;
  }
  const [cr, cc] = transpose === 0 ? [nclusters, ndata] : [ndata, nclusters];
  const cdata = Array.from({ length: cr }, () => new Float64Array(cc));
  const cmask = Array.from({ length: cr }, () => new Int32Array(cc));
  const centre = method === "m" ? "m" : "a";
  const metric = setmetric(dist);
  const saved = new Int32Array(nelements);
  let error = Number.MAX_VALUE;
  let ifound = 1;
  let ipass = 0;
  let i: number, j: number, k: number;
  do {
    let total = Number.MAX_VALUE;
    let counter = 0;
    let period = 10;
    if (npass !== 0) randomassign(nclusters, nelements, tclusterid);
    for (i = 0; i < nclusters; i++) counts[i] = 0;
    for (i = 0; i < nelements; i++) counts[tclusterid[i]!]!++;
    for (;;) {
      const previous = total;
      total = 0.0;
      if (counter % period === 0) {
        for (i = 0; i < nelements; i++) saved[i] = tclusterid[i]!;
        if (period < INT_MAX / 2) period *= 2;
      }
      counter++;
      getclustercentroids(nclusters, nrows, ncolumns, data, mask, tclusterid, cdata, cmask, transpose, centre);
      for (i = 0; i < nelements; i++) {
        k = tclusterid[i]!;
        if (counts[k] === 1) continue;
        let distance = metric(ndata, data, cdata, mask, cmask, weight, i, k, transpose);
        for (j = 0; j < nclusters; j++) {
          if (j === k) continue;
          const tdistance = metric(ndata, data, cdata, mask, cmask, weight, i, j, transpose);
          if (tdistance < distance) {
            distance = tdistance;
            counts[tclusterid[i]!]!--;
            tclusterid[i] = j;
            counts[j]!++;
          }
        }
        total += distance;
      }
      if (total >= previous) break;
      for (i = 0; i < nelements; i++) if (saved[i] !== tclusterid[i]) break;
      if (i === nelements) break;
    }
    if (npass <= 1) { error = total; break; }
    for (i = 0; i < nclusters; i++) mapping[i] = -1;
    for (i = 0; i < nelements; i++) {
      j = tclusterid[i]!;
      k = clusterid[i]!;
      if (mapping[k] === -1) mapping[k] = j;
      else if (mapping[k] !== j) {
        if (total < error) {
          ifound = 1;
          error = total;
          for (j = 0; j < nelements; j++) clusterid[j] = tclusterid[j]!;
        }
        break;
      }
    }
    if (i === nelements) ifound++;
  } while (++ipass < npass);
  return { error, ifound };
}

/**
 * k-medoids clustering from a distance matrix. Each item's cluster is named by its medoid: the item at the
 * cluster's centre.
 *
 * @param nclusters - How many clusters.
 * @param nelements - How many items.
 * @param distmatrix - The lower-triangular distance matrix: `distmatrix[i][j]` for `j < i`.
 * @param npass - How many random starts; 0 to start from `clusterid`.
 * @param clusterid - The starting assignment (cluster numbers) if `npass` is 0; receives each item's medoid.
 * @returns The solution's error and how often it was found.
 */
export function kmedoids(nclusters: number, nelements: number, distmatrix: Matrix, npass: number, clusterid: Int32Array): Found {
  if (nelements < nclusters) return { error: 0, ifound: 0 };
  let ifound = -1;
  const saved = new Int32Array(nelements);
  const centroids = new Int32Array(nclusters);
  const errors = new Float64Array(nclusters);
  let tclusterid = clusterid;
  let i: number, j: number;
  if (npass > 1) {
    tclusterid = new Int32Array(nelements);
    for (i = 0; i < nelements; i++) clusterid[i] = -1;
  }
  let error = Number.MAX_VALUE;
  let ipass = 0;
  do {
    let total = Number.MAX_VALUE;
    let counter = 0;
    let period = 10;
    if (npass !== 0) randomassign(nclusters, nelements, tclusterid);
    for (;;) {
      const previous = total;
      total = 0.0;
      if (counter % period === 0) {
        for (i = 0; i < nelements; i++) saved[i] = tclusterid[i]!;
        if (period < INT_MAX / 2) period *= 2;
      }
      counter++;
      getclustermedoids(nclusters, nelements, distmatrix, tclusterid, centroids, errors);
      for (i = 0; i < nelements; i++) {
        let distance = Number.MAX_VALUE;
        for (let icluster = 0; icluster < nclusters; icluster++) {
          j = centroids[icluster]!;
          if (i === j) { distance = 0.0; tclusterid[i] = icluster; break; }
          const tdistance = i > j ? distmatrix[i]![j]! : distmatrix[j]![i]!;
          if (tdistance < distance) { distance = tdistance; tclusterid[i] = icluster; }
        }
        total += distance;
      }
      if (total >= previous) break;
      for (i = 0; i < nelements; i++) if (saved[i] !== tclusterid[i]) break;
      if (i === nelements) break;
    }
    if (npass <= 1) {
      ifound = 1;
      error = total;
      for (j = 0; j < nelements; j++) clusterid[j] = centroids[tclusterid[j]!]!;
      break;
    }
    for (i = 0; i < nelements; i++) {
      if (clusterid[i] !== centroids[tclusterid[i]!]) {
        if (total < error) {
          ifound = 1;
          error = total;
          for (j = 0; j < nelements; j++) clusterid[j] = centroids[tclusterid[j]!]!;
        }
        break;
      }
    }
    if (i === nelements) ifound++;
  } while (++ipass < npass);
  return { error, ifound };
}

/**
 * The distances between every pair of rows (of columns, if `transpose`).
 *
 * @param nrows - Rows of `data`.
 * @param ncolumns - Columns of `data`.
 * @param data - The data.
 * @param mask - Which data are present.
 * @param weights - A weight for each column (each row, if `transpose`).
 * @param dist - The distance measure's letter.
 * @param transpose - 0 for distances between rows, otherwise between columns.
 * @param matrix - Receives the distances: `matrix[i][j]` for `j < i`.
 */
export function distancematrix(nrows: number, ncolumns: number, data: Matrix, mask: Mask, weights: ArrayLike<number>, dist: string, transpose: number, matrix: OutMatrix): void {
  const n = transpose === 0 ? nrows : ncolumns;
  const ndata = transpose === 0 ? ncolumns : nrows;
  const metric = setmetric(dist);
  for (let i = 1; i < n; i++) for (let j = 0; j < i; j++) matrix[i]![j] = metric(ndata, data, data, mask, mask, weights, i, j, transpose);
}
