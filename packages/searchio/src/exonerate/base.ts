/**
 * What Exonerate's three readers share: `_BaseExonerateParser`.
 *
 * Exonerate prints, as asked, a full alignment under a header ("C4 Alignment:"), a `vulgar:` line and a `cigar:`
 * line for each alignment. Each reader finds its own lines; this is the part that walks the file, reads the
 * header where there is one, and groups alignments into hits and hits into query results.
 */
import { IndexError, pyStrip, ValueError } from "@biolibs/core";
import { setAttr } from "../io/attrs.js";
import type { TextHandle } from "../io/handle.js";
import { Hit, QueryResult, type HSP } from "../model/index.js";
import { createHsp, need, pyAssert, type Dict } from "./fragments.js";

/** What is known of one alignment: of its query, of its hit, and of itself. */
export interface Parsed {
  /** Of the query. */
  qresult: Dict;
  /** Of the hit. */
  hit: Dict;
  /** Of the alignment. */
  hsp: Dict;
}

/** Python's `re.search` on a line, for a pattern that ends in `$`: there `$` also matches before a final newline. */
export const END = "(?=\\n?$)";

/** Parse the 'Query:' line of exonerate alignment outputs: the id, and the description if there is one. */
function parseHitOrQueryLine(line: string): [string, string] {
  // get the hit or query ID and description; the first word is the mark
  const first = line.indexOf(" ");
  if (first === -1) throw new ValueError("not enough values to unpack (expected 2, got 1)");
  const rest = line.slice(first + 1);
  const second = rest.indexOf(" ");
  return second === -1 ? [rest, ""] : [rest.slice(0, second), rest.slice(second + 1)];
}

/** Determine the strand from the description, which for a reverse strand ends in `[revcomp]`. */
function strandFromDesc(desc: string, isProtein: boolean): [string, string] {
  if (isProtein) return [".", desc];
  let suffix = "";
  if (desc.endsWith("[revcomp]")) suffix = desc.endsWith(":[revcomp]") ? ":[revcomp]" : "[revcomp]";
  if (!suffix) return ["+", desc];
  return ["-", desc.slice(0, -suffix.length)];
}

/** Python's `line.split(" ", n)`. */
function splitMax(line: string, n: number): string[] {
  const parts: string[] = [];
  let rest = line;
  for (let i = 0; i < n; i++) {
    const space = rest.indexOf(" ");
    if (space === -1) break;
    parts.push(rest.slice(0, space));
    rest = rest.slice(space + 1);
  }
  parts.push(rest);
  return parts;
}

/**
 * Abstract base class iterator for exonerate format: `_BaseExonerateParser`.
 *
 * @example
 * ```ts
 * class MyParser extends BaseExonerateParser {
 *   protected alnMark = "vulgar";
 *   protected parseAlignmentBlock(header: Parsed): Parsed { return header; }
 * }
 * ```
 */
export abstract class BaseExonerateParser implements Iterable<QueryResult> {
  /** What the line this reader reads starts with. */
  protected abstract alnMark: string;
  /** The line being read. */
  protected line = "";
  /** Whether the file has full alignments, under headers, as well as whatever else. */
  protected hasC4Alignment = false;

  /** @param handle - The file. */
  constructor(protected readonly handle: TextHandle) {}

  /** @returns Each query's results, in the file's order. */
  *[Symbol.iterator](): Generator<QueryResult> {
    // read line until the first alignment
    for (;;) {
      this.line = this.handle.readline();
      // flag for human-readable alignment block
      if (this.line.startsWith("C4 Alignment:") && !this.hasC4Alignment) this.hasC4Alignment = true;
      if (this.line.startsWith("C4 Alignment:") || this.line.startsWith("vulgar:") || this.line.startsWith("cigar:")) break;
      if (!this.line || this.line.startsWith("-- completed ")) return;
    }
    for (const qresult of this.parseQresult()) {
      qresult.program = "exonerate";
      // HACK: so that all descriptions are set
      qresult.description = qresult.description;
      for (const hit of qresult) hit.description = hit.description;
      yield qresult;
    }
  }

  /** Read the file handle until the given bool function returns True. */
  protected readUntil(found: (line: string) => boolean): void {
    while (this.line && !found(this.line)) this.line = this.handle.readline();
  }

  /**
   * Read what this reader's own lines say of one alignment.
   *
   * @param header - What the header said, if the file has headers.
   * @returns The same, with the alignment's numbers added.
   */
  protected abstract parseAlignmentBlock(header: Parsed): Parsed;

  /** Parse the header of a full alignment: the lines from `Query:` to the first blank one. */
  private parseAlignmentHeader(): Parsed {
    // read all header lines and store them
    const alnHeader: string[] = [];
    // header is everything before the first empty line
    while (pyStrip(this.line)) {
      alnHeader.push(pyStrip(this.line));
      this.line = this.handle.readline();
    }
    // then parse them
    const qresult: Dict = new Map();
    const hit: Dict = new Map();
    const hsp: Dict = new Map();
    const pair = (line: string): [string, string] => {
      // `line.split(" ", 4)[2:5:2]`, unpacked into two
      const parts = splitMax(line, 4).filter((_part, i) => i === 2 || i === 4);
      if (parts.length !== 2) throw new ValueError(`not enough values to unpack (expected 2, got ${parts.length})`);
      return parts as [string, string];
    };
    for (const line of alnHeader) {
      // query line
      if (line.startsWith("Query:")) {
        const [id, description] = parseHitOrQueryLine(line);
        qresult.set("id", id).set("description", description);
      } else if (line.startsWith("Target:")) {
        const [id, description] = parseHitOrQueryLine(line);
        hit.set("id", id).set("description", description);
      } else if (line.startsWith("Model:")) {
        const parts = splitMax(line, 1);
        if (parts.length < 2) throw new IndexError("list index out of range");
        qresult.set("model", parts[1]);
      } else if (line.startsWith("Raw score:")) {
        const parts = splitMax(line, 2);
        if (parts.length < 3) throw new IndexError("list index out of range");
        hsp.set("score", parts[2]);
      } else if (line.startsWith("Query range:")) {
        // line is always 'Query range: \d+ -> \d+', so we can pluck the numbers directly
        const [start, end] = pair(line);
        hsp.set("query_start", start).set("query_end", end);
      } else if (line.startsWith("Target range:")) {
        const [start, end] = pair(line);
        hsp.set("hit_start", start).set("hit_end", end);
      }
    }
    // determine strand: a protein has none, and DNA says in its description
    const [qresultStrand, qresultDesc] = strandFromDesc(need<string>(qresult, "description"), need<string>(qresult, "model").includes("protein2"));
    hsp.set("query_strand", qresultStrand);
    qresult.set("description", qresultDesc);
    const [hitStrand, hitDesc] = strandFromDesc(need<string>(hit, "description"), need<string>(qresult, "model").includes("2protein"));
    hsp.set("hit_strand", hitStrand);
    hit.set("description", hitDesc);
    return { qresult, hit, hsp };
  }

  /** Yield QueryResult objects: an alignment is an HSP, a run of them against one target a hit, a run for one query its results. */
  private *parseQresult(): Generator<QueryResult> {
    let atEnd = false;
    let curQid: unknown = null;
    let curHid: unknown = null;
    let prevQid: unknown = null;
    let prevHid: unknown = null;
    let cur: Parsed | null = null;
    let prev: Parsed | null = null;
    let hitList: Hit[] = [];
    let hspList: HSP[] = [];
    // if the file has c4 alignments, use that as the alignment mark
    if (this.hasC4Alignment) this.alnMark = "C4 Alignment:";
    for (;;) {
      this.readUntil((line) => line.startsWith(this.alnMark));
      if (cur !== null) {
        prev = cur;
        prevQid = curQid;
        prevHid = curHid;
      }
      // only parse the result row if it's not EOF
      if (this.line) {
        let header: Parsed = { qresult: new Map(), hit: new Map(), hsp: new Map() };
        if (this.hasC4Alignment) {
          this.readUntil((line) => pyStrip(line).startsWith("Query:"));
          header = this.parseAlignmentHeader();
        }
        // parse the block contents
        cur = this.parseAlignmentBlock(header);
        curQid = need(cur.qresult, "id");
        curHid = need(cur.hit, "id");
      } else {
        atEnd = true;
        curQid = null;
        curHid = null;
        // With the file at its end and no alignment read from it, Python goes round this loop for ever. The port stops.
        if (prev === null) return;
      }
      // get the state of hit and qresult
      const newQresult = prevQid !== curQid;
      // new hits are hits with different ids or hits in a new query
      const newHit = prevHid !== curHid || newQresult;
      if (prev !== null) {
        hspList.push(createHsp(prevHid as string, prevQid as string, prev.hsp));
        // create hit object when we've finished parsing all its hsps, i.e. when hit state is new
        if (newHit) {
          const hit = new Hit(hspList);
          for (const [attr, value] of prev.hit) setAttr(hit, attr, value);
          hitList.push(hit);
          hspList = [];
        }
        // create qresult and yield if we're at a new qresult or at EOF
        if (newQresult || atEnd) {
          const qresult = new QueryResult([], prevQid as string);
          for (const hit of hitList) qresult.absorb(hit);
          for (const [attr, value] of prev.qresult) setAttr(qresult, attr, value);
          yield qresult;
          // if we're at EOF, break
          if (atEnd) break;
          hitList = [];
        }
      }
      // only readline() here if we're not parsing C4 alignments: those readline() until the next alignment themselves
      if (!this.hasC4Alignment) this.line = this.handle.readline();
    }
  }
}

export { pyAssert };
