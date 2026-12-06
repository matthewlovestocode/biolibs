# @biolibs/cluster

A TypeScript port of Biopython's `Bio.Cluster` and of the C Clustering Library it wraps: k-means, k-medians and k-medoids, hierarchical clustering, self-organising maps, principal component analysis, and Cluster 3.0's data files. **All 26 items** are at parity, verified against Biopython 1.88 on **1,404 recorded calls**, 14 hand-made trees and 17 data files.

```ts
import { kcluster, treecluster } from "@biolibs/cluster";

const [clusterid, error, nfound] = kcluster(data, { nclusters: 3, npass: 20 });   // Python: kcluster(data, nclusters=3, npass=20)
const tree = treecluster(data, { method: "a", dist: "c" });
tree.cut(3);
```

## How it is checked

`reference/golden/gen_cluster_cases.py` calls every function of `Bio.Cluster` on small made-up matrices: with and without a mask and weights, by rows and by columns, with each of the eight distance measures and each method. Every tree `treecluster` gives is printed, cut into every number of clusters, sorted with and without an order, indexed and scaled. Trees are also made by hand, good and bad. Data files — whole, damaged, with each optional column and row — are read, clustered and saved, and the files `save` wrote are recorded. A list of calls with arguments Biopython refuses records each exception's class and message.

**Random numbers.** `kcluster`, `kmedoids` and `somcluster` start from random numbers, and the C library seeds its generator from the clock with no function to set it. The generator's two state words are static variables in the extension module, so the generator script sets them in the loaded library's memory before each call and reads them back after it. The replay sets the port's generator to the same state with `seed`, and checks the clustering and the state the generator was left in. That pins not just the results but the number of random numbers each algorithm draws.

**Floating point.** The extension in `reference/.venv` is arm64 and compiled with fused multiply-add, which computes `a*b + c` with one rounding where JavaScript makes two. The two therefore disagree in the last bit of many results. The replay compares floats to a relative 1e-12 and everything discrete — assignments, trees, orders, file text, generator state — exactly. Results that hang on a last bit cannot be compared at all, so the generator avoids making them: its masks leave every row and column at least four values (a correlation over two values is ±1 by construction, and what is computed is rounding noise around it), it uses weights that are exact in binary with the rank measures and the integer matrices (so that tied distances are computed exactly equal and the tie is broken the same way), and it does not ask for single linkage where distances tie. The replay compares a principal component analysis up to the sign of each component, and skips the direction of components whose eigenvalue is zero. Regenerating the cases from fourteen other random seeds gave the same agreement.

## How it works

The C library is translated function for function, keeping its loop order and the order of its floating-point operations:

- `metrics.ts`: the eight distance measures. A distance is between one row (or column) of one matrix and one of another, over the entries present in both.
- `kcluster.ts`: k-means and k-medians (one loop, differing in how a centre is found), k-medoids, and the distance matrix. `centroids.ts` finds the centres.
- `hierarchy.ts`: single linkage by SLINK, complete and average linkage on a distance matrix, centroid linkage on the data; `cuttree` and `sorttree`.
- `som.ts`, `clusterdistance.ts`, `pca.ts` and `svd.ts` (a translation of EISPACK's `svd`).
- `random.ts`: L'Ecuyer's combined generator, the BTPE binomial sampler, and the random first assignment.
- `sort.ts`: the library's own index sort, whose pivot generator keeps its state between sorts; and the weighted ranks.

On top of it, `api.ts` is Biopython's Python layer and the extension's argument handling: `check.ts` has the checks, each with Biopython's message and in Biopython's order. `tree.ts` has `Node` and `Tree`; `record.ts` and `save.ts` have `Record`.

Some behaviour is the C library's and is kept because the cases record it:

- `spearman` reads the weights by position among the entries present in both vectors, so with missing values the weights land on the wrong entries.
- A self-organising map over columns (`transpose`) trains every item against cell (0, 0): the search for the closest cell compares the same cell each time.
- `Tree.scale` starts its search for the largest distance from the smallest positive double, so a tree whose distances are all zero or negative is divided by that.
- `treecluster` on a single item raises `MemoryError`.
- `Record` finds the `NAME`, `GWEIGHT` and `GORDER` columns by the first place each word appears in the header, so a file with two such columns treats the second as data.

## Not covered

Everything `Bio.Cluster` exports is ported. Three things differ by design: `Record.save` returns the files' text instead of writing files; a distance matrix given to `treecluster` is copied, not overwritten; and `seed` exists. See the package README for the full list of differences, including where Biopython's own result depends on the machine.
