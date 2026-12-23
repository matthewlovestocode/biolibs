/** `checkCorr`: deciding whether a nucleotide sequence really codes for a protein, and how it is out of step. */

import { IndexError, RuntimeError, warn } from "@biolibs/core";
import { CodonTable } from "@biolibs/seq";
import { SeqRecord } from "@biolibs/seqrecord";
import { aaPattern, codons2re, getAaRegex } from "./aa-regex.js";
import { getShiftAnchorRe } from "./shift-anchor.js";

/** Where a named group of the frameshift pattern matched, which the codon builder reads the frame off. */
export interface ShiftGroup {
  /** The group's name: `a` to `j` for a forward shift, uppercase for a backward one. */
  name: string;
  /** Where it starts in the ungapped nucleotides. */
  start: number;
  /** Where it ends. */
  end: number;
}

/** A frameshift match: the whole span, and each named group in the order the pattern defines them. */
export interface ShiftMatch {
  /** Where the whole match starts. */
  start: number;
  /** Where it ends. */
  end: number;
  /** The named groups, in pattern order. */
  groups: ShiftGroup[];
}

/**
 * What {@link checkCorr} found: the span of the nucleotides that code for the protein, and in what way.
 *
 * Mode `0` is a direct match, `1` a match once mismatching anchors are allowed to match anything, and `2` a
 * match that needed frameshifts, which carries the match itself so that the codons can be cut from it.
 */
export type CorrSpan =
  | { span: [number, number]; mode: 0 }
  | { span: [number, number]; mode: 1 }
  | { span: [number, number]; mode: 2; match: ShiftMatch };

/** `match.span()` of a JavaScript match. */
const span = (m: RegExpExecArray): [number, number] => [m.index, m.index + m[0]!.length];

/** The named groups of a pattern, in the order it defines them. */
const groupNames = (pattern: string): string[] => [...pattern.matchAll(/\(\?<([A-Za-z])>/g)].map((m) => m[1]!);

/** A match turned into the shape the codon builder reads, with every named group's span. */
function shiftMatch(pattern: string, m: RegExpExecArray): ShiftMatch {
  const indices = (m as RegExpExecArray & { indices?: { groups?: Record<string, [number, number] | undefined> } }).indices;
  const groups: ShiftGroup[] = [];
  for (const name of groupNames(pattern)) {
    // A group that did not take part has no span, which Python reports as (-1, -1).
    const at = indices?.groups?.[name];
    groups.push({ name, start: at ? at[0] : -1, end: at ? at[1] : -1 });
  }
  return { start: m.index, end: m.index + m[0]!.length, groups };
}

/**
 * Whether a nucleotide sequence can be read as the protein, and where.
 *
 * It first asks the simple question: does the protein, written out as one pattern per amino acid, occur in
 * the nucleotides? If it does, that span is the answer. If it does not, the protein is cut into anchors of
 * ten amino acids and each is looked for on its own; anchors that are found keep their patterns, anchors
 * that are not are relaxed to match anything, and the patchwork is tried again — which is how a handful of
 * sequencing mismatches are let through. Failing that, the gaps between the anchors that were found are
 * measured, and where one is not a multiple of three a frameshift is written into the pattern at the place
 * that makes it match.
 *
 * @param pro - The protein record.
 * @param nucl - The nucleotide record.
 * @param gapChar - The gap character to ignore on both sides.
 * @param codonTable - The genetic code.
 * @param completeProtein - Whether the protein starts at a start codon, which then matches any start codon.
 * @param anchorLen - How many amino acids an anchor holds.
 * @returns The span and the mode, as {@link CorrSpan} describes.
 * @throws TypeError unless both arguments are records.
 * @throws {@link IndexError} for a protein shorter than one anchor, or one whose anchors were all missed.
 * @throws {@link RuntimeError} if even the frameshift patchwork does not match.
 */
export function checkCorr(
  pro: SeqRecord,
  nucl: SeqRecord,
  gapChar: string,
  codonTable: CodonTable.CodonTable,
  completeProtein = false,
  anchorLen = 10,
): CorrSpan {
  if (!(pro instanceof SeqRecord) || !(nucl instanceof SeqRecord)) {
    throw new TypeError("_check_corr accepts two SeqRecord object. Please check your input.");
  }
  const aa2re = getAaRegex(codonTable);
  let proRe = "";
  for (const aa of pro.seq!.toString()) if (aa !== gapChar) proRe += aaPattern(aa2re, aa);
  const nuclSeq = nucl.seq!.upper().toString().split(gapChar).join("");
  const direct = new RegExp(proRe).exec(nuclSeq);
  if (direct) return { span: span(direct), mode: 0 };

  // No direct match: cut the protein into anchors and see which of them are there.
  const proSeq = pro.seq!.toString().split(gapChar).join("");
  const anchors: string[] = [];
  for (let i = 0; i < proSeq.length; i += anchorLen) anchors.push(proSeq.slice(i, i + anchorLen));
  if (anchors.length === 0) throw new IndexError("list index out of range");
  // A short tail is folded into the anchor before it, which needs there to be one.
  if (anchors[anchors.length - 1]!.length < anchorLen) {
    if (anchors.length < 2) throw new IndexError("list index out of range");
    anchors[anchors.length - 1] = anchors[anchors.length - 2]! + anchors[anchors.length - 1]!;
  }

  const patterns: string[] = [];
  const anchorPos: [number, number, number][] = [];
  anchors.forEach((anchor, i) => {
    const thisAnchorLen = anchor.length;
    let qcodon = "";
    let fncodon = "";
    let lastQcodon = "";
    let lastFcodon = "";
    let match: RegExpExecArray | null = null;
    if (thisAnchorLen === anchorLen) {
      for (const aa of anchor) {
        if (completeProtein && i === 0) {
          qcodon += codons2re(codonTable.startCodons);
          fncodon += aaPattern(aa2re, "X");
          continue;
        }
        qcodon += aaPattern(aa2re, aa);
        fncodon += aaPattern(aa2re, "X");
      }
      match = new RegExp(qcodon).exec(nuclSeq);
    } else if (thisAnchorLen > anchorLen) {
      // The folded-in tail: only the part past the first anchor's length is looked for.
      for (let j = anchorLen; j < anchor.length; j++) {
        lastQcodon += aaPattern(aa2re, anchor[j]!);
        lastFcodon += aaPattern(aa2re, "X");
      }
      match = new RegExp(lastQcodon).exec(nuclSeq);
    }
    if (match) {
      anchorPos.push([match.index, match.index + match[0]!.length, i]);
      patterns.push(thisAnchorLen === anchorLen ? qcodon : lastQcodon);
    } else {
      patterns.push(thisAnchorLen === anchorLen ? fncodon : lastFcodon);
    }
  });
  const relaxed = new RegExp(patterns.join("")).exec(nuclSeq);
  if (relaxed) return { span: span(relaxed), mode: 1 };

  resolveShifts(patterns, anchors, anchorPos, nuclSeq, aa2re, anchorLen, nucl);
  const fullProRe = patterns.join("");
  const shifted = new RegExp(fullProRe, "d").exec(nuclSeq);
  if (shifted) return { span: span(shifted), mode: 2, match: shiftMatch(fullProRe, shifted) };
  throw new RuntimeError(`Protein SeqRecord (${pro.id}) and Nucleotide SeqRecord (${nucl.id}) do not match!`);
}

/**
 * Rewrite the anchor patterns to allow for frameshifts, in place.
 *
 * Three places are tried: before the first anchor that matched, between every pair of neighbouring matched
 * anchors, and after the last one. In the middle the shift is known — it is how far apart the two anchors
 * sit, modulo the anchor's own width — while at the two ends it is unknown, so the four possible shifts are
 * tried in turn. Ten frameshifts can be named in one sequence, which is how many group names there are.
 *
 * @param patterns - One pattern per anchor; rewritten in place.
 * @param anchors - The anchors themselves.
 * @param anchorPos - Start, end and anchor number of each anchor that was found.
 * @param nuclSeq - The ungapped nucleotides.
 * @param aa2re - Amino acid patterns.
 * @param anchorLen - How many amino acids an anchor holds.
 * @param nucl - The nucleotide record, named in the warnings.
 * @throws {@link IndexError} if no anchor was found at all.
 */
function resolveShifts(
  patterns: string[],
  anchors: string[],
  anchorPos: [number, number, number][],
  nuclSeq: string,
  aa2re: Map<string, string>,
  anchorLen: number,
  nucl: SeqRecord,
): void {
  let shiftIdPos = 0;
  if (anchorPos.length === 0) throw new IndexError("list index out of range");
  let qcodon: string | -1 | null = null;
  // The first anchor, when it is not the first one that was found: the shift sits before it.
  if (anchorPos[0]![2] !== 0) {
    for (const shiftVal of [1, 2, 3 * anchorLen - 2, 3 * anchorLen - 1, 0]) {
      if (shiftVal === 0) {
        qcodon = null;
        break;
      }
      const shNucLen = shiftVal === 1 || shiftVal === 2 ? anchorLen * 3 + shiftVal : anchorLen * 3 - (3 * anchorLen - shiftVal);
      // Where there are not enough bases before the anchor, Biopython takes what there is and says itself
      // that this is unlikely to come out right.
      const shNuc = anchorPos[0]![0] >= shNucLen ? nuclSeq.slice(anchorPos[0]![0] - shNucLen, anchorPos[0]![0]) : nuclSeq.slice(0, anchorPos[0]![0]);
      const answer = getShiftAnchorRe(anchors[0]!, shNuc, shiftVal, aa2re, anchorLen, shiftIdPos);
      if (answer === null) throw new TypeError("cannot unpack non-iterable NoneType object");
      [qcodon, shiftIdPos] = answer;
      if (qcodon !== null && qcodon !== -1) {
        patterns[0] = qcodon;
        break;
      }
    }
    if (qcodon === -1) warn(`first frameshift detection failed for ${nucl.id}`, "BiopythonWarning");
  }
  // The anchors in between, where the shift is the distance between two that were found.
  for (let i = 0; i < anchorPos.length - 1; i++) {
    const shiftVal = pyMod(anchorPos[i + 1]![0] - anchorPos[i]![0], 3 * anchorLen);
    const shAnc = anchors.slice(anchorPos[i]![2], anchorPos[i + 1]![2]).join("");
    const shNuc = nuclSeq.slice(anchorPos[i]![0], anchorPos[i + 1]![0]);
    qcodon = null;
    if (shiftVal !== 0) {
      const answer = getShiftAnchorRe(shAnc, shNuc, shiftVal, aa2re, anchorLen, shiftIdPos);
      if (answer === null) throw new TypeError("cannot unpack non-iterable NoneType object");
      [qcodon, shiftIdPos] = answer;
    }
    if (qcodon !== null && qcodon !== -1) {
      patterns.splice(anchorPos[i]![2], anchorPos[i + 1]![2] - anchorPos[i]![2], qcodon);
      qcodon = null;
    } else if (qcodon === -1) {
      warn(`middle frameshift detection failed for ${nucl.id}`, "BiopythonWarning");
    }
  }
  // The last anchor, when exactly one anchor past the last one that was found.
  if (anchorPos[anchorPos.length - 1]![2] + 1 === anchors.length - 1) {
    const shAnc = anchors[anchors.length - 1]!;
    const thisAnchorLen = shAnc.length;
    const last = anchorPos[anchorPos.length - 1]![0];
    for (const shiftVal of [1, 2, 3 * thisAnchorLen - 2, 3 * thisAnchorLen - 1, 0]) {
      if (shiftVal === 0) {
        qcodon = null;
        break;
      }
      const shNucLen = shiftVal === 1 || shiftVal === 2 ? thisAnchorLen * 3 + shiftVal : thisAnchorLen * 3 - (3 * thisAnchorLen - shiftVal);
      const shNuc = nuclSeq.length - last >= shNucLen ? nuclSeq.slice(last, last + shNucLen) : nuclSeq.slice(last);
      const answer = getShiftAnchorRe(shAnc, shNuc, shiftVal, aa2re, thisAnchorLen, shiftIdPos);
      if (answer === null) throw new TypeError("cannot unpack non-iterable NoneType object");
      [qcodon, shiftIdPos] = answer;
      if (qcodon !== null && qcodon !== -1) {
        patterns.pop();
        patterns[patterns.length - 1] = qcodon;
        break;
      }
    }
    if (qcodon === -1) warn(`last frameshift detection failed for ${nucl.id}`, "BiopythonWarning");
  }
}

/** Python's `%`, whose result takes the sign of the divisor. */
const pyMod = (a: number, b: number): number => ((a % b) + b) % b;
