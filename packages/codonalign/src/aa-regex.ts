/** Amino acids as patterns over nucleotides: which codons could have coded for each one. */

import { KeyError } from "@biolibs/core";
import { CodonTable } from "@biolibs/seq";

/**
 * One regular expression matching any of the given codons.
 *
 * Position by position, the codons either agree — and the letter goes in as itself — or they do not, and
 * the letters become a character class. Three leucine codons `CTA`, `CTC`, `CTG` therefore give `CT[ACG]`.
 *
 * Biopython builds each class out of a Python set, whose order is not fixed between runs; the order here is
 * first appearance instead, which matches the same text while giving the same pattern every time.
 *
 * @param codons - The codons, all of the same length.
 * @returns The pattern.
 */
export function codons2re(codons: readonly string[]): string {
  let reg = "";
  const width = codons.length === 0 ? 0 : Math.min(...codons.map((c) => c.length));
  for (let i = 0; i < width; i++) {
    const seen: string[] = [];
    for (const codon of codons) if (!seen.includes(codon[i]!)) seen.push(codon[i]!);
    reg += seen.length === 1 ? seen[0]! : "[" + seen.join("") + "]";
  }
  return reg;
}

/**
 * A pattern per amino acid for a whole genetic code.
 *
 * The generic tables hold both the T and the U spelling of every codon, so the classes carry both letters;
 * `X` matches any codon at all, and the stop symbol matches any stop codon.
 *
 * @param codonTable - The genetic code.
 * @param stop - The symbol to file the stop codons under.
 * @param unknown - The symbol for an unknown amino acid, which becomes `...`.
 * @returns Amino acid to pattern.
 * @throws TypeError if the table is not a `CodonTable`.
 */
export function getAaRegex(codonTable: CodonTable.CodonTable, stop = "*", unknown = "X"): Map<string, string> {
  if (!(codonTable instanceof CodonTable.CodonTable)) throw new TypeError("Input table is not a instance of Bio.Data.CodonTable object");
  const aa2codon = new Map<string, string[]>();
  for (const [codon, aa] of codonTable.forwardTable as unknown as Map<string, string>) {
    if (!aa2codon.has(aa)) aa2codon.set(aa, []);
    aa2codon.get(aa)!.push(codon);
  }
  const out = new Map<string, string>();
  for (const [aa, codons] of aa2codon) out.set(aa, codons2re(codons));
  out.set(stop, codons2re(codonTable.stopCodons));
  out.set(unknown, "...");
  return out;
}

/**
 * One amino acid's pattern, raising Python's own error when the table has no such amino acid.
 *
 * @param aa2re - The table from {@link getAaRegex}. @param aa - The amino acid.
 * @returns Its pattern. @throws {@link KeyError} if it is not there, a gap character included.
 */
export function aaPattern(aa2re: Map<string, string>, aa: string): string {
  const re = aa2re.get(aa);
  if (re === undefined) throw new KeyError(aa);
  return re;
}
