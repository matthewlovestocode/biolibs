/**
 * HMMER 3's table of domains: `Bio.SearchIO.HmmerIO.hmmer3_domtab` (`--domtblout`).
 *
 * One line for every domain of every hit, with where it lies in the profile and in the sequence. Which of the
 * two is the query depends on the program: `hmmscan` searches profiles with a sequence, `hmmsearch` and `phmmer`
 * sequences with a profile. The file does not say which wrote it, so the format's name has to.
 */
import { AssertionError, AttributeError, pyFloat, pyInt, pyPercent } from "@biolibs/core";
import { getAttr, setAttr } from "../io/attrs.js";
import type { TextHandle, WriteTarget } from "../io/handle.js";
import { HSP, HSPFragment, Hit, QueryResult } from "../model/index.js";
import { Hmmer3TabParser, columns, left, len, peek, right, type ParsedRow } from "./tab.js";

function pyAssert(condition: boolean): asserts condition {
  if (!condition) throw new AssertionError("");
}

/** Python's `value + 1`. */
function plusOne(value: unknown): number {
  if (typeof value !== "number") throw new TypeError("unsupported operand type(s) for +: 'NoneType' and 'int'");
  return value + 1;
}

/**
 * Base hmmer3-domtab iterator: `Hmmer3DomtabParser`.
 *
 * @example
 * ```ts
 * const parser = new Hmmer3DomtabParser(new TextHandle(table), true);   // as hmmscan wrote it
 * ```
 */
export class Hmmer3DomtabParser extends Hmmer3TabParser {
  /**
   * @param handle - The file.
   * @param hmmAsHit - Whether the profiles are the hits (`hmmscan`) or the queries (`hmmsearch`, `phmmer`).
   */
  constructor(handle: TextHandle, private readonly hmmAsHit: boolean) {
    super(handle);
  }

  /** Return a dictionary of parsed row values. */
  protected override parseRow(): ParsedRow {
    const cols = columns(this.line);
    // if len(cols) > 23, we have extra description columns; combine them all into one string in the 23rd column
    if (cols.length > 23) cols[22] = cols.slice(22).join(" ");
    else if (cols.length < 23) {
      cols.push("");
      pyAssert(cols.length === 23);
    }
    const f = (i: number): number => pyFloat(cols[i]!);
    const n = (i: number): number => pyInt(cols[i]!);
    const qresult: [string, unknown][] = [["id", cols[3]], ["accession", cols[4]], ["seq_len", n(5)]];
    const hit: [string, unknown][] = [["id", cols[0]], ["accession", cols[1]], ["seq_len", n(2)], ["evalue", f(6)], ["bitscore", f(7)], ["bias", f(8)], ["description", cols[22]]];
    const hsp: [string, unknown][] = [
      ["domain_index", n(9)], ["evalue_cond", f(11)], ["evalue", f(12)], ["bitscore", f(13)], ["bias", f(14)], ["env_start", n(19) - 1], ["env_end", n(20)], ["acc_avg", f(21)],
    ];
    // strand is always 0, since HMMER now only handles protein
    let [hitStart, hitEnd, queryStart, queryEnd] = [n(15) - 1, n(16), n(17) - 1, n(18)];
    // switch hmm<-->ali coordinates if hmm is not hit
    if (!this.hmmAsHit) [hitStart, hitEnd, queryStart, queryEnd] = [queryStart, queryEnd, hitStart, hitEnd];
    const frag: [string, unknown][] = [["hit_strand", 0], ["query_strand", 0], ["hit_start", hitStart], ["hit_end", hitEnd], ["query_start", queryStart], ["query_end", queryEnd], ["molecule_type", "protein"]];
    return { qresult, hit, hsp, frag };
  }

  /** Return QueryResult objects: every row is an HSP, a run of rows for one target a hit, a run for one query its results. */
  protected override *parseQresult(): Generator<QueryResult> {
    let atEnd = false;
    let prevQid: unknown = null;
    let prevHid: unknown = null;
    let curQid: unknown = null;
    let curHid: unknown = null;
    let cur: ParsedRow | null = null;
    let prev: ParsedRow | null = null;
    let hitList: Hit[] = [];
    let hspList: HSP[] = [];
    for (;;) {
      // store previous line's parsed values, for every line after the 1st
      if (cur !== null) {
        prev = cur;
        prevQid = curQid;
        prevHid = curHid;
      }
      // only parse the line if it's not EOF or a comment line
      if (this.line && !this.line.startsWith("#")) {
        cur = this.parseRow();
        curQid = cur.qresult[0]![1];
        curHid = cur.hit[0]![1];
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
      // start creating objects after the first line (i.e. prev is filled)
      if (prev !== null) {
        // each line is basically an HSP with one HSPFragment
        const frag = new HSPFragment(prevHid as string, prevQid as string);
        for (const [attr, value] of prev.frag) setAttr(frag, attr, value);
        const hsp = new HSP([frag]);
        for (const [attr, value] of prev.hsp) setAttr(hsp, attr, value);
        hspList.push(hsp);
        // create Hit object when we've finished parsing all its hsps, i.e. when hit state is new
        if (newHit) {
          const hit = new Hit(hspList);
          for (const [attr, value] of prev.hit) setAttr(hit, attr, value);
          hitList.push(hit);
          hspList = [];
        }
        // create a QueryResult object when we've finished parsing a query result, or at EOF
        if (newQresult || atEnd) {
          const qresult = new QueryResult(hitList, prevQid as string);
          for (const [attr, value] of prev.qresult) setAttr(qresult, attr, value);
          yield qresult;
          // if state is EOF, break
          if (atEnd) break;
          hitList = [];
        }
      }
      this.line = this.handle.readline();
    }
  }
}

/**
 * HMMER domain table writer using hmm as hit: `Hmmer3DomtabHmmhitWriter`, and with `hmmAsHit` false
 * `Hmmer3DomtabHmmqueryWriter`.
 *
 * @example
 * ```ts
 * const out = new TextSink();
 * new Hmmer3DomtabWriter(out, true).writeFile(parse(table, "hmmscan3-domtab"));
 * ```
 */
export class Hmmer3DomtabWriter {
  /**
   * @param handle - Where to write.
   * @param hmmAsHit - Whether the profiles are the hits (`hmmscan`) or the queries (`hmmsearch`, `phmmer`).
   */
  constructor(private readonly handle: WriteTarget, private readonly hmmAsHit: boolean) {}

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

  /** Create an HMMER domain table header. */
  private buildHeader(firstQresult: QueryResult | null = null): string {
    // calculate whitespace required: adapted from HMMER's source: src/p7_tophits.c#L1157
    let [qnamew, tnamew, qaccw, taccw] = [20, 20, 10, 10];
    if (firstQresult !== null && firstQresult.length > 0) {
      qnamew = 20;
      tnamew = Math.max(20, len(firstQresult.get(0).id));
      try {
        qaccw = Math.max(10, len(getAttr(firstQresult, "acc")));
        taccw = Math.max(10, len(getAttr(firstQresult.get(0), "acc")));
      } catch (e) {
        if (!(e instanceof AttributeError)) throw e;
        [qaccw, taccw] = [10, 10];
      }
    }
    const s = (widths: number[], names: string[]): string => names.map((name, i) => right(widths[i]!, name)).join(" ");
    const tail = [9, 6, 5, 3, 3, 9, 9, 6, 5, 5, 5, 5, 5, 5, 5, 4];
    return "#" + " ".repeat(tnamew + qnamew - 1 + 15 + taccw + qaccw) + " " +
      s([22, 40, 11, 11, 11], ["--- full sequence ---", "-------------- this domain -------------", "hmm coord", "ali coord", "env coord"]) + "\n" +
      "#" + [left(tnamew - 1, " target name"), left(taccw, "accession"), right(5, "tlen"), left(qnamew, "query name"), left(qaccw, "accession"), right(5, "qlen")].join(" ") + " " +
      s(tail, ["E-value", "score", "bias", "#", "of", "c-Evalue", "i-Evalue", "score", "bias", "from", "to", "from", "to", "from", "to", "acc"]) + " description of target\n" +
      "#" + s([tnamew - 1, taccw, 5, qnamew, qaccw, 5], ["-------------------", "----------", "-----", "--------------------", "----------", "-----"]) + " " +
      s(tail, ["---------", "------", "-----", "---", "---", "---------", "---------", "------", "-----", "-----", "-----", "-----", "-----", "-----", "-----", "----"]) + " ---------------------\n";
  }

  /** Return a string or one row or more of the QueryResult object. */
  private buildRow(qresult: QueryResult): string {
    let rows = "";
    // calculate whitespace required: adapted from HMMER's source: src/p7_tophits.c#L1083
    const qnamew = Math.max(20, len(qresult.id));
    const tnamew = Math.max(20, len(qresult.get(0).id));
    let [qaccw, taccw] = [10, 10];
    let qresultAcc: unknown = "-";
    try {
      qaccw = Math.max(10, len(getAttr(qresult, "accession")));
      taccw = Math.max(10, len(getAttr(qresult.get(0), "accession")));
      qresultAcc = getAttr(qresult, "accession");
    } catch (e) {
      if (!(e instanceof AttributeError)) throw e;
      [qaccw, taccw] = [10, 10];
      qresultAcc = "-";
    }
    for (const hit of qresult) {
      let hitAcc: unknown = "-";
      try {
        hitAcc = getAttr(hit, "accession");
      } catch (e) {
        if (!(e instanceof AttributeError)) throw e;
      }
      for (const hsp of hit.hsps) {
        const [hmmFrom, hmmTo, aliFrom, aliTo] = this.hmmAsHit
          ? [plusOne(hsp.hitStart), hsp.hitEnd, plusOne(hsp.queryStart), hsp.queryEnd]
          : [plusOne(hsp.queryStart), hsp.queryEnd, plusOne(hsp.hitStart), hsp.hitEnd];
        rows += pyPercent(
          `%-${tnamew}s %-${taccw}s %5d %-${qnamew}s %-${qaccw}s %5d %9.2g %6.1f %5.1f %3d %3d %9.2g %9.2g %6.1f %5.1f %5d %5d %5d %5d %5d %5d %4.2f %s\n`,
          hit.id, hitAcc, getAttr(hit, "seq_len"), qresult.id, qresultAcc, getAttr(qresult, "seq_len"), getAttr(hit, "evalue"), getAttr(hit, "bitscore"), getAttr(hit, "bias"),
          getAttr(hsp, "domain_index"), hit.hsps.length, getAttr(hsp, "evalue_cond"), getAttr(hsp, "evalue"), getAttr(hsp, "bitscore"), getAttr(hsp, "bias"),
          hmmFrom, hmmTo, aliFrom, aliTo, plusOne(getAttr(hsp, "env_start")), getAttr(hsp, "env_end"), getAttr(hsp, "acc_avg"), hit.description,
        );
      }
    }
    return rows;
  }
}
