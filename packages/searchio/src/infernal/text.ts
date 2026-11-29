/**
 * Infernal's report for people: `Bio.SearchIO.InfernalIO.infernal_text`.
 *
 * What `cmscan` and `cmsearch` print: for each query a table of matches by score, then each match's alignment —
 * the model's consensus over the sequence, with the structure, the marks and the confidence as rows of their
 * own. A long alignment is shown in screenfuls; a local one may leave out stretches, printed as their lengths
 * (`*[12]*`), and each stretch that is shown becomes a fragment.
 */
import { AttributeError, IndexError, pyFloat, pyInt, pySplit, pyStrip, UnboundLocalError, ValueError } from "@biolibs/core";
import { setAttr } from "../io/attrs.js";
import type { TextHandle } from "../io/handle.js";
import { Lines } from "../io/lines.js";
import { HSP, HSPFragment, Hit, QueryResult } from "../model/index.js";
import { addHitToDict, hitToList, pyAssert, type Attrs, type HitDict } from "./base.js";

// precompile regex patterns for faster processing
const END = "(?=\\n?$)";
// regex for program name capture
const RE_PROGRAM = new RegExp("^# .*?(\\w?cm\\w+) :: .*" + END);
// regex for version string capture
const RE_VERSION = new RegExp("# INFERNAL+ ([\\w+.]{2,}) .*" + END);
// regex for option string capture
const RE_OPT = new RegExp("^# (.+):\\s+(.+)" + END);
// regex for the stretches a local alignment leaves out
const RE_SPLIT_ALN = /(\*\[[ 0-9]+\]\*)+/g;

// divider for the options part of the header, and the marks of the parts of a query's results
const DIV_HEADER_OPT = "# - - -";
const DIV_QUERY_END = "//";
const DIV_QUERY_START = "Query:";
const DIV_HITS_END_CM = "Internal CM pipeline statistics summary:";
const DIV_HITS_END_HMM = "Internal HMM-only pipeline statistics summary:";
const DIV_HIT_SCORE_TABLE = "Hit scores:";
const DIV_NO_HIT = "   [No hits detected that satisfy reporting thresholds]";
const DIV_TABLE_START = " ----   --------- ------";
const DIV_INC_THRESHOLD = " ------ inclusion threshold ------";
const DIV_ALIGNMENT_START = ">> ";

const hitsEnd = (line: string): boolean => line.startsWith(DIV_HITS_END_CM) || line.startsWith(DIV_HITS_END_HMM);
const letters = (text: string): number => text.replace(/[^A-Za-z]/g, "").length;

/** Python's `line.strip().split(" ", 1)[1]`. */
function afterFirstSpace(line: string): string {
  const stripped = pyStrip(line);
  const space = stripped.indexOf(" ");
  if (space === -1) throw new IndexError("list index out of range");
  return stripped.slice(space + 1);
}

/** Python's use of a local variable that was never given a value. */
const unbound = (name: string): UnboundLocalError => new UnboundLocalError(`cannot access local variable '${name}' where it is not associated with a value`);

/**
 * Parser for the Infernal text output: `InfernalTextParser`.
 *
 * @example
 * ```ts
 * for (const qresult of new InfernalTextParser(new TextHandle(report))) qresult.program;   // "cmscan" or "cmsearch"
 * ```
 */
export class InfernalTextParser implements Iterable<QueryResult> {
  private readonly handle: Lines;
  private line: string;
  /** What the head of the report says: the program, its version, the database searched, and the options given. */
  readonly meta: Map<string, string>;

  /** @param handle - The file. */
  constructor(handle: TextHandle) {
    this.handle = new Lines(handle);
    this.line = this.handle.readForward();
    this.meta = this.parseHeader();
  }

  /** @returns Each query's results, in the report's order. */
  *[Symbol.iterator](): Generator<QueryResult> {
    yield* this.parseQresult();
  }

  /** Read the handle until the given function returns True. */
  private readUntil(found: (line: string) => boolean): void {
    while (this.line && !found(this.line)) this.line = this.handle.readForward();
  }

  /** Parse Infernal header (PRIVATE): the lines beginning with '#'. */
  private parseHeader(): Map<string, string> {
    const meta = new Map<string, string>();
    // set to default, in case no alignments are shown: an alignment is assumed unless the options say otherwise
    meta.set("show alignments in output", "yes");
    // bool flag for storing state ~ whether we are parsing the option lines or not
    let hasOpts = false;
    for (;;) {
      // no pound sign means we've left the preamble
      if (!this.line.startsWith("#")) break;
      // dashes could either mean we are entering or leaving the options section, so it's a switch for the has_opts flag
      if (this.line.startsWith(DIV_HEADER_OPT)) {
        if (!hasOpts) hasOpts = true;
        // if flag is already true, that means we're leaving opts so we can break out of the function
        else break;
      } else if (!hasOpts) {
        // try parsing program
        let regx = RE_PROGRAM.exec(this.line);
        if (regx) meta.set("program", regx[1]!);
        // try parsing version
        regx = RE_VERSION.exec(this.line);
        if (regx) meta.set("version", regx[1]!);
      } else {
        const regx = RE_OPT.exec(this.line);
        if (regx === null) throw new AttributeError("'NoneType' object has no attribute 'group'");
        // if target in regx.group(1), then we store the key as target
        if (regx[1]!.includes("target")) meta.set("target", pyStrip(regx[2]!));
        else meta.set(regx[1]!, regx[2]!);
      }
      this.line = this.handle.readForward();
    }
    return meta;
  }

  private showAlignments(): boolean {
    return this.meta.get("show alignments in output") !== "no";
  }

  /** Parse an Infernal query block. */
  private *parseQresult(): Generator<QueryResult> {
    this.readUntil((line) => line.startsWith(DIV_QUERY_START));
    // What Python's locals hold from one query to the next, or do not hold yet.
    let qid: string | undefined;
    let qresultAttrs: Attrs | undefined;
    while (this.line) {
      if (this.line.startsWith(DIV_QUERY_START)) {
        // get query id and length
        const words = pySplit(pyStrip(this.line));
        if (words.length < 2) throw new IndexError("list index out of range");
        qid = words[1]!;
        const qlen = pyInt(words[words.length - 1]!.replace(/\D/g, ""));
        // store qresult attributes
        qresultAttrs = new Map<string, unknown>([
          ["id", qid], ["seq_len", qlen], ["program", this.meta.get("program") ?? null], ["version", this.meta.get("version") ?? null], ["target", this.meta.get("target") ?? null],
        ]);
      } else this.line = this.handle.readForward();
      // get description and accession, if they exist
      let qdesc = "<unknown description>"; // placeholder
      while (!this.line.startsWith(DIV_HIT_SCORE_TABLE)) {
        this.line = this.handle.readForward();
        if (this.line.startsWith("Accession:")) {
          const acc = pyStrip(afterFirstSpace(this.line));
          if (qresultAttrs === undefined) throw unbound("qresult_attrs");
          qresultAttrs.set("accession", acc);
        } else if (this.line.startsWith("Description:")) {
          qdesc = pyStrip(afterFirstSpace(this.line));
          if (qresultAttrs === undefined) throw unbound("qresult_attrs");
          qresultAttrs.set("description", qdesc);
        }
      }
      // parse the query hits
      let hitList: Hit[] = [];
      while (this.line && !this.line.startsWith(DIV_QUERY_END)) {
        if (qid === undefined) throw unbound("qid");
        hitList = this.parseHit(qid, qdesc);
        // read through the statistics summary
        if (hitsEnd(this.line)) {
          while (this.line && !this.line.startsWith(DIV_QUERY_END)) this.line = this.handle.readForward();
        }
      }
      // create qresult, set its attributes and yield
      if (qid === undefined) throw unbound("qid");
      const qresult = new QueryResult(hitList, qid);
      for (const [attr, value] of qresultAttrs!) setAttr(qresult, attr, value);
      yield qresult;
      this.line = this.handle.readForward();
      // Infernal outputs '[ok]' at the end of all results file, which means we can break the main loop
      if (this.line.includes("[ok]")) break;
    }
  }

  /** Parse an Infernal hit: from the alignments, or from the table of scores if the alignments were left out. */
  private parseHit(qid: string, qdesc: string): Hit[] {
    void qdesc;
    let hitEnd = false;
    let inScoreTable = false;
    let prevLine: string | null = null;
    const hitDict: HitDict = new Map();
    // when alignments are not shown, the hits are parsed from the score table; otherwise from the alignments
    const divHitStart = this.showAlignments() ? DIV_ALIGNMENT_START : DIV_HIT_SCORE_TABLE;
    for (;;) {
      if (!this.line) throw new ValueError("Unexpected end of file");
      if (this.line.startsWith(DIV_NO_HIT)) {
        // if there are no hits, then there are no hsps, so we forward-read until the end of the hits
        for (;;) {
          this.line = this.handle.readForward();
          if (hitsEnd(this.line)) return [];
        }
      } else if (this.line.startsWith(divHitStart)) {
        if (!this.showAlignments()) {
          // we are at the start of the score table: read through its header
          pyAssert(!inScoreTable);
          this.readUntil((line) => line.startsWith(DIV_TABLE_START));
          this.line = this.handle.readForward();
          inScoreTable = true;
        } else this.parseHitFromAlignment(qid, hitDict);
      } else if (hitsEnd(this.line)) {
        // we've reached the end of the hits
        hitEnd = true;
      } else {
        if (inScoreTable) {
          if (pyStrip(this.line)) prevLine = this.line;
          // a blank line ends the table
          else inScoreTable = false;
        }
        this.line = this.handle.readline();
      }
      // we need to know the next line to know whether the row is the last one of the table
      if (inScoreTable && prevLine !== null && !prevLine.startsWith(DIV_INC_THRESHOLD)) this.parseScoresTableRow(prevLine, qid, hitDict);
      if (hitEnd) return hitToList(hitDict);
    }
  }

  /** Parse an Infernal hit from the alignment section: the match's own line of scores, then its alignment. */
  private parseHitFromAlignment(qid: string, hitDict: HitDict): void {
    const rest = this.line.slice(DIV_ALIGNMENT_START.length);
    const cut = rest.indexOf("  ");
    if (cut === -1) throw new ValueError("not enough values to unpack (expected 2, got 1)");
    const hid = rest.slice(0, cut);
    const hdesc = pyStrip(rest.slice(cut + 2));
    // read through the hit table header and move one more line
    this.readUntil((line) => line.startsWith(DIV_TABLE_START));
    this.line = this.handle.readForward();
    // parse the hit table
    const row = pySplit(pyStrip(this.line));
    pyAssert(row.length === 16);
    const hitAttrs: Attrs = new Map<string, unknown>([["id", hid], ["query_id", qid], ["description", hdesc]]);
    const hspAttrs: [string, unknown][] = [
      ["evalue", pyFloat(row[2]!)], ["bitscore", pyFloat(row[3]!)], ["bias", pyFloat(row[4]!)], ["model", row[5]], ["truncated", row[14]], ["gc", pyFloat(row[15]!)], ["avg_acc", pyFloat(row[13]!)],
      ["query_endtype", row[8]], ["hit_endtype", row[12]], ["is_included", row[1] === "!"],
    ];
    const forward = row[11] === "+";
    const queryStart = pyInt(row[6]!);
    const queryEnd = pyInt(row[7]!);
    const hitStart = forward ? pyInt(row[9]!) : pyInt(row[10]!);
    const hitEnd = forward ? pyInt(row[10]!) : pyInt(row[9]!);
    const hitStrand = forward ? 0 : -1;
    // move to the HSP alignment block
    this.line = this.handle.readForward();
    const fragList = this.parseAlnBlock(hid, qid, row[5]!, queryStart, queryEnd, hitStart, hitEnd, hitStrand);
    // create the hsp
    const hsp = new HSP(fragList);
    for (const [attr, value] of hspAttrs) setAttr(hsp, attr, value);
    addHitToDict(hitAttrs, hsp, hitDict);
  }

  /** Parse an Infernal hit scores table: the row a hit has there, when it has no alignment. */
  private parseScoresTableRow(line: string, qid: string, hitDict: HitDict): void {
    // parse the columns into a list
    const row = pyStrip(line).split(" ").filter((x) => x !== "");
    // join the description words if it's >1 word
    if (row.length > 12) row[12] = row.slice(12).join(" ");
    // if there's no description, set it to an empty string
    else if (row.length < 12) {
      row.push("");
      pyAssert(row.length === 12);
    }
    // create the hit object
    const hitAttrs: Attrs = new Map<string, unknown>([["id", row[5]], ["query_id", qid], ["description", row[12]]]);
    const hspAttrs: [string, unknown][] = [
      ["evalue", pyFloat(row[2]!)], ["bitscore", pyFloat(row[3]!)], ["bias", pyFloat(row[4]!)], ["model", row[9]], ["truncated", row[10]], ["gc", pyFloat(row[11]!)], ["is_included", row[1] === "!"],
    ];
    const forward = row[8] === "+";
    const fragAttrs: [string, unknown][] = [
      ["hit_start", forward ? pyInt(row[6]!) : pyInt(row[7]!)], ["hit_end", forward ? pyInt(row[7]!) : pyInt(row[6]!)], ["hit_strand", forward ? 0 : -1],
    ];
    const hspFrag = new HSPFragment(row[5], qid);
    for (const [attr, value] of fragAttrs) setAttr(hspFrag, attr, value);
    const hsp = new HSP([hspFrag]);
    for (const [attr, value] of hspAttrs) setAttr(hsp, attr, value);
    addHitToDict(hitAttrs, hsp, hitDict);
  }

  /** Parse an Infernal HSP alignment block: gather its screenfuls, then cut it into fragments where it leaves stretches out. */
  private parseAlnBlock(hid: string, qid: string, model: string, queryStart: number, queryEnd: number, hitStart: number, hitEnd: number, hitStrand: 0 | -1): HSPFragment[] {
    void queryEnd;
    const cm = model === "cm";
    let modelSeq = "";
    let hitSeq = "";
    // a CM's alignment has a row more than an HMM's: the non-canonical basepairs
    const annot = new Map<string, string>(cm ? [["NC", ""], ["CS", ""], ["similarity", ""], ["PP", ""]] : [["CS", ""], ["similarity", ""], ["PP", ""]]);
    for (;;) {
      // if we've reached the end of the alignment, split it into its local alignments and make the fragments
      if (this.line.startsWith(DIV_ALIGNMENT_START) || hitsEnd(this.line)) {
        const localAlnIdx: [number, number][] = [[0, 0]];
        for (const m of modelSeq.matchAll(RE_SPLIT_ALN)) localAlnIdx.push([m.index, m.index + m[0].length]);
        let prevHitStart = hitStrand === 0 ? hitStart : hitEnd;
        let prevModelStart = queryStart;
        const sign = hitStrand === 0 ? 1 : -1;
        return localAlnIdx.map((idx, i) => {
          const localStart = idx[1];
          const localEnd = i + 1 < localAlnIdx.length ? localAlnIdx[i + 1]![0] : undefined;
          // hit: where it starts is where the last stretch ended, and what was left out
          const curHitSeq = hitSeq.slice(localStart, localEnd);
          const curHitStart = prevHitStart + sign * InfernalTextParser.localAlnGapSize(idx, hitSeq);
          let curHitEnd = curHitStart + sign * letters(curHitSeq);
          if (i === 0) curHitEnd -= sign;
          prevHitStart = curHitEnd;
          // query: the model, whose gaps are shown as dots
          const curModelSeq = modelSeq.slice(localStart, localEnd).replaceAll(".", "-");
          const curModelStart = prevModelStart + InfernalTextParser.localAlnGapSize(idx, modelSeq);
          let curModelEnd = curModelStart + letters(curModelSeq);
          if (i === 0) curModelEnd -= 1;
          prevModelStart = curModelEnd;
          const frag = new HSPFragment(hid, qid);
          frag.query = curModelSeq;
          frag.hit = curHitSeq;
          frag.queryStart = curModelStart;
          frag.queryEnd = curModelEnd;
          frag.hitStart = hitStrand === 0 ? curHitStart : curHitEnd;
          frag.hitEnd = hitStrand === 0 ? curHitEnd : curHitStart;
          frag.hitStrand = hitStrand;
          frag.alnAnnotation = new Map<string, unknown>([...annot].map(([k, v]) => [k, v.slice(localStart, localEnd)]));
          return frag;
        });
      }
      // otherwise read a screenful: its rows, and the columns the alignment is in, which the row of confidence gives
      const blockSize = cm ? 6 : 5;
      const offset = cm ? 1 : 0;
      const lines: string[] = [];
      for (let i = 0; i < blockSize; i++) {
        lines.push(this.line);
        this.line = this.handle.readForward();
      }
      const pp = lines[4 + offset]!;
      const first = pySplit(pyStrip(pp))[0];
      if (first === undefined) throw new IndexError("list index out of range");
      const blkstart = pp.length - first.length - 4;
      const blkend = pp.length - 4;
      const cut = (line: string): string => pySlice(line, blkstart, blkend);
      modelSeq += cut(lines[1 + offset]!);
      hitSeq += cut(lines[3 + offset]!);
      if (cm) annot.set("NC", annot.get("NC")! + cut(lines[0]!));
      annot.set("CS", annot.get("CS")! + cut(lines[offset]!));
      annot.set("similarity", annot.get("similarity")! + cut(lines[2 + offset]!));
      annot.set("PP", annot.get("PP")! + cut(lines[4 + offset]!));
    }
  }

  /** Return the size of what a local alignment leaves out before a stretch: the numbers in its `*[n]*` marks, added up. */
  private static localAlnGapSize(curAlnIdx: readonly [number, number], seq: string): number {
    let gapLen = 0;
    if (curAlnIdx[1] > 0) {
      for (const n of seq.slice(curAlnIdx[0], curAlnIdx[1]).match(/\d+/g) ?? []) gapLen += pyInt(n);
      pyAssert(gapLen > 0);
    }
    return gapLen;
  }
}

/** Python's `text[start:stop]`, where either may be negative and counts from the end. */
function pySlice(text: string, start: number, stop: number): string {
  return text.slice(start, stop);
}
