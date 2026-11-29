/**
 * HMMER 3's report for people: `Bio.SearchIO.HmmerIO.hmmer3_text`.
 *
 * What `hmmscan`, `hmmsearch` and `phmmer` print: for each query a table of hits, then for each hit a table of
 * its domains and, unless they were turned off, each domain's alignment with its annotation lines. It is the
 * only HMMER 3 output with the aligned sequences in it.
 */
import { AssertionError, AttributeError, IndexError, pyFloat, pyInt, pyStrip, UnboundLocalError, ValueError } from "@biolibs/core";
import { setAttr } from "../io/attrs.js";
import type { TextHandle } from "../io/handle.js";
import { HSP, HSPFragment, Hit, QueryResult } from "../model/index.js";
import { Lines } from "../io/lines.js";

// precompile regex patterns for faster processing
// regex for program name capture
const RE_PROGRAM = /^# .*?(\w?hmm\w+) :: .*$/;
// regex for version string capture
const RE_VERSION = /# \w+ ([\w+.]+) .*; http.*$/;
// regex for option string capture
const RE_OPT = /^# (.+):\s+(.+)$/;
// regex for parsing query id and length, for parsing
const QRE_ID_LEN = /^Query:\s*(.*)\s+\[\w=(\d+)\]/;
// regex for hsp annotation line
const HRE_ANNOT_LINE = /^(\s+)(.+)\s(\w+)/;
// regex for hsp sequence line
const HRE_ID_LINE = /^(\s+\S+\s+[0-9-]+ )(.+?)(\s+[0-9-]+)/;

/** Python's `re.search` with a pattern that ends in `$`, which there also matches before a final newline. */
const search = (pattern: RegExp, line: string): RegExpExecArray | null => pattern.exec(line.endsWith("\n") ? line.slice(0, -1) : line);

function pyAssert(condition: boolean): asserts condition {
  if (!condition) throw new AssertionError("");
}

const words = (line: string): string[] => pyStrip(line).split(" ").filter((x) => x !== "");

/** Python's `line.strip().split(" ", 1)[1]`. */
function afterFirstSpace(line: string): string {
  const stripped = pyStrip(line);
  const space = stripped.indexOf(" ");
  if (space === -1) throw new IndexError("list index out of range");
  return stripped.slice(space + 1);
}

type HitAttrs = [string, unknown][];

/**
 * Parser for the HMMER 3.0 text output: `Hmmer3TextParser`.
 *
 * @example
 * ```ts
 * for (const qresult of new Hmmer3TextParser(new TextHandle(report))) qresult.program;   // "hmmscan", say
 * ```
 */
export class Hmmer3TextParser implements Iterable<QueryResult> {
  private readonly handle: Lines;
  private line: string;
  /** What the head of the report says: the program, its version, the database searched, and the options given. */
  readonly meta: Map<string, string>;

  /** @param handle - The file. */
  constructor(handle: TextHandle) {
    this.handle = new Lines(handle);
    this.line = this.handle.readForward();
    this.meta = this.parsePreamble();
  }

  /** @returns Each query's results, in the report's order. */
  *[Symbol.iterator](): Generator<QueryResult> {
    yield* this.parseQresult();
  }

  /** Read the handle until the given function returns True. */
  private readUntil(found: (line: string) => boolean): void {
    while (this.line && !found(this.line)) this.line = this.handle.readForward();
  }

  /** Parse HMMER preamble (lines beginning with '#'). */
  private parsePreamble(): Map<string, string> {
    const meta = new Map<string, string>();
    // bool flag for storing state ~ whether we are parsing the option lines or not
    let hasOpts = false;
    for (;;) {
      // no pound sign means we've left the preamble
      if (!this.line.startsWith("#")) break;
      // dashes could either mean we are entering or leaving the options section, so it's a switch for the has_opts flag
      if (this.line.includes("- - -")) {
        if (!hasOpts) hasOpts = true;
        // if flag is already true, that means we're leaving opts so we can break out of the function
        else break;
      } else if (!hasOpts) {
        // try parsing program
        let regx = search(RE_PROGRAM, this.line);
        if (regx) meta.set("program", regx[1]!);
        // try parsing version
        regx = search(RE_VERSION, this.line);
        if (regx) meta.set("version", regx[1]!);
      } else {
        const regx = search(RE_OPT, this.line);
        if (regx === null) throw new AttributeError("'NoneType' object has no attribute 'group'");
        // if target in regx.group(1), then we store the key as target
        if (regx[1]!.includes("target")) meta.set("target", pyStrip(regx[2]!));
        else meta.set(regx[1]!, regx[2]!);
      }
      this.line = this.handle.readForward();
    }
    return meta;
  }

  private get program(): string | null {
    return this.meta.get("program") ?? null;
  }

  /** Parse a HMMER3 query block. */
  private *parseQresult(): Generator<QueryResult> {
    this.readUntil((line) => line.startsWith("Query:"));
    let hitList: Hit[] | undefined;
    while (this.line) {
      let regx = search(QRE_ID_LEN, this.line);
      while (!regx) {
        this.line = this.handle.readForward();
        regx = search(QRE_ID_LEN, this.line);
      }
      // get query id and length
      const qid = pyStrip(regx[1]!);
      // store qresult attributes
      const qresultAttrs: [string, unknown][] = [["seq_len", pyInt(regx[2]!)], ["program", this.program], ["version", this.meta.get("version") ?? null], ["target", this.meta.get("target") ?? null]];
      // get description and accession, if they exist
      let qdesc = "<unknown description>"; // placeholder
      while (!this.line.startsWith("Scores for ")) {
        this.line = this.handle.readForward();
        if (this.line.startsWith("Accession:")) qresultAttrs.push(["accession", pyStrip(afterFirstSpace(this.line))]);
        else if (this.line.startsWith("Description:")) {
          qdesc = pyStrip(afterFirstSpace(this.line));
          qresultAttrs.push(["description", qdesc]);
        }
      }
      // parse the query hits
      while (this.line && !this.line.includes("//")) {
        hitList = this.parseHit(qid, qdesc);
        // read through the statistics summary (TODO: parse and store this information?)
        if (this.line.startsWith("Internal pipeline")) {
          while (this.line && !this.line.includes("//")) this.line = this.handle.readForward();
        }
      }
      if (hitList === undefined) throw new UnboundLocalError("cannot access local variable 'hit_list' where it is not associated with a value");
      // create qresult, set its attributes and yield; not initializing hit_list directly to handle empty hits
      const qresult = new QueryResult(hitList, qid);
      for (const [attr, value] of qresultAttrs) setAttr(qresult, attr, value);
      yield qresult;
      this.line = this.handle.readForward();
      // Skip line beginning with '# Alignment of', which are output when running phmmer with the '-A' flag.
      if (this.line.startsWith("#")) this.line = this.handle.readline();
      // HMMER >= 3.1 outputs '[ok]' at the end of all results file, which means we can break the main loop
      if (this.line.includes("[ok]")) break;
    }
  }

  /** Parse a HMMER3 hit block, beginning with the hit table. */
  private parseHit(qid: string, qdesc: string): Hit[] {
    // get to the end of the hit table delimiter and read one more line
    this.readUntil((line) => line.startsWith("    ------- ------ -----"));
    this.line = this.handle.readForward();
    // assume every hit is in inclusion threshold until the inclusion threshold line is encountered
    let isIncluded = true;
    // parse the hit table
    const hitAttrList: HitAttrs[] = [];
    for (;;) {
      if (!this.line) return [];
      if (this.line.startsWith("  ------ inclusion")) {
        isIncluded = false;
        this.line = this.handle.readForward();
      } else if (this.line.startsWith("   [No hits detected that satisfy reporting")) {
        // if there are no hits, then there are no hsps, so we forward-read until 'Internal pipeline..'
        for (;;) {
          this.line = this.handle.readForward();
          if (this.line.startsWith("Internal pipeline")) {
            pyAssert(hitAttrList.length === 0);
            return [];
          }
        }
      } else if (this.line.startsWith("Domain annotation for each ")) {
        return this.createHits(hitAttrList, qid, qdesc);
      }
      // entering hit results row; parse the columns into a list
      const row = words(this.line);
      // join the description words if it's >1 word
      if (row.length > 10) row[9] = row.slice(9).join(" ");
      // if there's no description, set it to an empty string
      else if (row.length < 10) {
        row.push("");
        pyAssert(row.length === 10);
      }
      // create the hit object
      hitAttrList.push([
        ["id", row[8]], ["query_id", qid], ["evalue", pyFloat(row[0]!)], ["bitscore", pyFloat(row[1]!)], ["bias", pyFloat(row[2]!)],
        // row[3:6] is not parsed, since the info is available at the HSP level
        ["domain_exp_num", pyFloat(row[6]!)], ["domain_obs_num", pyInt(row[7]!)], ["description", row[9]], ["is_included", isIncluded],
      ]);
      this.line = this.handle.readForward();
    }
  }

  /** Parse a HMMER3 hsp block, beginning with the hsp table. */
  private createHits(hitAttrs: HitAttrs[], qid: string, qdesc: string): Hit[] {
    // read through until the beginning of the hsp block
    this.readUntil((line) => line.startsWith("Internal pipeline") || line.startsWith(">>"));
    // start parsing the hsp block
    const hitList: Hit[] = [];
    for (;;) {
      if (this.line.startsWith("Internal pipeline")) {
        // by this time we should've emptied the hit attr list
        pyAssert(hitAttrs.length === 0);
        return hitList;
      }
      pyAssert(this.line.startsWith(">>"));
      const rest = this.line.slice(">> ".length);
      const cut = rest.indexOf("  ");
      if (cut === -1) throw new ValueError("not enough values to unpack (expected 2, got 1)");
      const hid = rest.slice(0, cut);
      const hdesc = pyStrip(rest.slice(cut + 2));
      // read through the hsp table header and move one more line
      this.readUntil((line) => line.startsWith(" ---   ------ ----- --------") || line.startsWith("   [No individual domains"));
      this.line = this.handle.readForward();
      // parse the hsp table for the current hit
      const hspList: HSP[] = [];
      let hit: Hit;
      for (;;) {
        // break out of hsp parsing if there are no hits, it's the last hsp or it's the start of a new hit
        if (
          this.line.startsWith("   [No targets detected that satisfy") || this.line.startsWith("   [No individual domains") ||
          this.line.startsWith("Internal pipeline statistics summary:") || this.line.startsWith("  Alignments for each domain:") || this.line.startsWith(">>")
        ) {
          const hitAttr = hitAttrs.shift();
          if (hitAttr === undefined) throw new IndexError("pop from empty list");
          hit = new Hit(hspList);
          for (const [attr, value] of hitAttr) {
            if (attr === "description") {
              const curVal = hit.description;
              // the description of the hit table may be cut short: keep the whole one, from the domain table
              if (curVal && value && curVal.startsWith(value as string)) continue;
            }
            setAttr(hit, attr, value);
          }
          if (hit.length === 0) hit.queryDescription = qdesc;
          hitList.push(hit);
          break;
        }
        const parsed = words(this.line);
        pyAssert(parsed.length === 16);
        // parsed column order: index, is_included, bitscore, bias, evalue_cond, evalue, hmmfrom, hmmto, hmm endtype,
        // alifrom, alito, ali endtype, envfrom, envto, env endtype, acc_avg
        const frag = new HSPFragment(hid, qid);
        // set query and hit descriptions if they are defined / nonempty string
        if (qdesc) frag.queryDescription = qdesc;
        if (hdesc) frag.hitDescription = hdesc;
        // HMMER3 results are always protein
        frag.moleculeType = "protein";
        // depending on whether the program is hmmsearch, hmmscan, or phmmer, {hmm,ali}{from,to} can either be hit or query
        const hmmIsHit = this.program === "hmmscan";
        const hmmIsQuery = this.program === "hmmsearch" || this.program === "phmmer";
        if (hmmIsHit) {
          // adjust 'from' and 'to' coordinates to 0-based ones
          frag.hitStart = pyInt(parsed[6]!) - 1;
          frag.hitEnd = pyInt(parsed[7]!);
          frag.queryStart = pyInt(parsed[9]!) - 1;
          frag.queryEnd = pyInt(parsed[10]!);
        } else if (hmmIsQuery) {
          frag.hitStart = pyInt(parsed[9]!) - 1;
          frag.hitEnd = pyInt(parsed[10]!);
          frag.queryStart = pyInt(parsed[6]!) - 1;
          frag.queryEnd = pyInt(parsed[7]!);
        }
        // strand is always 0, since HMMER now only handles protein
        frag.hitStrand = 0;
        frag.queryStrand = 0;
        const hsp = new HSP([frag]);
        hsp.domainIndex = pyInt(parsed[0]!);
        hsp.isIncluded = parsed[1] === "!";
        hsp.bitscore = pyFloat(parsed[2]!);
        hsp.bias = pyFloat(parsed[3]!);
        hsp.evalueCond = pyFloat(parsed[4]!);
        hsp.evalue = pyFloat(parsed[5]!);
        if (hmmIsHit) {
          hsp.hitEndtype = parsed[8];
          hsp.queryEndtype = parsed[11];
        } else if (hmmIsQuery) {
          hsp.hitEndtype = parsed[11];
          hsp.queryEndtype = parsed[8];
        }
        // adjust 'from' and 'to' coordinates to 0-based ones
        hsp.envStart = pyInt(parsed[12]!) - 1;
        hsp.envEnd = pyInt(parsed[13]!);
        hsp.envEndtype = parsed[14];
        hsp.accAvg = pyFloat(parsed[15]!);
        hspList.push(hsp);
        this.line = this.handle.readForward();
      }
      // parse the hsp alignments
      if (this.line.startsWith("  Alignments for each domain:")) this.parseAlnBlock(hit.hsps);
    }
  }

  /** Parse a HMMER3 HSP alignment block. */
  private parseAlnBlock(hspList: readonly HSP[]): void {
    this.line = this.handle.readForward();
    let domCounter = 0;
    for (;;) {
      if (this.line.startsWith(">>") || this.line.startsWith("Internal pipeline")) return;
      pyAssert(this.line.startsWith(`  == domain ${domCounter + 1}`));
      // alias hsp to local var, but note that we're still changing the attrs of the actual hsp inside the qresult
      if (domCounter >= hspList.length) throw new IndexError("list index out of range");
      const frag = hspList[domCounter]!.get(0);
      // XXX: should we validate again here? regex is expensive..
      let hmmseq = "";
      let aliseq = "";
      let annot = new Map<string, unknown>();
      let alnPrefixLen: number | null = null;
      this.line = this.handle.readline();
      // parse all the alignment blocks in the hsp
      for (;;) {
        // check for hit or query line; we don't check for the hit or query id specifically
        // to anticipate special cases where query id == hit id
        const regx = HRE_ID_LINE.exec(this.line);
        if (regx) {
          // the first hit/query this.line we encounter is the hmmseq
          if (alnPrefixLen === null) alnPrefixLen = regx[1]!.length;
          else pyAssert(alnPrefixLen === regx[1]!.length);
          if (hmmseq.length === aliseq.length) hmmseq += regx[2]!;
          // and for subsequent this.lines, len(hmmseq) is either > or == len(aliseq)
          else if (hmmseq.length > aliseq.length) aliseq += regx[2]!;
          pyAssert(hmmseq.length >= aliseq.length);
        } else if (this.line.startsWith("  == domain") || this.line.startsWith(">>") || this.line.startsWith("Internal pipeline")) {
          // either a new domain or the end of the alignment block: store what was gathered
          frag.alnAnnotation = annot;
          if (this.program === "hmmscan") {
            frag.hit = hmmseq;
            frag.query = aliseq;
          } else if (this.program === "hmmsearch" || this.program === "phmmer") {
            frag.hit = aliseq;
            frag.query = hmmseq;
          }
          domCounter += 1;
          hmmseq = "";
          aliseq = "";
          annot = new Map();
          alnPrefixLen = null;
          break;
        } else if (hmmseq.length === aliseq.length) {
          // otherwise check if it's an annotation line and parse it; len(hmmseq) is only != len(aliseq) when the cursor
          // is parsing the similarity character. Since we're not parsing that, we check for when the condition is False
          const annotLine = HRE_ANNOT_LINE.exec(this.line);
          if (annotLine) {
            const name = annotLine[3]!;
            annot.set(name, ((annot.get(name) as string | undefined) ?? "") + annotLine[2]!);
          }
        } else if (alnPrefixLen !== null) {
          // the similarity line, which has no name of its own
          let similarity = this.line.slice(alnPrefixLen);
          if (similarity.endsWith("\n")) similarity = similarity.slice(0, -1);
          if (similarity.endsWith("\r")) similarity = similarity.slice(0, -1);
          annot.set("similarity", ((annot.get("similarity") as string | undefined) ?? "") + similarity);
        }
        this.line = this.handle.readline();
      }
    }
  }
}
