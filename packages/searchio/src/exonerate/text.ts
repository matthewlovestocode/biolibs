/**
 * Exonerate's alignments as it prints them for people: `Bio.SearchIO.ExonerateIO.exonerate_text`.
 *
 * Under a header saying what was aligned to what, the alignment in rows a screen wide: the query, a line of
 * marks, the target, and for a translated sequence its translation above or below it. Introns are printed where
 * they fall, shortened to their two ends and a length; a codon an intron splits is put in braces. All of that
 * has to be read back out of the picture.
 */
import { IndexError, pyInt, pyPercent, pyRepr, pyStrip, ValueError } from "@biolibs/core";
import type { TextHandle } from "../io/handle.js";
import { BaseExonerateParser, type Parsed } from "./base.js";
import { need, pyAssert, strandOf, type Dict } from "./fragments.js";
import { RE_VULGAR, groups } from "./vulgar.js";

// for capturing sequences in alignment blocks; e.g. ' 529 : ATCCCTTATCTCTTTATCTTGTA :    472'
const RE_ALN_ROW = /\s*\d+\s+: (.*) :\s+\d+/;
// for splitting the query row when it contains an intron
const RE_EXON = /[atgc ]{2}?(?:(?:[<>]+ \w+ Intron \d+ [<>]+)|(?:\.+))[atgc ]{2}?/;
// captures the intron length: from two kinds of intron lines
const RE_EXON_LEN = /(?:(\d+) bp \/\/ (\d+) bp)|(?:(\d+) bp)/g;
// for splitting the query row when it contains a non-equivalenced region
const RE_NER = /--<\s+\d+\s+>--/;
// captures the non-equivalenced region's length
const RE_NER_LEN = /--<\s+(\d+)\s+>--/g;
// regexes for capturing the letters inside curly braces: no. of letters is either 1 or 2, since they are split codons
const RE_SCODON_START = /\{(\w{1,2})\}(?=\n?$)/;
const RE_SCODON_END = /^\{(\w{1,2})\}/;

type Coord = [number, number];
type Block = Map<string, string>;
/** Which row of a stitched alignment is which. */
interface RowDict { query: number; midline: number; hit: number; qannot: number | null; hannot: number | null }

/** Flips the codon characters from one seq to another. */
function flipCodons(codonSeq: string, targetSeq: string): [string, string] {
  let a = "";
  let b = "";
  for (let i = 0; i < Math.min(codonSeq.length, targetSeq.length); i++) {
    // no need to do anything if the codon seq line has nothing
    if (codonSeq[i] === " ") {
      a += codonSeq[i];
      b += targetSeq[i];
    } else {
      a += targetSeq[i];
      b += codonSeq[i];
    }
  }
  return [a, b];
}

/** Return a list of start, end coordinates for each given block: the stretches of the query row between introns. */
function blockCoords(parsedSeq: readonly string[], rowDict: RowDict, hasNer = false): Coord[] {
  let start = 0;
  const coords: Coord[] = [];
  // use the query line for reference
  const seq = parsedSeq[rowDict.query]!;
  for (const block of seq.split(hasNer ? RE_NER : RE_EXON)) {
    start += seq.slice(start).indexOf(block);
    const end = start + block.length;
    coords.push([start, end]);
  }
  return coords;
}

/** Return list of pairs covering intervening ranges: what lies between each block and the next. */
function interCoords(coords: readonly Coord[]): Coord[] {
  const flat = coords.flat().slice(1, -1);
  const out: Coord[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i]!, flat[i + 1]!]);
  return out;
}

/** Stitches together the parsed alignment rows and returns them in a list: each row of the picture as one long line. */
function stitchRows(rawRows: string[][]): string[] {
  // deal with possible codon surprise! (i.e. alignments with codons using cdna2genome model): by creating
  // additional rows to contain the possible codons
  if (rawRows.length === 0) throw new ValueError("max() iterable argument is empty");
  const maxLen = Math.max(...rawRows.map((x) => x.length));
  if (rawRows.some((row) => row.length !== maxLen)) {
    rawRows.forEach((row, idx) => {
      if (row.length !== maxLen) {
        // codons must be present in the query and hit (so +2)
        pyAssert(row.length + 2 === maxLen);
        // add additional empty lines to contain codons
        if (row.length === 0) throw new IndexError("list index out of range");
        const blank = " ".repeat(row[0]!.length);
        rawRows[idx] = [blank, ...row, blank];
      }
    });
  }
  const cmbnRows = rawRows[0]!.map((_row, idx) => rawRows.map((alnRow) => alnRow[idx]!).join(""));
  // the real aligned sequence is always the 'outer' one, so we want to flip them with their 'inner' pairs
  if (cmbnRows.length === 5) {
    // flip query sequence
    [cmbnRows[0], cmbnRows[1]] = flipCodons(cmbnRows[0]!, cmbnRows[1]!);
    // flip hit sequence
    [cmbnRows[4], cmbnRows[3]] = flipCodons(cmbnRows[4]!, cmbnRows[3]!);
  }
  return cmbnRows;
}

/** Return a dictionary of row indices for parsing alignment blocks. */
function rowDictFor(rowLen: number, model: string): RowDict {
  // standard ones, without translation
  if (rowLen === 3) return { query: 0, midline: 1, hit: 2, qannot: null, hannot: null };
  if (rowLen === 4) {
    // the translated one is the hit's or the query's
    if (model.includes("protein2")) return { query: 0, midline: 1, hit: 2, hannot: 3, qannot: null };
    if (model.includes("2protein")) return { query: 1, midline: 2, hit: 3, hannot: null, qannot: 0 };
    throw new ValueError("Unexpected model: " + model);
  }
  if (rowLen === 5) return { qannot: 0, query: 1, midline: 2, hit: 3, hannot: 4 };
  throw new ValueError(pyPercent("Unexpected row count in alignment block: %i", rowLen));
}

/** Return a list of dictionaries of sequences split by the coordinates. */
function blocksOf(rows: readonly string[], coords: readonly Coord[], idx: RowDict): Block[] {
  return coords.map(([start, end]) => {
    const block: Block = new Map();
    // get seqs according to index
    block.set("query", rows[idx.query]!.slice(start, end));
    block.set("hit", rows[idx.hit]!.slice(start, end));
    block.set("similarity", rows[idx.midline]!.slice(start, end));
    if (idx.qannot !== null) block.set("query_annotation", rows[idx.qannot]!.slice(start, end));
    if (idx.hannot !== null) block.set("hit_annotation", rows[idx.hannot]!.slice(start, end));
    return block;
  });
}

/** Get a dictionary of split codon locations relative to each fragment end: for each block, what it ends with and what it begins with. */
function scodonMoves(tmpSeqBlocks: readonly Block[]): { query: Coord[]; hit: Coord[] } {
  const moves: { query: Coord[]; hit: Coord[] } = { query: [], hit: [] };
  for (const seqType of ["query", "hit"] as const) {
    const scoords: Coord[] = [];
    for (const block of tmpSeqBlocks) {
      // check both ends of the sequence for residues in curly braces
      const mStart = RE_SCODON_START.exec(block.get(seqType)!);
      const mEnd = RE_SCODON_END.exec(block.get(seqType)!);
      scoords.push(mStart ? [mStart[1]!.length, 0] : [0, 0]);
      scoords.push(mEnd ? [0, mEnd[1]!.length] : [0, 0]);
    }
    moves[seqType] = scoords;
  }
  return moves;
}

/** Remove curly braces (split codon markers) from the given sequences. */
function cleanBlocks(tmpSeqBlocks: readonly Block[]): Block[] {
  for (const block of tmpSeqBlocks) {
    for (const [name, line] of [...block]) block.set(name, line.replaceAll("{", "").replaceAll("}", ""));
  }
  return [...tmpSeqBlocks];
}

/** Return the length of introns between fragments. */
function compIntronLens(seqType: "query" | "hit", interBlocks: readonly Block[], rawInterLens: readonly RegExpMatchArray[]): number[] {
  // set opposite type, for setting introns
  const oppType = seqType === "query" ? "hit" : "query";
  // list of flags to denote if an intron follows a block; it reads e.g. 'Target Intron' in the row of the other sequence
  const hasIntronAfter = interBlocks.map((x) => x.get(seqType)!.includes("Intron"));
  pyAssert(hasIntronAfter.length === rawInterLens.length);
  // create list containing coord adjustments incorporating intron lengths
  return hasIntronAfter.map((flag, i) => {
    if (!flag) return 0;
    const parsedLen = rawInterLens[i]!;
    // joint introns
    if (parsedLen[1] && parsedLen[2]) return pyInt(oppType === "query" ? parsedLen[1] : parsedLen[2]);
    // single hit/query introns
    if (parsedLen[3]) return pyInt(parsedLen[3]);
    throw new TypeError("not all arguments converted during string formatting");
  });
}

/** Return the left-most and right-most coordinates of each block, counted along the sequence from where the alignment starts. */
function compCoords(hsp: Dict, seqType: "query" | "hit", interLens: readonly number[]): Coord[] {
  // grab the offset
  const seqStep = need<number>(hsp, `${seqType}_strand`) >= 0 ? 1 : -1;
  const blocks = need<string[]>(hsp, seqType);
  const fstart = need<number>(hsp, `${seqType}_start`);
  // fend is fstart + number of residues in the sequence, minus gaps
  const fend = fstart + blocks[0]!.replaceAll("-", "").replaceAll(">", "").replaceAll("<", "").length * seqStep;
  const coords: Coord[] = [[fstart, fend]];
  // and start from the second block, after the first inter seq
  blocks.slice(1).forEach((block, idx) => {
    const bstart = coords[coords.length - 1]![1] + interLens[idx]! * seqStep;
    const bend = bstart + seqStep * block.replaceAll("-", "").length;
    coords.push([bstart, bend]);
  });
  // adjust the coords so the smallest is [0], if strand is -1; if it's positive, the coords are already ordered
  if (seqStep !== 1) coords.forEach((coord, idx) => (coords[idx] = [coord[1], coord[0]]));
  return coords;
}

/** Compute positions of split codons, store in given HSP dictionary. */
function compSplitCodons(hsp: Dict, seqType: "query" | "hit", moves: { query: Coord[]; hit: Coord[] }): Coord[] {
  const scodons: Coord[] = [];
  const ranges = need<Coord[]>(hsp, `${seqType}_ranges`);
  moves[seqType].forEach((pair, idx) => {
    // skip if there's no split codon
    if (!pair[0] && !pair[1]) return;
    pyAssert(!(pair[0] && pair[1]));
    const [a, b] = pair;
    const anchorPair = ranges[Math.floor(idx / 2)];
    if (anchorPair === undefined) throw new IndexError("list index out of range");
    const strand = need<number>(hsp, `${seqType}_strand`) >= 0 ? 1 : -1;
    let startC: number;
    let endC: number;
    if (a) {
      // a split codon at the end of a block
      const anchor = strand === 1 ? Math.max(...anchorPair) : Math.min(...anchorPair);
      [startC, endC] = [anchor + a * strand * -1, anchor];
    } else {
      // and at the start of one
      const anchor = strand === 1 ? Math.min(...anchorPair) : Math.max(...anchorPair);
      [startC, endC] = [anchor + b * strand, anchor];
    }
    scodons.push([Math.min(startC, endC), Math.max(startC, endC)]);
  });
  return scodons;
}

/** Python's `str()` of a dictionary of text. */
const reprDict = (d: Dict): string => "{" + [...d].map(([k, v]) => `${pyRepr(k)}: ${pyRepr(v)}`).join(", ") + "}";

/**
 * Parser for Exonerate plain text output: `ExonerateTextParser`.
 *
 * @example
 * ```ts
 * for (const qresult of new ExonerateTextParser(new TextHandle(output))) qresult.model;   // "est2genome", say
 * ```
 */
export class ExonerateTextParser extends BaseExonerateParser {
  protected alnMark = "C4 Alignment:";

  /** @param handle - The file. */
  constructor(handle: TextHandle) {
    super(handle);
  }

  /** Parse alignment block, return query result, hits, hsps. */
  protected parseAlignmentBlock(header: Parsed): Parsed {
    const { qresult, hsp } = header;
    // check for values that must have been set by previous methods
    for (const valName of ["query_start", "query_end", "hit_start", "hit_end", "query_strand", "hit_strand"]) pyAssert(hsp.has(valName), reprDict(hsp));
    // get the alignment rows and stitch them up
    const rawAlnBlocks = this.readAlignment();
    // cmbn_rows still has split codon markers (curly braces)
    const cmbnRows = stitchRows(rawAlnBlocks);
    const model = need<string>(qresult, "model");
    const rowDict = rowDictFor(cmbnRows.length, model);
    // get the sequence blocks
    const hasNer = model.toUpperCase().includes("NER");
    const seqCoords = blockCoords(cmbnRows, rowDict, hasNer);
    const tmpSeqBlocks = blocksOf(cmbnRows, seqCoords, rowDict);
    // get split codon temp coords for later use; this result in pairs of base movement for both ends of each row
    const moves = scodonMoves(tmpSeqBlocks);
    // remove the split codon markers
    const seqBlocks = cleanBlocks(tmpSeqBlocks);
    // adjust strands
    hsp.set("query_strand", strandOf(need(hsp, "query_strand")));
    hsp.set("hit_strand", strandOf(need(hsp, "hit_strand")));
    // cast coords into ints
    for (const key of ["query_start", "query_end", "hit_start", "hit_end", "score"]) hsp.set(key, pyInt(need<string>(hsp, key)));
    // set coordinates
    hsp.set("query", seqBlocks.map((x) => x.get("query")!));
    hsp.set("hit", seqBlocks.map((x) => x.get("hit")!));
    const alnAnnotation = new Map<string, string[]>();
    hsp.set("aln_annotation", alnAnnotation);
    // set the molecule type
    // currently only limited to models with protein queries
    if (model.includes("protein2") || model.includes("coding2") || model.includes("2protein")) hsp.set("molecule_type", "protein");
    // get the annotations if they exist
    for (const annotType of ["similarity", "query_annotation", "hit_annotation"]) {
      if (seqBlocks.every((x) => x.has(annotType))) alnAnnotation.set(annotType, seqBlocks.map((x) => x.get(annotType)!));
    }
    // use vulgar coordinates if vulgar line is present and return
    // otherwise we need to get the coordinates from the alignment: get the intervening blocks first, so we can use them
    let interBlocks: Block[] = [];
    let rawInterLens: RegExpMatchArray[] = [];
    if (!hasNer) {
      interBlocks = blocksOf(cmbnRows, interCoords(seqCoords), rowDict);
      // returns a three-component tuple of intron lengths: first two components filled == intron in hit and query,
      // last component filled == intron in hit or query
      rawInterLens = [...cmbnRows[rowDict.midline]!.matchAll(RE_EXON_LEN)];
    }
    // compute start and end coords for each block
    for (const seqType of ["query", "hit"] as const) {
      // ner blocks and intron blocks require different adjustments
      let oppType: "query" | "hit";
      let interLens: number[];
      if (!hasNer) {
        oppType = seqType === "query" ? "hit" : "query";
        interLens = compIntronLens(seqType, interBlocks, rawInterLens);
      } else {
        // for NER blocks, the length of the inter-fragment gaps is written on the same strand, so opp_type is seq_type
        oppType = seqType;
        interLens = [...cmbnRows[rowDict[seqType]]!.matchAll(RE_NER_LEN)].map((m) => pyInt(m[1]!));
      }
      // check that inter_lens's length is len opp_type block - 1
      const blocks = need<string[]>(hsp, oppType).length - 1;
      if (interLens.length !== blocks) throw new ValueError(pyPercent("Length mismatch: %r vs %r", interLens.length, blocks));
      // fill the hsp query and hit coordinates
      hsp.set(`${oppType}_ranges`, compCoords(hsp, oppType, interLens));
      // and fill the split codon coordinates, if model != ner; can't do this in the if-else clause above since we need to
      // compute the ranges first
      if (!hasNer) hsp.set(`${oppType}_split_codons`, compSplitCodons(hsp, oppType, moves));
    }
    // now that we've finished parsing coords, we can set the hit and start coord according to Biopython's convention
    // (start <= end, regardless of strand)
    for (const seqType of ["query", "hit"]) {
      if (need(hsp, `${seqType}_strand`) === -1) {
        const [start, end] = [need(hsp, `${seqType}_start`), need(hsp, `${seqType}_end`)];
        hsp.set(`${seqType}_start`, end).set(`${seqType}_end`, start);
      }
    }
    return header;
  }

  /** Read the raw alignment block strings, returns them in a list: each screenful's rows, cut to the columns the sequences are in. */
  private readAlignment(): string[][] {
    const rawAlnBlocks: string[][] = [];
    // flag to check whether we're in an alignment row
    let inAlnRow = false;
    let startIdx = 0;
    let rowLen = 0;
    let rawAlnBlock: string[] = [];
    for (;;) {
      const match = RE_ALN_ROW.exec(pyStrip(this.line));
      // if we have a match, set flags and values
      if (match && !inAlnRow) {
        startIdx = this.line.indexOf(match[1]!);
        rowLen = match[1]!.length;
        inAlnRow = true;
        rawAlnBlock = [];
      }
      // if we're in an alignment row, grab the sequence
      if (inAlnRow) rawAlnBlock.push(this.line.slice(startIdx, startIdx + rowLen));
      // reset flags and values if the line matches, we're in an alignment row, and there are more than 1 line in rows
      if (match && inAlnRow && rawAlnBlock.length > 1) {
        rawAlnBlocks.push(rawAlnBlock);
        inAlnRow = false;
      }
      this.line = this.handle.readline();
      // try to parse vulgar line if present: only to see that it is one
      if (this.line.startsWith("vulgar")) groups(RE_VULGAR, this.line);
      if (!this.line || this.line.startsWith(this.alnMark)) {
        // HACK: handle the cases when the line is empty, so the caller does not take the file to have ended early
        if (!this.line) this.line = "mock";
        break;
      }
    }
    return rawAlnBlocks;
  }
}
