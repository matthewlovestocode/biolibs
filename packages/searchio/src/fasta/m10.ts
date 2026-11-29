/**
 * Bill Pearson's FASTA programs' machine-readable output: `Bio.SearchIO.FastaIO` (`fasta-m10`, what `-m 10` writes).
 *
 * For each query a block of `; name: value` lines saying how the search was run, then for each hit its scores,
 * and the query and the hit each as a few lines of the same and its sequence — shown with some of what lies
 * either side of the alignment, which is trimmed off here by the positions given.
 */
import { AssertionError, AttributeError, IndexError, KeyError, pyFloat, pyInt, pyPercent, pyRepr, pyStrip, UnboundLocalError, ValueError } from "@biolibs/core";
import { setAttr } from "../io/attrs.js";
import type { TextHandle } from "../io/handle.js";
import { Lines } from "../io/lines.js";
import { HSP, HSPFragment, Hit, QueryResult } from "../model/index.js";

// precompile regex patterns: the programs this reader knows the output of
const RE_FLAVS = /^(?:t?fast[afmsxy]|pr[sf][sx]|lalign|[gs]?[glso]search)/;
// regex for the query's line: its id, its description if any, and its length
const RE_ID_DESC_SEQLEN = />>>(.+?)\s+(.*?) *- (\d+) (?:aa|nt)\s*$/;
// regex for an attribute line: what follows the first underscore of its name, and its value
const RE_ATTR = /^; [a-z]+(_[ \w-]+):\s+(.*)(?=\n?$)/;

type Caster = "int" | "float";
// attribute name mappings
const HSP_ATTR_MAP: { [name: string]: [string, Caster] } = {
  _initn: ["initn_score", "int"], _init1: ["init1_score", "int"], _opt: ["opt_score", "int"], "_s-w opt": ["opt_score", "int"], "_z-score": ["z_score", "float"],
  _bits: ["bitscore", "float"], _expect: ["evalue", "float"], _score: ["sw_score", "int"], _ident: ["ident_pct", "float"], _sim: ["pos_pct", "float"],
};

/** Where in an alignment the reader is: before either sequence, in the query's lines, in the hit's, or in the line of marks. */
type State = "none" | "query" | "hit" | "cons";
type Dict = Map<string, string>;
interface ParsedHsp { query: Dict; hit: Dict }

function pyAssert(condition: boolean, message = ""): asserts condition {
  if (!condition) throw new AssertionError(message);
}
/** Python's `d[key]`. */
function need(d: Dict, key: string): string {
  const value = d.get(key);
  if (value === undefined) throw new KeyError(pyRepr(key));
  return value;
}
/** Python's `str()` of a dictionary of text. */
const reprDict = (d: Dict): string => "{" + [...d].map(([k, v]) => `${pyRepr(k)}: ${pyRepr(v)}`).join(", ") + "}";
/** Python's `None[...]`. */
const noneSubscript = (): TypeError => new TypeError("'NoneType' object is not subscriptable");
const noneHas = (attribute: string): AttributeError => new AttributeError(`'NoneType' object has no attribute '${attribute}'`);

/** Append Hits without alignments into QueryResults: the hits a table at the top lists and the alignments below do not show. */
function setQresultHits(qresult: QueryResult | null, hitRows: readonly string[]): QueryResult | null {
  for (const hitRow of hitRows) {
    const space = hitRow.indexOf(" ");
    if (space === -1) throw new ValueError("not enough values to unpack (expected 2, got 1)");
    const hitId = hitRow.slice(0, space);
    if (qresult === null) throw new TypeError("argument of type 'NoneType' is not iterable");
    if (!qresult.has(hitId)) qresult.append(new Hit([new HSP([new HSPFragment(hitId, qresult.id)])]));
  }
  return qresult;
}

/** Get HSPs sequences: where, in the sequence as displayed, the alignment itself starts and stops. */
function alnSliceCoords(parsedHsp: Dict): [number, number] {
  const seq = need(parsedHsp, "seq");
  const seqStripped = seq.replace(/^-+/, "").replace(/-+$/, "");
  const dispStart = pyInt(need(parsedHsp, "_display_start"));
  let start = pyInt(need(parsedHsp, "_start"));
  let stop = pyInt(need(parsedHsp, "_stop"));
  if (start <= stop) {
    start = start - dispStart;
    stop = stop - dispStart + 1;
  } else {
    start = dispStart - start;
    stop = dispStart - stop + 1;
  }
  stop += seqStripped.split("-").length - 1;
  if (!(0 <= start && start < stop && stop <= seqStripped.length)) {
    throw new ValueError(pyPercent("Problem with sequence start/stop,\n%s[%i:%i]\n%s", seq, start, stop, reprDict(parsedHsp)));
  }
  return [start, stop];
}

/** Set HSPs sequences: trim each to the alignment, and give the fragment its sequences, coordinates and strands. */
function setHspSeqs(hsp: HSP | null, parsed: ParsedHsp | null, program: string): void {
  // get aligned sequences and set them to Hit object
  let start = 0;
  for (const seqType of ["hit", "query"] as const) {
    if (program.includes("tfast")) continue;
    if (parsed === null) throw noneSubscript();
    const pseq = parsed[seqType];
    let stop: number;
    [start, stop] = alnSliceCoords(pseq);
    const seq = need(pseq, "seq");
    const startAdj = /^-*/.exec(seq)![0].length;
    const stopAdj = /-*$/.exec(seq)![0].length;
    start = start + startAdj;
    stop = stop + startAdj - stopAdj;
    pseq.set("seq", seq.slice(start, stop));
  }
  if (parsed === null) throw noneSubscript();
  const [qlen, hlen] = [need(parsed.query, "seq").length, need(parsed.hit, "seq").length];
  if (qlen !== hlen) throw new ValueError(pyPercent("Length mismatch: %r %r", qlen, hlen));
  if (hsp === null) throw noneHas("aln_annotation");
  const annotation = hsp.alnAnnotation as Map<string, unknown>;
  if (annotation.has("similarity")) {
    // only using 'start' since FASTA seems to have trimmed the 'excess' end part
    const similarity = (annotation.get("similarity") as string).slice(start);
    annotation.set("similarity", similarity);
    // hit or query works equally well here
    pyAssert(similarity.length === hlen);
  }
  // query and hit sequence types must be the same
  pyAssert(need(parsed.query, "_type") === need(parsed.hit, "_type"));
  const moleculeType = need(parsed.query, "_type") === "D" ? "DNA" : "protein";
  const fragment = hsp.fragment;
  fragment.moleculeType = moleculeType;
  for (const seqType of ["hit", "query"] as const) {
    // get and set start and end coordinates
    const from = pyInt(need(parsed[seqType], "_start"));
    const to = pyInt(need(parsed[seqType], "_stop"));
    setAttr(fragment, seqType + "_start", Math.min(from, to) - 1);
    setAttr(fragment, seqType + "_end", Math.max(from, to));
    // set seq and molecule type
    setAttr(fragment, seqType, need(parsed[seqType], "seq"));
    // set strand based on coordinates, and to 0 for a protein
    setAttr(fragment, seqType + "_strand", moleculeType !== "protein" ? (from <= to ? 1 : -1) : 0);
  }
}

/** Python's `line.strip("\r\n")`. */
const stripEnds = (line: string): string => line.replace(/^[\r\n]+/, "").replace(/[\r\n]+$/, "");

/**
 * Parser for Bill Pearson's FASTA suite's -m 10 output: `FastaM10Parser`.
 *
 * @example
 * ```ts
 * for (const qresult of new FastaM10Parser(new TextHandle(output))) qresult.program;   // "fasta", "ssearch", ...
 * ```
 */
export class FastaM10Parser implements Iterable<QueryResult> {
  private readonly handle: Lines;
  private line = "";
  /** What the head of the file says: the program and its version. */
  readonly preamble: Map<string, string>;

  /**
   * @param handle - The file.
   * @throws ValueError if the file ends before its first query: Biopython reads the end for ever.
   */
  constructor(handle: TextHandle) {
    this.handle = new Lines(handle);
    this.preamble = this.parsePreamble();
  }

  /** @returns Each query's results, in the file's order. */
  *[Symbol.iterator](): Generator<QueryResult> {
    for (const qresult of this.parseQresult()) {
      if (qresult === null) throw noneHas("description");
      // re-set desc, for hsp query description
      qresult.description = qresult.description;
      yield qresult;
    }
  }

  /** Parse the Fasta preamble for Fasta flavor and version. */
  private parsePreamble(): Map<string, string> {
    const preamble = new Map<string, string>();
    let line: string;
    for (;;) {
      line = this.handle.readline();
      // this should be the line just before the first qresult
      if (line.startsWith("Query")) break;
      // try to match for version line
      if (line.startsWith(" version")) {
        const parts = line.split(" ");
        if (parts.length < 3) throw new IndexError("list index out of range");
        preamble.set("version", parts[2]!);
      } else {
        // try to match for flavor line
        const flav = RE_FLAVS.exec(line.toLowerCase());
        if (flav) preamble.set("program", flav[0]);
      }
    }
    this.line = line;
    return preamble;
  }

  /** Parse hit table rows: a blank row for every blank line under the table's heading. */
  private parseHitTable(): string[] {
    // parse hit table until we see an empty line
    const hitRows: string[] = [];
    let line: string;
    for (;;) {
      line = this.handle.readline();
      if (!line || pyStrip(line)) break;
      hitRows.push("");
    }
    this.line = line;
    return hitRows;
  }

  private *parseQresult(): Generator<QueryResult | null> {
    // initial qresult value
    let qresult: QueryResult | null = null;
    let hitRows: string[] = [];
    let queryId: string | undefined;
    let line = this.line;
    for (;;) {
      // one line before the hit table
      if (line.startsWith("The best scores are:")) {
        // parse hit table if flag is set
        hitRows = this.parseHitTable();
        line = this.handle.readline();
      } else if (pyStrip(line) === ">>>///" || !line) {
        // end of query, or end of file
        yield setQresultHits(qresult, hitRows);
        break;
      } else if (!line.startsWith(">>>") && line.includes(">>>")) {
        // the beginning of a new query
        // if qresult is filled, yield it first
        if (qresult !== null) yield setQresultHits(qresult, hitRows);
        const regx = RE_ID_DESC_SEQLEN.exec(line);
        if (regx === null) throw noneHas("group");
        queryId = regx[1]!;
        const seqLen = regx[3]!;
        const desc = regx[2]!;
        qresult = new QueryResult([], queryId);
        qresult.seqLen = pyInt(seqLen);
        // get target from the next line
        line = this.handle.readline();
        const words = line.split(" ").filter((x) => x !== "");
        if (words.length < 2) throw new IndexError("list index out of range");
        qresult.target = pyStrip(words[1]!);
        qresult.description = desc;
        // set values from preamble
        for (const [key, value] of this.preamble) setAttr(qresult, key, value);
        line = this.handle.readline();
      } else if (line.startsWith(">>>") && pyStrip(line) !== ">>><<<") {
        // the beginning of the query's alignments
        if (qresult === null) throw noneHas("id");
        pyAssert(line.slice(3).startsWith(qresult.id as string), line);
        if (queryId === undefined) throw new UnboundLocalError("cannot access local variable 'query_id' where it is not associated with a value");
        for (const [hit, strand] of this.parseHit(queryId)) {
          // re-set desc, for hsp hit and query description
          hit.description = hit.description;
          hit.queryDescription = qresult.description;
          // if hit is not in qresult, append it
          if (!qresult.has(hit.id as string)) qresult.append(hit);
          else {
            // otherwise, it might be the same hit with a different strand: add its HSPs to the one already there
            for (const hsp of hit.hsps) {
              pyAssert(strand !== hsp.queryStrand);
              (qresult.get(hit.id as string) as Hit).append(hsp);
            }
          }
        }
        line = this.line;
      } else line = this.handle.readline();
    }
    this.line = line;
  }

  private *parseHit(queryId: string): Generator<[Hit, number | null]> {
    let line: string;
    for (;;) {
      line = this.handle.readline();
      if (line.startsWith(">>")) break;
    }
    let state: State = "none";
    const strand: number | null = null;
    let hspList: HSP[] = [];
    let hsp: HSP | null = null;
    let parsedHsp: ParsedHsp | null = null;
    let hitDesc: string | null = null;
    let seqLen: number | null = null;
    let hitId: string | undefined;
    const program = (): string => {
      const value = this.preamble.get("program");
      if (value === undefined) throw new KeyError("'program'");
      return value;
    };
    const finish = (): Hit => {
      const hit = new Hit(hspList);
      hit.description = hitDesc;
      hit.seqLen = seqLen;
      return hit;
    };
    const parsed = (): ParsedHsp => {
      if (parsedHsp === null) throw noneSubscript();
      return parsedHsp;
    };
    const fragment = (): HSPFragment => {
      if (hsp === null) throw noneHas("fragment");
      return hsp.fragment;
    };
    const similarity = (annotation: Map<string, unknown>, more: string): void => {
      if (!annotation.has("similarity")) throw new KeyError("'similarity'");
      annotation.set("similarity", (annotation.get("similarity") as string) + more);
    };
    const firstWord = (): string => line.slice(1).split(" ")[0]!;
    for (;;) {
      // yield hit if we've reached the start of a new query or the end of the search
      this.line = this.handle.readline();
      if ([">>><<<", ">>>///"].includes(pyStrip(this.line)) || (!this.line.startsWith(">>>") && this.line.includes(">>>"))) {
        // append last parsed_hsp['hit']['seq'] line
        if (state === "hit") parsed().hit.set("seq", need(parsed().hit, "seq") + pyStrip(line));
        else if (state === "cons") {
          if (hsp === null) throw noneHas("aln_annotation");
          similarity(hsp.alnAnnotation as Map<string, unknown>, stripEnds(line));
        }
        // process HSP alignment and coordinates
        setHspSeqs(hsp, parsedHsp, program());
        yield [finish(), strand];
        hspList = [];
        break;
      }
      // yield hit and create a new one if we're still in the same query
      if (line.startsWith(">>")) {
        // try yielding, if we have hsps
        if (hspList.length > 0) {
          setHspSeqs(hsp, parsedHsp, program());
          yield [finish(), strand];
          hspList = [];
        }
        // try to get the hit id and desc, and handle cases without descs
        const rest = pyStrip(line.slice(2));
        const space = rest.indexOf(" ");
        hitId = space === -1 ? rest : rest.slice(0, space);
        hitDesc = space === -1 ? "" : rest.slice(space + 1);
        // create the HSP object for Hit
        hsp = new HSP([new HSPFragment(hitId, queryId)]);
        hspList.push(hsp);
        // set or reset the state to none
        state = "none";
        parsedHsp = { query: new Map(), hit: new Map() };
      } else if (line.startsWith(">--")) {
        // create and append a new HSP if line starts with '>--'
        // set seq attributes of previous hsp
        setHspSeqs(hsp, parsedHsp, program());
        // and create a new one
        if (hitId === undefined) throw new UnboundLocalError("cannot access local variable 'hit_id' where it is not associated with a value");
        hsp = new HSP([new HSPFragment(hitId, queryId)]);
        hspList.push(hsp);
        // set the state ~ none yet
        state = "none";
        parsedHsp = { query: new Map(), hit: new Map() };
      } else if (line.startsWith(">")) {
        // this is either query or hit data in the HSP, depending on the state
        if (state === "none") {
          // make sure it's the correct query
          if (!queryId.startsWith(firstWord())) throw new ValueError(`${pyRepr(queryId)} vs ${pyRepr(line)}`);
          state = "query";
          parsed().query.set("seq", "");
        } else if (state === "query") {
          // make sure it's the correct hit
          if (hitId === undefined) throw new UnboundLocalError("cannot access local variable 'hit_id' where it is not associated with a value");
          pyAssert(hitId.startsWith(firstWord()));
          state = "hit";
          parsed().hit.set("seq", "");
        }
      } else if (line.startsWith("; al_cons")) {
        // check for conservation block
        state = "cons";
        fragment().alnAnnotation.set("similarity", "");
      } else if (line.startsWith(";")) {
        // the attribute lines
        const regx = RE_ATTR.exec(pyStrip(line));
        if (regx === null) throw noneHas("group");
        const name = regx[1]!;
        const text = regx[2]!;
        // for values before the '>...' query block
        if (state === "none") {
          if (Object.hasOwn(HSP_ATTR_MAP, name)) {
            const [attrName, caster] = HSP_ATTR_MAP[name]!;
            let value = caster === "int" ? pyInt(text) : pyFloat(text);
            if (name === "_ident" || name === "_sim") value *= 100;
            if (hsp === null) throw noneHas(attrName);
            setAttr(hsp, attrName, value);
          }
        } else if (state === "query") parsed().query.set(name, text);
        else if (state === "hit") {
          // otherwise we must be in the hit block; the hit's length is the hit's, not the alignment's
          if (name === "_len") seqLen = pyInt(text);
          else parsed().hit.set(name, text);
        } else throw new ValueError(pyPercent("Unexpected line: %r", line));
      } else {
        // otherwise, it must be lines containing the sequences
        pyAssert(!line.includes(">"));
        // if we're in hit, parse into hsp.hit
        if (state === "hit") parsed().hit.set("seq", need(parsed().hit, "seq") + pyStrip(line));
        else if (state === "query") parsed().query.set("seq", need(parsed().query, "seq") + pyStrip(line));
        else if (state === "cons") similarity(fragment().alnAnnotation, stripEnds(line));
        // we should not get here!
        else throw new ValueError(pyPercent("Unexpected line: %r", line));
      }
      line = this.line;
    }
  }
}
