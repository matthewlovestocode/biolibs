/** `Record`: a gene-expression data set in Cluster 3.0's tab-delimited format, read and clustered. */
import { pyFloat, ValueError } from "@biolibs/core";
import * as api from "./api.js";
import { saveRecord } from "./save.js";
import type { Tree } from "./tree.js";

/** What a record can be read from: a file's whole text, or its lines. */
export type RecordSource = string | Iterable<string>;

/** Strip carriage returns and newlines from both ends: Python's `line.strip("\r\n")`. */
const stripEol = (line: string): string => line.replace(/^[\r\n]+/, "").replace(/[\r\n]+$/, "");

/** The lines of a source as Python's text mode gives them: any of `\n`, `\r\n`, `\r` ends a line. */
function* linesOf(source: RecordSource): Generator<string> {
  if (typeof source !== "string") { yield* source; return; }
  const parts = source.split(/\r\n|\r|\n/);
  if (parts[parts.length - 1] === "") parts.pop();
  yield* parts;
}

/**
 * A data set as Cluster 3.0 stores it: a matrix of genes (rows) by experiments (columns), with names,
 * weights and display orders for both.
 *
 * Fields the file does not have stay `null`.
 */
export class Record {
  /** The data: a row for each gene; a missing value is 0 here and 0 in `mask`. */
  data: number[][] | null = null;
  /** Which data are present; `null` if none is missing. */
  mask: number[][] | null = null;
  /** Each gene's identifier: the file's first column. */
  geneid: string[] | null = null;
  /** Each gene's description: the `NAME` column. */
  genename: string[] | null = null;
  /** Each gene's weight: the `GWEIGHT` column. */
  gweight: number[] | null = null;
  /** Each gene's preferred position in the output: the `GORDER` column. */
  gorder: number[] | null = null;
  /** Each experiment's name: the header's remaining columns. */
  expid: string[] | null = null;
  /** Each experiment's weight: the `EWEIGHT` row. */
  eweight: number[] | null = null;
  /** Each experiment's preferred position: the `EORDER` row. */
  eorder: number[] | null = null;
  /** What the first column is called: the header's first word. */
  uniqid: string | null = null;

  /**
   * @param source - The file's text or lines; leave out for an empty record to fill in by hand.
   * @throws ValueError `Line with 3 columns found (expected 5)`, or `could not convert string to float: 'x'`.
   */
  constructor(source?: RecordSource | null) {
    if (source === undefined || source === null) return;
    const lines = linesOf(source)[Symbol.iterator]();
    const first = lines.next();
    let line = stripEol(first.done ? "" : first.value).split("\t");
    let n = line.length;
    this.uniqid = line[0]!;
    this.expid = [];
    const cols = new Map<number, string>([[0, "GENEID"]]);
    for (const word of line.slice(1)) {
      if (word === "NAME") { cols.set(line.indexOf(word), word); this.genename = []; }
      else if (word === "GWEIGHT") { cols.set(line.indexOf(word), word); this.gweight = []; }
      else if (word === "GORDER") { cols.set(line.indexOf(word), word); this.gorder = []; }
      else this.expid.push(word);
    }
    this.geneid = [];
    this.data = [];
    const mask: number[][] = [];
    let needmask = false;
    for (let step = lines.next(); !step.done; step = lines.next()) {
      line = stripEol(step.value).split("\t");
      if (line.length !== n) throw new ValueError(`Line with ${line.length} columns found (expected ${n})`);
      if (line[0] === "EWEIGHT") { this.eweight = line.slice(Math.max(...cols.keys()) + 1).map(pyFloat); continue; }
      if (line[0] === "EORDER") { this.eorder = line.slice(Math.max(...cols.keys()) + 1).map(pyFloat); continue; }
      const rowdata: number[] = [];
      const rowmask: number[] = [];
      n = line.length;
      for (let i = 0; i < n; i++) {
        const word = line[i]!;
        const col = cols.get(i);
        if (col !== undefined) {
          if (col === "GENEID") this.geneid.push(word);
          if (col === "NAME") this.genename!.push(word);
          if (col === "GWEIGHT") this.gweight!.push(pyFloat(word));
          if (col === "GORDER") this.gorder!.push(pyFloat(word));
          continue;
        }
        if (!word) { rowdata.push(0.0); rowmask.push(0); needmask = true; }
        else { rowdata.push(pyFloat(word)); rowmask.push(1); }
      }
      this.data.push(rowdata);
      mask.push(rowmask);
    }
    this.mask = needmask ? mask : null;
  }

  /** The weights that go with clustering genes (the experiments') or, transposed, experiments (the genes'). */
  #weight(transpose: boolean | undefined): number[] | null {
    return transpose ? this.gweight : this.eweight;
  }

  /**
   * Hierarchical clustering of the genes (of the experiments, with `transpose`).
   *
   * @param options - `transpose`, `method` and `dist`, as for the function {@link api.treecluster}.
   */
  treecluster(options: Pick<api.TreeclusterOptions, "transpose" | "method" | "dist"> = {}): Tree {
    return api.treecluster(this.data, { ...options, mask: this.mask, weight: this.#weight(options.transpose) });
  }

  /**
   * k-means or k-medians clustering of the genes (of the experiments, with `transpose`).
   *
   * @param options - As for the function {@link api.kcluster}, without the mask and weights.
   */
  kcluster(options: Omit<api.KclusterOptions, "mask" | "weight"> = {}): [clusterid: number[], error: number, nfound: number] {
    return api.kcluster(this.data!, { ...options, mask: this.mask, weight: this.#weight(options.transpose) });
  }

  /**
   * A self-organising map of the genes (of the experiments, with `transpose`).
   *
   * @param options - As for the function {@link api.somcluster}, without the mask and weights.
   */
  somcluster(options: Omit<api.SomclusterOptions, "mask" | "weight"> = {}): [clusterid: number[][], celldata: number[][][]] {
    return api.somcluster(this.data!, { ...options, mask: this.mask, weight: this.#weight(options.transpose) });
  }

  /**
   * The centre of each cluster of genes (of experiments, with `transpose`).
   *
   * @param options - `clusterid`, `method` and `transpose`.
   */
  clustercentroids(options: Omit<api.ClustercentroidsOptions, "mask"> = {}): [cdata: number[][], cmask: number[][]] {
    return api.clustercentroids(this.data!, { ...options, mask: this.mask });
  }

  /**
   * The distance between two clusters of genes (of experiments, with `transpose`).
   *
   * @param options - As for the function {@link api.clusterdistance}; both clusters are item 0 by default.
   */
  clusterdistance(options: Omit<api.ClusterdistanceOptions, "mask" | "weight"> = {}): number {
    return api.clusterdistance(this.data!, { index1: 0, index2: 0, ...options, mask: this.mask, weight: this.#weight(options.transpose) });
  }

  /**
   * The distances between the genes (the experiments, with `transpose`).
   *
   * @param options - `transpose` and `dist`.
   */
  distancematrix(options: Pick<api.DataOptions, "transpose" | "dist"> = {}): number[][] {
    return api.distancematrix(this.data!, { ...options, mask: this.mask, weight: this.#weight(options.transpose) });
  }

  /**
   * The files Cluster 3.0 and Java TreeView read, for this record and a clustering of it.
   *
   * Biopython writes the files; here they are returned, as a map from file name to text in the order
   * Biopython writes them, for the caller to write.
   *
   * @param jobname - What the file names start with.
   * @param geneclusters - A clustering of the genes: a `Tree` (giving a `.gtr` file) or cluster numbers
   * (a `.kgg` file).
   * @param expclusters - The same for the experiments (`.atr`, `.kag`).
   * @returns The files, the `.cdt` data file last.
   * @throws ValueError if one clustering is a tree and the other is not.
   */
  save(jobname: string, geneclusters: Tree | ArrayLike<number> | null = null, expclusters: Tree | ArrayLike<number> | null = null): Map<string, string> {
    return saveRecord(this, jobname, geneclusters, expclusters);
  }
}

/**
 * Read a data file in Cluster 3.0's format.
 *
 * @param source - The file's text or lines.
 */
export function read(source: RecordSource): Record {
  return new Record(source);
}
