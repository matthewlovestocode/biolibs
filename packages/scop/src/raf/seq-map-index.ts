/**
 * A RAF file indexed for reading one sequence map without parsing the rest, ported from
 * `Bio.SCOP.Raf.SeqMapIndex`.
 */
import { KeyError } from "@biolibs/core";
import { lineAt, lineOffsets } from "../lines.js";
import { Residues } from "../residues.js";
import { SeqMap } from "./seq-map.js";

/**
 * A RAF file indexed by PDB id and chain id, for reading one record without parsing the rest.
 *
 * The key is the two run together, e.g. `"2drcA"`, `"155c_"`; RAF writes a blank chain id as an
 * underscore. Biopython's version is a dictionary of byte offsets into a file it reopens for every
 * lookup; this one holds the text and the same offsets, in {@link positions}.
 *
 * @example
 * ```ts
 * const index = new SeqMapIndex(rafText);
 * index.get("101m_").pdbid;             // "101m"
 * index.getSeqMap("101m A:1-5").res;    // just those five residues
 * ```
 */
export class SeqMapIndex {
  /** Where each record starts, in bytes from the beginning of the file. */
  readonly positions = new Map<string, number>();

  /** The file's text, kept so that a lookup can read the line again. */
  private readonly text: string;

  /**
   * Index a RAF file.
   *
   * @param text - The file's text. The key of each line is its first five characters, taken as they
   * are: the file is not parsed while it is indexed.
   */
  constructor(text: string) {
    this.text = text;
    for (const [line, position] of lineOffsets(text)) this.positions.set(line.slice(0, 5), position);
  }

  /**
   * Look a record up by PDB id and chain id.
   *
   * @param key - The two run together, e.g. `"101m_"`.
   * @returns The sequence map, parsed afresh from the line.
   * @throws {@link KeyError} if the file has no such record.
   */
  get(key: string): SeqMap {
    const position = this.positions.get(key);
    if (position === undefined) throw new KeyError(key);
    return new SeqMap(lineAt(this.text, position));
  }

  /** Whether the file holds this record. @param key - The key to look for. @returns `true` if it does. */
  has(key: string): boolean {
    return this.positions.has(key);
  }

  /** The number of records indexed. */
  get size(): number {
    return this.positions.size;
  }

  /** The keys, in the order the file lists them. @yields Each key. */
  *[Symbol.iterator](): Generator<string> {
    yield* this.positions.keys();
  }

  /**
   * The sequence map for a collection of residues: each fragment looked up, cut down to the residues
   * it names, and the fragments glued together.
   *
   * @param residues - A {@link Residues}, or a domain definition to read as one.
   * @returns The sequence map for those residues, or `null` if there were no fragments at all to map.
   * @throws {@link KeyError} if a fragment's chain is not in the file, or a residue it names is not in
   * that chain. @throws {@link TypeError} if two fragments come from different proteins.
   * @example
   * ```ts
   * index.getSeqMap(new Residues("1bba A:10-20,B:"));
   * ```
   */
  getSeqMap(residues: Residues | string): SeqMap | null {
    const res = typeof residues === "string" ? new Residues(residues) : residues;

    const pdbid = res.pdbid;
    let frags = res.fragments;
    if (frags.length === 0) frags = [["_", "", ""]]; // All residues of unnamed chain

    let seqMap: SeqMap | null = null;
    for (const frag of frags) {
      let chainid = frag[0];
      if (chainid === "" || chainid === "-" || chainid === " " || chainid === "_") chainid = "_";
      const id = pdbid + chainid;

      let sm = this.get(id);

      // Cut out fragment of interest
      let start = 0;
      let end = sm.res.length;
      if (frag[1]) start = sm.index(frag[1], chainid);
      if (frag[2]) end = sm.index(frag[2], chainid) + 1;

      sm = sm.slice(start, end);

      if (seqMap === null) seqMap = sm;
      else seqMap = seqMap.add(sm);
    }

    return seqMap;
  }
}
