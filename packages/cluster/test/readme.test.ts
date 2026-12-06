/**
 * Runs every code block in this package's README, so the published examples cannot drift.
 *
 * Each `it` mirrors one section; the assertions are the outputs the README prints as comments.
 */
import { clustercentroids, clusterdistance, distancematrix, kcluster, kmedoids, Node, pca, read, seed, somcluster, Tree, treecluster } from "@biolibs/cluster";
import { describe, expect, it } from "vitest";

const data = [[1.0, 2.0], [1.2, 2.1], [8.0, 9.0], [8.2, 9.3], [4.0, 0.5]];

describe("the README's examples", () => {
  it("Distances", () => {
    const d = distancematrix(data);
    expect(d[1]).toEqual([0.024999999999999998]);
    expect(d[2]).toEqual([49, 46.925]);
    expect(distancematrix(data, { dist: "b", weight: [2, 1] })[2]).toEqual([7, 6.833333333333333]);
    expect(distancematrix([[1, 2, 3], [3, 2, 1]], { mask: [[1, 1, 0], [1, 1, 1]] })).toEqual([[], [2]]);
  });

  it("Hierarchical clustering", () => {
    const tree = treecluster(data);
    expect(String(tree)).toBe("(1, 0): 0.025\n(3, 2): 0.065\n(4, -1): 5.625\n(-2, -3): 52.565");
    expect(tree.length).toBe(4);
    expect(tree.cut(2)).toEqual([1, 1, 0, 0, 1]);
    expect(tree.cut(3)).toEqual([2, 2, 0, 0, 1]);
    expect(tree.sort([5, 4, 3, 2, 1])).toEqual([3, 2, 4, 1, 0]);
    expect(String(tree.get(-1))).toBe("(-2, -3): 52.565");

    const d = [[], [0.025], [49, 46.925], [52.565, 50.42, 0.065], [5.625, 5.2, 44.125, 47.54]];
    expect(String(treecluster(null, { distancematrix: d, method: "a" }).get(2))).toBe("(4, -1): 5.4125");
    expect(String(new Tree([new Node(0, 1, 0.5), new Node(-1, 2, 1.5)]))).toBe("(0, 1): 0.5\n(-1, 2): 1.5");
  });

  it("k-means, k-medians and k-medoids", () => {
    seed([1, 2]);
    const [clusterid, error, nfound] = kcluster(data, { nclusters: 2, npass: 10 });
    expect(clusterid).toEqual([0, 0, 1, 1, 0]);
    expect(error).toBe(3.649166666666667);
    expect(nfound).toBe(10);
    expect(kcluster(data, { nclusters: 2, initialid: [0, 0, 0, 1, 1] })[0]).toEqual([0, 0, 1, 1, 0]);

    seed([1, 2]);
    expect(kmedoids(distancematrix(data), { nclusters: 2, npass: 10 })[0]).toEqual([1, 1, 2, 2, 1]);

    const [cdata] = clustercentroids(data, { clusterid: [0, 0, 1, 1, 0] });
    expect(cdata).toEqual([[2.066666666666667, 1.5333333333333332], [8.1, 9.15]]);
    expect(clusterdistance(data, { index1: [0, 1], index2: [2, 3], method: "s" })).toBe(46.925);
  });

  it("Self-organising maps and principal components", () => {
    seed([1, 2]);
    const [cells, celldata] = somcluster(data, { nxgrid: 2, nygrid: 1, niter: 100 });
    expect(cells).toEqual([[1, 0], [1, 0], [1, 0], [1, 0], [0, 0]]);
    expect(celldata.length).toBe(2);

    const [columnmean, coordinates, pc, eigenvalues] = pca([[1, 2], [2, 4.1], [3, 5.9], [4, 8]]);
    expect(columnmean).toEqual([2.5, 5]);
    expect(eigenvalues[0]).toBe(4.961486056866513);
    expect(pc.length).toBe(2);
    expect(coordinates.length).toBe(4);
    // columnmean + coordinates x pc gives the data back.
    const back = coordinates.map((row) => columnmean.map((m, j) => m + row.reduce((s, c, k) => s + c * pc[k]![j]!, 0)));
    back.flat().forEach((v, i) => expect(v).toBeCloseTo([1, 2, 2, 4.1, 3, 5.9, 4, 8][i]!, 12));
  });

  it("Data files", () => {
    const record = read("GENE\tNAME\tA\tB\tC\ng1\tfirst\t1.0\t2.0\t3.0\ng2\tsecond\t1.1\t\t3.2\ng3\tthird\t9.0\t8.0\t7.0\n");
    expect(record.geneid).toEqual(["g1", "g2", "g3"]);
    expect(record.expid).toEqual(["A", "B", "C"]);
    expect(record.data).toEqual([[1, 2, 3], [1.1, 0, 3.2], [9, 8, 7]]);
    expect(record.mask).toEqual([[1, 1, 1], [1, 0, 1], [1, 1, 1]]);

    const tree = record.treecluster();
    expect(String(tree)).toBe("(1, 0): 0.025\n(2, -1): 38.6667");
    const files = record.save("job", tree);
    expect([...files.keys()]).toEqual(["job.gtr", "job.cdt"]);
    expect(files.get("job.gtr")).toBe("NODE1X\tGENE0X\tGENE1X\t0.975\nNODE2X\tNODE1X\tGENE2X\t-37.666666666666664\n");
    expect([...record.save("job", [0, 0, 1]).keys()]).toEqual(["job_K_G2.kgg", "job_K_G2.cdt"]);
  });
});
