/** Patterns for an anchor that a frameshift has moved: where the extra or missing bases must be. */

import { IndexError, UnboundLocalError } from "@biolibs/core";
import { aaPattern } from "./aa-regex.js";

/** The group names Biopython uses, one per frameshift it can describe: `a` to `j`, uppercased when backward. */
const SHIFT_ID = "abcdefghij".split("");

/** `shift_id[pos]`, raising Python's own error once more than ten shifts have been named. */
const shiftId = (pos: number): string => {
  if (pos < 0 || pos >= SHIFT_ID.length) throw new IndexError("list index out of range");
  return SHIFT_ID[pos]!;
};

/** What {@link getShiftAnchorRe} answers with: a pattern and the next group name to use, or `-1` for failure. */
export type ShiftAnchor = [string | -1, number];

/**
 * A pattern for one anchor, with room in it for a frameshift.
 *
 * An anchor is a run of amino acids whose codons were found in the nucleotides, and a shift is the number of
 * bases by which the next anchor sits off the frame. This tries putting the shift after each amino acid of
 * the anchor in turn and keeps the first pattern that matches the stretch of nucleotides the two anchors
 * bracket. A forward shift — an insertion — becomes a capturing group holding the extra bases; a backward
 * one — a deletion — merges two amino acids into a single overlapping pattern, since the bases that coded
 * for them overlap.
 *
 * @param shAnc - The anchor's amino acids.
 * @param shNuc - The nucleotides it should match.
 * @param shiftVal - The shift: `1` or `2` forward, `3 * anchorLen - 1` or `3 * anchorLen - 2` backward.
 * @param aa2re - Amino acid patterns, from `getAaRegex`.
 * @param anchorLen - The anchor length the shift values were worked out against.
 * @param shiftIdPos - Which group name to use next.
 * @returns The pattern and the next group name's position, `-1` in place of the pattern where no placing of
 *   the shift matches, or `null` for a shift value outside both ranges — which leaves Biopython's function
 *   returning `None` for its caller to unpack.
 * @throws {@link UnboundLocalError} for an anchor too short to place a shift in, where Biopython's own
 *   `if not match` reads a variable its loop never set.
 */
export function getShiftAnchorRe(
  shAnc: string,
  shNuc: string,
  shiftVal: number,
  aa2re: Map<string, string>,
  anchorLen: number,
  shiftIdPos: number,
): ShiftAnchor | null {
  let match: RegExpExecArray | null | undefined;
  if (shiftVal > 0 && shiftVal < 3 * anchorLen - 2) {
    for (let j = 0; j < shAnc.length; j++) {
      let qcodon = "^";
      [...shAnc].forEach((aa, k) => {
        qcodon += k === j ? aaPattern(aa2re, aa) + "(?<" + shiftId(shiftIdPos) + ">..*)" : aaPattern(aa2re, aa);
      });
      qcodon += "$";
      match = new RegExp(qcodon).exec(shNuc);
      if (match) return [strip(qcodon), shiftIdPos + 1];
    }
    if (match === undefined) throw new UnboundLocalError("cannot access local variable 'match' where it is not associated with a value");
    return [-1, shiftIdPos];
  } else if (shiftVal === 3 * anchorLen - 1 || shiftVal === 3 * anchorLen - 2) {
    const back = 3 * anchorLen - shiftVal;
    for (let j = 1; j < shAnc.length; j++) {
      let qcodon = "^";
      [...shAnc].forEach((aa, k) => {
        // The amino acid before the shift is not written on its own: it is merged into the next one.
        if (k === j - 1) return;
        if (k === j) qcodon += mergeAa2re(shAnc[j - 1]!, shAnc[j]!, back, aa2re, shiftId(shiftIdPos).toUpperCase());
        else qcodon += aaPattern(aa2re, aa);
      });
      qcodon += "$";
      match = new RegExp(qcodon).exec(shNuc);
      if (match) return [strip(qcodon), shiftIdPos + 1];
    }
    if (match === undefined) throw new UnboundLocalError("cannot access local variable 'match' where it is not associated with a value");
    return [-1, shiftIdPos];
  }
  return null;
}

/** The anchors are matched whole, so the pattern carries `^` and `$` while it is tried and not afterwards. */
const strip = (pattern: string): string => pattern.split("^").join("").split("$").join("");

/**
 * Two amino acids as one pattern, for a deletion that leaves their codons overlapping.
 *
 * Where one or two bases have been lost between two amino acids, the codons that coded for them share those
 * positions, and the shared position can only be a base both codons allow. The merged pattern is therefore
 * five positions wide for a shift of one and four for a shift of two, with the shared positions narrowed to
 * what the two agree on, all inside one named group.
 *
 * @param aa1 - The first amino acid. @param aa2 - The second.
 * @param shiftVal - How many bases were lost: `1` or `2`.
 * @param aa2re - Amino acid patterns, from `getAaRegex`.
 * @param reid - The group name.
 * @returns The pattern.
 * @throws {@link UnboundLocalError} for any other shift value, which leaves Biopython's own variable unset.
 */
export function mergeAa2re(aa1: string, aa2: string, shiftVal: number, aa2re: Map<string, string>, reid: string): string {
  const scodon = [aaPattern(aa2re, aa1), aaPattern(aa2re, aa2)].map(aaFromCodonRe);
  const [first, second] = scodon as [string[], string[]];
  const both = (a: string, b: string): string => [...a].filter((c) => b.includes(c)).join("");
  if (shiftVal === 1) {
    const intersect = both(first[2] ?? "", second[0] ?? "");
    return `(?<${reid}>[${first[0]}][${first[1]}][${intersect}][${second[1]}][${second[2]}])`;
  }
  if (shiftVal === 2) {
    const intersect1 = both(first[1] ?? "", second[0] ?? "");
    const intersect2 = both(first[2] ?? "", second[1] ?? "");
    return `(?<${reid}>[${first[0]}][${intersect1}][${intersect2}][${second[2]}])`;
  }
  throw new UnboundLocalError("cannot access local variable 'scodonre' where it is not associated with a value");
}

/**
 * A codon pattern read back into one set of letters per position.
 *
 * `GC.` and `[CT]T[ACGTU]` both describe three positions; this gives `["G", "C", "."]` and
 * `["CT", "T", "ACGTU"]`, so that two of them can be overlapped.
 *
 * @param reAa - The pattern. @returns The letters allowed at each position.
 */
function aaFromCodonRe(reAa: string): string[] {
  const aas: string[] = [];
  let inClass = false;
  for (const ch of reAa) {
    if (ch === "[") {
      inClass = true;
      aas.push("");
    } else if (ch === "]") {
      inClass = false;
    } else if (inClass) {
      aas[aas.length - 1] += ch;
    } else {
      aas.push(ch);
    }
  }
  return aas;
}
