# @biolibs/cluster

Cluster analysis — k-means, k-medians, k-medoids, hierarchical clustering, self-organising maps and
principal components — computed the way Biopython's `Bio.Cluster` and the C Clustering Library beneath it
compute them.

- **Eight distance measures**, missing values through a mask, and weights, by rows or by columns
- **`Tree`** for a hierarchical clustering: cut it into clusters, order it for a dendrogram, scale it
- **`Record`** reads Cluster 3.0's tab-delimited data files and gives the `.cdt`, `.gtr`, `.atr`, `.kgg` and
  `.kag` files that Cluster 3.0 and Java TreeView read
- **Repeatable random starts**: `seed` sets the random number generator's state, which Biopython cannot do
- **Biopython's errors**, with its messages, for arguments it refuses
- **One dependency**, `@biolibs/core`; nothing from Node or the browser

## What is verified

A generator calls the real Biopython on made-up matrices — with and without missing values and weights, by
rows and by columns, with every distance measure and method — and on hand-made trees and data files, and
records what came back or the exception raised. The tests replay all of it.

For the functions that start from random numbers (`kcluster`, `kmedoids`, `somcluster`), the generator sets
the C library's generator to a known state before each call and reads it back afterwards. The port starts
from the same state, must give the same clustering, and must leave its generator in the same state.

| Upstream module | Items at parity | Checklist |
|---|---|---|
| `Bio.Cluster` | **26 / 26** | [Bio.Cluster.md](../../docs/parity/Bio.Cluster.md) |

Against Biopython 1.88: **1,404 calls** (109 of them raising), **14 hand-made trees** and **17 data files**.
Cluster assignments, trees, orders, written files and the generator's state are compared exactly; floating
point results to a relative 1e-12, for the reason given under [Differences](#differences).

## Install

```sh
npm install @biolibs/cluster
```

## Distances

A matrix is rows of numbers. Python's keyword arguments are an options object.

```ts
import { distancematrix } from "@biolibs/cluster";

const data = [[1.0, 2.0], [1.2, 2.1], [8.0, 9.0], [8.2, 9.3], [4.0, 0.5]];

const d = distancematrix(data);         // row i: the distances from item i to items 0..i-1
d[1];                                   // [0.024999999999999998]
d[2];                                   // [49, 46.925]

distancematrix(data, { dist: "b", weight: [2, 1] })[2];   // [7, 6.833333333333333]

// A mask marks missing values with 0; only entries present in both rows are compared.
distancematrix([[1, 2, 3], [3, 2, 1]], { mask: [[1, 1, 0], [1, 1, 1]] });   // [[], [2]]
```

`dist` is one letter: `e` Euclidean (the mean squared difference; the default), `b` city-block,
`c` correlation, `a` absolute correlation, `u` uncentered correlation, `x` absolute uncentered correlation,
`s` Spearman's rank correlation, `k` Kendall's tau. `transpose: true` works on the columns instead.

## Hierarchical clustering

```ts
import { Node, Tree, treecluster } from "@biolibs/cluster";

const data = [[1.0, 2.0], [1.2, 2.1], [8.0, 9.0], [8.2, 9.3], [4.0, 0.5]];

const tree = treecluster(data);         // complete linkage; method: "s", "m", "a" or "c"
String(tree);                           // "(1, 0): 0.025\n(3, 2): 0.065\n(4, -1): 5.625\n(-2, -3): 52.565"
tree.length;                            // 4 nodes over 5 items
tree.cut(2);                            // [1, 1, 0, 0, 1]
tree.cut(3);                            // [2, 2, 0, 0, 1]
tree.sort([5, 4, 3, 2, 1]);             // [3, 2, 4, 1, 0], the items left to right
String(tree.get(-1));                   // "(-2, -3): 52.565"

// From distances instead of data:
const d = [[], [0.025], [49, 46.925], [52.565, 50.42, 0.065], [5.625, 5.2, 44.125, 47.54]];
String(treecluster(null, { distancematrix: d, method: "a" }).get(2));   // "(4, -1): 5.4125"

// Or by hand: a member is an item's index, or -(i + 1) for node i.
String(new Tree([new Node(0, 1, 0.5), new Node(-1, 2, 1.5)]));          // "(0, 1): 0.5\n(-1, 2): 1.5"
```

## k-means, k-medians and k-medoids

```ts
import { clustercentroids, clusterdistance, distancematrix, kcluster, kmedoids, seed } from "@biolibs/cluster";

const data = [[1.0, 2.0], [1.2, 2.1], [8.0, 9.0], [8.2, 9.3], [4.0, 0.5]];

seed([1, 2]);                           // any two positive integers: makes the random starts repeatable
const [clusterid, error, nfound] = kcluster(data, { nclusters: 2, npass: 10 });
clusterid;                              // [0, 0, 1, 1, 0]
error;                                  // 3.649166666666667
nfound;                                 // 10: every pass found this solution

// Start from an assignment instead of at random:
kcluster(data, { nclusters: 2, initialid: [0, 0, 0, 1, 1] })[0];        // [0, 0, 1, 1, 0]

// k-medoids works from distances and names each cluster by the item at its centre.
seed([1, 2]);
kmedoids(distancematrix(data), { nclusters: 2, npass: 10 })[0];         // [1, 1, 2, 2, 1]

const [cdata] = clustercentroids(data, { clusterid: [0, 0, 1, 1, 0] });
cdata;                                  // [[2.066666666666667, 1.5333333333333332], [8.1, 9.15]]
clusterdistance(data, { index1: [0, 1], index2: [2, 3], method: "s" }); // 46.925, the closest pair
```

## Self-organising maps and principal components

```ts
import { pca, seed, somcluster } from "@biolibs/cluster";

const data = [[1.0, 2.0], [1.2, 2.1], [8.0, 9.0], [8.2, 9.3], [4.0, 0.5]];

seed([1, 2]);
const [cells, celldata] = somcluster(data, { nxgrid: 2, nygrid: 1, niter: 100 });
cells;                                  // [[1, 0], [1, 0], [1, 0], [1, 0], [0, 0]], each item's grid cell
celldata.length;                        // 2: celldata[ix][iy] is a cell's vector

const [columnmean, coordinates, pc, eigenvalues] = pca([[1, 2], [2, 4.1], [3, 5.9], [4, 8]]);
columnmean;                             // [2.5, 5]
eigenvalues[0];                         // 4.961486056866513
pc.length;                              // 2 components; columnmean + coordinates x pc gives the data back
coordinates.length;                     // 4
```

## Data files

```ts
import { read } from "@biolibs/cluster";

const record = read("GENE\tNAME\tA\tB\tC\ng1\tfirst\t1.0\t2.0\t3.0\ng2\tsecond\t1.1\t\t3.2\ng3\tthird\t9.0\t8.0\t7.0\n");
record.geneid;                          // ["g1", "g2", "g3"]
record.expid;                           // ["A", "B", "C"]
record.data;                            // [[1, 2, 3], [1.1, 0, 3.2], [9, 8, 7]]
record.mask;                            // [[1, 1, 1], [1, 0, 1], [1, 1, 1]], the empty cell is missing

const tree = record.treecluster();
String(tree);                           // "(1, 0): 0.025\n(2, -1): 38.6667"

// Biopython writes files; here they come back as a map from file name to text.
const files = record.save("job", tree);
[...files.keys()];                      // ["job.gtr", "job.cdt"]
files.get("job.gtr");                   // "NODE1X\tGENE0X\tGENE1X\t0.975\nNODE2X\tNODE1X\tGENE2X\t-37.666666666666664\n"

[...record.save("job", [0, 0, 1]).keys()];                              // ["job_K_G2.kgg", "job_K_G2.cdt"]
```

## Differences

- **The last bit of a float.** Biopython's extension is compiled C, and on Apple silicon and other machines
  with fused multiply-add the compiler uses it; JavaScript has no such operation. Distances, centroids and
  eigenvalues therefore agree with Biopython to about 15 significant digits, not always to the last bit.
  Where a result hangs on such a bit it can differ: a correlation between vectors with only two values in
  common or with no variance (its denominator is zero apart from rounding), two candidate clusters at
  distances that differ only by rounding, the sign of a principal component, or the direction of a
  component whose eigenvalue is zero.
- **Tied distances in single linkage.** The C library orders the joins with `qsort`, which leaves equal
  distances in an order that depends on the C library. Here they keep the order they were found in.
- **Random numbers.** The algorithm is the C library's and, from the same state, gives the same numbers.
  Biopython seeds it from the clock; so does this package until `seed` is called.
- **Distance matrices are never written to.** Biopython overwrites a NumPy distance matrix passed to
  `treecluster`; this package works on a copy.
- **`kmedoids` on a flattened distance matrix** returns one cluster number per item. Biopython returns an
  array as long as the flattened matrix, whose entries past the items were never set.
- **`somcluster` with one item** returns zeros for the cells; Biopython returns memory it never wrote to.
- **`Tree`** is indexed with `get(i)` and copied with `nodes()` (Python's `tree[:]`); other slices are
  `tree.nodes().slice(...)`.
- **`Record.save`** returns the files instead of writing them, and throws where Biopython would loop for
  ever (cluster numbers that leave an item out). `numpy.argsort` does not promise an order for equal
  `GORDER` or `EORDER` values; here they keep the file's order.
- A matrix whose rows differ in length is refused as `data should be 2-dimensional`; NumPy words that
  differently.
