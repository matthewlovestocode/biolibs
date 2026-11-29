/**
 * The reader of BLAST's XML output: `BlastXmlParser`.
 *
 * The file is one `BlastOutput`: what was run and with which parameters, then an `Iteration` for each query,
 * holding its hits, each holding its HSPs. Each iteration is read whole and turned into a `QueryResult`.
 */
import { AttributeError, KeyError, pyFloat, pyInt, pyPercent, pyRepr, warn } from "@biolibs/core";
import { Element, PullParser } from "@biolibs/seqio";
import { setAttr } from "../io/attrs.js";
import { TextHandle, type Source } from "../io/handle.js";
import { HSP, HSPFragment, Hit, QueryResult } from "../model/index.js";
import { ELEM_FRAG, ELEM_HIT, ELEM_HSP, ELEM_META, ELEM_QRESULT_FALLBACK, ELEM_QRESULT_OPT, type Caster, type ElementMap } from "./xml-maps.js";

/** The options the XML reader takes. */
export interface BlastXmlParserOptions {
  /** Keep the query id BLAST made up (`Query_1`) instead of taking the id from the query's description. */
  useRawQueryIds?: boolean;
  /** Keep the hit id and description as the file has them instead of splitting a merged hit's into alternatives. */
  useRawHitIds?: boolean;
}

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

/** `elem.find(tag)`: the first child with the tag. */
const find = (elem: Element, tag: string): Element | null => elem.children.find((child) => child.tag === tag) ?? null;

/** `elem.findtext(tag)`: the text of the first child with the tag — empty if it has none, `null` if there is no such child. */
function findtext(elem: Element, tag: string): string | null {
  const child = find(elem, tag);
  return child === null ? null : (child.text ?? "");
}

/** `caster(value)`. */
function cast(caster: Caster, value: string | null): unknown {
  if (caster === "str") return value;
  if (value === null) throw new TypeError(`${caster}() argument must be a string or a real number, not 'NoneType'`);
  return caster === "int" ? pyInt(value) : pyFloat(value);
}

/** Python's `None.attribute`. */
const noneHas = (attribute: string): AttributeError => new AttributeError(`'NoneType' object has no attribute '${attribute}'`);

const lookup = (map: ElementMap): Map<string, readonly [string, Caster]> => new Map(map.map(([element, attr, caster]) => [element, [attr, caster]]));
const META = lookup(ELEM_META);
const FALLBACK = lookup(ELEM_QRESULT_FALLBACK);

/** `re.split(" +", text, maxsplit=1)`. */
function splitOnce(text: string): string[] {
  const m = / +/.exec(text);
  return m === null ? [text] : [text.slice(0, m.index), text.slice(m.index + m[0].length)];
}

/**
 * Extract IDs, descriptions, and the raw ID from a hit's raw values: `_extract_ids_and_descs`.
 *
 * BLAST merges identical database entries into one hit, and writes their ids and descriptions end to end
 * with ` >` between.
 *
 * @param rawId - The hit's `Hit_id`. @param rawDesc - Its `Hit_def`.
 * @returns The ids, the descriptions, and the id BLAST gave.
 * @example
 * ```ts
 * extractIdsAndDescs("gi|1|ref|A|", "first >gi|2|ref|B| second");
 * // [["gi|1|ref|A|", "gi|2|ref|B|"], ["first", "second"], "gi|1|ref|A|"]
 * ```
 */
export function extractIdsAndDescs(rawId: string | null, rawDesc: string | null): [string[], string[], string] {
  if (rawId === null) throw noneHas("startswith");
  if (rawDesc === null) throw new TypeError("can only concatenate str (not \"NoneType\") to str");
  // BLAST makes up an id for a database with unparseable ones, and puts the real one in the description
  const idDescLine = rawId.startsWith("gnl|BL_ORD_ID|") ? rawDesc : rawId + " " + rawDesc;
  const ids: string[] = [];
  const descs: string[] = [];
  for (const part of idDescLine.split(/ +>/)) {
    const pair = splitOnce(part);
    ids.push(pair[0]!);
    descs.push(pair[1] ?? "");
  }
  return [ids, descs, rawId];
}

/**
 * Parser for the BLAST XML format: `BlastXmlParser`.
 *
 * @example
 * ```ts
 * for (const qresult of new BlastXmlParser(xml)) qresult.id;
 * ```
 */
export class BlastXmlParser implements Iterable<QueryResult> {
  private readonly events: Generator<Event>;
  private readonly useRawQueryIds: boolean;
  private readonly useRawHitIds: boolean;
  /** What the head of the file says of the whole search: set on every query's results. */
  meta: Map<string, unknown>;
  /** The query as the head of the file names it. */
  fallback: Map<string, unknown>;

  /**
   * @param source - The file.
   * @param options - Whether to keep BLAST's own ids.
   * @throws ParseError if the head of the file is not well-formed XML.
   */
  constructor(source: Source, options: BlastXmlParserOptions = {}) {
    const bytes = source instanceof Uint8Array ? source : new TextEncoder().encode(source instanceof TextHandle ? source.read() : source);
    this.events = iterparse(bytes);
    this.useRawQueryIds = options.useRawQueryIds ?? false;
    this.useRawHitIds = options.useRawHitIds ?? false;
    [this.meta, this.fallback] = this.parsePreamble();
  }

  /** @returns Each query's results, in the file's order. */
  *[Symbol.iterator](): Generator<QueryResult> {
    yield* this.parseQresult();
  }

  /** Parse all tag data prior to the first query result. */
  private parsePreamble(): [Map<string, unknown>, Map<string, unknown>] {
    // dictionary for containing all information prior to the first query
    const meta = new Map<string, unknown>();
    // dictionary for fallback information
    const fallback = new Map<string, unknown>();
    // parse the preamble part (anything prior to the first result)
    for (;;) {
      const step = this.events.next();
      if (step.done) break;
      const [event, elem] = step.value;
      // get the tag values, cast appropriately, store into meta
      const known = event === "end" ? (META.has(elem.tag) ? ([meta, META.get(elem.tag)!] as const) : FALLBACK.has(elem.tag) ? ([fallback, FALLBACK.get(elem.tag)!] as const) : null) : null;
      if (known !== null) {
        const [into, [attr, caster]] = known;
        into.set(attr, cast(caster, elem.text));
        // delete element after we finish parsing it
        elem.clear();
        continue;
      }
      // break when we've reached the first query
      if (event === "start" && elem.tag === "Iteration") break;
    }
    // we only want the version number, sans the program name or date
    const version = meta.get("version");
    if (version !== undefined && version !== null) {
      const m = /\d+\.\d+\.\d+\+?/.exec(version as string);
      if (m === null) throw noneHas("group");
      meta.set("version", m[0]);
    }
    return [meta, fallback];
  }

  private fallbackValue(key: string): string | null {
    if (!this.fallback.has(key)) throw new KeyError(pyRepr(key));
    return this.fallback.get(key) as string | null;
  }

  /** Parse query results. */
  private *parseQresult(): Generator<QueryResult> {
    // parse the queries
    for (const [event, qresultElem] of this.events) {
      // </Iteration> marks the end of a single query; which means we can process it
      if (event !== "end" || qresultElem.tag !== "Iteration") continue;
      // we'll use the following schema: <Iteration_query-ID> is the query id, <Iteration_query-def> the description,
      // and when BLAST made the id up, the first word of the description is the id.
      let queryId = findtext(qresultElem, "Iteration_query-ID") ?? this.fallbackValue("id");
      let queryDesc = findtext(qresultElem, "Iteration_query-def") ?? this.fallbackValue("description");
      const queryLen = findtext(qresultElem, "Iteration_query-len") ?? this.fallbackValue("len");
      const blastQueryId = queryId;
      if (queryId === null) throw noneHas("startswith");
      // handle blast searches against databases with BLAST's IDs: 'Query_' marks the BLAST-generated query ID
      if (!this.useRawQueryIds && (queryId.startsWith("Query_") || queryId.startsWith("lcl|"))) {
        // store the Blast-generated query ID
        if (queryDesc === null) throw noneHas("split");
        const space = queryDesc.indexOf(" ");
        queryId = space === -1 ? queryDesc : queryDesc.slice(0, space);
        queryDesc = space === -1 ? "" : queryDesc.slice(space + 1);
      }
      const hitList: Hit[] = [];
      const keyList: unknown[] = [];
      for (const hit of this.parseHit(find(qresultElem, "Iteration_hits"), queryId)) {
        // a hit with no HSPs is no hit
        if (hit.length === 0) continue;
        // need to keep track of hit IDs, since there could be duplicates
        if (keyList.includes(hit.id)) {
          warn(
            pyPercent(
              "Renaming hit ID %r to a BLAST-generated ID %r since the ID was already matched by your query %r. Your BLAST database may contain duplicate entries.",
              hit.id, hit.blastId, queryId,
            ),
            "BiopythonParserWarning",
          );
          // fallback to Blast-generated IDs, if the ID is already present, and restore the desc too
          hit.description = `${hit.id} ${hit.description}`;
          hit.id = hit.blastId as string;
          // and change the hit_id of the HSPs contained
          for (const hsp of hit) hsp.hitId = hit.blastId as string;
        } else keyList.push(hit.id);
        hitList.push(hit);
      }
      // create qresult and assign its attributes
      const qresult = new QueryResult(hitList, queryId);
      qresult.description = queryDesc;
      qresult.seqLen = cast("int", queryLen);
      qresult.blastId = blastQueryId;
      for (const [key, value] of this.meta) setAttr(qresult, key, value);
      // statistics are stored in Iteration_stat's 'grandchildren' with the tags below
      const statIterElem = find(qresultElem, "Iteration_stat");
      if (statIterElem !== null) {
        const statElem = find(statIterElem, "Statistics");
        if (statElem === null) throw noneHas("findtext");
        for (const [key, attr, caster] of ELEM_QRESULT_OPT) {
          const value = findtext(statElem, key);
          if (value !== null) setAttr(qresult, attr, cast(caster, value));
        }
      }
      // delete element after we finish parsing it
      qresultElem.clear();
      yield qresult;
    }
  }

  /** Yield a generator object that transforms Iteration_hits XML elements into Hit objects. */
  private *parseHit(rootHitElem: Element | null, queryId: string): Generator<Hit> {
    // Hit level processing; Hits are stored in the Iteration_hits tag
    for (const hitElem of rootHitElem === null ? [] : [...rootHitElem.children]) {
      // BLAST sometimes mangles the sequence IDs and descriptions, so we need to extract the actual values
      const rawHitId = findtext(hitElem, "Hit_id");
      const rawHitDesc = findtext(hitElem, "Hit_def");
      const [ids, descs, blastHitId] = this.useRawHitIds
        ? ([[rawHitId], [rawHitDesc], rawHitId] as [(string | null)[], (string | null)[], string | null])
        : extractIdsAndDescs(rawHitId, rawHitDesc);
      const hitId = ids[0]!;
      const hitDesc = descs[0]!;
      const hsps = [...this.parseHsp(find(hitElem, "Hit_hsps"), queryId, hitId)];
      const hit = new Hit(hsps);
      hit.description = hitDesc;
      setAttr(hit, "_id_alt", ids.slice(1));
      setAttr(hit, "_description_alt", descs.slice(1));
      hit.blastId = blastHitId;
      for (const [key, attr, caster] of ELEM_HIT) {
        const value = findtext(hitElem, key);
        if (value !== null) setAttr(hit, attr, cast(caster, value));
      }
      // delete element after we finish parsing it
      hitElem.clear();
      yield hit;
    }
  }

  /** Yield a generator object that transforms Hit_hsps XML elements into HSP objects. */
  private *parseHsp(rootHspFragElem: Element | null, queryId: string, hitId: string | null): Generator<HSP> {
    // Hit_hsps DTD: (Hsp*)
    for (const hspFragElem of rootHspFragElem === null ? [] : [...rootHspFragElem.children]) {
      const coords = new Map<string, number>();
      const frag = new HSPFragment(hitId, queryId);
      for (const [key, attr, caster] of ELEM_FRAG) {
        const value = findtext(hspFragElem, key);
        if (value === null) continue;
        // adjust 'from' and 'to' coordinates to 0-based ones
        if (key.endsWith("-from") || key.endsWith("-to")) {
          // store coords for further processing
          coords.set(attr, cast(caster, value) as number);
          continue;
        }
        setAttr(frag, attr, cast(caster, value));
      }
      // set the similarity characters into aln_annotation dict
      frag.alnAnnotation.set("similarity", findtext(hspFragElem, "Hsp_midline"));
      // process coordinates: since 'x-from' and 'x-to' are not guaranteed to be start < end, compare and assign
      for (const coordType of ["query", "hit", "pattern"]) {
        const start = coords.get(coordType + "_start");
        const end = coords.get(coordType + "_end");
        if (start === undefined || end === undefined) continue;
        // 'from' is 1-based and inclusive, so the 0-based start is one less
        setAttr(frag, coordType + "_start", Math.min(start, end) - 1);
        setAttr(frag, coordType + "_end", Math.max(start, end));
      }
      // set molecule type, based on program
      const prog = this.meta.get("program");
      if (prog === "blastn") frag.moleculeType = "DNA";
      else if (prog === "blastp" || prog === "blastx" || prog === "tblastn" || prog === "tblastx") frag.moleculeType = "protein";
      const hsp = new HSP([frag]);
      for (const [key, attr, caster] of ELEM_HSP) {
        const value = findtext(hspFragElem, key);
        if (value !== null) setAttr(hsp, attr, cast(caster, value));
      }
      // delete element after we finish parsing it
      hspFragElem.clear();
      yield hsp;
    }
  }
}
