/**
 * Hierarchical clustering as the C Clustering Library does it: the four linkage methods, and cutting and
 * ordering the resulting tree (`treecluster`, `cuttree`, `sorttree`).
 *
 * A tree over n items is n-1 nodes. A node joins two members; a member that is an item is its index, and a
 * member that is an earlier node is `-(node index) - 1`.
 */
import type { OutMatrix } from "./centroids.js";
import { distancematrix } from "./kcluster.js";
import { setmetric, type Mask, type Matrix } from "./metrics.js";

/** One join of a hierarchical clustering, as plain data. */
export interface RawNode {
  /** The first member. */
  left: number;
  /** The second member. */
  right: number;
  /** The distance between the two. */
  distance: number;
}

/** A lower-triangular distance matrix that is rewritten as clusters are joined. */
type Tri = Float64Array[];

/**
 * The closest pair among the first `n` items of a lower-triangular matrix; the first found wins a tie.
 *
 * @returns `[distance, i, j]` with `j < i`.
 */
function findClosestPair(n: number, distmatrix: Tri): [number, number, number] {
  let distance = distmatrix[1]![0]!;
  let ip = 1, jp = 0;
  for (let i = 1; i < n; i++) {
    for (let j = 0; j < i; j++) {
      const temp = distmatrix[i]![j]!;
      if (temp < distance) { distance = temp; ip = i; jp = j; }
    }
  }
  return [distance, ip, jp];
}

/**
 * Divide the items of a tree into `nclusters` clusters by undoing its last `nclusters - 1` joins.
 *
 * @param nelements - How many items; the tree has one node fewer.
 * @param tree - The nodes.
 * @param nclusters - How many clusters.
 * @param clusterid - Receives each item's cluster, numbered in the order the clusters are met going down
 * the tree left first.
 */
export function cuttree(nelements: number, tree: readonly RawNode[], nclusters: number, clusterid: Int32Array): void {
  let i = -nelements + 1;
  let j: number;
  let k = -1;
  let previous = nelements;
  const n = nelements - nclusters;
  if (nclusters === 1) {
    for (i = 0; i < nelements; i++) clusterid[i] = 0;
    return;
  }
  const parents = new Int32Array(nelements - 1);
  for (;;) {
    if (i >= 0) {
      clusterid[i] = k;
      j = i;
      i = previous;
      previous = j;
    } else {
      j = -i - 1;
      if (previous === tree[j]!.left) {
        previous = i;
        i = tree[j]!.right;
        if (j >= n && (i >= 0 || -i - 1 < n)) k++;
      } else if (previous === tree[j]!.right) {
        previous = i;
        i = parents[j]!;
        if (i === nelements) break;
      } else {
        parents[j] = previous;
        previous = i;
        i = tree[j]!.left;
        if (j >= n && (i >= 0 || -i - 1 < n)) k++;
      }
    }
  }
}

/** Centroid linkage: joined clusters are replaced by their mean, and distances are recomputed from it. */
function pclcluster(nrows: number, ncolumns: number, data: Matrix, mask: Mask, weight: ArrayLike<number>, distmatrix: Tri, dist: string, transpose: number): RawNode[] {
  const nelements = transpose === 0 ? nrows : ncolumns;
  const ndata = transpose ? nrows : ncolumns;
  const nnodes = nelements - 1;
  const metric = setmetric(dist);
  const distid = new Int32Array(nelements);
  const result: RawNode[] = [];
  const newdata: Float64Array[] = [];
  const newmask: Int32Array[] = [];
  for (let i = 0; i < nelements; i++) {
    distid[i] = i;
    const d = new Float64Array(ndata), m = new Int32Array(ndata);
    for (let j = 0; j < ndata; j++) {
      d[j] = transpose ? data[j]![i]! : data[i]![j]!;
      m[j] = transpose ? mask[j]![i]! : mask[i]![j]!;
    }
    newdata.push(d);
    newmask.push(m);
  }
  for (let inode = 0; inode < nnodes; inode++) {
    const [distance, is, js] = findClosestPair(nelements - inode, distmatrix);
    result.push({ left: distid[js]!, right: distid[is]!, distance });
    const djs = newdata[js]!, mjs = newmask[js]!, dis = newdata[is]!, mis = newmask[is]!;
    for (let i = 0; i < ndata; i++) {
      djs[i] = djs[i]! * mjs[i]! + dis[i]! * mis[i]!;
      mjs[i]! += mis[i]!;
      if (mjs[i]) djs[i]! /= mjs[i]!;
    }
    newdata[is] = newdata[nnodes - inode]!;
    newmask[is] = newmask[nnodes - inode]!;
    distid[is] = distid[nnodes - inode]!;
    for (let i = 0; i < is; i++) distmatrix[is]![i] = distmatrix[nnodes - inode]![i]!;
    for (let i = is + 1; i < nnodes - inode; i++) distmatrix[i]![is] = distmatrix[nnodes - inode]![i]!;
    distid[js] = -inode - 1;
    for (let i = 0; i < js; i++) distmatrix[js]![i] = metric(ndata, newdata, newdata, newmask, newmask, weight, js, i, 0);
    for (let i = js + 1; i < nnodes - inode; i++) distmatrix[i]![js] = metric(ndata, newdata, newdata, newmask, newmask, weight, js, i, 0);
  }
  return result;
}

/**
 * Single linkage, by the SLINK algorithm; works from the distance matrix if there is one and from the data
 * otherwise.
 *
 * The C library orders the joins with `qsort`, which does not say what becomes of joins at exactly equal
 * distances; here they keep the order SLINK found them in.
 */
function pslcluster(nrows: number, ncolumns: number, data: Matrix | null, mask: Mask | null, weight: ArrayLike<number> | null, distmatrix: Tri | null, dist: string, transpose: number): RawNode[] {
  const nelements = transpose ? ncolumns : nrows;
  const nnodes = nelements - 1;
  const temp = new Float64Array(nnodes);
  const index = new Int32Array(nelements);
  const vector = new Int32Array(nnodes);
  const result: RawNode[] = Array.from({ length: nelements }, () => ({ left: 0, right: 0, distance: 0 }));
  for (let i = 0; i < nnodes; i++) vector[i] = i;
  const ndata = transpose ? nrows : ncolumns;
  const metric = setmetric(dist);
  const count = distmatrix ? nrows : nelements;
  for (let i = 0; i < count; i++) {
    result[i]!.distance = Number.MAX_VALUE;
    if (distmatrix) for (let j = 0; j < i; j++) temp[j] = distmatrix[i]![j]!;
    else for (let j = 0; j < i; j++) temp[j] = metric(ndata, data!, data!, mask!, mask!, weight!, i, j, transpose);
    for (let j = 0; j < i; j++) {
      const k = vector[j]!;
      if (result[j]!.distance >= temp[j]!) {
        if (result[j]!.distance < temp[k]!) temp[k] = result[j]!.distance;
        result[j]!.distance = temp[j]!;
        vector[j] = i;
      } else if (temp[j]! < temp[k]!) temp[k] = temp[j]!;
    }
    for (let j = 0; j < i; j++) if (result[j]!.distance >= result[vector[j]!]!.distance) vector[j] = i;
  }
  for (let i = 0; i < nnodes; i++) result[i]!.left = i;
  const sorted = result.slice(0, nnodes).sort((a, b) => (a.distance < b.distance ? -1 : a.distance > b.distance ? 1 : 0));
  for (let i = 0; i < nelements; i++) index[i] = i;
  for (let i = 0; i < nnodes; i++) {
    const j = sorted[i]!.left;
    const k = vector[j]!;
    sorted[i]!.left = index[j]!;
    sorted[i]!.right = index[k]!;
    index[k] = -i - 1;
  }
  return sorted;
}

/** Complete (maximum) linkage; rewrites `distmatrix`. */
function pmlcluster(nelements: number, distmatrix: Tri): RawNode[] {
  const clusterid = new Int32Array(nelements);
  const result: RawNode[] = [];
  const max = (x: number, y: number): number => (x > y ? x : y);
  for (let j = 0; j < nelements; j++) clusterid[j] = j;
  for (let n = nelements; n > 1; n--) {
    const [distance, is, js] = findClosestPair(n, distmatrix);
    for (let j = 0; j < js; j++) distmatrix[js]![j] = max(distmatrix[is]![j]!, distmatrix[js]![j]!);
    for (let j = js + 1; j < is; j++) distmatrix[j]![js] = max(distmatrix[is]![j]!, distmatrix[j]![js]!);
    for (let j = is + 1; j < n; j++) distmatrix[j]![js] = max(distmatrix[j]![is]!, distmatrix[j]![js]!);
    for (let j = 0; j < is; j++) distmatrix[is]![j] = distmatrix[n - 1]![j]!;
    for (let j = is + 1; j < n - 1; j++) distmatrix[j]![is] = distmatrix[n - 1]![j]!;
    result.push({ left: clusterid[is]!, right: clusterid[js]!, distance });
    clusterid[js] = n - nelements - 1;
    clusterid[is] = clusterid[n - 1]!;
  }
  return result;
}

/** Average linkage (UPGMA); rewrites `distmatrix`. */
function palcluster(nelements: number, distmatrix: Tri): RawNode[] {
  const clusterid = new Int32Array(nelements);
  const number = new Int32Array(nelements);
  const result: RawNode[] = [];
  for (let j = 0; j < nelements; j++) { number[j] = 1; clusterid[j] = j; }
  for (let n = nelements; n > 1; n--) {
    const [distance, is, js] = findClosestPair(n, distmatrix);
    result.push({ left: clusterid[is]!, right: clusterid[js]!, distance });
    const sum = number[is]! + number[js]!;
    for (let j = 0; j < js; j++) {
      distmatrix[js]![j] = distmatrix[is]![j]! * number[is]! + distmatrix[js]![j]! * number[js]!;
      distmatrix[js]![j]! /= sum;
    }
    for (let j = js + 1; j < is; j++) {
      distmatrix[j]![js] = distmatrix[is]![j]! * number[is]! + distmatrix[j]![js]! * number[js]!;
      distmatrix[j]![js]! /= sum;
    }
    for (let j = is + 1; j < n; j++) {
      distmatrix[j]![js] = distmatrix[j]![is]! * number[is]! + distmatrix[j]![js]! * number[js]!;
      distmatrix[j]![js]! /= sum;
    }
    for (let j = 0; j < is; j++) distmatrix[is]![j] = distmatrix[n - 1]![j]!;
    for (let j = is + 1; j < n - 1; j++) distmatrix[j]![is] = distmatrix[n - 1]![j]!;
    number[js] = sum;
    number[is] = number[n - 1]!;
    clusterid[js] = n - nelements - 1;
    clusterid[is] = clusterid[n - 1]!;
  }
  return result;
}

/**
 * Hierarchical clustering of the rows of a matrix (its columns, if `transpose`), or of the items of a
 * distance matrix.
 *
 * @param nrows - Rows of `data`; with a distance matrix, the number of items.
 * @param ncolumns - Columns of `data`; with a distance matrix, the number of items.
 * @param data - The data, or null when `distmatrix` is given.
 * @param mask - Which data are present, or null.
 * @param weight - A weight for each column (each row, if `transpose`), or null.
 * @param transpose - 0 to cluster rows, otherwise columns.
 * @param dist - The distance measure's letter.
 * @param method - `s` single, `m` complete, `a` average, `c` centroid linkage.
 * @param distmatrix - A lower-triangular distance matrix to use in place of the data, or null. **It is
 * overwritten** by every method but `s`.
 * @returns The nodes, or null when there are fewer than two items or the method is none of the four.
 */
export function treecluster(nrows: number, ncolumns: number, data: Matrix | null, mask: Mask | null, weight: ArrayLike<number> | null, transpose: number, dist: string, method: string, distmatrix: Tri | null): RawNode[] | null {
  const nelements = transpose === 0 ? nrows : ncolumns;
  if (nelements < 2) return null;
  if (distmatrix === null && method !== "s") {
    distmatrix = Array.from({ length: nelements }, (_, i) => new Float64Array(i));
    distancematrix(nrows, ncolumns, data!, mask!, weight!, dist, transpose, distmatrix as OutMatrix);
  }
  switch (method) {
    case "s": return pslcluster(nrows, ncolumns, data, mask, weight, distmatrix, dist, transpose);
    case "m": return pmlcluster(nelements, distmatrix!);
    case "a": return palcluster(nelements, distmatrix!);
    case "c": return pclcluster(nrows, ncolumns, data!, mask!, weight!, distmatrix!, dist, transpose);
  }
  return null;
}

/**
 * Order a tree's items left to right, swapping the members of a node where that puts the member with the
 * smaller mean `order` value first.
 *
 * @param nnodes - How many nodes.
 * @param tree - The nodes; members are swapped in place.
 * @param order - A value for each item; a node's value is the mean over its items.
 * @param indices - Receives the items in dendrogram order.
 */
export function sorttree(nnodes: number, tree: RawNode[], order: ArrayLike<number>, indices: Int32Array): void {
  let i: number, index: number, i1: number, i2: number;
  let order1: number, order2: number, counts1: number, counts2: number;
  const nodecounts = new Int32Array(nnodes);
  const nodeorder = new Float64Array(nnodes);
  for (i = 0; i < nnodes; i++) {
    i1 = tree[i]!.left;
    i2 = tree[i]!.right;
    if (i1 < 0) { index = -i1 - 1; order1 = nodeorder[index]!; counts1 = nodecounts[index]!; }
    else { order1 = order[i1]!; counts1 = 1; }
    if (i2 < 0) { index = -i2 - 1; order2 = nodeorder[index]!; counts2 = nodecounts[index]!; }
    else { order2 = order[i2]!; counts2 = 1; }
    if (order1 > order2) { tree[i]!.left = i2; tree[i]!.right = i1; }
    nodecounts[i] = counts1 + counts2;
    nodeorder[i] = (counts1 * order1 + counts2 * order2) / (counts1 + counts2);
  }
  i--;
  nodecounts[i] = 0;
  for (; i >= 0; i--) {
    i1 = tree[i]!.left;
    i2 = tree[i]!.right;
    counts1 = i1 < 0 ? nodecounts[-i1 - 1]! : 1;
    index = nodecounts[i]!;
    if (i1 >= 0) indices[index] = i1;
    else nodecounts[-i1 - 1] = index;
    index += counts1;
    if (i2 >= 0) indices[index] = i2;
    else nodecounts[-i2 - 1] = index;
  }
}
