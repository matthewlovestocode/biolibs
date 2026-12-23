/** `calDnDs`: how much of the difference between two coding sequences changed the protein. */

import { analysis } from "@biolibs/align";
import { KeyError, RuntimeError, warn } from "@biolibs/core";
import { CodonTable } from "@biolibs/seq";
import { SeqRecord } from "@biolibs/seqrecord";
import { CodonSeq, getCodonList } from "./codon-seq.js";

/** The four estimators, in the order Biopython's dispatch dictionary holds them. */
const METHODS = ["ML", "NG86", "LWL85", "YN00"];

/**
 * dN and dS of two coding sequences: non-synonymous and synonymous substitutions per site.
 *
 * dN counts the changes that altered an amino acid and dS the ones that did not, each divided by how many
 * sites of that kind there were to change, so dN/dS above one is the signature of selection for change and
 * below one of selection against it. The four methods differ in how they share a site between the two
 * classes and how they correct for changes that happened twice at the same place:
 *
 * - `NG86` — Nei and Gojobori (1986), counting pathways between codons, with a Jukes-Cantor correction;
 * - `LWL85` — Li, Wu and Luo (1985), by how degenerate each position is;
 * - `YN00` — Yang and Nielsen (2000), which fits the transition/transversion ratio and codon usage first;
 * - `ML` — Goldman and Yang (1994), a maximum-likelihood fit of divergence, kappa and dN/dS together.
 *
 * Codons where either sequence has a gap are left out before any of this.
 *
 * @param codonSeq1 - The first sequence, or a record holding one.
 * @param codonSeq2 - The second, the same way round.
 * @param method - Which estimator; `"NG86"` by default.
 * @param codonTable - The genetic code; the standard one by default.
 * @param k - Transition/transversion rate ratio, used by NG86 and as YN00's starting point.
 * @param cfreq - The codon frequency model for `ML`: `"F1x4"`, `"F3x4"` (the default) or `"F61"`. Any other
 *   name warns and falls back to `F3x4`; giving one at all to another method is an error.
 * @returns `[dN, dS]`; either is `-1` where the correction's logarithm has no answer.
 * @throws TypeError unless both arguments are `CodonSeq`, or both are records.
 * @throws {@link RuntimeError} if the two gap-aware reading-frame tables are of different lengths, or if
 *   `cfreq` is given for a method other than `ML`.
 * @throws {@link KeyError} for a method name none of the four answers to, or for a codon no genetic code
 *   holds, such as one spelled with a U.
 * @throws {@link RuntimeError} for a codon that is not three letters of A, C, G or T, where the method
 *   compares the two sequences codon by codon.
 * @example
 * ```ts
 * const [dn, ds] = calDnDs(new CodonSeq("ATGAAACCC"), new CodonSeq("ATGAAGCCA"));
 * ```
 */
export function calDnDs(
  codonSeq1: CodonSeq | SeqRecord,
  codonSeq2: CodonSeq | SeqRecord,
  method = "NG86",
  codonTable: CodonTable.CodonTable | null = null,
  k = 1,
  cfreq: string | null = null,
): [number, number] {
  let seq1: CodonSeq;
  let seq2: CodonSeq;
  if (codonSeq1 instanceof CodonSeq && codonSeq2 instanceof CodonSeq) {
    seq1 = codonSeq1;
    seq2 = codonSeq2;
  } else if (codonSeq1 instanceof SeqRecord && codonSeq2 instanceof SeqRecord) {
    seq1 = codonSeq1.seq as unknown as CodonSeq;
    seq2 = codonSeq2.seq as unknown as CodonSeq;
  } else {
    throw new TypeError("cal_dn_ds accepts two CodonSeq objects or SeqRecord that contains CodonSeq as its seq!");
  }
  if (seq1.getFullRfTable().length !== seq2.getFullRfTable().length) {
    throw new RuntimeError(`full_rf_table length of seq1 (${seq1.getFullRfTable().length}) and seq2 (${seq2.getFullRfTable().length}) are not the same`);
  }
  if (cfreq === null) cfreq = "F3x4";
  else if (method !== "ML") throw new RuntimeError("cfreq can only be specified when you are using ML method");
  if (!["F1x4", "F3x4", "F61"].includes(cfreq)) {
    warn(`Unknown cfreq (${cfreq}). Only F1x4, F3x4 and F61 are acceptable. Used F3x4 in the following.`, "UserWarning");
    cfreq = "F3x4";
  }
  const table = codonTable ?? CodonTable.genericById.get(1)!;
  const codons1 = getCodonList(seq1);
  const codons2 = getCodonList(seq2);
  // A codon pair is only usable where neither side has a gap in it.
  const kept1: string[] = [];
  const kept2: string[] = [];
  for (let i = 0; i < Math.min(codons1.length, codons2.length); i++) {
    if (!codons1[i]!.includes("-") && !codons2[i]!.includes("-")) {
      kept1.push(codons1[i]!);
      kept2.push(codons2[i]!);
    }
  }
  // Biopython looks the method up in a dictionary, so an unknown one is a KeyError and not a ValueError.
  if (!METHODS.includes(method)) throw new KeyError(method);
  // The strict flag asks for the codon checks this module keeps and `Bio.Align.analysis` dropped.
  return analysis.dnDsFromCodons(kept1, kept2, method, table as never, k, cfreq, true);
}
