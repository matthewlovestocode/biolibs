/**
 * BLAST's tabular output: `Bio.SearchIO.BlastIO.blast_tab`.
 *
 * `-outfmt 6` is one line per HSP, tab-separated, with whichever columns were asked for; `-outfmt 7` is the same
 * with comment lines saying what was searched and which columns follow. A file says nothing of its columns
 * unless it is commented, so for the plain kind the reader has to be told — and without being told assumes
 * BLAST's default twelve.
 */
import { AssertionError, AttributeError, IndexError, KeyError, pyFloat, pyFloatRepr, pyInt, pyPercent, pyRepr, pyStr, pyStrip, ValueError } from "@biolibs/core";
import type { SeqRecord } from "@biolibs/seqrecord";
import { camel, getAttr, hasAttr, setAttr } from "../io/attrs.js";
import type { TextHandle, WriteTarget } from "../io/handle.js";
import { HSP, HSPFragment, Hit, QueryResult } from "../model/index.js";

/** BLAST's long names for its columns, as a commented file gives them, and the short names it takes on the command line. */
const LONG_SHORT_MAP: { [long: string]: string } = {
  "query id": "qseqid", "query acc.": "qacc", "query acc.ver": "qaccver", "query length": "qlen", "subject id": "sseqid", "subject acc.": "sacc",
  "subject acc.ver": "saccver", "subject length": "slen", "alignment length": "length", "bit score": "bitscore", score: "score", evalue: "evalue",
  identical: "nident", "% identity": "pident", positives: "positive", "% positives": "ppos", mismatches: "mismatch", gaps: "gaps", "q. start": "qstart",
  "q. end": "qend", "s. start": "sstart", "s. end": "send", "query frame": "qframe", "sbjct frame": "sframe", "query/sbjct frames": "frames",
  "query seq": "qseq", "subject seq": "sseq", "gap opens": "gapopen", "query gi": "qgi", "subject ids": "sallseqid", "subject gi": "sgi",
  "subject gis": "sallgi", BTOP: "btop", "subject accs.": "sallacc", "subject tax ids": "staxids", "subject sci names": "sscinames",
  "subject com names": "scomnames", "subject blast names": "sblastnames", "subject super kingdoms": "sskingdoms", "subject title": "stitle",
  "subject titles": "salltitles", "subject strand": "sstrand", "% subject coverage": "qcovs", "% hsp coverage": "qcovhsp",
};

type Caster = "str" | "int" | "float" | "semicolon" | "diamond";
type Columns = { [short: string]: [attr: string, caster: Caster] };

const COLUMN_QRESULT: Columns = { qseqid: ["id", "str"], qacc: ["accession", "str"], qaccver: ["accession_version", "str"], qlen: ["seq_len", "int"], qgi: ["gi", "str"] };
const COLUMN_HIT: Columns = {
  sseqid: ["id", "str"], sallseqid: ["id_all", "semicolon"], sacc: ["accession", "str"], saccver: ["accession_version", "str"], sallacc: ["accession_all", "semicolon"],
  sgi: ["gi", "str"], sallgi: ["gi_all", "str"], slen: ["seq_len", "int"], staxids: ["tax_ids", "semicolon"], sscinames: ["sci_names", "semicolon"],
  scomnames: ["com_names", "semicolon"], sblastnames: ["blast_names", "semicolon"], sskingdoms: ["super_kingdoms", "semicolon"], stitle: ["title", "str"],
  salltitles: ["title_all", "diamond"], sstrand: ["strand", "str"], qcovs: ["query_coverage", "float"],
};
const COLUMN_HSP: Columns = {
  bitscore: ["bitscore", "float"], score: ["bitscore_raw", "int"], evalue: ["evalue", "float"], nident: ["ident_num", "int"], pident: ["ident_pct", "float"],
  positive: ["pos_num", "int"], ppos: ["pos_pct", "float"], mismatch: ["mismatch_num", "int"], gaps: ["gap_num", "int"], gapopen: ["gapopen_num", "int"],
  btop: ["btop", "str"], qcovhsp: ["query_coverage", "float"],
};
const COLUMN_FRAG: Columns = {
  length: ["aln_span", "int"], qstart: ["query_start", "int"], qend: ["query_end", "int"], sstart: ["hit_start", "int"], send: ["hit_end", "int"],
  qframe: ["query_frame", "int"], sframe: ["hit_frame", "int"], frames: ["frames", "str"], qseq: ["query", "str"], sseq: ["hit", "str"],
};
const SUPPORTED_FIELDS = new Set([COLUMN_QRESULT, COLUMN_HIT, COLUMN_HSP, COLUMN_FRAG].flatMap((columns) => Object.keys(columns)));

/**
 * The twelve columns BLAST writes when it is not told which: `-outfmt 6` on its own.
 *
 * @example
 * ```ts
 * DEFAULT_FIELDS[0];   // "qseqid"
 * ```
 */
export const DEFAULT_FIELDS: readonly string[] = ["qseqid", "sseqid", "pident", "length", "mismatch", "gapopen", "qstart", "qend", "sstart", "send", "evalue", "bitscore"];
const MIN_QUERY_FIELDS = ["qseqid", "qacc", "qaccver"];
const MIN_HIT_FIELDS = ["sseqid", "sacc", "saccver", "sallseqid"];

/** The options the tabular reader and writer take. */
export interface BlastTabOptions {
  /** Whether the file has comment lines (`-outfmt 7`). Off by default. */
  comments?: boolean;
  /** The columns, as a list or as BLAST's space-separated string; `std` stands for the default twelve. */
  fields?: readonly string[] | string;
}

const cast = (caster: Caster, value: string): unknown =>
  caster === "int" ? pyInt(value) : caster === "float" ? pyFloat(value) : caster === "semicolon" ? value.split(";") : caster === "diamond" ? value.split("<>") : value;

function pyAssert(condition: boolean): asserts condition {
  if (!condition) throw new AssertionError("");
}

type Parsed = { qresult: Map<string, unknown>; hit: Map<string, unknown>; hsp: Map<string, unknown>; frag: Map<string, unknown> };

/**
 * Parser for the BLAST tabular format: `BlastTabParser`.
 *
 * @example
 * ```ts
 * const parser = new BlastTabParser(new TextHandle("q1\th1\t100.00\t4\t0\t0\t1\t4\t10\t13\t1e-5\t20.0\n"));
 * [...parser][0]!.get(0).id;   // "h1"
 * ```
 */
export class BlastTabParser implements Iterable<QueryResult> {
  private line: string;
  private readonly hasComments: boolean;
  private fields: string[];

  /**
   * @param handle - The file.
   * @param options - Whether it is commented, and its columns.
   * @throws ValueError if the columns include no query id or no hit id.
   */
  constructor(private readonly handle: TextHandle, options: BlastTabOptions = {}) {
    this.hasComments = options.comments ?? false;
    this.fields = BlastTabParser.prepFields(options.fields ?? DEFAULT_FIELDS);
    this.line = pyStrip(this.handle.readline());
  }

  /** @returns Each query's results, as the file gives them. */
  *[Symbol.iterator](): Generator<QueryResult> {
    // stop iteration if file has no lines
    if (!this.line) return;
    if (this.hasComments) yield* this.parseCommentedQresult();
    else {
      if (this.line.startsWith("#")) {
        throw new ValueError("Encountered unexpected character '#' at the beginning of a line. Set comments=True if the file is a commented file.");
      }
      yield* this.parseQresult();
    }
  }

  /** Validate and format the given fields for use by the parser. */
  private static prepFields(given: readonly string[] | string): string[] {
    // cast into list if fields is a space-separated string
    let fields = typeof given === "string" ? pyStrip(given).split(" ") : [...given];
    // blast allows 'std' as a proxy for the standard default lists; we want to transform 'std' to its proper column names
    const idx = fields.indexOf("std");
    if (idx !== -1) fields = [...fields.slice(0, idx), ...DEFAULT_FIELDS, ...fields.slice(idx + 1)];
    // if set(fields) has a null intersection with minimum required fields for hit and query, raise an exception
    if (!fields.some((f) => MIN_QUERY_FIELDS.includes(f)) || !fields.some((f) => MIN_HIT_FIELDS.includes(f))) {
      throw new ValueError("Required query and/or hit ID field not found.");
    }
    return fields;
  }

  /** Yield `QueryResult` objects from a commented file. */
  private *parseCommentedQresult(): Generator<QueryResult> {
    for (;;) {
      const comments = this.parseComments();
      if (comments.size === 0) break;
      let results: Iterable<QueryResult>;
      if (comments.has("fields")) {
        this.fields = comments.get("fields") as string[];
        results = this.parseQresult();
      } else {
        // no fields means the query has no results
        results = [new QueryResult()];
      }
      for (const qresult of results) {
        for (const [key, value] of comments) setAttr(qresult, key, value);
        yield qresult;
      }
    }
  }

  /** Return a dictionary containing tab file comments. */
  private parseComments(): Map<string, unknown> {
    const comments = new Map<string, unknown>();
    for (;;) {
      // parse program and version; example: # BLASTX 2.2.26+
      if (this.line.includes("BLAST") && !this.line.includes("processed")) {
        const programLine = this.line.slice(2).split(" ");
        comments.set("program", programLine[0]!.toLowerCase());
        if (programLine.length < 2) throw new IndexError("list index out of range");
        comments.set("version", programLine[1]);
      } else if (this.line.includes("Query")) {
        // parse query id and description (if available); example: # Query: gi|356995852 Mus musculus POU domain
        const rest = this.line.slice("# Query: ".length);
        const space = rest.indexOf(" ");
        comments.set("id", space === -1 ? rest : rest.slice(0, space));
        if (space !== -1) comments.set("description", rest.slice(space + 1));
      } else if (this.line.includes("Database")) {
        // parse target database; example: # Database: db/minirefseq_protein
        comments.set("target", this.line.slice("# Database: ".length));
      } else if (this.line.includes("RID")) {
        // parse RID (from remote searches)
        comments.set("rid", this.line.slice("# RID: ".length));
      } else if (this.line.includes("Fields")) {
        // parse column order, required for parsing the result lines; example: # Fields: query id, query gi, ...
        comments.set("fields", this.parseFieldsLine());
      } else if (this.line.includes(" hits found") || this.line.includes("processed")) {
        // if the line has these strings, it's either the end of the comment lines before result rows or the end of the file
        this.line = pyStrip(this.handle.readline());
        return comments;
      }
      const next = this.handle.readline();
      if (!next) {
        this.line = next;
        return comments;
      }
      this.line = pyStrip(next);
    }
  }

  /** Return column short names from the 'Fields' comment line. */
  private parseFieldsLine(): string[] {
    const longFields = this.line.slice("# Fields: ".length).split(", ");
    return BlastTabParser.prepFields(longFields.map((name) => {
      if (!Object.hasOwn(LONG_SHORT_MAP, name)) throw new KeyError(pyRepr(name));
      return LONG_SHORT_MAP[name]!;
    }));
  }

  /** Return a dictionary of parsed row values. */
  private parseResultRow(): Parsed {
    const fields = this.fields;
    const columns = pyStrip(this.line).split("\t");
    if (fields.length !== columns.length) throw new ValueError(`Expected ${fields.length} columns, found: ${columns.length}`);
    const parsed: Parsed = { qresult: new Map(), hit: new Map(), hsp: new Map(), frag: new Map() };
    const groups: [Map<string, unknown>, Columns][] = [[parsed.qresult, COLUMN_QRESULT], [parsed.hit, COLUMN_HIT], [parsed.hsp, COLUMN_HSP], [parsed.frag, COLUMN_FRAG]];
    columns.forEach((text, idx) => {
      const sname = fields[idx]!;
      // flag to check if any of the columns hits the mapping
      let inMapping = false;
      // A value cast for one table stays cast if another table has the column too, as it does in Python.
      let value: unknown = text;
      for (const [dict, mapping] of groups) {
        if (!Object.hasOwn(mapping, sname)) continue;
        const [attr, caster] = mapping[sname]!;
        if (caster !== "str") value = cast(caster, value as string);
        dict.set(attr, value);
        inMapping = true;
      }
      // make sure that any unhandled field is not supported
      if (!inMapping) pyAssert(!SUPPORTED_FIELDS.has(sname));
    });
    return parsed;
  }

  /** Return the value used for a QueryResult or Hit ID from a parsed row. */
  private static getId(parsed: Map<string, unknown>): string | null {
    // use 'id', with 'id_all', 'accession' and 'accession_version' fallbacks; one of these must have a value
    let id = (parsed.get("id") as string | undefined) ?? null;
    if (id === null && parsed.has("id_all")) id = (parsed.get("id_all") as string[])[0] ?? null;
    if (id === null) id = (parsed.get("accession") as string | undefined) ?? null;
    if (id === null) id = (parsed.get("accession_version") as string | undefined) ?? null;
    return id;
  }

  /** Yield `QueryResult` objects from the rows: each row is an HSP, and a run of rows a hit, and a run of hits a query. */
  private *parseQresult(): Generator<QueryResult> {
    let atEnd = false;
    let curQid: string | null = null;
    let curHid: string | null = null;
    let prevQid: string | null = null;
    let prevHid: string | null = null;
    let cur: Parsed | null = null;
    let prev: Parsed | null = null;
    let hitList: Hit[] = [];
    let hspList: HSP[] = [];
    for (;;) {
      // only allow previous values to be set if this is not the first row
      if (cur !== null) {
        prev = cur;
        prevQid = curQid;
        prevHid = curHid;
      }
      // only parse the line if it is not EOF or not a comment line
      if (this.line && !this.line.startsWith("#")) {
        cur = this.parseResultRow();
        curQid = BlastTabParser.getId(cur.qresult);
        curHid = BlastTabParser.getId(cur.hit);
      } else {
        atEnd = true;
        // mock values for cur_qid and cur_hid since the line is empty
        curQid = null;
        curHid = null;
      }
      // get the state of hit and qresult
      const newQresult = prevQid !== curQid;
      // new hits are hits with different id or hits in a new qresult
      const newHit = prevHid !== curHid || newQresult;
      // we are creating objects for the previously parsed line(s), so nothing is done in the first parsed line (prev is null)
      if (prev !== null) {
        // every line is essentially an HSP with one fragment, so we create both of these for every line
        const frag = new HSPFragment(prevHid, prevQid);
        for (const [attr, parsedValue] of prev.frag) {
          let value = parsedValue;
          // adjust coordinates to Python range; this is safe as we are in half-open interval
          for (const seqType of ["query", "hit"]) {
            const other = (key: string): number => {
              if (!prev!.frag.has(key)) throw new KeyError(pyRepr(key));
              return prev!.frag.get(key) as number;
            };
            if (attr === seqType + "_start") value = Math.min(value as number, other(seqType + "_end")) - 1;
            else if (attr === seqType + "_end") value = Math.max(value as number, other(seqType + "_start"));
          }
          setAttr(frag, attr, value);
        }
        // strand and frame setattr require the full parsed values to be set first
        for (const seqType of ["hit", "query"] as const) {
          // try to set hit and query frame, then strand
          setAttr(frag, `${seqType}_frame`, BlastTabParser.fragFrame(frag, seqType, prev.frag));
          setAttr(frag, `${seqType}_strand`, BlastTabParser.fragStrand(frag, seqType, prev.frag));
        }
        const hsp = new HSP([frag]);
        for (const [attr, value] of prev.hsp) setAttr(hsp, attr, value);
        hspList.push(hsp);
        // create hit and append to temp hit container if hit_state says we're not at the same hit or at a new query
        if (newHit) {
          const hit = new Hit(hspList);
          for (const [attr, value] of prev.hit) {
            if (attr !== "id_all") setAttr(hit, attr, value);
            // not setting hit ID since it's already set from the prev_hid above
            else setAttr(hit, "_id_alt", (value as string[]).slice(1));
          }
          hitList.push(hit);
          hspList = [];
        }
        // create qresult and yield if we're at a new qresult or EOF
        if (newQresult || atEnd) {
          const qresult = new QueryResult(hitList, prevQid);
          for (const [attr, value] of prev.qresult) setAttr(qresult, attr, value);
          yield qresult;
          // if current line is EOF, break
          if (atEnd) break;
          hitList = [];
        }
      }
      const next = this.handle.readline();
      // With nothing read and nothing left to read, Python goes round this loop for ever. The port stops.
      if (next === "" && cur === null) break;
      this.line = pyStrip(next);
    }
  }

  /** Return `HSPFragment` frame given the object, its sequence type, and its parsed dictionary values. */
  private static fragFrame(frag: HSPFragment, seqType: "hit" | "query", parsed: Map<string, unknown>): number | null {
    const frame = seqType === "hit" ? frag.hitFrame : frag.queryFrame;
    if (frame !== null) return frame;
    if (parsed.has("frames")) {
      // frames is 'x1/x2' string, x1 is query frame, x2 is hit frame
      const part = (parsed.get("frames") as string).split("/")[seqType === "query" ? 0 : 1];
      if (part === undefined) throw new IndexError("list index out of range");
      return pyInt(part);
    }
    return null;
  }

  /** Return `HSPFragment` strand given the object, its sequence type, and its parsed dictionary values. */
  private static fragStrand(frag: HSPFragment, seqType: "hit" | "query", parsed: Map<string, unknown>): -1 | 0 | 1 | null {
    // NOTE: this will never set the strands as 0 for protein queries / hits, since we can't detect the blast flavors
    // from the columns alone.
    const strand = seqType === "hit" ? frag.hitStrand : frag.queryStrand;
    if (strand !== null) return strand;
    const start = parsed.get(`${seqType}_start`) as number | undefined;
    const end = parsed.get(`${seqType}_end`) as number | undefined;
    if (start !== undefined && end !== undefined) return start <= end ? 1 : -1;
    return null;
  }
}

/** Python's `value + 1`, which is a `TypeError` for `None`. */
function plusOne(value: unknown): number {
  if (typeof value !== "number") throw new TypeError("unsupported operand type(s) for +: 'NoneType' and 'int'");
  return value + 1;
}

/** Python's ordering of a value against a number, which is a `TypeError` for anything that is not one. */
function ordered(value: unknown): number {
  if (typeof value !== "number") throw new TypeError("'<' not supported between instances of 'NoneType' and 'float'");
  return value;
}

/** Calculate the number of gap openings from the aligned sequences. */
function computeGapopenNum(hsp: HSP): number {
  let gapopen = 0;
  for (const record of [hsp.query, hsp.hit] as (SeqRecord | null)[]) {
    if (record === null) throw new AttributeError("'NoneType' object has no attribute 'seq'");
    gapopen += (pyStr(record.seq).match(/\w-/g) ?? []).length;
  }
  return gapopen;
}

/** A number the HSP has, for arithmetic: Python's is a `TypeError` on anything else. */
function number(hsp: HSP, name: string): number {
  const value = getAttr(hsp, name);
  if (typeof value !== "number") throw new TypeError("unsupported operand type(s): 'NoneType' and 'int'");
  return value;
}

/** Calculate the given HSP attribute from the others, for writing: `_augment_blast_hsp`. */
function augmentBlastHsp(hsp: HSP, attr: string): void {
  if (!hasAttr(hsp, attr) && !attr.endsWith("_pct")) {
    // aln_span is number of identical matches + mismatches + gaps
    if (attr === "aln_span") setAttr(hsp, attr, number(hsp, "ident_num") + number(hsp, "mismatch_num") + number(hsp, "gap_num"));
    // ident and gap requires the num values to be computed first
    else if (attr.startsWith("ident")) setAttr(hsp, attr, number(hsp, "aln_span") - number(hsp, "mismatch_num") - number(hsp, "gap_num"));
    else if (attr.startsWith("gap")) setAttr(hsp, attr, number(hsp, "aln_span") - number(hsp, "ident_num") - number(hsp, "mismatch_num"));
    else if (attr === "mismatch_num") setAttr(hsp, attr, number(hsp, "aln_span") - number(hsp, "ident_num") - number(hsp, "gap_num"));
    else if (attr === "gapopen_num") {
      if (!hasAttr(hsp, "query") || !hasAttr(hsp, "hit")) throw new AttributeError("");
      setAttr(hsp, attr, computeGapopenNum(hsp));
    }
  }
  // if the attr is a percent value, calculate it
  if (attr === "ident_pct") setAttr(hsp, attr, (number(hsp, "ident_num") / number(hsp, "aln_span")) * 100);
  else if (attr === "pos_pct") setAttr(hsp, attr, (number(hsp, "pos_num") / number(hsp, "aln_span")) * 100);
  else if (attr === "gap_pct") setAttr(hsp, attr, (number(hsp, "gap_num") / number(hsp, "aln_span")) * 100);
}

/**
 * Writer for the BLAST tabular format: `BlastTabWriter`.
 *
 * @example
 * ```ts
 * const out = new TextSink();
 * new BlastTabWriter(out, { fields: "qseqid sseqid evalue" }).writeFile([qresult]);
 * ```
 */
export class BlastTabWriter {
  private readonly hasComments: boolean;
  private readonly fields: readonly string[];

  /**
   * @param handle - Where to write.
   * @param options - Whether to write comment lines, and which columns.
   */
  constructor(private readonly handle: WriteTarget, options: BlastTabOptions = {}) {
    this.hasComments = options.comments ?? false;
    const fields = options.fields ?? DEFAULT_FIELDS;
    // A string is taken a character at a time, as Python takes one it is not told to split.
    this.fields = typeof fields === "string" ? [...fields] : fields;
  }

  /**
   * Write to the handle, and return how much was written.
   *
   * @param qresults - The query results.
   * @returns The numbers of query results, hits, HSPs and fragments written.
   */
  writeFile(qresults: Iterable<QueryResult>): [number, number, number, number] {
    let [qresultCounter, hitCounter, hspCounter, fragCounter] = [0, 0, 0, 0];
    for (const qresult of qresults) {
      if (this.hasComments) this.handle.write(this.buildComments(qresult));
      if (qresult.length > 0) {
        this.handle.write(this.buildRows(qresult));
        if (!this.hasComments) qresultCounter += 1;
        hitCounter += qresult.length;
        for (const hit of qresult) {
          hspCounter += hit.length;
          fragCounter += hit.fragments.length;
        }
      }
      // if it's commented and there are no hits in the qresult, we still increment the counter
      if (this.hasComments) qresultCounter += 1;
    }
    // commented files have a line saying how many queries were processed
    if (this.hasComments) this.handle.write(pyPercent("# BLAST processed %i queries", qresultCounter));
    return [qresultCounter, hitCounter, hspCounter, fragCounter];
  }

  /** Return a string containing tabular rows of the QueryResult object. */
  private buildRows(qresult: QueryResult): string {
    let lines = "";
    for (const hit of qresult) {
      for (const hsp of hit) {
        const line: string[] = [];
        for (const field of this.fields) {
          let value: unknown;
          // get the column value ~ could either be an attribute of qresult, hit, or hsp
          if (Object.hasOwn(COLUMN_QRESULT, field)) value = getAttr(qresult, COLUMN_QRESULT[field]![0]);
          else if (Object.hasOwn(COLUMN_HIT, field)) value = getAttr(hit, field === "sallseqid" ? "id_all" : COLUMN_HIT[field]![0]);
          // special case, since 'frames' can be determined from query frame and hit frame
          else if (field === "frames") value = pyPercent("%i/%i", hsp.queryFrame, hsp.hitFrame);
          else if (Object.hasOwn(COLUMN_HSP, field)) {
            const attr = COLUMN_HSP[field]![0];
            if (!hasAttr(hsp, attr)) augmentBlastHsp(hsp, attr);
            value = getAttr(hsp, attr);
          } else if (Object.hasOwn(COLUMN_FRAG, field)) value = BlastTabWriter.fragmentValue(hsp, COLUMN_FRAG[field]![0]);
          else {
            pyAssert(!SUPPORTED_FIELDS.has(field));
            continue;
          }
          // adjust from and to according to strand, if from and to are included in the output field
          if (field === "qstart" || field === "qend" || field === "sstart" || field === "send") value = BlastTabWriter.adjustCoords(field, value as number, hsp);
          // adjust output formatting
          line.push(BlastTabWriter.adjustOutput(field, value));
        }
        lines += line.join("\t") + "\n";
      }
    }
    return lines;
  }

  /** A value the HSP answers for its fragment. Unlike a statistic, one of these may properly be `None`. */
  private static fragmentValue(hsp: HSP, attr: string): unknown {
    if (attr === "frames") return getAttr(hsp, attr);
    const value = (hsp as unknown as { [name: string]: unknown })[camel(attr)];
    return value === undefined ? getAttr(hsp, attr) : value;
  }

  /** Adjust start and end coordinates according to strand. */
  private static adjustCoords(field: string, value: number, hsp: HSP): number {
    const seqType = field.startsWith("q") ? "query" : "hit";
    const strand = seqType === "query" ? hsp.queryStrand : hsp.hitStrand;
    if (strand === null) throw new ValueError(`Required attribute ${pyRepr(seqType + "_strand")} not found.`);
    // switch start <--> end coordinates if strand is -1
    if (strand < 0) {
      if (field.endsWith("start")) return (seqType === "query" ? hsp.queryEnd : hsp.hitEnd) as number;
      return plusOne(seqType === "query" ? hsp.queryStart : hsp.hitStart);
    }
    // adjust start coordinate for positive strand
    return field.endsWith("start") ? plusOne(value) : value;
  }

  /** Adjust formatting of given field and value to mimic native tab output. */
  private static adjustOutput(field: string, value: unknown): string {
    // qseq and sseq are stored as SeqRecord, but here we only need the str
    if (field === "qseq" || field === "sseq") {
      if (value === null) throw new AttributeError("'NoneType' object has no attribute 'seq'");
      return pyStr((value as SeqRecord).seq);
    }
    // evalue formatting, adapted from BLAST+ source: src/objtools/align_format/align_format_util.cpp#L668
    if (field === "evalue") {
      const v = ordered(value);
      if (v < 1.0e-180) return "0.0";
      if (v < 1.0e-99) return pyPercent("%2.0e", v);
      if (v < 0.0009) return pyPercent("%3.0e", v);
      if (v < 0.1) return pyPercent("%4.3f", v);
      if (v < 1.0) return pyPercent("%3.2f", v);
      if (v < 10.0) return pyPercent("%2.1f", v);
      return pyPercent("%5.0f", v);
    }
    // pident and ppos formatting
    if (field === "pident" || field === "ppos") return pyPercent("%.2f", value);
    // bitscore formatting, adapted from BLAST+ source: src/objtools/align_format/align_format_util.cpp#L723
    if (field === "bitscore") {
      const v = ordered(value);
      if (v > 9999) return pyPercent("%4.3e", v);
      if (v > 99.9) return pyPercent("%4.0d", v);
      return pyPercent("%4.1f", v);
    }
    // coverages have no comma (using floats still ~ a more proper representation)
    if (field === "qcovhsp" || field === "qcovs") return pyPercent("%.0f", value);
    // list into '<>'-delimited string
    if (field === "salltitles") return (value as string[]).join("<>");
    // list into ';'-delimited string
    if (["sallseqid", "sallacc", "staxids", "sscinames", "scomnames", "sblastnames", "sskingdoms"].includes(field)) return (value as string[]).join(";");
    // everything else
    return typeof value === "number" && !Number.isInteger(value) ? pyFloatRepr(value) : pyStr(value);
  }

  /** Return a string of a QueryResult tabular comment. */
  private buildComments(qres: QueryResult): string {
    const comments: string[] = [];
    // inverse mapping of the long-short name map, required for writing comments
    const inverse = new Map(Object.entries(LONG_SHORT_MAP).map(([long, short]) => [short, long]));
    // try to anticipate qress without version
    const program = (qres.program as string).toUpperCase();
    comments.push(qres.version === undefined ? `# ${program}` : `# ${program} ${pyStr(qres.version)}`);
    // description may or may not be null
    comments.push(qres.description === null ? `# Query: ${pyStr(qres.id)}` : `# Query: ${pyStr(qres.id)} ${qres.description}`);
    // try appending RID line, if present
    if (qres.rid !== undefined) comments.push(`# RID: ${pyStr(qres.rid)}`);
    comments.push(`# Database: ${pyStr(qres.target)}`);
    // qresults without hits don't show the Fields comment
    if (qres.length > 0) {
      comments.push("# Fields: " + this.fields.map((field) => {
        const long = inverse.get(field);
        if (long === undefined) throw new KeyError(pyRepr(field));
        return long;
      }).join(", "));
    }
    comments.push(pyPercent("# %i hits found", qres.length));
    return comments.join("\n") + "\n";
  }
}
