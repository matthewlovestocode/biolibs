/**
 * HHsuite's report: `Bio.SearchIO.HHsuiteIO.hhsuite2_text` (`hhsuite2-text`, and `hhsuite3-text`, which is read
 * the same way).
 *
 * What `hhsearch` and `hhblits` print: a summary, then a numbered block for each match with its scores and its
 * alignment — the query and the template each as several rows, of which the one that is the sequence itself is
 * the one wanted. There is one query to a file.
 */
import { IndexError, pyFloat, pyInt, pySplit, pyStrip, RuntimeError, ValueError } from "@biolibs/core";
import type { TextHandle } from "../io/handle.js";
import { Lines } from "../io/lines.js";
import { HSP, HSPFragment, Hit, QueryResult } from "../model/index.js";

// precompile regex patterns for faster processing
const END = "(?=\\n?$)";
const RE_QUERY = new RegExp("^Query\\s+(.+)\\s?" + END);
const RE_HIT_BLOCK_START = /^No +(\d+)\s+$/;
const RE_HIT_BLOCK_DESC = new RegExp(">(\\S+)\\s+(.*)" + END);
const RE_MATCH_BLOCK_QUERY_SEQ = new RegExp("^Q\\s+(.+) +(\\d+) +([A-Z-]+) +(\\d+) +\\(\\d+\\)" + END);
const RE_MATCH_BLOCK_HIT_SEQ = new RegExp("^T\\s+(.+) +(\\d+) +([A-Z-]+) +(\\d+) +\\(\\d+\\)" + END);

const END_OF_FILE_MARKER = "Done!";
const PROGRAM = "HHSUITE";

// Maximum number of lines to read before expecting a hit block. This determines the maximum number of hits that
// would be allowed in the initial hit table.
const MAX_READ_UNTIL = 5000;

/** What a match's block says. */
interface HitData {
  hitId: string; description: string; evalue: number | null; hitStart: number | null; hitEnd: number | null; hitSeq: string;
  prob: number | null; queryStart: number | null; queryEnd: number | null; querySeq: string; score: number | null;
}

/** A number, for arithmetic: Python's is a `TypeError` on `None`. */
function num(value: number | null): number {
  if (value === null) throw new TypeError("unsupported operand type(s) for -: 'NoneType' and 'int'");
  return value;
}

/**
 * Parser for the HHSUITE version 2 and 3 text output: `Hhsuite2TextParser`.
 *
 * @example
 * ```ts
 * const [qresult] = [...new Hhsuite2TextParser(new TextHandle(report))];
 * qresult.get(0).get(0).prob;   // the probability HHsuite gave the first match
 * ```
 */
export class Hhsuite2TextParser implements Iterable<QueryResult> {
  private readonly handle: Lines;
  private line: string;
  private done = false;
  private queryId: string | null = null;
  private seqLen: number | null = null;

  /** @param handle - The file. */
  constructor(handle: TextHandle) {
    this.handle = new Lines(handle);
    this.line = this.handle.readForward();
  }

  /** @returns The file's one query result. */
  *[Symbol.iterator](): Generator<QueryResult> {
    yield* this.parseQresult();
  }

  /** Read the handle until the given function returns True, or for too long. */
  private readUntil(found: (line: string) => boolean): void {
    let count = 0;
    for (;;) {
      if (found(this.line)) return;
      this.line = this.handle.readForward();
      count += 1;
      if (count >= MAX_READ_UNTIL) throw new RuntimeError("Exceeded max_read_until in _read_until");
    }
  }

  /** Parse HHSUITE output file. */
  private parseQresult(): QueryResult[] {
    const hitBlockData: HitData[] = [];
    this.parsePreamble();
    this.readUntil((line) => RE_HIT_BLOCK_START.test(line));
    while (!this.done) hitBlockData.push(this.parseHitBlock());
    return this.createQresult(hitBlockData);
  }

  /** Parse metadata about query (PRIVATE): everything up to the first blank line. */
  private parsePreamble(): void {
    while (this.line) {
      const regx = RE_QUERY.exec(this.line);
      if (regx) this.queryId = regx[1]!;
      if (this.line.startsWith("Match_columns")) {
        const parts = pySplit(pyStrip(this.line));
        if (parts.length < 2) throw new IndexError("list index out of range");
        this.seqLen = pyInt(parts[1]!);
      }
      this.line = pyStrip(this.handle.readline());
    }
  }

  /** Parse a hit block: the description of the match, its scores, and its alignment. */
  private parseHitBlock(): HitData {
    this.line = this.handle.readForward();
    const match = RE_HIT_BLOCK_DESC.exec(this.line);
    if (!match) throw new RuntimeError(`Unexpected content in HIT_BLOCK_DESC line'${this.line}'`);
    const hitData: HitData = {
      hitId: match[1]!, description: match[2]!.replace(/^[ ;]+/, ""), evalue: null, hitStart: null, hitEnd: null, hitSeq: "", prob: null, queryStart: null,
      queryEnd: null, querySeq: "", score: null,
    };
    this.line = this.handle.readline();
    // E-value could be in decimal or scientific notation, so split the string rather then use regexp - this
    // also means we should be tolerant of additional fields being added/removed
    Hhsuite2TextParser.processScoreLine(this.line, hitData);
    for (;;) {
      this.line = this.handle.readForward();
      if (!pyStrip(this.line) || this.line.startsWith(END_OF_FILE_MARKER)) {
        // _END_OF_FILE_MARKER isn't always present
        this.done = true;
        return hitData;
      }
      if (RE_HIT_BLOCK_START.test(this.line)) return hitData;
      this.parseHitMatchBlock(hitData);
    }
  }

  /** Parse the scores from the line and populate hit_data dict: the line is of `name=value` pairs. */
  private static processScoreLine(line: string, hitData: HitData): void {
    const scoreMap: { [name: string]: "evalue" | "score" | "prob" } = { "E-value": "evalue", Score: "score", Probab: "prob" };
    for (const scorePair of pySplit(pyStrip(line))) {
      const parts = scorePair.split("=");
      if (parts.length < 2) throw new ValueError(`not enough values to unpack (expected 2, got ${parts.length})`);
      if (parts.length > 2) throw new ValueError(`too many values to unpack (expected 2, got ${parts.length})`);
      const [key, value] = parts as [string, string];
      if (Object.hasOwn(scoreMap, key)) hitData[scoreMap[key]!] = pyFloat(value);
    }
  }

  /** Parse a single block of hit sequence data: the rows of one screenful of the alignment. */
  private parseHitMatchBlock(hitMatchData: HitData): void {
    // a row is the sequence's own unless it is the consensus
    const valid = (match: RegExpExecArray): boolean => pyStrip(match[1]!) !== "Consensus";
    for (;;) {
      if (!pyStrip(this.line)) return; // blank line indicates the end of this block
      let match = RE_MATCH_BLOCK_QUERY_SEQ.exec(this.line);
      if (match && valid(match)) {
        hitMatchData.querySeq += pyStrip(match[3]!);
        if (hitMatchData.queryStart === null) hitMatchData.queryStart = pyInt(match[2]!);
        hitMatchData.queryEnd = pyInt(match[4]!);
      } else {
        match = RE_MATCH_BLOCK_HIT_SEQ.exec(this.line);
        if (match && valid(match)) {
          hitMatchData.hitSeq += pyStrip(match[3]!);
          if (hitMatchData.hitStart === null) hitMatchData.hitStart = pyInt(match[2]!);
          hitMatchData.hitEnd = pyInt(match[4]!);
        }
      }
      this.line = this.handle.readline();
    }
  }

  /** Create the Biopython data structures from the parsed data. */
  private createQresult(hitBlocks: readonly HitData[]): QueryResult[] {
    const queryId = this.queryId;
    const hitDict = new Map<string, Hit>();
    hitBlocks.forEach((block, outputIndex) => {
      const hitId = block.hitId;
      const frag = new HSPFragment(hitId, queryId);
      frag.moleculeType = "protein";
      frag.queryStart = num(block.queryStart) - 1;
      frag.queryEnd = block.queryEnd;
      frag.hitStart = num(block.hitStart) - 1;
      frag.hitEnd = block.hitEnd;
      frag.hit = block.hitSeq;
      frag.query = block.querySeq;
      const hsp = new HSP([frag]);
      hsp.hitId = hitId;
      hsp.outputIndex = outputIndex;
      hsp.queryId = queryId;
      hsp.hitDescription = block.description;
      const isIncluded = true; // Should everything should be included?
      hsp.isIncluded = isIncluded;
      hsp.evalue = block.evalue;
      hsp.score = block.score;
      hsp.prob = block.prob;
      const known = hitDict.get(hitId);
      if (known === undefined) {
        const hit = new Hit([hsp], hitId);
        hit.description = block.description;
        hit.isIncluded = isIncluded;
        hit.evalue = block.evalue;
        hit.score = block.score;
        hitDict.set(hitId, hit);
      } else known.append(hsp);
    });
    const qresult = new QueryResult(hitDict.values(), queryId);
    qresult.program = PROGRAM;
    qresult.seqLen = this.seqLen;
    return [qresult];
  }
}
