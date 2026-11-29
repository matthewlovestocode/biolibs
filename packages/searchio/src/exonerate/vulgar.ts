/**
 * Exonerate's `vulgar:` lines: `Bio.SearchIO.ExonerateIO.exonerate_vulgar`.
 *
 * "Verbose useful labelled gapped alignment report": the ids, ranges, strands and score on one line, then the
 * alignment as a run of labelled steps — M match, C codon, G gap, N non-equivalenced region, 5 and 3 splice
 * sites, I intron, S split codon, F frameshift — each with how far it moves along the query and the target.
 */
import { AttributeError, pyInt, pyPercent, pyRstrip } from "@biolibs/core";
import type { TextHandle } from "../io/handle.js";
import { BaseExonerateParser, END, type Parsed } from "./base.js";
import { need, pyAssert, strandOf, type Dict } from "./fragments.js";

/** The line: `vulgar:`, the query's id, start, end and strand, the hit's, the score, and the steps. */
export const RE_VULGAR = new RegExp("^vulgar:\\s+(\\S+)\\s+(\\d+)\\s+(\\d+)\\s+([+-.])\\s+(\\S+)\\s+(\\d+)\\s+(\\d+)\\s+([+-.])\\s+(\\d+)(\\s+.*)" + END);

/** One step: its label, and how many residues to advance in the query and in the hit. */
const RE_VCOMP = /\s+(\S+)\s+(\d+)\s+(\d+)/g;

/**
 * The parts of a `vulgar:` or `cigar:` line, which are laid out alike.
 *
 * @param pattern - The line's pattern. @param line - The line.
 * @returns What its ten groups matched.
 * @throws AttributeError if the line is not one, as Python's `None.group` is.
 */
export function groups(pattern: RegExp, line: string): string[] {
  const match = pattern.exec(line);
  if (match === null) throw new AttributeError("'NoneType' object has no attribute 'group'");
  return match.slice(1) as string[];
}

/**
 * What a line says, checked against the header if there was one, and put with it if not.
 *
 * @param parsed - What the header said. @param g - The line's groups. @param checked - Whether there was a header.
 */
export function takeLine(parsed: Parsed, g: readonly string[], checked: boolean): void {
  const { qresult, hit, hsp } = parsed;
  const where: [Dict, string][] = [
    [qresult, "id"], [hsp, "query_start"], [hsp, "query_end"], [hsp, "query_strand"], [hit, "id"], [hsp, "hit_start"], [hsp, "hit_end"], [hsp, "hit_strand"], [hsp, "score"],
  ];
  where.forEach(([dict, key], i) => {
    // if the file has c4 alignments, check if the line values match the previously parsed header
    if (checked) pyAssert(need(dict, key) === g[i]);
    else dict.set(key, g[i]);
  });
}

/**
 * Parse the vulgar components present in the hsp dictionary: `parse_vulgar_comp`.
 *
 * @param hsp - The alignment so far: its starts and strands, as numbers. The ranges of its blocks, and its split codons, are added.
 * @param vulgarComp - The steps, as the line gives them.
 * @returns The same dictionary.
 * @example
 * ```ts
 * const hsp = new Map<string, unknown>([["query_start", 0], ["query_end", 9], ["query_strand", 1], ["hit_start", 5], ["hit_end", 14], ["hit_strand", 1]]);
 * parseVulgarComp(hsp, " M 9 9").get("query_ranges");   // [[0, 9]]
 * ```
 */
export function parseVulgarComp(hsp: Dict, vulgarComp: string): Dict {
  // containers for block coordinates
  let qstarts: number[] = [need<number>(hsp, "query_start")];
  let qends: number[] = [];
  let hstarts: number[] = [need<number>(hsp, "hit_start")];
  let hends: number[] = [];
  // containers for split codons
  const querySplitCodons: [number, number][] = [];
  const hitSplitCodons: [number, number][] = [];
  hsp.set("query_split_codons", querySplitCodons).set("hit_split_codons", hitSplitCodons);
  // containers for ner blocks
  hsp.set("query_ner_ranges", []).set("hit_ner_ranges", []);
  // sentinels for tracking query and hit positions
  let qpos = need<number>(hsp, "query_start");
  let hpos = need<number>(hsp, "hit_start");
  // multiplier for determining sentinel movement
  const qmove = need<number>(hsp, "query_strand") >= 0 ? 1 : -1;
  const hmove = need<number>(hsp, "hit_strand") >= 0 ? 1 : -1;
  const vcomps = [...vulgarComp.matchAll(RE_VCOMP)];
  const aligned = (label: string): boolean => "MCGS".includes(label);
  vcomps.forEach((match, idx) => {
    const label = match[1]!;
    const qstep = pyInt(match[2]!);
    const hstep = pyInt(match[3]!);
    // check for label, must be recognized
    pyAssert("MCGF53INS".includes(label), pyPercent("Unexpected vulgar label: %r", label));
    // match, codon, or gaps: if the previous comp is not an MCGS block, it's the start of a new block
    if (aligned(label) && !aligned(vcomps.at(idx - 1)![1]!)) {
      qstarts.push(qpos);
      hstarts.push(hpos);
    }
    // other labels: store the values in the hsp dict as a tuple of (query, hit)
    if (label === "S") {
      // get start and stop from parsed values
      const qend = qpos + qstep * qmove;
      const hend = hpos + hstep * hmove;
      // adjust the start-stop ranges and store the split codons
      querySplitCodons.push([Math.min(qpos, qend), Math.max(qpos, qend)]);
      hitSplitCodons.push([Math.min(hpos, hend), Math.max(hpos, hend)]);
    }
    // move sentinels accordingly
    qpos += qstep * qmove;
    hpos += hstep * hmove;
    // append to ends if the next comp is not an MCGS block or if it's the last comp
    if (idx === vcomps.length - 1 || (aligned(label) && !aligned(vcomps[idx + 1]![1]!))) {
      qends.push(qpos);
      hends.push(hpos);
    }
  });
  // adjust coordinates
  for (const seqType of ["query_", "hit_"]) {
    if (need<number>(hsp, seqType + "strand") < 0) {
      // switch coordinates
      const [start, end] = [need(hsp, seqType + "start"), need(hsp, seqType + "end")];
      hsp.set(seqType + "start", end).set(seqType + "end", start);
      if (seqType === "query_") [qstarts, qends] = [qends, qstarts];
      else [hstarts, hends] = [hends, hstarts];
    }
  }
  // set start and ends
  const zip = (a: number[], b: number[]): [number, number][] => a.slice(0, Math.min(a.length, b.length)).map((x, i) => [x, b[i]!]);
  hsp.set("query_ranges", zip(qstarts, qends)).set("hit_ranges", zip(hstarts, hends));
  return hsp;
}

/** The numbers of a line, as numbers. */
function ints(hsp: Dict, keys: readonly string[]): void {
  for (const key of keys) hsp.set(key, pyInt(need<string>(hsp, key)));
}

/**
 * Parser for Exonerate vulgar strings: `ExonerateVulgarParser`.
 *
 * @example
 * ```ts
 * for (const qresult of new ExonerateVulgarParser(new TextHandle(output))) qresult.get(0).get(0).vulgarComp;
 * ```
 */
export class ExonerateVulgarParser extends BaseExonerateParser {
  protected alnMark = "vulgar";

  /** @param handle - The file. */
  constructor(handle: TextHandle) {
    super(handle);
  }

  /** Parse alignment block for vulgar format, return query results, hits, hsps. */
  protected parseAlignmentBlock(header: Parsed): Parsed {
    const { hsp } = header;
    this.readUntil((line) => line.startsWith("vulgar"));
    const vulgars = groups(RE_VULGAR, this.line);
    takeLine(header, vulgars, this.hasC4Alignment);
    // adjust strands
    hsp.set("hit_strand", strandOf(need(hsp, "hit_strand")));
    hsp.set("query_strand", strandOf(need(hsp, "query_strand")));
    // cast coords into ints
    ints(hsp, ["query_start", "query_end", "hit_start", "hit_end", "score"]);
    // store vulgar line and parse it; rstrip to remove line endings (otherwise gives errors in Windows)
    hsp.set("vulgar_comp", pyRstrip(vulgars[9]!));
    parseVulgarComp(hsp, need<string>(hsp, "vulgar_comp"));
    return header;
  }
}
