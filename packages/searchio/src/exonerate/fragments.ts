/**
 * What Exonerate's three readers do with an alignment once they have its numbers: `_create_hsp` and what it
 * calls, from `Bio.SearchIO.ExonerateIO._base`.
 *
 * Exonerate aligns across introns and frameshifts, so one alignment is several fragments: one for each exon, and
 * again for each stretch between frameshifts. Where a protein is aligned to DNA it prints the protein in
 * three-letter codes so that the columns line up, and those are turned back into residues here, with the
 * coordinates counted again to match.
 */
import { AssertionError, IndexError, KeyError, pyRepr, pyStr, UnboundLocalError } from "@biolibs/core";
import { setAttr } from "../io/attrs.js";
import { HSP, HSPFragment } from "../model/index.js";

/** What a reader has gathered about one alignment, or about its query or hit, by Biopython's names, in the order it was gathered. */
export type Dict = Map<string, unknown>;

/** Python's `d[key]`. */
export function need<T = unknown>(d: Dict, key: string): T {
  if (!d.has(key)) throw new KeyError(pyRepr(key));
  return d.get(key) as T;
}

/** Python's `assert condition, message`. */
export function pyAssert(condition: boolean, message = ""): asserts condition {
  if (!condition) throw new AssertionError(message);
}

/** A number, for arithmetic: Python's is a `TypeError` on `None`. */
function num(value: unknown): number {
  if (typeof value !== "number") throw new TypeError("unsupported operand type(s): 'NoneType' and 'int'");
  return value;
}

/** Exonerate's marks for the strands: forward, reverse, and none for a protein. */
const STRAND_MAP: { [mark: string]: -1 | 0 | 1 } = { "+": 1, "-": -1, ".": 0 };

/**
 * A strand as the model has it, from Exonerate's mark for it: `_STRAND_MAP[mark]`.
 *
 * @param mark - `+`, `-` or `.`.
 * @returns 1, -1 or 0.
 * @throws KeyError for any other mark.
 * @example
 * ```ts
 * strandOf("-");   // -1
 * ```
 */
export function strandOf(mark: unknown): -1 | 0 | 1 {
  if (typeof mark !== "string" || !Object.hasOwn(STRAND_MAP, mark)) throw new KeyError(pyRepr(mark));
  return STRAND_MAP[mark]!;
}

/** The three-letter codes of the amino acids, with Exonerate's for a stop and a gap. */
const ONE: { [three: string]: string } = {
  ALA: "A", CYS: "C", ASP: "D", GLU: "E", PHE: "F", GLY: "G", HIS: "H", ILE: "I", LYS: "K", LEU: "L", MET: "M", ASN: "N", PRO: "P", GLN: "Q", ARG: "R", SER: "S", THR: "T",
  VAL: "V", TRP: "W", TYR: "Y", ASX: "B", XAA: "X", GLX: "Z", XLE: "J", SEC: "U", PYL: "O", "***": "*", "<->": "-",
};

/** `seq1(seq, custom_map={"***": "*", "<->": "-"})`: residues from three-letter codes, `X` for one that is not known. */
function seq1(seq: string): string {
  let out = "";
  for (let i = 0; i + 3 <= seq.length; i += 3) out += ONE[seq.slice(i, i + 3).toUpperCase()] ?? "X";
  return out;
}

/** Set the HSPFragment frames. */
function setFrame(frag: HSPFragment): void {
  frag.hitFrame = ((num(frag.hitStart) % 3) + 1) * num(frag.hitStrand);
  frag.queryFrame = ((num(frag.queryStart) % 3) + 1) * num(frag.queryStrand);
}

/** Select a valid amino acid sequence given a 3-letter code input: what is before the first whole triplet, the triplets, and what is after the last. */
function makeTriplets(seq: string, phase = 0): [string, string[], string] {
  const pre = seq.slice(0, phase);
  const npSeq = seq.slice(phase);
  const nonTriplets = npSeq.length % 3;
  const post = nonTriplets === 0 ? "" : npSeq.slice(-nonTriplets);
  const intacts: string[] = [];
  for (let i = 0; i < Math.floor(npSeq.length / 3); i++) intacts.push(npSeq.slice(3 * i, 3 * (i + 1)));
  return [pre, intacts, post];
}

/** Return the phases of the given list of 3-letter amino acid fragments: how far into a codon each begins. */
function fragmentsPhase(frags: readonly HSPFragment[]): number[] {
  // The last fragment's length is never asked for — and asking is not idle: a fragment remembers its span from then on.
  const coords: number[] = frags.length === 0 ? [] : [0];
  for (const frag of frags.slice(0, -1)) coords.push(coords[coords.length - 1]! + frag.length);
  return coords.map((x) => (3 - (x % 3)) % 3);
}

const without = (text: string, ...marks: string[]): string => marks.reduce((t, mark) => t.replaceAll(mark, ""), text);

/** Transform 3-letter AA codes of input fragments to one-letter codes. Works on what `_create_hsp` has gathered, before the HSP is made. */
function adjustAaSeq(fraglist: HSPFragment[]): HSPFragment[] {
  let hspHstart = num(fraglist[0]!.hitStart);
  let hspQstart = num(fraglist[0]!.queryStart);
  const phases = fragmentsPhase(fraglist);
  fraglist.forEach((frag, i) => {
    const phase = phases[i]!;
    pyAssert(frag.queryStrand === 0 || frag.hitStrand === 0);
    // hit step may be -1 as we're aligning to DNA
    const hstep = num(frag.hitStrand) >= 0 ? 1 : -1;
    // set fragment phase
    frag.phase = phase;
    // fragment should have a length that is a multiple of 3; assume there are no codons spanning it
    const none = (which: string): never => {
      throw new TypeError(`'NoneType' object has no attribute 'seq' (${which})`);
    };
    const qseq = frag.query === null ? none("query") : pyStr(frag.query.seq);
    const [qPre, qTriplets, qPost] = makeTriplets(qseq, phase);
    const hseq = frag.hit === null ? none("hit") : pyStr(frag.hit.seq);
    const [hPre, hTriplets, hPost] = makeTriplets(hseq, phase);
    // get one letter codes: we're turning the incomplete triplets, at the beginning and at the end, into X
    const hseq1Pre = hPre ? "X" : "";
    const hseq1Post = hPost ? "X" : "";
    const hseq1 = seq1(hTriplets.join(""));
    const hstart = hspHstart + hseq1Pre.length * hstep;
    const hend = hstart + without(hseq1, "-").length * hstep;
    const qseq1Pre = qPre ? "X" : "";
    const qseq1Post = qPost ? "X" : "";
    const qseq1 = seq1(qTriplets.join(""));
    const qstart = hspQstart + qseq1Pre.length;
    const qend = qstart + without(qseq1, "-").length;
    // replace the old frag sequences with the new ones
    frag.hit = null;
    frag.query = null;
    frag.hit = hseq1Pre + hseq1 + hseq1Post;
    frag.query = qseq1Pre + qseq1 + qseq1Post;
    // set coordinates for the protein sequence
    if (frag.queryStrand === 0) {
      frag.queryStart = qstart;
      frag.queryEnd = qend;
    } else if (frag.hitStrand === 0) {
      frag.hitStart = hstart;
      frag.hitEnd = hend;
    }
    // update alignment annotation by turning them into list of triplets
    for (const [annot, annotseq] of [...frag.alnAnnotation]) {
      const [pre, intact, post] = makeTriplets(annotseq as string, phase);
      frag.alnAnnotation.set(annot, [...(pre ? [pre] : []), ...intact, ...(post ? [post] : [])]);
    }
    // update values for next iteration
    hspHstart = hend;
    hspQstart = qend;
  });
  return fraglist;
}

/** Python's `x in seq`, for a sequence or a string. */
const contains = (seq: unknown, mark: string): boolean => pyStr(seq).includes(mark);
const count = (seq: unknown, mark: string): number => pyStr(seq).split(mark).length - 1;

/** Split one HSPFragment containing frame-shifted alignment into two or more: at each run of `#` in its similarity line. */
function splitFragment(frag: HSPFragment): HSPFragment[] {
  // given an HSPFragment object with frameshift(s), this method splits it into fragments without frameshifts by
  // sequentially chopping it off starting from the beginning
  let simil = frag.alnAnnotation.get("similarity") as string;
  // we should have at least 1 frame shift for splitting
  pyAssert(count(simil, "#") > 0);
  const splitFrags: HSPFragment[] = [];
  const qstep = num(frag.queryStrand) >= 0 ? 1 : -1;
  const hstep = num(frag.hitStrand) >= 0 ? 1 : -1;
  const edge = (range: readonly unknown[], step: number): number => (step >= 0 ? Math.min(...range.map(num)) : Math.max(...range.map(num)));
  let qpos = edge(frag.queryRange, qstep);
  let hpos = edge(frag.hitRange, hstep);
  let absPos = 0;
  // split according to hit, then query
  let seqs: [unknown, unknown] | undefined;
  const taken = (seq: unknown): number => count(seq, "-") + count(seq, "<") + count(seq, ">");
  const seqOf = (part: HSPFragment, which: "query" | "hit"): unknown => {
    const record = which === "query" ? part.query : part.hit;
    if (record === null) throw new TypeError("'NoneType' object has no attribute 'seq'");
    return record.seq;
  };
  while (simil) {
    const shiftsMatch = /(#+)/.exec(simil);
    let shifts: string;
    let sStart: number;
    let sStop: number;
    let split: HSPFragment;
    if (shiftsMatch !== null) {
      shifts = shiftsMatch[1]!;
      sStart = simil.indexOf(shifts);
      sStop = sStart + shifts.length;
      split = frag.get({ start: absPos, stop: absPos + sStart, step: null });
    } else {
      // no more shifts: the rest is one fragment
      shifts = "";
      sStart = 0;
      sStop = simil.length;
      split = frag.get({ start: absPos, stop: null, step: null });
    }
    // coordinates for the split strand
    const qstart = qpos;
    const hstart = hpos;
    qpos += (split.length - taken(seqOf(split, "query"))) * qstep;
    hpos += (split.length - taken(seqOf(split, "hit"))) * hstep;
    split.hitStart = Math.min(hstart, hpos);
    split.queryStart = Math.min(qstart, qpos);
    split.hitEnd = Math.max(hstart, hpos);
    split.queryEnd = Math.max(qstart, qpos);
    // account for frameshift length
    const shifted = frag.get({ start: absPos + sStart, stop: absPos + sStop, step: null });
    if (frag.alnAnnotation.size === 2) seqs = [seqOf(shifted, "query"), seqOf(shifted, "hit")];
    else if (frag.alnAnnotation.size === 3) seqs = [shifted.alnAnnotation.get("query_annotation"), shifted.alnAnnotation.get("hit_annotation")];
    if (seqs === undefined) throw new UnboundLocalError("cannot access local variable 'seqs' where it is not associated with a value");
    if (contains(seqs[0], "#")) qpos += shifts.length * qstep;
    else if (contains(seqs[1], "#")) hpos += shifts.length * hstep;
    // set frame
    setFrame(split);
    splitFrags.push(split);
    // set similarity string and absolute position for the next loop
    simil = simil.slice(sStop);
    absPos += sStop;
  }
  return splitFrags;
}

/** Python's `list[idx]`. */
function at<T>(list: readonly T[], idx: number): T {
  if (idx >= list.length) throw new IndexError("list index out of range");
  return list[idx]!;
}

/**
 * Return a list of HSP objects from the given parsed HSP values: `_create_hsp`.
 *
 * @param hid - The hit's id. @param qid - The query's.
 * @param hspd - What the reader gathered about the alignment: its ranges, strands, and for the text format its sequences.
 * @returns The HSP, one fragment to a stretch of alignment without an intron or a frameshift in it.
 * @example
 * ```ts
 * createHsp("chr1", "est1", new Map<string, unknown>([["query_ranges", [[0, 9]]], ["hit_ranges", [[100, 109]]], ["query_strand", 1], ["hit_strand", 1]]));
 * ```
 */
export function createHsp(hid: string | null, qid: string | null, hspd: Dict): HSP {
  let frags: HSPFragment[] = [];
  const queryRanges = need<[number, number][]>(hspd, "query_ranges");
  const hitSeqs = (hspd.get("hit") ?? null) as string[] | null;
  const querySeqs = (hspd.get("query") ?? null) as string[] | null;
  // we are iterating over query_ranges, but hit_ranges works just as well
  queryRanges.forEach((qcoords, idx) => {
    // get sequences, create object
    const hseq = hitSeqs === null ? "" : at(hitSeqs, idx);
    const qseq = querySeqs === null ? "" : at(querySeqs, idx);
    const frag = new HSPFragment(hid, qid, hseq, qseq);
    // coordinates
    frag.queryStart = qcoords[0];
    frag.queryEnd = qcoords[1];
    const hcoords = at(need<[number, number][]>(hspd, "hit_ranges"), idx);
    frag.hitStart = hcoords[0];
    frag.hitEnd = hcoords[1];
    // alignment annotation; a list too short for this fragment ends them
    for (const [key, value] of (hspd.get("aln_annotation") as Map<string, string[]> | undefined) ?? []) {
      if (idx >= value.length) break;
      frag.alnAnnotation.set(key, value[idx]);
    }
    // strands
    frag.queryStrand = need<-1 | 0 | 1>(hspd, "query_strand");
    frag.hitStrand = need<-1 | 0 | 1>(hspd, "hit_strand");
    // and append the hsp object to the list
    const similarity = frag.alnAnnotation.get("similarity");
    if (similarity !== undefined && similarity !== null && (similarity as string).includes("#")) {
      frags.push(...splitFragment(frag));
      return;
    }
    // try to set frame if there are translation in the alignment
    if (frag.alnAnnotation.size > 1 || frag.queryStrand === 0 || (hspd.has("vulgar_comp") && /[53ISCF]/.test(hspd.get("vulgar_comp") as string))) setFrame(frag);
    frags.push(frag);
  });
  // if the query is protein, we need to change the hit and query sequences from three-letter amino acid codes to one letter
  if (at(frags, 0).alnAnnotation.size === 2) frags = adjustAaSeq(frags);
  const hsp = new HSP(frags);
  // set hsp-specific attributes
  for (const attr of ["score", "hit_split_codons", "query_split_codons", "model", "vulgar_comp", "cigar_comp", "molecule_type"]) {
    if (hspd.has(attr)) setAttr(hsp, attr, hspd.get(attr));
  }
  return hsp;
}
