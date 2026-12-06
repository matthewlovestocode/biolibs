/**
 * @packageDocumentation
 * `@biolibs/cluster`: cluster analysis, ported from Biopython's `Bio.Cluster` and the C Clustering Library
 * underneath it.
 *
 * The functions take a matrix as rows of numbers, with an optional mask for missing values, and Python's
 * keyword arguments as an options object. Results that involve random numbers can be repeated by setting
 * the generator's state with `seed`, which Biopython cannot do.
 *
 * The Python layer:
 *
 * - `api.ts`: `kcluster`, `kmedoids`, `treecluster`, `somcluster`, `clusterdistance`, `clustercentroids`,
 *   `distancematrix`, `pca`
 * - `tree.ts`: `Node` and `Tree`, a hierarchical clustering and its `cut`, `sort` and `scale`
 * - `record.ts`: `Record` and `read`, a data set in Cluster 3.0's file format
 * - `save.ts`: the `.cdt`, `.gtr`, `.atr`, `.kgg` and `.kag` files `Record.save` gives
 * - `check.ts`: the argument checks, with Biopython's error messages
 *
 * The C library:
 *
 * - `metrics.ts`: the eight distance measures
 * - `kcluster.ts`: k-means, k-medians, k-medoids and the distance matrix
 * - `centroids.ts`: cluster means, medians and medoids
 * - `hierarchy.ts`: the four linkage methods, and cutting and ordering a tree
 * - `som.ts`: self-organising maps
 * - `clusterdistance.ts`: the distance between two clusters
 * - `pca.ts`, `svd.ts`: principal components by singular value decomposition
 * - `random.ts`: the uniform and binomial generators, and `seed`
 * - `sort.ts`, `stats.ts`: the index sort and ranks, mean and median
 *
 * @example
 * ```ts
 * import { kcluster, treecluster } from "@biolibs/cluster";
 *
 * const data = [[1, 2], [1.1, 2.1], [8, 9], [8.2, 9.1]];
 * const [clusterid] = kcluster(data, { nclusters: 2 });   // e.g. [0, 0, 1, 1]
 * const tree = treecluster(data);
 * tree.cut(2);                                            // [0, 0, 1, 1]
 * ```
 */
export { clustercentroids, clusterdistance, distancematrix, kcluster, kmedoids, pca, somcluster, treecluster } from "./api.js";
export type { ClustercentroidsOptions, ClusterdistanceOptions, DataOptions, KclusterOptions, KmedoidsOptions, SomclusterOptions, TreeclusterOptions } from "./api.js";
export type { DistanceLike, MatrixLike } from "./check.js";
export { seed } from "./random.js";
export { read, Record, type RecordSource } from "./record.js";
export { sortSeed } from "./sort.js";
export { Node, Tree } from "./tree.js";
