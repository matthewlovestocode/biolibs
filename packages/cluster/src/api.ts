/**
 * The clustering functions of `Bio.Cluster`: k-means and k-medians, k-medoids, hierarchical clustering,
 * self-organising maps, cluster distances and centroids, the distance matrix, and principal components.
 *
 * Python's keyword arguments are an options object here; the defaults are Biopython's. Matrices are rows of
 * numbers and come back as plain arrays.
 */
import { IndexError, MemoryError, RuntimeError, ValueError } from "@biolibs/core";
import { getclustercentroids } from "./centroids.js";
import { checkClusterid, checkData, checkDistanceMatrix, checkIndex, checkInitialid, checkMask, checkWeight, letter, notEmpty, sameShape, weightSize, type DistanceLike, type MatrixLike } from "./check.js";
import { clusterdistance as cClusterdistance } from "./clusterdistance.js";
import { treecluster as cTreecluster } from "./hierarchy.js";
import { distancematrix as cDistancematrix, kcluster as cKcluster, kmedoids as cKmedoids } from "./kcluster.js";
import { pca as cPca } from "./pca.js";
import { somcluster as cSomcluster } from "./som.js";
import { Tree } from "./tree.js";

/** The letters naming the distance measures. */
const DISTS = "ebcauxsk";

/** A matrix of typed rows as plain arrays. */
const plain = (rows: ArrayLike<ArrayLike<number>>): number[][] => Array.from(rows, (r) => Array.from(r));

/** Options shared by the functions that read a data matrix. */
export interface DataOptions {
  /** Which data are present: 0 where a datum is missing. All present by default. */
  mask?: MatrixLike | null;
  /** A weight for each datum of an item, used by the distance measure. All 1 by default. */
  weight?: ArrayLike<number> | null;
  /** Work on the columns instead of the rows. */
  transpose?: boolean;
  /** The distance measure: `e`, `b`, `c`, `a`, `u`, `x`, `s` or `k`. Euclidean (`e`) by default. */
  dist?: string;
}

/** Options of {@link kcluster}. */
export interface KclusterOptions extends DataOptions {
  /** How many clusters; 2 by default. */
  nclusters?: number;
  /** How many times to run from a random start, keeping the best; 1 by default. Ignored if `initialid` is given. */
  npass?: number;
  /** `a` for k-means, `m` for k-medians. */
  method?: string;
  /** An assignment to start from, in place of random starts. */
  initialid?: ArrayLike<number> | null;
}

/**
 * k-means or k-medians clustering of the rows of `data`.
 *
 * @param data - The data: a row for each item (a column, with `transpose`).
 * @param options - See {@link KclusterOptions}.
 * @returns `[clusterid, error, nfound]`: each item's cluster, the sum of distances to the cluster centres,
 * and how many of the passes found this solution.
 */
export function kcluster(data: MatrixLike, options: KclusterOptions = {}): [clusterid: number[], error: number, nfound: number] {
  const { nclusters = 2, mask = null, weight = null, transpose = false, npass = 1, method = "a", dist = "e", initialid = null } = options;
  const d = checkData(data);
  const [nitems, ndata] = transpose ? [d.ncols, d.nrows] : [d.nrows, d.ncols];
  const m = checkMask(mask, d.nrows, d.ncols);
  const w = checkWeight(weight, ndata);
  const [clusterid, passes] = checkInitialid(initialid, npass, nitems);
  notEmpty(d);
  const centre = letter(method, "method", "am");
  const measure = letter(dist, "dist", DISTS);
  sameShape(m, d, false);
  weightSize(w, ndata, false);
  if (nclusters < 1) throw new ValueError("nclusters should be positive");
  if (nitems < nclusters) throw new ValueError("more clusters than items to be clustered");
  if (passes === 0 && checkClusterid(clusterid, nitems) !== nclusters) throw new ValueError("more clusters requested than found in clusterid");
  const { error, ifound } = cKcluster(nclusters, d.nrows, d.ncols, d.rows, m.rows, w, transpose ? 1 : 0, passes, centre, measure, clusterid);
  return [Array.from(clusterid), error, ifound];
}

/** Options of {@link kmedoids}. */
export interface KmedoidsOptions {
  /** How many clusters; 2 by default. */
  nclusters?: number;
  /** How many times to run from a random start; 1 by default. Ignored if `initialid` is given. */
  npass?: number;
  /** An assignment (cluster numbers) to start from. */
  initialid?: ArrayLike<number> | null;
}

/**
 * k-medoids clustering from a distance matrix.
 *
 * @param distance - The distances between the items; see {@link DistanceLike}.
 * @param options - See {@link KmedoidsOptions}.
 * @returns `[clusterid, error, nfound]`; a cluster is named by the index of the item at its centre.
 */
export function kmedoids(distance: DistanceLike, options: KmedoidsOptions = {}): [clusterid: number[], error: number, nfound: number] {
  const { nclusters = 2, npass = 1, initialid = null } = options;
  // Python sizes the assignment by len(distance), which for a flattened triangle is not the number of
  // items; the entries past the items are never written, so they are not returned here.
  if (initialid === null && npass <= 0) throw new ValueError("npass should be a positive integer");
  const rows = checkDistanceMatrix(distance);
  const n = rows.length;
  const [clusterid, passes] = checkInitialid(initialid, npass, n);
  if (passes === 0 && checkClusterid(clusterid, n) !== nclusters) throw new RuntimeError("more clusters requested than found in clusterid");
  if (nclusters <= 0) throw new ValueError("nclusters should be a positive integer");
  if (n < nclusters) throw new ValueError("more clusters requested than items to be clustered");
  const { error, ifound } = cKmedoids(nclusters, n, rows, passes, clusterid);
  if (ifound <= 0) throw new RuntimeError("error in kmedoids input arguments");
  return [Array.from(clusterid), error, ifound];
}

/** Options of {@link treecluster}. */
export interface TreeclusterOptions extends DataOptions {
  /** The linkage: `s` single, `m` complete (the default), `a` average, `c` centroid (data only). */
  method?: string;
  /** Distances between the items, to cluster in place of `data`. */
  distancematrix?: DistanceLike | null;
}

/**
 * Hierarchical clustering of the rows of `data`, or of the items of a distance matrix.
 *
 * @param data - The data, or null when `options.distancematrix` is given.
 * @param options - See {@link TreeclusterOptions}.
 * @returns The tree.
 * @throws ValueError unless exactly one of the data and the distance matrix is given.
 * @throws MemoryError when there is only one item (as Biopython does).
 */
export function treecluster(data: MatrixLike | null, options: TreeclusterOptions = {}): Tree {
  const { mask = null, weight = null, transpose = false, method = "m", dist = "e", distancematrix = null } = options;
  if (data === null && distancematrix === null) throw new ValueError("use either data or distancematrix");
  if (data !== null && distancematrix !== null) throw new ValueError("use either data or distancematrix; do not use both");
  const t = transpose ? 1 : 0;
  if (data !== null) {
    const d = checkData(data);
    const ndata = transpose ? d.nrows : d.ncols;
    const m = checkMask(mask, d.nrows, d.ncols);
    const w = checkWeight(weight, ndata);
    notEmpty(d);
    const linkage = letter(method, "method", "csma");
    const measure = letter(dist, "dist", DISTS);
    sameShape(m, d, true);
    weightSize(w, ndata, true);
    const nodes = cTreecluster(d.nrows, d.ncols, d.rows, m.rows, w, t, measure, linkage, null);
    if (nodes === null) throw new MemoryError("");
    return Tree.fromRaw(nodes);
  }
  const rows = checkDistanceMatrix(distancematrix!);
  if (mask !== null) throw new ValueError("mask is ignored if distancematrix is used");
  if (weight !== null) throw new ValueError("weight is ignored if distancematrix is used");
  const linkage = letter(method, "method", "csma");
  const measure = letter(dist, "dist", DISTS);
  if (!"sma".includes(linkage)) throw new ValueError("argument method should be 's', 'm', or 'a' when specifying the distance matrix");
  const nodes = cTreecluster(rows.length, rows.length, null, null, null, t, measure, linkage, rows);
  if (nodes === null) throw new MemoryError("");
  return Tree.fromRaw(nodes);
}

/** Options of {@link somcluster}. */
export interface SomclusterOptions extends DataOptions {
  /** Cells along the grid's first dimension; 2 by default. */
  nxgrid?: number;
  /** Cells along its second; 1 by default. */
  nygrid?: number;
  /** The initial learning rate; 0.02 by default. */
  inittau?: number;
  /** How many training steps; 1 by default. */
  niter?: number;
}

/**
 * A self-organising map of the rows of `data` on a rectangular grid.
 *
 * @param data - The data.
 * @param options - See {@link SomclusterOptions}.
 * @returns `[clusterid, celldata]`: each item's cell as `[ix, iy]`, and each cell's vector as
 * `celldata[ix][iy]`. With fewer than two items nothing is computed (Biopython then returns memory it never
 * wrote to; here the cells are zero and every item is given `[1, 1]`).
 */
export function somcluster(data: MatrixLike, options: SomclusterOptions = {}): [clusterid: number[][], celldata: number[][][]] {
  const { mask = null, weight = null, transpose = false, nxgrid = 2, nygrid = 1, inittau = 0.02, niter = 1, dist = "e" } = options;
  const d = checkData(data);
  const [nitems, ndata] = transpose ? [d.ncols, d.nrows] : [d.nrows, d.ncols];
  const m = checkMask(mask, d.nrows, d.ncols);
  const w = checkWeight(weight, ndata);
  if (nxgrid < 1) throw new ValueError("nxgrid should be a positive integer (default is 2)");
  if (nygrid < 1) throw new ValueError("nygrid should be a positive integer (default is 1)");
  const clusterids = Array.from({ length: nitems }, () => new Int32Array(2).fill(1));
  const celldata = Array.from({ length: nxgrid }, () => Array.from({ length: nygrid }, () => new Float64Array(ndata)));
  notEmpty(d);
  const measure = letter(dist, "dist", DISTS);
  if (niter < 1) throw new ValueError("number of iterations (niter) should be positive");
  sameShape(m, d, true);
  weightSize(w, ndata, true);
  cSomcluster(d.nrows, d.ncols, d.rows, m.rows, w, transpose ? 1 : 0, nxgrid, nygrid, inittau, niter, measure, celldata, clusterids);
  return [plain(clusterids), celldata.map(plain)];
}

/** Options of {@link clusterdistance}. */
export interface ClusterdistanceOptions extends DataOptions {
  /** The rows in the first cluster: an index or a list of them; row 0 by default. */
  index1?: number | ArrayLike<number> | null;
  /** The rows in the second cluster. */
  index2?: number | ArrayLike<number> | null;
  /**
   * How the distance between clusters is defined: `a` between their means (the default), `m` between their
   * medians, `s` the shortest pairwise distance, `x` the longest, `v` the average.
   */
  method?: string;
}

/**
 * The distance between two clusters of rows of `data`.
 *
 * @param data - The data.
 * @param options - See {@link ClusterdistanceOptions}.
 * @throws IndexError `index out of range`, also for an empty cluster.
 */
export function clusterdistance(data: MatrixLike, options: ClusterdistanceOptions = {}): number {
  const { mask = null, weight = null, index1 = null, index2 = null, method = "a", dist = "e", transpose = false } = options;
  const d = checkData(data);
  const ndata = transpose ? d.nrows : d.ncols;
  const m = checkMask(mask, d.nrows, d.ncols);
  const w = checkWeight(weight, ndata);
  const i1 = checkIndex(index1);
  const i2 = checkIndex(index2);
  notEmpty(d);
  const how = letter(method, "method", "amsxv");
  const measure = letter(dist, "dist", DISTS);
  sameShape(m, d, true);
  weightSize(w, ndata, true);
  const distance = cClusterdistance(d.nrows, d.ncols, d.rows, m.rows, w, i1, i2, measure, how, transpose ? 1 : 0);
  if (distance < -0.5) throw new IndexError("index out of range");
  return distance;
}

/** Options of {@link clustercentroids}. */
export interface ClustercentroidsOptions {
  /** Which data are present. */
  mask?: MatrixLike | null;
  /** Each item's cluster; by default all items are in one cluster. */
  clusterid?: ArrayLike<number> | null;
  /** `a` for the mean, `m` for the median. */
  method?: string;
  /** Take the columns as the items. */
  transpose?: boolean;
}

/**
 * The centre of each cluster.
 *
 * @param data - The data.
 * @param options - See {@link ClustercentroidsOptions}.
 * @returns `[cdata, cmask]`: a row for each cluster (a column, with `transpose`), and which of its entries
 * could be computed.
 */
export function clustercentroids(data: MatrixLike, options: ClustercentroidsOptions = {}): [cdata: number[][], cmask: number[][]] {
  const { mask = null, clusterid = null, method = "a", transpose = false } = options;
  const d = checkData(data);
  const m = checkMask(mask, d.nrows, d.ncols);
  const nitems = transpose ? d.ncols : d.nrows;
  let ids: Int32Array;
  let nclusters = 1;
  if (clusterid === null) ids = new Int32Array(nitems);
  else {
    ids = Int32Array.from(clusterid, (v) => Math.trunc(Number(v)));
    if (ids.length === 0) throw new ValueError("max() iterable argument is empty");
    nclusters = ids.reduce((a, b) => (b > a ? b : a), ids[0]!) + 1;
  }
  if (nclusters < 0) throw new ValueError("negative dimensions are not allowed");
  const [cr, cc] = transpose ? [d.nrows, nclusters] : [nclusters, d.ncols];
  const cdata = Array.from({ length: cr }, () => new Float64Array(cc));
  const cmask = Array.from({ length: cr }, () => new Int32Array(cc));
  notEmpty(d);
  const centre = letter(method, "method", "am");
  if (cr < 1 || cc < 1) throw new ValueError("data matrix is empty");
  sameShape(m, d, true);
  checkClusterid(ids, nitems);
  getclustercentroids(nclusters, d.nrows, d.ncols, d.rows, m.rows, ids, cdata, cmask, transpose ? 1 : 0, centre);
  return [plain(cdata), plain(cmask)];
}

/**
 * The distances between every pair of rows of `data`.
 *
 * @param data - The data.
 * @param options - The mask, weights, `transpose` and distance measure.
 * @returns The lower triangle: row `i` holds the distances from item `i` to items `0..i-1`.
 */
export function distancematrix(data: MatrixLike, options: DataOptions = {}): number[][] {
  const { mask = null, weight = null, transpose = false, dist = "e" } = options;
  const d = checkData(data);
  const m = checkMask(mask, d.nrows, d.ncols);
  const [nitems, ndata] = transpose ? [d.ncols, d.nrows] : [d.nrows, d.ncols];
  const w = checkWeight(weight, ndata);
  const matrix = Array.from({ length: nitems }, (_, i) => new Float64Array(i));
  notEmpty(d);
  const measure = letter(dist, "dist", DISTS);
  sameShape(m, d, true);
  weightSize(w, ndata, false);
  cDistancematrix(d.nrows, d.ncols, d.rows, m.rows, w, measure, transpose ? 1 : 0, matrix);
  return plain(matrix);
}

/**
 * Principal component analysis.
 *
 * @param data - The data: a row for each observation.
 * @returns `[columnmean, coordinates, pc, eigenvalues]`, with
 * `columnmean + coordinates x pc` giving the data back; the components are the rows of `pc`, in order of
 * decreasing eigenvalue.
 * @throws RuntimeError `Singular value decomposition failed to converge`.
 */
export function pca(data: MatrixLike): [columnmean: number[], coordinates: number[][], pc: number[][], eigenvalues: number[]] {
  const d = checkData(data);
  const { nrows, ncols } = d;
  const nmin = Math.min(nrows, ncols);
  notEmpty(d);
  const columnmean = new Float64Array(ncols);
  const pc = Array.from({ length: nmin }, () => new Float64Array(ncols));
  const coordinates = Array.from({ length: nrows }, () => new Float64Array(nmin));
  const eigenvalues = new Float64Array(nmin);
  const [u, v] = nrows >= ncols ? [coordinates, pc] : [pc, coordinates];
  for (let j = 0; j < ncols; j++) {
    for (let i = 0; i < nrows; i++) columnmean[j]! += d.rows[i]![j]!;
    columnmean[j]! /= nrows;
  }
  for (let i = 0; i < nrows; i++) for (let j = 0; j < ncols; j++) u[i]![j] = d.rows[i]![j]! - columnmean[j]!;
  if (cPca(nrows, ncols, u, v, eigenvalues) > 0) throw new RuntimeError("Singular value decomposition failed to converge");
  return [Array.from(columnmean), plain(coordinates), plain(pc), Array.from(eigenvalues)];
}
