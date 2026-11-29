/**
 * InterProScan's XML: `Bio.SearchIO.InterproscanIO.interproscan_xml` (`interproscan-xml`).
 *
 * A `protein-matches` document: for each protein its sequence, its name, and its matches to the signatures of
 * the member databases — each match a signature, the InterPro entry it belongs to with that entry's GO terms
 * and pathways, and the locations on the protein where it matched.
 */
import { AttributeError, KeyError, pyFloat, pyInt, pyRepr, pyStr, RuntimeError, UnboundLocalError } from "@biolibs/core";
import { Element, PullParser } from "@biolibs/seqio";
import { setAttr } from "../io/attrs.js";
import { TextHandle, type Source } from "../io/handle.js";
import { HSP, HSPFragment, Hit, QueryResult } from "../model/index.js";

// element - hit attribute name mapping
const ELEM_HIT: [string, string][] = [["name", "accession"], ["ac", "id"], ["desc", "description"]];
// element - hsp attribute name mapping
const ELEM_HSP: [string, string][] = [["score", "bitscore"], ["evalue", "evalue"]];
// element - fragment attribute name mapping
const ELEM_FRAG: [string, string][] = [["start", "query_start"], ["end", "query_end"], ["hmm-start", "hit_start"], ["hmm-end", "hit_end"]];

type Event = readonly ["start" | "end", Element];

/** `ElementTree.iterparse(handle, events=("start", "end"))`. */
function* iterparse(bytes: Uint8Array): Generator<Event> {
  const parser = new PullParser(bytes);
  const release = function* (events: ReturnType<PullParser["feed"]>): Generator<Event> {
    for (const e of events) {
      if (e.kind === "error") throw e.error;
      if (e.kind !== "start-ns") yield [e.kind, e.elem];
    }
  };
  for (let remaining = bytes.length; remaining > 0; ) {
    const size = Math.min(PullParser.CHUNK, remaining);
    remaining -= size;
    yield* release(parser.feed(size));
  }
  yield* release(parser.close());
}

/** `elem.find(tag)`, or Python's complaint about what it then does with `None`. */
function find(elem: Element, tag: string): Element | null {
  return elem.children.find((child) => child.tag === tag) ?? null;
}
function must(elem: Element | null, attribute: string): Element {
  if (elem === null) throw new AttributeError(`'NoneType' object has no attribute '${attribute}'`);
  return elem;
}
/** `elem.attrib[key]`. */
function attr(elem: Element, key: string): string {
  const value = elem.attrib.get(key);
  if (value === undefined) throw new KeyError(pyRepr(key));
  return value;
}

/**
 * Parser for the InterProScan XML format: `InterproscanXmlParser`.
 *
 * @example
 * ```ts
 * for (const qresult of new InterproscanXmlParser(xml)) qresult.get(0).dbxrefs;   // ["IPR:IPR000001", "GO:0005515"]
 * ```
 */
export class InterproscanXmlParser implements Iterable<QueryResult> {
  private readonly events: Generator<Event>;
  /** What the root element says: the version of InterProScan, with the program's and the database's names. */
  readonly meta: Map<string, string>;
  /** The namespace the document's elements are in, as ElementTree writes one: `{uri}`. */
  private ns = "";

  /**
   * @param source - The file.
   * @throws ParseError if the start of the file is not well-formed XML.
   */
  constructor(source: Source) {
    const bytes = source instanceof Uint8Array ? source : new TextEncoder().encode(source instanceof TextHandle ? source.read() : source);
    this.events = iterparse(bytes);
    this.meta = this.parseHeader();
  }

  /** @returns Each protein's results, in the file's order. */
  *[Symbol.iterator](): Generator<QueryResult> {
    yield* this.parseQresult();
  }

  /** Parse the header for the InterProScan version: the root element. */
  private parseHeader(): Map<string, string> {
    const first = this.events.next();
    if (first.done) throw new RuntimeError("generator raised StopIteration");
    const elem = first.value[1];
    const meta = new Map<string, string>();
    meta.set("target", "InterPro");
    meta.set("program", "InterProScan");
    meta.set("version", attr(elem, "interproscan-version"));
    // store the namespace value
    this.ns = elem.tag.replaceAll("protein-matches", "");
    return meta;
  }

  /** Parse query results. */
  private *parseQresult(): Generator<QueryResult> {
    for (const [event, elem] of this.events) {
      if (event !== "end" || elem.tag !== this.ns + "protein") continue;
      // store the query sequence
      const querySeq = must(find(elem, this.ns + "sequence"), "text").text;
      // store the query id and the query description
      const xref = must(find(elem, this.ns + "xref"), "attrib");
      const queryId = attr(xref, "id");
      const queryDesc = attr(xref, "name");
      // parse each hit
      const hitList: Hit[] = [];
      for (const hitNew of this.parseHit(find(elem, this.ns + "matches"), queryId, querySeq)) {
        // interproscan results contain duplicate hits rather than a single hit with multiple hsps: join them
        const known = hitList.find((hit) => hit.id === hitNew.id);
        if (known !== undefined) known.hsps.push(...hitNew.hsps);
        else hitList.push(hitNew);
      }
      // create qresult and assign attributes
      const qresult = new QueryResult(hitList, queryId);
      qresult.description = queryDesc;
      for (const [key, value] of this.meta) setAttr(qresult, key, value);
      yield qresult;
    }
  }

  /** Parse hit: each match of the protein to a signature. */
  private *parseHit(rootHitElem: Element | null, queryId: string, querySeq: string | null): Generator<Hit> {
    // feed the loop below an empty list so iteration still works
    const typeOf = new RegExp(`${this.ns}(\\w+)-match`, "g");
    for (const hitElem of rootHitElem === null ? [] : [...rootHitElem.children]) {
      // store the match/location type
      const hitType = hitElem.tag.replace(typeOf, "$1");
      // store the hit id
      const signature = must(find(hitElem, this.ns + "signature"), "attrib");
      const hitId = attr(signature, "ac");
      // store xrefs and alt_descs
      const xrefs = this.parseXrefs(find(signature, this.ns + "entry"));
      // parse each hsp
      const hsps = [...this.parseHsp(find(hitElem, this.ns + "locations"), queryId, hitId, querySeq)];
      // create hit and assign attributes
      const hit = new Hit(hsps, hitId);
      hit.dbxrefs = xrefs;
      for (const [key, name] of ELEM_HIT) {
        const value = signature.attrib.get(key);
        if (value !== undefined) setAttr(hit, name, value);
      }
      hit.attributes.set("Hit type", hitType);
      const signatureLib = must(find(signature, this.ns + "signature-library-release"), "attrib");
      hit.attributes.set("Target", pyStr(signatureLib.attrib.get("library") ?? null));
      hit.attributes.set("Target version", pyStr(signatureLib.attrib.get("version") ?? null));
      yield hit;
    }
  }

  /** Parse hsp: each location of a match on the protein. */
  private *parseHsp(rootHspElem: Element | null, queryId: string, hitId: string, querySeq: string | null): Generator<HSP> {
    // where the last location started and ended, which Python remembers from one location to the next
    let start: number | undefined;
    let end: number | undefined;
    for (const hspElem of rootHspElem === null ? [] : [...rootHspElem.children]) {
      // create frag and assign attributes
      const frag = new HSPFragment(hitId, queryId);
      frag.moleculeType = "protein";
      if (querySeq !== null) frag.query = querySeq;
      for (const [key, name] of ELEM_FRAG) {
        const text = hspElem.attrib.get(key);
        if (text === undefined) continue;
        // start should be 0-based
        const value = name.endsWith("start") ? pyInt(text) - 1 : pyInt(text);
        // store query start and end to calculate aln_span
        if (name === "query_start") start = value;
        if (name === "query_end") end = value;
        setAttr(frag, name, value);
      }
      // calculate aln_span and store
      if (end === undefined) throw new UnboundLocalError("cannot access local variable 'end' where it is not associated with a value");
      if (start === undefined) throw new UnboundLocalError("cannot access local variable 'start' where it is not associated with a value");
      frag.alnSpan = end - start;
      // create hsp and assign attributes
      const hsp = new HSP([frag]);
      hsp.queryId = queryId;
      hsp.hitId = hitId;
      for (const [key, name] of ELEM_HSP) {
        const value = hspElem.attrib.get(key);
        if (value !== undefined) setAttr(hsp, name, pyFloat(value));
      }
      yield hsp;
    }
  }

  /** Parse xrefs: the InterPro entry, and its GO terms and pathways. */
  private parseXrefs(rootEntryElem: Element | null): string[] {
    const xrefs: string[] = [];
    if (rootEntryElem === null) return xrefs;
    // store entry id and description
    xrefs.push("IPR:" + attr(rootEntryElem, "ac"));
    // store go-xrefs and pathway-refs id and description
    const xrefElems = [...rootEntryElem.findall(this.ns + "go-xref"), ...rootEntryElem.findall(this.ns + "pathway-xref")];
    for (const entry of xrefElems) {
      let xref = attr(entry, "id");
      if (!xref.includes(":")) xref = attr(entry, "db") + ":" + xref;
      xrefs.push(xref);
    }
    return xrefs;
  }
}
