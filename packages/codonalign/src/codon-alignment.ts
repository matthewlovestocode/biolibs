/** `CodonAlignment`: an alignment whose columns are codons rather than letters. */

import { MultipleSeqAlignment } from "@biolibs/align";
import { RuntimeError, ValueError, warn } from "@biolibs/core";
import { TreeConstruction, type Tree } from "@biolibs/phylo";
import { CodonTable, type PySlice } from "@biolibs/seq";
import { SeqRecord } from "@biolibs/seqrecord";
import { CodonSeq } from "./codon-seq.js";
import { calDnDs } from "./dn-ds.js";

/**
 * An alignment of coding sequences, read three letters at a time.
 *
 * It is a {@link MultipleSeqAlignment} whose every record holds a {@link CodonSeq} and whose length is a
 * whole number of codons, which is what lets it answer questions about selection: {@link
 * CodonAlignment.getDnDsMatrix} compares every pair of rows, and {@link CodonAlignment.getDnDsTree} builds a
 * tree from those distances.
 *
 * @example
 * ```ts
 * const alignment = new CodonAlignment([
 *   new SeqRecord(new CodonSeq("AAAACGTCG"), "Alpha"),
 *   new SeqRecord(new CodonSeq("AAA---TCG"), "Beta"),
 * ]);
 * alignment.getAlnLength();  // 3 codons
 * ```
 */
export class CodonAlignment extends MultipleSeqAlignment {
  /**
   * @param records - The rows; each one's sequence must be a `CodonSeq`.
   * @param name - Accepted and kept unused, as Biopython does.
   * @throws TypeError if any record's sequence is not a `CodonSeq`.
   * @throws {@link ValueError} if the alignment's length is not a multiple of three.
   */
  constructor(records: Iterable<SeqRecord> = [], readonly name: string | null = null) {
    super(records);
    for (const rec of this) {
      if (!(rec.seq instanceof CodonSeq)) throw new TypeError("CodonSeq objects are expected in each SeqRecord in CodonAlignment");
    }
    if (this.getAlignmentLength() % 3 !== 0) throw new ValueError("Alignment length is not a multiple of three (i.e. a whole number of codons)");
  }

  /**
   * The shape and the rows, with the codon count alongside the column count.
   *
   * More than sixty rows are abbreviated to the first eighteen and the last, and each row is cut to sixty
   * columns — twenty codons — so that the whole thing fits a screen.
   *
   * @returns The summary.
   */
  override toString(): string {
    const rows = this.length;
    const lines = [`CodonAlignment with ${rows} rows and ${this.getAlignmentLength()} columns (${this.getAlnLength()} codons)`];
    if (rows <= 60) {
      for (const rec of this) lines.push(this.strLine(rec, 60));
    } else {
      for (let i = 0; i < 18; i++) lines.push(this.strLine(this.at(i), 60));
      lines.push("...");
      lines.push(this.strLine(this.at(rows - 1), 60));
    }
    return lines.join("\n");
  }

  /**
   * Python's `alignment[...]`, with a slice of rows coming back as a `CodonAlignment`.
   *
   * @param row - A row index, or a slice of rows.
   * @param col - A column index or slice, for the double-indexing forms.
   * @returns A record, a letter, a column as text, or an alignment, as the indices ask.
   */
  override get(row: number, col: number): string;
  override get(row: number, col: PySlice): SeqRecord;
  override get(row: PySlice, col: number): string;
  override get(row: PySlice, col: PySlice): MultipleSeqAlignment;
  override get(row: number): SeqRecord;
  override get(row: PySlice): CodonAlignment;
  override get(row: number | PySlice, col?: number | PySlice): SeqRecord | string | MultipleSeqAlignment {
    if (col === undefined && typeof row !== "number") {
      return new CodonAlignment(sliceIndexes(row, this.records.length).map((i) => this.records[i]!));
    }
    return super.get(row as never, col as never);
  }

  /**
   * Two alignments of the same height joined side by side.
   *
   * Adding another `CodonAlignment` gives a `CodonAlignment`; adding a plain alignment gives a plain
   * alignment, since only one of the two is in codons.
   *
   * @param other - The alignment to add.
   * @returns The joined alignment.
   * @throws {@link ValueError} if the two have different numbers of rows.
   * @throws TypeError for anything else; Biopython's own message for that case is the error its formatting
   *   raises, since `object(other)` takes no arguments.
   */
  override add(other: MultipleSeqAlignment): MultipleSeqAlignment {
    if (other instanceof CodonAlignment) {
      if (this.length !== other.length) throw new ValueError("When adding two alignments they must have the same length (i.e. same number or rows)");
      warn("Please make sure the two CodonAlignment objects are sharing the same codon table. This is not checked by Biopython.", "BiopythonWarning");
      const merged: SeqRecord[] = [];
      for (let i = 0; i < this.length; i++) {
        merged.push(new SeqRecord(new CodonSeq(this.at(i).seq!.toString() + other.at(i).seq!.toString())));
      }
      return new CodonAlignment(merged);
    }
    if (other instanceof MultipleSeqAlignment) {
      if (this.length !== other.length) throw new ValueError("When adding two alignments they must have the same length (i.e. same number or rows)");
      return this.toMultipleSeqAlignment().add(other);
    }
    throw new TypeError("object() takes no arguments");
  }

  /**
   * How many codons the alignment is long.
   *
   * @returns The column count divided by three.
   */
  getAlnLength(): number {
    return Math.floor(this.getAlignmentLength() / 3);
  }

  /**
   * The same rows with the reading frames forgotten, as a plain alignment of plain sequences.
   *
   * @returns The alignment.
   */
  toMultipleSeqAlignment(): MultipleSeqAlignment {
    const alignments = this.records.map((rec) => new SeqRecord((rec.seq as unknown as CodonSeq).toSeq(), rec.id));
    return new MultipleSeqAlignment(alignments);
  }

  /**
   * dN and dS between every pair of rows, as two distance matrices.
   *
   * @param method - `"NG86"`, `"LWL85"`, `"YN00"` or `"ML"`.
   * @param codonTable - The genetic code; the standard one by default.
   * @returns `[dN matrix, dS matrix]`, each one lower-triangular with zeros down the diagonal.
   */
  getDnDsMatrix(method = "NG86", codonTable: CodonTable.CodonTable | null = null): [TreeConstruction.DistanceMatrix, TreeConstruction.DistanceMatrix] {
    const table = codonTable ?? CodonTable.genericById.get(1)!;
    const names = this.records.map((rec) => rec.id);
    const size = this.records.length;
    const dnMatrix: number[][] = [];
    const dsMatrix: number[][] = [];
    for (let i = 0; i < size; i++) {
      dnMatrix.push([]);
      dsMatrix.push([]);
      for (let j = 0; j <= i; j++) {
        if (i !== j) {
          const [dn, ds] = calDnDs(this.records[i]!, this.records[j]!, method, table);
          dnMatrix[i]!.push(dn);
          dsMatrix[i]!.push(ds);
        } else {
          dnMatrix[i]!.push(0.0);
          dsMatrix[i]!.push(0.0);
        }
      }
    }
    return [new TreeConstruction.DistanceMatrix(names, dnMatrix), new TreeConstruction.DistanceMatrix(names, dsMatrix)];
  }

  /**
   * A tree from the dN distances and another from the dS distances.
   *
   * @param dnDsMethod - How to estimate the distances.
   * @param treeMethod - `"UPGMA"` or `"NJ"`.
   * @param codonTable - The genetic code; the standard one by default.
   * @returns `[dN tree, dS tree]`.
   * @throws {@link RuntimeError} for any other tree method.
   */
  getDnDsTree(dnDsMethod = "NG86", treeMethod = "UPGMA", codonTable: CodonTable.CodonTable | null = null): [Tree, Tree] {
    const table = codonTable ?? CodonTable.genericById.get(1)!;
    const [dnDm, dsDm] = this.getDnDsMatrix(dnDsMethod, table);
    const dnConstructor = new TreeConstruction.DistanceTreeConstructor();
    const dsConstructor = new TreeConstruction.DistanceTreeConstructor();
    if (treeMethod === "UPGMA") return [dnConstructor.upgma(dnDm), dsConstructor.upgma(dsDm)];
    if (treeMethod === "NJ") return [dnConstructor.nj(dnDm), dsConstructor.nj(dsDm)];
    throw new RuntimeError(`Unknown tree method (${treeMethod}). Only NJ and UPGMA are accepted.`);
  }

  /**
   * A plain alignment taken at its word as a codon alignment.
   *
   * Nothing is checked beyond what the constructor checks: it is the caller who promises the rows are in
   * frame, as Biopython says in as many words.
   *
   * @param align - The alignment to convert.
   * @returns The codon alignment.
   */
  static fromMsa(align: MultipleSeqAlignment): CodonAlignment {
    const recs: SeqRecord[] = [];
    for (const rec of align) recs.push(new SeqRecord(new CodonSeq(rec.seq!.toString()), rec.id));
    return new CodonAlignment(recs);
  }
}

/** The indexes a slice selects out of a list of the given length. */
function sliceIndexes(s: PySlice, length: number): number[] {
  const step = s.step ?? 1;
  if (step === 0) throw new ValueError("slice step cannot be zero");
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
  const lower = step < 0 ? -1 : 0;
  const upper = step < 0 ? length - 1 : length;
  const norm = (v: number | null | undefined, dflt: number) => (v === null || v === undefined ? dflt : clamp(v < 0 ? v + length : v, lower, upper));
  const start = norm(s.start, step < 0 ? upper : lower);
  const stop = norm(s.stop, step < 0 ? lower : upper);
  const out: number[] = [];
  for (let i = start; step > 0 ? i < stop : i > stop; i += step) out.push(i);
  return out;
}
