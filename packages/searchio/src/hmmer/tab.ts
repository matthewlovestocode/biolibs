/**
 * HMMER 3's table of hits: `Bio.SearchIO.HmmerIO.hmmer3_tab` (`--tblout`).
 *
 * One line for every hit of every query, in columns separated by runs of spaces, with the hit's description —
 * which may have spaces of its own — last. There are no coordinates in it: an HSP is made for each hit, to hold
 * the scores of its best domain.
 */
import { IndexError, pyFloat, pyInt, pyPercent, pyStr, pyStrip, ValueError } from "@biolibs/core";
import { getAttr, setAttr } from "../io/attrs.js";
import type { TextHandle, WriteTarget } from "../io/handle.js";
import { HSP, HSPFragment, Hit, QueryResult } from "../model/index.js";

/** What one row says of each of the four objects it becomes, by Biopython's names for the attributes. */
export interface ParsedRow {
  /** Of the query. */
  qresult: [string, unknown][];
  /** Of the hit. */
  hit: [string, unknown][];
  /** Of the HSP. */
  hsp: [string, unknown][];
  /** Of the fragment. */
  frag: [string, unknown][];
}

/** A row's columns: what is between its spaces. */
export const columns = (line: string): string[] => pyStrip(line).split(" ").filter((x) => x !== "");

/** Python's `len()` of a string, which is a `TypeError` for anything a reader would not have put there. */
export function len(value: unknown): number {
  if (typeof value !== "string" && !Array.isArray(value)) throw new TypeError("object has no len()");
  return value.length;
}

/**
 * Parser for the HMMER table format: `Hmmer3TabParser`.
 *
 * @example
 * ```ts
 * for (const qresult of new Hmmer3TabParser(new TextHandle(table))) qresult.get(0).evalue;
 * ```
 */
export class Hmmer3TabParser implements Iterable<QueryResult> {
  /** The line being read. */
  protected line: string;

  /** @param handle - The file. */
  constructor(protected readonly handle: TextHandle) {
    this.line = this.handle.readline();
  }

  /** @returns Each query's results, as the file gives them. */
  *[Symbol.iterator](): Generator<QueryResult> {
    // read through the header if it exists
    while (this.line.startsWith("#")) this.line = this.handle.readline();
    // if we have result rows, parse it
    if (this.line) yield* this.parseQresult();
  }

  /** Return a dictionary of parsed row values. */
  protected parseRow(): ParsedRow {
    const cols = columns(this.line);
    // if len(cols) > 19, we have extra description columns; combine them all into one string in the 19th column
    if (cols.length < 18) throw new ValueError(pyPercent("Less columns than expected, only %i", cols.length));
    if (cols.length === 18) throw new IndexError("list assignment index out of range");
    cols[18] = cols.slice(18).join(" ");
    const f = (i: number): number => pyFloat(cols[i]!);
    const n = (i: number): number => pyInt(cols[i]!);
    return {
      // assign parsed column data into qresult, hit, and hsp dicts
      qresult: [["id", cols[2]], ["accession", cols[3]]],
      hit: [
        ["id", cols[0]], ["accession", cols[1]], ["evalue", f(4)], ["bitscore", f(5)], ["bias", f(6)], ["domain_exp_num", f(10)], ["region_num", n(11)], ["cluster_num", n(12)],
        ["overlap_num", n(13)], ["env_num", n(14)], ["domain_obs_num", n(15)], ["domain_reported_num", n(16)], ["domain_included_num", n(17)], ["description", cols[18]],
      ],
      hsp: [["evalue", f(7)], ["bitscore", f(8)], ["bias", f(9)]],
      // strand is always 0, since HMMER now only handles protein
      frag: [["hit_strand", 0], ["query_strand", 0], ["molecule_type", "protein"]],
    };
  }

  /** Return QueryResult objects: every row is a hit, and a run of rows for one query its results. */
  protected *parseQresult(): Generator<QueryResult> {
    let atEnd = false;
    let prevQid: unknown = null;
    let curQid: unknown = null;
    let cur: ParsedRow | null = null;
    let prev: ParsedRow | null = null;
    let hitList: Hit[] = [];
    for (;;) {
      // store previous line's parsed values for all lines after the first
      if (cur !== null) {
        prev = cur;
        prevQid = curQid;
      }
      // only parse the result row if it's not EOF or a comment line
      if (this.line && !this.line.startsWith("#")) {
        cur = this.parseRow();
        curQid = cur.qresult[0]![1];
      } else {
        atEnd = true;
        // mock value for cur_qid, since we have nothing to parse
        curQid = null;
      }
      const newQresult = prevQid !== curQid;
      if (prev !== null) {
        // since domain tab formats only have 1 Hit per line we always create HSPFragment, HSP, and Hit per line
        const frag = new HSPFragment(prev.hit[0]![1] as string, prevQid as string);
        for (const [attr, value] of prev.frag) setAttr(frag, attr, value);
        const hsp = new HSP([frag]);
        for (const [attr, value] of prev.hsp) setAttr(hsp, attr, value);
        const hit = new Hit([hsp]);
        for (const [attr, value] of prev.hit) setAttr(hit, attr, value);
        hitList.push(hit);
        // create qresult and yield if we're at a new qresult or at EOF
        if (newQresult || atEnd) {
          const qresult = new QueryResult(hitList, prevQid as string);
          for (const [attr, value] of prev.qresult) setAttr(qresult, attr, value);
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

/** The first of the query results, and all of them again: what the table writers need, as `next()` and `chain()` give it in Python. */
export function peek(qresults: Iterable<QueryResult>): { first: QueryResult | null; all: Iterable<QueryResult> } {
  const iterator = qresults[Symbol.iterator]();
  const first = iterator.next();
  if (first.done) return { first: null, all: [] };
  return {
    first: first.value,
    all: (function* (): Generator<QueryResult> {
      yield first.value;
      for (let step = iterator.next(); !step.done; step = iterator.next()) yield step.value;
    })(),
  };
}

/** A column of text: left-justified, as `%-*s` writes it. */
export const left = (width: number, value: unknown): string => pyStr(value).padEnd(width);
/** A column of text: right-justified, as `%*s` writes it. */
export const right = (width: number, value: unknown): string => pyStr(value).padStart(width);

/**
 * Writer for the hmmer3-tab output format: `Hmmer3TabWriter`.
 *
 * @example
 * ```ts
 * const out = new TextSink();
 * new Hmmer3TabWriter(out).writeFile(parse(table, "hmmer3-tab"));
 * ```
 */
export class Hmmer3TabWriter {
  /** @param handle - Where to write. */
  constructor(private readonly handle: WriteTarget) {}

  /**
   * Write to the handle.
   *
   * @param qresults - The query results. The header's columns are as wide as the first one's names need.
   * @returns The numbers of query results, hits, HSPs and fragments written.
   */
  writeFile(qresults: Iterable<QueryResult>): [number, number, number, number] {
    let [qresultCounter, hitCounter, hspCounter, fragCounter] = [0, 0, 0, 0];
    const { first, all } = peek(qresults);
    if (first === null) {
      this.handle.write(this.buildHeader());
      return [0, 0, 0, 0];
    }
    this.handle.write(this.buildHeader(first));
    for (const qresult of all) {
      if (qresult.length === 0) continue;
      this.handle.write(this.buildRow(qresult));
      qresultCounter += 1;
      hitCounter += qresult.length;
      for (const hit of qresult) {
        hspCounter += hit.length;
        fragCounter += hit.fragments.length;
      }
    }
    return [qresultCounter, hitCounter, hspCounter, fragCounter];
  }

  /** Create an HMMER table header. */
  private buildHeader(firstQresult: QueryResult | null = null): string {
    // calculate whitespace required: adapted from HMMER's source: src/p7_tophits.c#L1083
    let [qnamew, tnamew, qaccw, taccw] = [20, 20, 10, 10];
    if (firstQresult !== null) {
      qnamew = 20; // why doesn't the above max(20, len(first_qresult.id)) work?
      tnamew = Math.max(20, len(firstQresult.get(0).id));
      qaccw = Math.max(10, len(getAttr(firstQresult, "accession")));
      taccw = Math.max(10, len(getAttr(firstQresult.get(0), "accession")));
    }
    const s = (widths: number[], names: string[]): string => names.map((name, i) => right(widths[i]!, name)).join(" ");
    const tail = [9, 6, 5, 9, 6, 5, 5, 3, 3, 3, 3, 3, 3, 3];
    return "#" + " ".repeat(tnamew + qnamew + taccw + qaccw + 2) + " " + s([22, 22, 33], ["--- full sequence ----", "--- best 1 domain ----", "--- domain number estimation ----"]) + "\n" +
      "#" + [left(tnamew - 1, " target name"), left(taccw, "accession"), left(qnamew, "query name"), left(qaccw, "accession")].join(" ") + " " +
      s(tail, ["  E-value", " score", " bias", "  E-value", " score", " bias", "exp", "reg", "clu", " ov", "env", "dom", "rep", "inc"]) + " description of target\n" +
      "#" + s([tnamew - 1, taccw, qnamew, qaccw], ["-------------------", "----------", "--------------------", "----------"]) + " " +
      s(tail, ["---------", "------", "-----", "---------", "------", "-----", "---", "---", "---", "---", "---", "---", "---", "---"]) + " ---------------------\n";
  }

  /** Return a string or one row or more of the QueryResult object. */
  private buildRow(qresult: QueryResult): string {
    let rows = "";
    // calculate whitespace required: adapted from HMMER's source: src/p7_tophits.c#L1083
    const qnamew = Math.max(20, len(qresult.id));
    const tnamew = Math.max(20, len(qresult.get(0).id));
    const qaccw = Math.max(10, len(getAttr(qresult, "accession")));
    const taccw = Math.max(10, len(getAttr(qresult.get(0), "accession")));
    for (const hit of qresult) {
      const best = hit.hsps[0]!;
      const names = [left(tnamew, hit.id), left(taccw, getAttr(hit, "accession")), left(qnamew, qresult.id), left(qaccw, getAttr(qresult, "accession"))].join(" ");
      rows += names + " " + pyPercent(
        "%9.2g %6.1f %5.1f %9.2g %6.1f %5.1f %5.1f %3d %3d %3d %3d %3d %3d %3d %s\n",
        getAttr(hit, "evalue"), getAttr(hit, "bitscore"), getAttr(hit, "bias"), getAttr(best, "evalue"), getAttr(best, "bitscore"), getAttr(best, "bias"),
        getAttr(hit, "domain_exp_num"), getAttr(hit, "region_num"), getAttr(hit, "cluster_num"), getAttr(hit, "overlap_num"), getAttr(hit, "env_num"),
        getAttr(hit, "domain_obs_num"), getAttr(hit, "domain_reported_num"), getAttr(hit, "domain_included_num"), hit.description,
      );
    }
    return rows;
  }
}
