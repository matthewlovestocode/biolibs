/**
 * Matching the residues of two structures to each other: Biopython's `Bio.PDB.StructureAlignment`.
 *
 * Two structures of related proteins hold the same residue in different places in their files, so before
 * they can be compared residue by residue something has to say which residue answers which. That something
 * is an alignment of their *sequences*: each column of the alignment pairs one residue of the first with one
 * of the second, or with a gap. This class walks the columns and the two residue lists together and hands
 * back the mapping both ways.
 *
 * The alignment can be given, or worked out here with a pairwise aligner using blastp's defaults.
 */

import { Alignment, MultipleSeqAlignment, PairwiseAligner } from "@biolibs/align";
import { Seq } from "@biolibs/seq";
import { SeqRecord } from "@biolibs/seqrecord";
import { KeyError, ValueError, pyTypeName, warn } from "@biolibs/core";
import { isAa } from "./aa-codes.js";
import { proteinLetters3to1Extended } from "./pdb-data.js";
import { Residue } from "./residue.js";
import { unfoldEntities, type Levelled } from "./selection.js";

/** A model, which is all this needs of one. */
type ModelLike = Levelled;

/** One column of the alignment: the residue from each structure, or null where that structure has a gap. */
export type ResiduePair = [Residue | null, Residue | null];

/** Align two structures to each other through an alignment of their sequences. */
export class StructureAlignment {
  /** Each residue of the first structure to its equivalent in the second (null where the second has a gap). */
  map12 = new Map<Residue, Residue | null>();
  /** The same the other way round. */
  map21 = new Map<Residue, Residue | null>();
  /** The columns, in order, as pairs of residues. */
  duos: ResiduePair[] = [];
  /** The aligner a caller supplied, if any. */
  aligner: PairwiseAligner | null;

  /**
   * @param fastaAlign - An alignment of the two sequences, or null to work one out here. Passing one is
   *   deprecated upstream and warns.
   * @param m1 - The first model. Defaults to null only to keep the old argument order; it cannot be null.
   * @param m2 - The second model, likewise.
   * @param si - Which row of the alignment is the first structure.
   * @param sj - Which row is the second.
   * @param aligner - An aligner to work the alignment out with, which cannot be given together with
   *   `fastaAlign`.
   * @throws ValueError when both an alignment and an aligner are given, when either model is missing, or
   *   when the alignment is of no type whose length can be read.
   * @throws Error (AssertionError) when a residue of a structure does not match the letter the alignment
   *   has in its column, and KeyError for a residue name no three-letter table knows.
   */
  constructor(fastaAlign: MultipleSeqAlignment | Alignment | null = null, m1: ModelLike | null = null,
              m2: ModelLike | null = null, si = 0, sj = 1, aligner: PairwiseAligner | null = null) {
    if (fastaAlign !== null && aligner !== null) {
      // Upstream passes three strings to ValueError, so its message is the tuple of all three.
      throw new ValueError("('fasta_align and aligner cannot be both provided, fasta_align uses precomputed alignments', "
        + "'while the aligner is to allow a custom alignment tool to be used for automatically aligning', "
        + "'input sequences')");
    }
    this.aligner = aligner;
    if (m1 === null || m2 === null) throw new ValueError("Both m1 and m2 models must be provided");

    let alignment: MultipleSeqAlignment | Alignment;
    if (fastaAlign === null) {
      alignment = this.generateAlignmentFromModels(m1, m2);
    } else {
      alignment = fastaAlign;
      warn("fasta_align is no longer a required argument (will be automatically computed if not provided), "
        + "and the function signature will change in a future release", "DeprecationWarning");
    }

    let ncolumns: number;
    if (alignment instanceof MultipleSeqAlignment) ncolumns = alignment.getAlignmentLength();
    else if (alignment instanceof Alignment) ncolumns = alignment.shape[1];
    else {
      throw new ValueError(`Could not infer length from alignment object: ${String(alignment)}. `
        + "Alignment must be of type MultipleSeqAlignment or Alignment.");
    }

    const rl1 = unfoldEntities(m1, "R") as Residue[];
    const rl2 = unfoldEntities(m2, "R") as Residue[];
    // How far along each residue list the walk has got.
    let p1 = 0;
    let p2 = 0;
    const column = (row: number, i: number): string =>
      alignment instanceof MultipleSeqAlignment ? alignment.get(row, i) : String(alignment.get([row, i]));
    for (let i = 0; i < ncolumns; i++) {
      const aa1 = column(si, i);
      const aa2 = column(sj, i);
      let r1: Residue | null = null;
      let r2: Residue | null = null;
      if (aa1 !== "-") {
        // Walk on until an amino acid turns up: the residue lists hold water and ligands too.
        for (;;) {
          r1 = rl1[p1] as Residue;
          p1 += 1;
          if (isAa(r1)) break;
        }
        this.testEquivalence(r1, aa1);
      }
      if (aa2 !== "-") {
        for (;;) {
          r2 = rl2[p2] as Residue;
          p2 += 1;
          if (isAa(r2)) break;
        }
        this.testEquivalence(r2, aa2);
      }
      if (r1) this.map12.set(r1, r2);
      if (r2) this.map21.set(r2, r1);
      this.duos.push([r1, r2]);
    }
  }

  /**
   * Work out an alignment of the two models' sequences.
   *
   * @param m1 - The first model.
   * @param m2 - The second.
   * @returns The best alignment blastp's defaults give.
   * @throws Error (AssertionError) when the supplied aligner is not a pairwise aligner, and Error
   *   (UnboundLocalError) when it is one — upstream checks the aligner it was given and then aligns with a
   *   local variable it only ever assigns in the other branch, so a custom aligner cannot be used at all.
   */
  private generateAlignmentFromModels(m1: ModelLike, m2: ModelLike): Alignment {
    const seq1Record = this.extractSequenceFromModel(m1, "structure1");
    const seq2Record = this.extractSequenceFromModel(m2, "structure2");

    let aligner: PairwiseAligner;
    if (this.aligner !== null) {
      if (!(this.aligner instanceof PairwiseAligner)) {
        throw Object.assign(new Error(`custom aligner must be a PairwiseAligner object, not <class '${pyTypeName(this.aligner)}'>`),
                            { name: "AssertionError" });
      }
      throw Object.assign(new Error("cannot access local variable 'aligner' where it is not associated with a value"),
                          { name: "UnboundLocalError" });
    } else {
      aligner = new PairwiseAligner({ scoring: "blastp" });
    }

    const alignments = aligner.align(seq1Record.seq as Seq, seq2Record.seq as Seq);
    return alignments.get(0);
  }

  /**
   * The amino-acid sequence of a model, one letter per residue.
   *
   * A residue whose name no table knows becomes `X`; a residue held as a disorder wrapper is skipped here
   * but still walked in the constructor, which is upstream's asymmetry and is kept.
   *
   * @param model - The model to read.
   * @param seqId - The identifier to give the record.
   * @returns The sequence as a record.
   */
  private extractSequenceFromModel(model: ModelLike, seqId: string): SeqRecord {
    const residues = unfoldEntities(model, "R") as Residue[];
    let sequence = "";
    for (const residue of residues) {
      if (residue instanceof Residue && isAa(residue)) {
        sequence += proteinLetters3to1Extended[residue.getResname()] ?? "X";
      }
    }
    return new SeqRecord(new Seq(sequence), seqId);
  }

  /**
   * Check that a residue of a structure is the residue the alignment says it is.
   *
   * @param r1 - The residue.
   * @param aa1 - The letter the alignment has in this column.
   * @throws KeyError for a residue name the three-letter table does not hold, and Error (AssertionError)
   *   when the letters disagree.
   */
  private testEquivalence(r1: Residue, aa1: string): void {
    const name = r1.getResname();
    const resname = proteinLetters3to1Extended[name];
    if (resname === undefined) throw new KeyError(name);
    if (aa1 !== resname) throw Object.assign(new Error(""), { name: "AssertionError" });
  }

  /**
   * @returns The two mappings: each residue of the first structure to its equivalent in the second, and the
   *   other way round. Upstream keys these by the residue's full identifier, so two distinct residue objects
   *   that share one would be the same key there and are two keys here; within a model they cannot.
   */
  getMaps(): [Map<Residue, Residue | null>, Map<Residue, Residue | null>] {
    return [this.map12, this.map21];
  }

  /** @returns An iterator over every pair of residues, one per column of the alignment. */
  *getIterator(): Generator<ResiduePair> {
    for (const duo of this.duos) yield duo;
  }
}
