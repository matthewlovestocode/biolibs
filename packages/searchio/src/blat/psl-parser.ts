/**
 * The reader of BLAT's PSL output: `BlatPslParser`.
 *
 * PSL is a table of alignments, one to a line, each a row of blocks: stretches matched without a gap, with their
 * sizes and where each starts in the query and in the target. Twenty-one columns; PSLX adds two, the sequences
 * of the blocks. A block becomes an `HSPFragment`, a line an `HSP`.
 */
import { AssertionError, IndexError, pyInt, pyPercent, pyRound, pyStrip, RuntimeError, ValueError } from "@biolibs/core";
import { setAttr } from "../io/attrs.js";
import type { TextHandle } from "../io/handle.js";
import { HSP, HSPFragment, Hit, QueryResult } from "../model/index.js";

/** A line that is a row of the table and not part of its header: it starts with four numbers. */
const RE_ROW_CHECK = /^\d+\s+\d+\s+\d+\s+\d+/;

/** One line of PSL, by BLAT's names for its columns. */
interface Psl {
  qname: string; qsize: number; tname: string; tsize: number; matches: number; mismatches: number; repmatches: number; ncount: number;
  qnuminsert: number; qbaseinsert: number; tnuminsert: number; tbaseinsert: number; strand: string; qstart: number; qend: number;
  tstart: number; tend: number; blockcount: number; blocksizes: number[]; qstarts: number[]; tstarts: number[]; qseqs?: string[]; tseqs?: string[];
}

function pyAssert(condition: boolean): asserts condition {
  if (!condition) throw new AssertionError("");
}

/** Python's `list[-1]`. */
function last(list: readonly number[]): number {
  if (list.length === 0) throw new IndexError("list index out of range");
  return list[list.length - 1]!;
}

/** Return a list of the values of a comma-separated string, without the empty ones. */
const listFromCsv = (csv: string): string[] => csv.split(",").filter((x) => x !== "");

/**
 * Reorient block starts into the opposite strand's coordinates: `_reorient_starts`.
 *
 * PSL counts a minus-strand block's start from the end of the sequence. The model counts everything from the
 * start, so the reader turns them round, and the writer turns them back.
 *
 * @param starts - Where each block starts.
 * @param blksizes - How long each block is.
 * @param seqlen - The length of the whole sequence.
 * @param strand - The strand; nothing is done for one that is not negative.
 * @returns The starts, counted from the other end if the strand is negative.
 * @throws RuntimeError if there are not as many starts as sizes.
 * @example
 * ```ts
 * reorientStarts([0, 10], [5, 5], 100, -1);   // [95, 85]
 * ```
 */
export function reorientStarts(starts: readonly number[], blksizes: readonly number[], seqlen: number, strand: number): number[] {
  if (starts.length !== blksizes.length) {
    throw new RuntimeError(pyPercent("Unequal start coordinates and block sizes list (%r vs %r)", starts.length, blksizes.length));
  }
  // see: http://genome.ucsc.edu/goldenPath/help/blatSpec.html
  // no need to reorient if it's already the positive strand
  if (strand >= 0) return [...starts];
  // the plus-oriented coordinate is calculated by this: plus_coord = length - minus_coord - block_size
  return starts.map((start, i) => seqlen - start - blksizes[i]!);
}

/** Validate if psl is protein query: its target blocks are three times the size of its own. */
function isProtein(psl: Psl): boolean {
  // check if query is protein or not; adapted from http://genome.ucsc.edu/FAQ/FAQblat.html#blat4
  if (psl.strand.length === 2) {
    if (psl.strand[1] === "+") return psl.tend === last(psl.tstarts) + 3 * last(psl.blocksizes);
    if (psl.strand[1] === "-") return psl.tstart === psl.tsize - (last(psl.tstarts) + 3 * last(psl.blocksizes));
  }
  return false;
}

/** Calculate millibad: BLAT's measure of how bad an alignment is, in parts per thousand. */
function calcMillibad(psl: Psl, protein: boolean): number {
  // adapted from http://genome.ucsc.edu/FAQ/FAQblat.html#blat4
  const sizeMul = protein ? 3 : 1;
  let millibad = 0;
  const qaliSize = sizeMul * (psl.qend - psl.qstart);
  const taliSize = psl.tend - psl.tstart;
  const aliSize = Math.min(qaliSize, taliSize);
  if (aliSize <= 0) return 0;
  const sizeDif = Math.max(0, qaliSize - taliSize);
  const total = sizeMul * (psl.matches + psl.repmatches + psl.mismatches);
  if (total !== 0) millibad = (1000 * (psl.mismatches * sizeMul + psl.qnuminsert + pyRound(3 * Math.log(1 + sizeDif)))) / total;
  return millibad;
}

/** Calculate score: what the BLAT web page shows for an alignment. */
function calcScore(psl: Psl, protein: boolean): number {
  // adapted from http://genome.ucsc.edu/FAQ/FAQblat.html#blat4
  const sizeMul = protein ? 3 : 1;
  return sizeMul * (psl.matches + Math.floor(psl.repmatches / 2)) - sizeMul * psl.mismatches - psl.qnuminsert - psl.tnuminsert;
}

const sameList = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** Create high scoring pair object: `_create_hsp`. */
function createHsp(hid: string | null, qid: string | null, psl: Psl): HSP {
  // protein flag
  const protein = isProtein(psl);
  // strand: if query is protein, strand is 0
  const qstrand = protein ? 0 : psl.strand[0] === "+" ? 1 : -1;
  // try to get hit strand, if it exists
  const hstrand = psl.strand.length < 2 || psl.strand[1] === "+" ? 1 : -1;
  // calculate real blocksizes
  const blocksizeMultiplier = protein ? 3 : 1;
  // query block starts
  const qstarts = reorientStarts(psl.qstarts, psl.blocksizes, psl.qsize, qstrand);
  // hit block starts
  const hstarts = psl.strand.length === 2 ? reorientStarts(psl.tstarts, psl.blocksizes.map((i) => blocksizeMultiplier * i), psl.tsize, hstrand) : psl.tstarts;
  // set query and hit coords; this assumes each block has no gaps (which seems to be the case)
  pyAssert(qstarts.length === hstarts.length && hstarts.length === psl.blocksizes.length);
  const queryRangeAll = qstarts.map((x, i) => [x, x + psl.blocksizes[i]!] as const);
  const hitRangeAll = hstarts.map((x, i) => [x, x + psl.blocksizes[i]! * blocksizeMultiplier] as const);
  // check length of sequences and coordinates, all must match
  if (psl.tseqs !== undefined && psl.qseqs !== undefined) {
    pyAssert(psl.tseqs.length === psl.qseqs.length && psl.qseqs.length === queryRangeAll.length && queryRangeAll.length === hitRangeAll.length);
  }
  const frags: HSPFragment[] = [];
  queryRangeAll.forEach((qcoords, idx) => {
    const hseq = psl.tseqs === undefined || psl.tseqs.length === 0 ? "" : psl.tseqs[idx]!;
    const qseq = psl.qseqs === undefined || psl.qseqs.length === 0 ? "" : psl.qseqs[idx]!;
    const frag = new HSPFragment(hid, qid, hseq, qseq);
    // set molecule type
    frag.moleculeType = "DNA";
    // set coordinates
    frag.queryStart = qcoords[0];
    frag.queryEnd = qcoords[1];
    frag.hitStart = hitRangeAll[idx]![0];
    frag.hitEnd = hitRangeAll[idx]![1];
    // and strands
    frag.queryStrand = qstrand;
    frag.hitStrand = hstrand;
    frags.push(frag);
  });
  // create hsp object
  const hsp = new HSP(frags);
  // check if start and end are set correctly
  pyAssert(hsp.queryStart === psl.qstart);
  pyAssert(hsp.queryEnd === psl.qend);
  pyAssert(hsp.hitStart === psl.tstart);
  pyAssert(hsp.hitEnd === psl.tend);
  // and check block spans as well
  const hitSpans = hsp.hitSpanAll.map((span) => (span as number) / blocksizeMultiplier);
  pyAssert(sameList(hitSpans, hsp.querySpanAll) && sameList(hsp.querySpanAll, psl.blocksizes));
  // set its attributes
  const values: [string, unknown][] = [
    ["match_num", psl.matches], ["mismatch_num", psl.mismatches], ["match_rep_num", psl.repmatches], ["n_num", psl.ncount],
    ["query_gapopen_num", psl.qnuminsert], ["query_gap_num", psl.qbaseinsert], ["hit_gapopen_num", psl.tnuminsert], ["hit_gap_num", psl.tbaseinsert],
    ["ident_num", psl.matches + psl.repmatches], ["gapopen_num", psl.qnuminsert + psl.tnuminsert], ["gap_num", psl.qbaseinsert + psl.tbaseinsert],
    ["query_is_protein", protein], ["ident_pct", 100.0 - calcMillibad(psl, protein) * 0.1], ["score", calcScore(psl, protein)],
    // helper flag, for writing
    ["_has_hit_strand", psl.strand.length === 2],
  ];
  for (const [attr, value] of values) setAttr(hsp, attr, value);
  return hsp;
}

/** The option the PSL reader takes. */
export interface BlatPslParserOptions {
  /** Whether the file is PSLX: PSL with the blocks' sequences in two more columns. Off by default. */
  pslx?: boolean;
}

/**
 * Parser for the BLAT PSL format: `BlatPslParser`.
 *
 * @example
 * ```ts
 * for (const qresult of new BlatPslParser(new TextHandle(psl))) qresult.program;   // "blat"
 * ```
 */
export class BlatPslParser implements Iterable<QueryResult> {
  private line: string;
  private readonly pslx: boolean;

  /**
   * @param handle - The file.
   * @param options - Whether it is PSLX.
   */
  constructor(private readonly handle: TextHandle, options: BlatPslParserOptions = {}) {
    this.line = this.handle.readline();
    this.pslx = options.pslx ?? false;
  }

  /** @returns Each query's results, as the file gives them. */
  *[Symbol.iterator](): Generator<QueryResult> {
    // break out if it's an empty file
    if (!this.line) return;
    // read through header: this assumes that the result row match the regex
    while (!RE_ROW_CHECK.test(pyStrip(this.line))) {
      this.line = this.handle.readline();
      if (!this.line) return;
    }
    // parse into query results
    for (const qresult of this.parseQresult()) {
      qresult.program = "blat";
      yield qresult;
    }
  }

  /** Return a dictionary of parsed column values. */
  private parseRow(): Psl {
    const cols = pyStrip(this.line).split("\t").filter((x) => x !== "");
    this.validateCols(cols);
    const text = (i: number): string => cols[i]!;
    const int = (i: number): number => pyInt(cols[i]!);
    const ints = (i: number): number[] => listFromCsv(cols[i]!).map(pyInt);
    const psl: Psl = {
      qname: text(9), qsize: int(10), tname: text(13), tsize: int(14), matches: int(0), mismatches: int(1), repmatches: int(2), ncount: int(3),
      qnuminsert: int(4), qbaseinsert: int(5), tnuminsert: int(6), tbaseinsert: int(7), strand: text(8), qstart: int(11), qend: int(12),
      tstart: int(15), tend: int(16), blockcount: int(17), blocksizes: ints(18), qstarts: ints(19), tstarts: ints(20),
    };
    if (this.pslx) {
      psl.qseqs = listFromCsv(cols[21]!);
      psl.tseqs = listFromCsv(cols[22]!);
    }
    return psl;
  }

  /** Validate column's length of PSL or PSLX. */
  private validateCols(cols: readonly string[]): void {
    if (!this.pslx) {
      if (cols.length !== 21) throw new ValueError(pyPercent("Invalid PSL line: %r. Expected 21 tab-separated columns, found %i", this.line, cols.length));
    } else if (cols.length !== 23) {
      throw new ValueError(pyPercent("Invalid PSLX line: %r. Expected 23 tab-separated columns, found %i", this.line, cols.length));
    }
  }

  /** Yield `QueryResult` objects: each row is an HSP, a run of rows for one target a hit, a run for one query a result. */
  private *parseQresult(): Generator<QueryResult> {
    let atEnd = false;
    let curQid: string | null = null;
    let curHid: string | null = null;
    let prevQid: string | null = null;
    let prevHid: string | null = null;
    let cur: Psl | null = null;
    let prev: Psl | null = null;
    let hitList: Hit[] = [];
    let hspList: HSP[] = [];
    for (;;) {
      // only allow previous values to be set if this is not the first row
      if (cur !== null) {
        prev = cur;
        prevQid = curQid;
        prevHid = curHid;
      }
      // only parse the result row if it's not EOF
      if (this.line) {
        cur = this.parseRow();
        curQid = cur.qname;
        curHid = cur.tname;
      } else {
        atEnd = true;
        // mock values for cur_qid and cur_hid since the line is empty
        curQid = null;
        curHid = null;
      }
      // get the state of hit and qresult
      const newQresult = prevQid !== curQid;
      // new hits are hits with different ids or hits in a new qresult
      const newHit = prevHid !== curHid || newQresult;
      if (prev !== null) {
        // create fragment and HSP and set their attributes
        hspList.push(createHsp(prevHid, prevQid, prev));
        if (newHit) {
          const hit = new Hit(hspList);
          hit.seqLen = prev.tsize;
          hitList.push(hit);
          hspList = [];
        }
        // create qresult and yield if we're at a new qresult or at EOF
        if (newQresult || atEnd) {
          const qresult = new QueryResult([], prevQid);
          for (const hit of hitList) qresult.absorb(hit);
          qresult.seqLen = prev.qsize;
          yield qresult;
          // if we're at EOF, break
          if (atEnd) break;
          hitList = [];
        }
      }
      this.line = this.handle.readline();
    }
  }
}
