/**
 * HMMER 2's report: `Bio.SearchIO.HmmerIO.hmmer2_text`.
 *
 * What `hmmpfam` and `hmmsearch` of HMMER 2 print: a table of hits, a table of domains, and the alignments of
 * the domains. `hmmpfam` searches profiles with a sequence and `hmmsearch` sequences with a profile, so which
 * column is the query's depends on which wrote the report, and the report says.
 */
import { AssertionError, IndexError, KeyError, pyFloat, pyInt, pyRepr, pyRstrip, pySplit, pyStrip, ValueError } from "@biolibs/core";
import { setAttr } from "../io/attrs.js";
import type { TextHandle } from "../io/handle.js";
import { HSP, HSPFragment, Hit, QueryResult } from "../model/index.js";

const HSP_ALIGN_LINE = /(\S+):\s+domain (\d+) of (\d+)/;

function pyAssert(condition: boolean): asserts condition {
  if (!condition) throw new AssertionError("");
}

/** What the table of hits says of one, kept until its domains are read. */
interface HitPlaceholder {
  id: string;
  evalue: number;
  bitscore: number;
  description: string;
  domainObsNum: number;
}

/** Python's `list.pop()`. */
function pop(fields: string[]): string {
  const value = fields.pop();
  if (value === undefined) throw new IndexError("pop from empty list");
  return value;
}

/**
 * Iterator for the HMMER 2.0 text output: `Hmmer2TextParser`.
 *
 * @example
 * ```ts
 * for (const qresult of new Hmmer2TextParser(new TextHandle(report))) qresult.program;   // "hmmpfam" or "hmmsearch"
 * ```
 */
export class Hmmer2TextParser implements Iterable<QueryResult> {
  private line = "";
  private readonly buf: string[] = [];
  private qresult!: QueryResult;
  /** What the head of the report says: the program, its version, what was searched, and the options given. */
  readonly meta: Map<string, string>;

  /** @param handle - The file. */
  constructor(private readonly handle: TextHandle) {
    this.meta = this.parsePreamble();
  }

  /** @returns Each query's results, in the report's order. */
  *[Symbol.iterator](): Generator<QueryResult> {
    for (const qresult of this.parseQresult()) {
      for (const key of ["program", "target", "version"]) setAttr(qresult, key, this.meta.get(key) ?? null);
      yield qresult;
    }
  }

  /** Return the next non-empty line, trailing whitespace removed. A line pushed back comes first, and is not made the current one. */
  private readNext(rstrip = true): string {
    if (this.buf.length > 0) return this.buf.pop()!;
    this.line = this.handle.readline();
    while (this.line && rstrip && !pyStrip(this.line)) this.line = this.handle.readline();
    if (this.line && rstrip) this.line = pyRstrip(this.line);
    return this.line;
  }

  /** Parse key-value pair separated by colon. */
  private parseKeyValue(): [string, string] {
    const colon = this.line.indexOf(":");
    if (colon === -1) throw new ValueError("not enough values to unpack (expected 2, got 1)");
    return [pyStrip(this.line.slice(0, colon)), pyStrip(this.line.slice(colon + 1))];
  }

  private program(): string {
    const program = this.meta.get("program");
    if (program === undefined) throw new KeyError("'program'");
    return program;
  }

  /** Parse HMMER2 preamble. */
  private parsePreamble(): Map<string, string> {
    const meta = new Map<string, string>();
    let state = "GENERIC";
    while (this.readNext()) {
      if (state === "GENERIC") {
        if (this.line.startsWith("hmm")) meta.set("program", pyStrip(this.line.split("-")[0]!));
        else if (this.line.startsWith("HMMER is")) continue;
        else if (this.line.startsWith("HMMER")) {
          const parts = pySplit(this.line);
          if (parts.length < 2) throw new IndexError("list index out of range");
          meta.set("version", parts[1]!);
        } else if (this.line.split("-").length - 1 === 36) state = "OPTIONS";
        continue;
      }
      pyAssert(meta.has("program"));
      if (this.line.split("-").length - 1 === 32) break;
      const [key, value] = this.parseKeyValue();
      if (meta.get("program") === "hmmsearch") {
        if (key === "Sequence database") {
          meta.set("target", value);
          continue;
        }
      } else if (meta.get("program") === "hmmpfam") {
        if (key === "HMM file") {
          meta.set("target", value);
          continue;
        }
      }
      meta.set(key, value);
    }
    return meta;
  }

  /** Parse a HMMER2 query block. */
  private *parseQresult(): Generator<QueryResult> {
    while (this.readNext()) {
      if (!this.line.startsWith("Query")) return;
      const [, id] = this.parseKeyValue();
      this.qresult = new QueryResult([], id);
      let description: string | null = null;
      while (this.readNext() && !this.line.startsWith("Scores")) {
        if (this.line.startsWith("Accession")) this.qresult.accession = this.parseKeyValue()[1];
        if (this.line.startsWith("Description")) description = this.parseKeyValue()[1];
      }
      const hitPlaceholders = this.parseHits();
      if (hitPlaceholders.length > 0) {
        this.parseHsps(hitPlaceholders);
        this.parseHspAlignments();
      }
      while (!this.line.startsWith("Query")) {
        this.readNext();
        if (!this.line) break;
      }
      this.buf.push(this.line);
      if (description !== null) this.qresult.description = description;
      yield this.qresult;
    }
  }

  /** Parse a HMMER2 hit block, beginning with the hit table. */
  private parseHits(): HitPlaceholder[] {
    const hitPlaceholders: HitPlaceholder[] = [];
    while (this.readNext()) {
      if (this.line.startsWith("Parsed")) break;
      if (this.line.includes("no hits")) break;
      if (this.line.startsWith("Sequence") || this.line.startsWith("Model") || this.line.startsWith("-------- ")) continue;
      const fields = pySplit(this.line);
      const id = fields.shift();
      if (id === undefined) throw new IndexError("pop from empty list");
      const domainObsNum = pyInt(pop(fields));
      const evalue = pyFloat(pop(fields));
      const bitscore = pyFloat(pop(fields));
      hitPlaceholders.push({ id, evalue, bitscore, description: pyStrip(fields.join(" ")), domainObsNum });
    }
    return hitPlaceholders;
  }

  /** `_HitPlaceholder.createHit`: the hit, once it has an HSP to be made from. */
  private static createHit(p: HitPlaceholder, hspList: HSP[]): Hit {
    const hit = new Hit(hspList);
    setAttr(hit, "id_", p.id);
    hit.evalue = p.evalue;
    hit.bitscore = p.bitscore;
    if (p.description) hit.description = p.description;
    hit.domainObsNum = p.domainObsNum;
    return hit;
  }

  /** Parse a HMMER2 hsp block, beginning with the hsp table. */
  private parseHsps(hitPlaceholders: readonly HitPlaceholder[]): void {
    // HSPs may occur in different order than the hits so store Hit objects separately first
    const unorderedHits = new Map<string, Hit>();
    while (this.readNext()) {
      if (this.line.startsWith("Alignments") || this.line.startsWith("Histogram") || this.line === "//") break;
      if (this.line.startsWith("Model") || this.line.startsWith("Sequence") || this.line.startsWith("--------")) continue;
      const fields = pySplit(this.line);
      if (fields.length < 10) throw new ValueError(`not enough values to unpack (expected 10, got ${fields.length})`);
      if (fields.length > 10) throw new ValueError(`too many values to unpack (expected 10, got ${fields.length})`);
      const [id, domain, seqF, seqT, seqCompl, hmmF, hmmT, hmmCompl, score, evalue] = fields as [string, string, string, string, string, string, string, string, string, string];
      const frag = new HSPFragment(id, this.qresult.id);
      frag.moleculeType = "protein";
      const program = this.program();
      if (program === "hmmpfam") {
        frag.hitStart = pyInt(hmmF) - 1;
        frag.hitEnd = pyInt(hmmT);
        frag.queryStart = pyInt(seqF) - 1;
        frag.queryEnd = pyInt(seqT);
      } else if (program === "hmmsearch") {
        frag.queryStart = pyInt(hmmF) - 1;
        frag.queryEnd = pyInt(hmmT);
        frag.hitStart = pyInt(seqF) - 1;
        frag.hitEnd = pyInt(seqT);
      }
      const hsp = new HSP([frag]);
      hsp.evalue = pyFloat(evalue);
      hsp.bitscore = pyFloat(score);
      hsp.domainIndex = pyInt(domain.split("/")[0]!);
      if (program === "hmmpfam") {
        hsp.hitEndtype = hmmCompl;
        hsp.queryEndtype = seqCompl;
      } else if (program === "hmmsearch") {
        hsp.queryEndtype = hmmCompl;
        hsp.hitEndtype = seqCompl;
      }
      const known = unorderedHits.get(id);
      if (known === undefined) {
        const placeholder = hitPlaceholders.find((p) => p.id === id);
        if (placeholder === undefined) throw new IndexError("list index out of range");
        unorderedHits.set(id, Hmmer2TextParser.createHit(placeholder, [hsp]));
      } else {
        hsp.hitDescription = known.description;
        known.append(hsp);
      }
    }
    // The placeholder list is in the correct order, so use that order for the Hit objects in the qresult
    for (const p of hitPlaceholders) {
      const hit = unorderedHits.get(p.id);
      if (hit === undefined) throw new KeyError(pyRepr(p.id));
      this.qresult.append(hit);
    }
  }

  /** Parse a HMMER2 HSP alignment block. */
  private parseHspAlignments(): void {
    if (!this.line.startsWith("Alignments")) return;
    while (this.readNext()) {
      if (this.line === "//" || this.line.startsWith("Histogram")) break;
      const match = HSP_ALIGN_LINE.exec(this.line);
      if (match === null) continue;
      const id = match[1]!;
      const idx = pyInt(match[2]!);
      const num = pyInt(match[3]!);
      const hit = this.qresult.get(id) as Hit;
      if (hit.domainObsNum !== num) continue;
      const frag = (hit.get(idx - 1) as HSP).get(0);
      let hmmseq = "";
      let consensus = "";
      let otherseq = "";
      let structureseq = "";
      let pad = 0;
      while (this.readNext() && this.line.startsWith(" ")) {
        // if there's structure information, parse that
        if (this.line.slice(16, 18) === "CS") {
          structureseq += pyStrip(this.line.slice(19));
          // skip any consensus structure lines
          if (!this.readNext()) break;
        }
        // skip the *-> start marker if it exists
        let seq: string;
        if (this.line.slice(19, 22) === "*->") {
          seq = this.line.slice(22);
          pad = 3;
        } else {
          seq = this.line.slice(19);
          pad = 0;
        }
        hmmseq += seq;
        const lineLen = seq.length;
        if (!this.readNext(false)) break;
        consensus += this.line.slice(19 + pad, 19 + pad + lineLen);
        // If there's no consensus sequence, hmmer2 doesn't bother to put spaces here, so add extra padding
        const extraPadding = hmmseq.length - consensus.length;
        if (extraPadding > 0) consensus += " ".repeat(extraPadding);
        if (!this.readNext()) break;
        // if we have a line break in the end-of-match marker, we get a line with just the remainder of the end marker
        const parts = pySplit(this.line.slice(19));
        if (parts.length === 2) otherseq += pyStrip(parts[0]!);
      }
      this.buf.push(this.line);
      // get rid of the end marker
      if (hmmseq.endsWith("<-*")) {
        hmmseq = hmmseq.slice(0, -3);
        consensus = consensus.slice(0, -3);
      }
      // add similarity sequence to annotation
      frag.alnAnnotation.set("similarity", consensus);
      // if there's structure information, add it to the fragment
      if (structureseq) frag.alnAnnotation.set("CS", structureseq);
      if (this.program() === "hmmpfam") {
        frag.hit = hmmseq;
        frag.query = otherseq;
      } else {
        frag.hit = otherseq;
        frag.query = hmmseq;
      }
    }
  }
}
