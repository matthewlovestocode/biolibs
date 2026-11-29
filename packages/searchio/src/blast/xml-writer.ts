/**
 * The writer of BLAST's XML output: `BlastXmlWriter`.
 *
 * It writes what BLAST writes, down to the indentation, from the attributes the reader sets — so results read
 * from another format can be written as BLAST XML only once they have been given what that format lacks.
 */
import { AttributeError, KeyError, pyFloatRepr, pyPercent, pyRepr, pyStr, pyStrip, ValueError } from "@biolibs/core";
import type { SeqRecord } from "@biolibs/seqrecord";
import { getAttr } from "../io/attrs.js";
import { StopIteration } from "../io/errors.js";
import type { WriteTarget } from "../io/handle.js";
import type { HSP, Hit, QueryResult } from "../model/index.js";
import { DTD_OPT, FLOAT_ATTRS, WRITE_MAPS } from "./xml-maps.js";

/** The options the XML writer takes. */
export interface BlastXmlWriterOptions {
  /** Write the query id BLAST made up, and the query's own id at the head of its description. On by default. */
  useRawQueryIds?: boolean;
  /** Write the hit id BLAST made up, and every id and description of a merged hit in its description. On by default. */
  useRawHitIds?: boolean;
}

/** `str(getattr(obj, attr))`, with a number the reader would have made a float written as one. */
function text(attr: string, value: unknown): string {
  return typeof value === "number" && FLOAT_ATTRS.has(attr) ? pyFloatRepr(value) : pyStr(value);
}

/** Python's `a + b` on strings. */
function concat(a: unknown, b: unknown): string {
  if (typeof a !== "string" || typeof b !== "string") throw new TypeError("can only concatenate str to str");
  return a + b;
}

/** Python's `value + 1`. */
function plusOne(value: unknown): number {
  if (typeof value !== "number") throw new TypeError("unsupported operand type(s) for +: 'NoneType' and 'int'");
  return value + 1;
}

/** Event-based XML generator: `_BlastXmlGenerator`, which indents as BLAST does. */
class BlastXmlGenerator {
  private level = 0;
  private readonly parentStack: string[] = [];

  constructor(private readonly out: WriteTarget, private readonly indent = " ", private readonly increment = 2) {}

  /** Start the XML document. */
  startDocument(): void {
    this.out.write('<?xml version="1.0"?>\n<!DOCTYPE BlastOutput PUBLIC "-//NCBI//NCBI BlastOutput/EN" "http://www.ncbi.nlm.nih.gov/dtd/NCBI_BlastOutput.dtd">\n');
  }

  /** Start an XML element, indented to its depth. */
  startElement(name: string): void {
    if (this.level > 0) this.out.write(this.indent.repeat(this.level));
    this.out.write(`<${name}>`);
  }

  /** End an XML element, and its line. */
  endElement(name: string): void {
    this.out.write(`</${name}>`);
    this.out.write("\n");
  }

  /** Start an XML element which has children. */
  startParent(name: string): void {
    this.startElement(name);
    this.level += this.increment;
    this.out.write("\n");
    // append the element name, so we can end it later
    this.parentStack.push(name);
  }

  /** End an XML element with children. */
  endParent(): void {
    // the element to end is the one on top of the stack
    const name = this.parentStack.pop()!;
    this.level -= this.increment;
    if (this.level > 0) this.out.write(this.indent.repeat(this.level));
    this.endElement(name);
  }

  /** End multiple parent XML elements. */
  endParents(num: number): void {
    for (let i = 0; i < num; i++) this.endParent();
  }

  /** Create an XML element without children with the given content. */
  simpleElement(name: string, content: string | null = null): void {
    this.startElement(name);
    if (content) this.characters(content);
    this.endElement(name);
  }

  /** Replace quotes and apostrophe, as well as what XML itself needs replaced. */
  characters(content: string): void {
    this.out.write(content.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;"));
  }
}

/**
 * Writer for the BLAST XML format: `BlastXmlWriter`.
 *
 * @example
 * ```ts
 * const out = new TextSink();
 * new BlastXmlWriter(out).writeFile(parse(xml, "blast-xml"));
 * ```
 */
export class BlastXmlWriter {
  private readonly xml: BlastXmlGenerator;
  private readonly useRawQueryIds: boolean;
  private readonly useRawHitIds: boolean;
  private counts: [number, number, number, number] = [0, 0, 0, 0];

  /**
   * @param handle - Where to write.
   * @param options - Which ids to write.
   */
  constructor(handle: WriteTarget, options: BlastXmlWriterOptions = {}) {
    this.xml = new BlastXmlGenerator(handle);
    this.useRawQueryIds = options.useRawQueryIds ?? true;
    this.useRawHitIds = options.useRawHitIds ?? true;
  }

  /**
   * Write the XML contents to the output handle.
   *
   * @param qresults - The query results. The head of the file is written from the first.
   * @returns The numbers of query results, hits, HSPs and fragments written.
   * @throws StopIteration if there are no query results.
   * @throws ValueError if an object lacks an attribute BLAST's XML cannot leave out.
   */
  writeFile(qresults: Iterable<QueryResult>): [number, number, number, number] {
    const xml = this.xml;
    this.counts = [0, 0, 0, 0];
    // get the first qresult, since the preamble requires its attr values
    const iterator = qresults[Symbol.iterator]();
    const first = iterator.next();
    if (first.done) throw new StopIteration();
    // start the XML document, set the root element, and create the preamble
    xml.startDocument();
    xml.startParent("BlastOutput");
    this.writePreamble(first.value);
    // and write the qresults
    xml.startParent("BlastOutput_iterations");
    this.writeQresults(
      (function* (): Generator<QueryResult> {
        yield first.value;
        for (let step = iterator.next(); !step.done; step = iterator.next()) yield step.value;
      })(),
    );
    xml.endParents(2);
    return this.counts;
  }

  /** Write sibling XML elements. */
  private writeElemBlock(blockName: string, mapName: "param" | "qresult" | "stat" | "hit", obj: QueryResult | Hit, optDict: Map<string, string | null> = new Map()): void {
    for (const [name, attr] of WRITE_MAPS[mapName]) {
      const elem = blockName + name;
      let content: string | null;
      try {
        content = text(attr!, getAttr(obj, attr!));
      } catch (e) {
        if (!(e instanceof AttributeError)) throw e;
        // ensure attrs that is not present is optional
        if (!DTD_OPT.has(elem)) throw new ValueError(`Element ${pyRepr(elem)} (attribute ${pyRepr(attr)}) not found`);
        continue;
      }
      // custom element-attr mapping, for fallback values
      if (optDict.has(elem)) content = optDict.get(elem)!;
      this.xml.simpleElement(elem, content);
    }
  }

  /** Write the XML file preamble. */
  private writePreamble(qresult: QueryResult): void {
    const xml = this.xml;
    for (const [name, attr] of WRITE_MAPS.preamble) {
      const elem = "BlastOutput_" + name;
      if (elem === "BlastOutput_param") {
        xml.startParent(elem);
        xml.startParent("Parameters");
        this.writeElemBlock("Parameters_", "param", qresult);
        xml.endParents(2);
        continue;
      }
      let content: string;
      try {
        content = text(attr!, getAttr(qresult, attr!));
      } catch (e) {
        if (!(e instanceof AttributeError)) throw e;
        if (!DTD_OPT.has(elem)) throw new ValueError(`Element ${elem} (attribute ${attr}) not found`);
        continue;
      }
      if (elem === "BlastOutput_version") content = `${(qresult.program as string).toUpperCase()} ${pyStr(qresult.version)}`;
      else if (BlastXmlWriter.truthy(getAttr(qresult, "blast_id"))) {
        if (elem === "BlastOutput_query-ID") content = pyStr(qresult.blastId);
        else if (elem === "BlastOutput_query-def") {
          if (typeof qresult.id !== "string" || typeof qresult.description !== "string") throw new TypeError("sequence item: expected str instance, NoneType found");
          content = pyStrip(`${qresult.id} ${qresult.description}`);
        }
      }
      xml.simpleElement(elem, content);
    }
  }

  private static truthy(value: unknown): boolean {
    return value !== null && value !== "" && value !== 0 && value !== false;
  }

  /** Write QueryResult objects into iteration elements. */
  private writeQresults(qresults: Iterable<QueryResult>): void {
    const xml = this.xml;
    let num = 0;
    for (const qresult of qresults) {
      xml.startParent("Iteration");
      xml.simpleElement("Iteration_iter-num", String(++num));
      const queryId = this.useRawQueryIds ? (getAttr(qresult, "blast_id") as string | null) : qresult.id;
      const queryDesc = this.useRawQueryIds ? concat(concat(qresult.id, " "), qresult.description) : qresult.description;
      this.writeElemBlock("Iteration_", "qresult", qresult, new Map([["Iteration_query-ID", queryId], ["Iteration_query-def", queryDesc]]));
      // the Iteration_hits tag only has children if there are hits
      if (qresult.length > 0) {
        xml.startParent("Iteration_hits");
        this.writeHits(qresult.hits);
        xml.endParent();
      } else xml.simpleElement("Iteration_hits", "");
      // write the statistics
      xml.startParent("Iteration_stat");
      xml.startParent("Statistics");
      this.writeElemBlock("Statistics_", "stat", qresult);
      xml.endParents(2);
      // there's a message if no hits is present
      if (qresult.length === 0) xml.simpleElement("Iteration_message", "No hits found");
      this.counts[0] += 1;
      xml.endParent();
    }
  }

  /** Write Hit objects. */
  private writeHits(hits: Iterable<Hit>): void {
    const xml = this.xml;
    let num = 0;
    for (const hit of hits) {
      xml.startParent("Hit");
      xml.simpleElement("Hit_num", String(++num));
      // use custom hit_id and hit_def mapping if the hit has a BLAST-generated ID
      const pairs = (from: number): string => {
        const ids = hit.idAll.slice(from);
        const descs = hit.descriptionAll.slice(from);
        return ids.slice(0, Math.min(ids.length, descs.length)).map((id, i) => `${pyStr(id)} ${pyStr(descs[i])}`).join(" >");
      };
      let hitId: string | null;
      let hitDesc: string;
      if (this.useRawHitIds) {
        hitId = getAttr(hit, "blast_id") as string | null;
        hitDesc = pairs(0);
      } else {
        hitId = hit.id;
        hitDesc = concat(hit.description, pairs(1));
      }
      this.writeElemBlock("Hit_", "hit", hit, new Map([["Hit_id", hitId], ["Hit_def", hitDesc]]));
      xml.startParent("Hit_hsps");
      this.writeHsps(hit.hsps);
      this.counts[1] += 1;
      xml.endParents(2);
    }
  }

  /** Write HSP objects. */
  private writeHsps(hsps: Iterable<HSP>): void {
    const xml = this.xml;
    let num = 0;
    for (const hsp of hsps) {
      xml.startParent("Hsp");
      xml.simpleElement("Hsp_num", String(++num));
      for (const [name, attr] of WRITE_MAPS.hsp) {
        const elem = "Hsp_" + name;
        let content: string;
        try {
          content = BlastXmlWriter.adjustOutput(hsp, elem, attr);
        } catch (e) {
          if (!(e instanceof AttributeError)) throw e;
          // adjust_output raises AttributeError for missing values
          if (!DTD_OPT.has(elem)) throw new ValueError(`Element ${elem} (attribute ${attr === null ? "None" : attr}) not found`);
          continue;
        }
        xml.simpleElement(elem, content);
      }
      this.counts[2] += 1;
      this.counts[3] += hsp.fragments.length;
      xml.endParent();
    }
  }

  /** Adjust output to mimic native BLAST+ XML as much as possible. */
  private static adjustOutput(hsp: HSP, elem: string, attr: string | null): string {
    // adjust coordinates
    if (attr !== null && /^(query|hit|pattern)_(start|end)$/.test(attr)) {
      // minus one for start coordinate, as they are 0-based in the object and 1-based in the file
      plusOne(getAttr(hsp, attr));
      let content: unknown = attr.includes("_start") ? plusOne(getAttr(hsp, attr)) : getAttr(hsp, attr);
      // adjust for 'from' <--> 'to' flip if it's not a translated search and frames are different
      // adapted from /src/algo/blast/format/blastxml_format.cpp#L216
      if (hsp.queryFrame !== 0) {
        const hitFrame = hsp.hitFrame;
        if (typeof hitFrame !== "number") throw new TypeError("'<' not supported between instances of 'NoneType' and 'int'");
        if (hitFrame < 0) {
          if (attr === "hit_start") content = getAttr(hsp, "hit_end");
          else if (attr === "hit_end") content = plusOne(getAttr(hsp, "hit_start"));
        }
      }
      return pyStr(content);
    }
    // for seqrecord objects, we only need the sequence string
    if (elem === "Hsp_hseq" || elem === "Hsp_qseq") {
      const record = (elem === "Hsp_hseq" ? hsp.hit : hsp.query) as SeqRecord | null;
      if (record === null) throw new AttributeError("'NoneType' object has no attribute 'seq'");
      return pyStr(record.seq);
    }
    if (elem === "Hsp_midline") {
      const annotation = hsp.alnAnnotation as Map<string, unknown>;
      if (!annotation.has("similarity")) throw new KeyError("'similarity'");
      return pyStr(annotation.get("similarity"));
    }
    if (elem === "Hsp_evalue" || elem === "Hsp_bit-score") return pyPercent("%.6g", getAttr(hsp, attr!));
    return text(attr!, getAttr(hsp, attr!));
  }
}
