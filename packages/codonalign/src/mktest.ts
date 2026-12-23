/** `mktest`: the McDonald-Kreitman test, asking whether differences between species look like the ones within them. */

import { analysis } from "@biolibs/align";
import { RuntimeError } from "@biolibs/core";
import { CodonTable } from "@biolibs/seq";
import { CodonAlignment } from "./codon-alignment.js";
import { CodonSeq, getCodonList } from "./codon-seq.js";

/**
 * The McDonald-Kreitman test for neutrality.
 *
 * Each alignment is one species' sample of the same gene. At every codon position the test asks whether the
 * codons seen there vary within a species (polymorphism) or only between species (fixed difference), and
 * counts how many substitutions of each kind changed the protein. Under neutrality the ratio of
 * non-synonymous to synonymous changes should be the same fixed as polymorphic; a G test of that 2x2 table
 * is the p-value this returns. Unlike the site-counting methods behind {@link calDnDs}, it counts changes.
 *
 * Positions where every sample agrees are skipped. Gapped positions are meant to be skipped too, but
 * Biopython's test for that looks for a bare `-` among the codons and so never fires; a `---` column
 * therefore reaches the substitution graph, which has no entry for it. That is reproduced here, which is
 * why {@link mktest} raises a {@link KeyError} on an alignment with a codon-sized gap in it.
 *
 * @param codonAlns - One `CodonAlignment` per species, all of the same length.
 * @param codonTable - The genetic code; the standard one by default.
 * @param alpha - Accepted and kept unused, as Biopython does.
 * @returns The p-value.
 * @throws TypeError unless every item is a `CodonAlignment`.
 * @throws {@link RuntimeError} if the alignments are not all the same length.
 */
export function mktest(codonAlns: CodonAlignment[], codonTable: CodonTable.CodonTable | null = null, alpha = 0.05): number {
  const table = codonTable ?? CodonTable.genericById.get(1)!;
  if (!codonAlns.every((i) => i instanceof CodonAlignment)) throw new TypeError("mktest accepts CodonAlignment list.");
  const alnLengths = codonAlns.map((i) => i.getAlignmentLength());
  if (new Set(alnLengths).size !== 1) throw new RuntimeError("CodonAlignment object for mktest should be of equal length.");
  const codonNum = Math.floor(alnLengths[0]! / 3);
  // One codon list per row, grouped by species: species -> row -> codons.
  const codonLst = codonAlns.map((codonAln) => [...codonAln].map((rec) => getCodonList(rec.seq as unknown as CodonSeq)));
  let synFix = 0;
  let nonsynFix = 0;
  let synPoly = 0;
  let nonsynPoly = 0;
  const [g, nonsynG] = analysis.getCodon2CodonMatrix(table as never);
  for (let i = 0; i < codonNum; i++) {
    // What each species shows at this position, and everything shown across all of them.
    const perSpecies = codonLst.map((rows) => new Set(rows.map((codons) => codons[i]!)));
    const allCodon = new Set<string>();
    for (const set of perSpecies) for (const c of set) allCodon.add(c);
    // Biopython asks whether `"-"` is one of the codons, not whether a codon has a gap in it, and no codon
    // is ever the single character; a column with `---` in it therefore goes on to the graph, where it
    // raises. That is upstream's behaviour and it is kept here.
    if (allCodon.has("-") || allCodon.size === 1) continue;
    const fixedOrNot = perSpecies.every((set) => set.size === 1);
    const thisNon = analysis.countReplacement(allCodon, nonsynG);
    const thisSyn = analysis.countReplacement(allCodon, g) - thisNon;
    if (fixedOrNot) {
      nonsynFix += thisNon;
      synFix += thisSyn;
    } else {
      nonsynPoly += thisNon;
      synPoly += thisSyn;
    }
  }
  return analysis.gTest([synFix, nonsynFix, synPoly, nonsynPoly]);
}
