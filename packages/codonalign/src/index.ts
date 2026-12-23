/**
 * @packageDocumentation
 * `@biolibs/codonalign`: alignments read three letters at a time, and what they say about selection.
 *
 * A gene's nucleotides align badly and its protein aligns well, so the way to align coding DNA is to align
 * the protein and put the nucleotides back underneath it. That is what {@link build} does, and what comes out
 * is a {@link CodonAlignment}: an alignment whose unit is the codon, every row a {@link CodonSeq} that
 * remembers where its codons start even when a frameshift means they are not evenly spaced.
 *
 * With the columns in frame, the interesting question is which of the differences between two rows changed
 * the protein. {@link calDnDs} answers it four ways — NG86, LWL85, YN00 and maximum likelihood — and
 * {@link mktest} asks the related question across species: are the differences between species the same mix
 * of silent and not as the differences within them? They are not, where selection has been at work.
 *
 * The arithmetic behind the four estimators and the test is shared with `@biolibs/align`, which ports
 * `Bio.Align.analysis`; Biopython keeps two copies of it, one in each module, and they agree.
 *
 * - `codon-seq.ts` — {@link CodonSeq} and `getCodonList`: a sequence plus its reading-frame table
 * - `rf-table.ts` — `RfPos` and friends: a codon's position, and the int-or-float distinction Python draws
 * - `codon-alignment.ts` — {@link CodonAlignment}: the alignment, its dN/dS matrices and its trees
 * - `dn-ds.ts` — {@link calDnDs}: dN and dS of one pair of sequences
 * - `mktest.ts` — {@link mktest}: the McDonald-Kreitman test
 * - `build.ts` — {@link build}: protein alignment plus nucleotides to codon alignment
 * - `check-corr.ts` — `checkCorr`: does this gene code for this protein, and how far out of frame
 * - `shift-anchor.ts` — `getShiftAnchorRe`, `mergeAa2re`: patterns that leave room for a frameshift
 * - `codon-rec.ts` — `getCodonRec`: cutting one row's codons out of the nucleotides
 * - `align-shift.ts` — `alignShiftRecs`: padding shifted rows until the columns line up again
 * - `aa-regex.ts` — `codons2re`, `getAaRegex`: an amino acid as a pattern over nucleotides
 */

import { warn } from "@biolibs/core";

export { aaPattern, codons2re, getAaRegex } from "./aa-regex.js";
export { alignShiftRecs } from "./align-shift.js";
export { build, type NucleotideSeqs } from "./build.js";
export { checkCorr, type CorrSpan, type ShiftGroup, type ShiftMatch } from "./check-corr.js";
export { CodonAlignment } from "./codon-alignment.js";
export { getCodonRec } from "./codon-rec.js";
export { CodonSeq, getCodonList } from "./codon-seq.js";
export { calDnDs } from "./dn-ds.js";
export { mktest } from "./mktest.js";
export { isRfFloat, rfInt, rfNumber, type RfPos } from "./rf-table.js";
export { getShiftAnchorRe, mergeAa2re, type ShiftAnchor } from "./shift-anchor.js";

/** The notice `Bio.codonalign` gives when it is imported, which is given here for the same reason. */
export const EXPERIMENTAL_WARNING = "Bio.codonalign is an experimental module which may undergo significant changes prior to its future official release.";

// Biopython warns on import rather than on use, and so does this: a caller who reaches for the module has
// already been told, which is why none of the functions below warns again.
warn(EXPERIMENTAL_WARNING, "BiopythonExperimentalWarning");
