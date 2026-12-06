/** Writing a `Record` and its clustering as the files Cluster 3.0 and Java TreeView read (`Record.save`). */
import { IndexError, pyFloatRepr, pyFormatFixed, RuntimeError, ValueError } from "@biolibs/core";
import type { Record } from "./record.js";
import { Tree } from "./tree.js";

/** A clustering as `save` accepts it. */
type Clusters = Tree | ArrayLike<number> | null;

/**
 * The positions of `order`'s values from smallest to largest: `numpy.argsort`, NaN last. Equal values keep
 * their order here; numpy does not promise that.
 */
function argsort(order: ArrayLike<number>): number[] {
  const index = Array.from({ length: order.length }, (_, i) => i);
  const key = (i: number): number => (Number.isNaN(order[i]!) ? Infinity : order[i]!);
  return index.sort((a, b) => (Number.isNaN(order[a]!) ? 1 : 0) - (Number.isNaN(order[b]!) ? 1 : 0) || key(a) - key(b) || 0);
}

/** Item `i` of a list, as Python reads it: an index past the end is an error. */
function item<T>(list: readonly T[], i: number): T {
  if (i >= list.length || i < -list.length) throw new IndexError("list index out of range");
  return list[i < 0 ? i + list.length : i]!;
}

/** `[0, 1, ..., n-1]`. */
const arange = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

/** The largest of a non-empty list. */
const maxOf = (v: ArrayLike<number>): number => {
  if (v.length === 0) throw new ValueError("max() iterable argument is empty");
  let m = v[0]!;
  for (let i = 1; i < v.length; i++) if (v[i]! > m) m = v[i]!;
  return m;
};

/** A `.gtr` or `.atr` file: the tree's nodes with their similarity (1 - distance). Sorts the tree. */
function saveTree(tree: Tree, order: ArrayLike<number>, transpose: boolean): [text: string, index: number[]] {
  const keyword = transpose ? "ARRY" : "GENE";
  const index = tree.sort(order);
  const nnodes = tree.length;
  const nodes = tree.nodes();
  const nodeID: string[] = new Array<string>(nnodes).fill("");
  const nodedist = nodes.map((node) => node.distance);
  let out = "";
  for (let nodeindex = 0; nodeindex < nnodes; nodeindex++) {
    nodeID[nodeindex] = `NODE${nodeindex + 1}X`;
    out += nodeID[nodeindex] + "\t";
    for (const member of [nodes[nodeindex]!.left, nodes[nodeindex]!.right]) {
      if (member < 0) {
        const i = -member - 1;
        out += nodeID[i] + "\t";
        if (nodedist[i]! > nodedist[nodeindex]!) nodedist[nodeindex] = nodedist[i]!;
      } else out += `${keyword}${member}X\t`;
    }
    out += pyFloatRepr(1.0 - nodedist[nodeindex]!) + "\n";
  }
  return [out, index];
}

/** A `.kgg` or `.kag` file: each item's name and cluster, cluster by cluster. */
function saveKmeans(record: Record, clusterids: ArrayLike<number>, order: ArrayLike<number>, transpose: boolean): [text: string, index: number[]] {
  const label = transpose ? "ARRAY" : record.uniqid!;
  const names = transpose ? record.expid! : record.geneid!;
  let out = label + "\tGROUP\n";
  const index = argsort(order);
  const n = names.length;
  const sortedindex = new Array<number>(n).fill(0);
  let counter = 0;
  let cluster = 0;
  const last = maxOf(clusterids);
  while (counter < n) {
    // Biopython would go on counting clusters for ever looking for the items it has not placed.
    if (cluster > last) throw new RuntimeError("clusterids does not assign every item to a cluster numbered from 0");
    for (const j of index) {
      if (clusterids[j] === cluster) {
        out += `${names[j]}\t${cluster}\n`;
        sortedindex[counter] = j;
        counter += 1;
      }
    }
    cluster += 1;
  }
  return [out, sortedindex];
}

/** The `.cdt` file: the data, with rows and columns in the order of the clustering. */
function saveData(record: Record, gid: boolean, aid: boolean, geneindex: number[], expindex: number[], ngenes: number, nexps: number): string {
  const genename = record.genename === null ? record.geneid! : record.genename;
  const data = record.data!;
  const mask = record.mask;
  const gweight = record.gweight !== null ? record.gweight : new Array<number>(ngenes).fill(1);
  const eweight = record.eweight !== null ? record.eweight : new Array<number>(nexps).fill(1);
  let out = "";
  if (gid) out += "GID\t";
  out += record.uniqid + "\tNAME\tGWEIGHT";
  for (const j of expindex) out += `\t${item(record.expid!, j)}`;
  out += "\n";
  if (aid) {
    out += "AID";
    if (gid) out += "\t";
    out += "\t\t";
    for (const j of expindex) out += `\tARRY${j}X`;
    out += "\n";
  }
  out += "EWEIGHT";
  if (gid) out += "\t";
  out += "\t\t";
  for (const j of expindex) out += `\t${pyFormatFixed(item(eweight, j), 6)}`;
  out += "\n";
  for (const i of geneindex) {
    if (gid) out += `GENE${i}X\t`;
    out += `${item(record.geneid!, i)}\t${item(genename, i)}\t${pyFormatFixed(item(gweight, i), 6)}`;
    for (const j of expindex) {
      out += "\t";
      if (mask === null || mask[i]![j]) out += pyFloatRepr(data[i]![j]!);
    }
    out += "\n";
  }
  return out;
}

/**
 * The files for a record and its clustering; see `Record.save`.
 *
 * @returns File name to text, in the order Biopython writes the files.
 */
export function saveRecord(record: Record, jobname: string, geneclusters: Clusters, expclusters: Clusters): Map<string, string> {
  const data = record.data;
  if (data === null) throw new ValueError("not enough values to unpack (expected 2, got 0)");
  if (data.length === 0) throw new ValueError("not enough values to unpack (expected 2, got 1)");
  const ngenes = data.length, nexps = data[0]!.length;
  const gorder = record.gorder === null ? arange(ngenes) : record.gorder;
  const eorder = record.eorder === null ? arange(nexps) : record.eorder;
  if (geneclusters !== null && expclusters !== null && geneclusters instanceof Tree !== expclusters instanceof Tree) {
    throw new ValueError("found one k-means and one hierarchical clustering solution in geneclusters and expclusters");
  }
  const files = new Map<string, string>();
  let gid = false, aid = false;
  let filename = jobname;
  let postfix = "";
  let geneindex: number[], expindex: number[];
  if (geneclusters instanceof Tree) {
    const [text, index] = saveTree(geneclusters, gorder, false);
    files.set(jobname + ".gtr", text);
    geneindex = index;
    gid = true;
  } else if (geneclusters !== null) {
    filename = jobname + "_K";
    const k = maxOf(geneclusters) + 1;
    const [text, index] = saveKmeans(record, geneclusters, gorder, false);
    files.set(`${jobname}_K_G${k}.kgg`, text);
    geneindex = index;
    postfix = `_G${k}`;
  } else geneindex = argsort(gorder);
  if (expclusters instanceof Tree) {
    const [text, index] = saveTree(expclusters, eorder, true);
    files.set(jobname + ".atr", text);
    expindex = index;
    aid = true;
  } else if (expclusters !== null) {
    filename = jobname + "_K";
    const k = maxOf(expclusters) + 1;
    const [text, index] = saveKmeans(record, expclusters, eorder, true);
    files.set(`${jobname}_K_A${k}.kag`, text);
    expindex = index;
    postfix += `_A${k}`;
  } else expindex = argsort(eorder);
  filename = filename + postfix;
  files.set(filename + ".cdt", saveData(record, gid, aid, geneindex, expindex, ngenes, nexps));
  return files;
}
