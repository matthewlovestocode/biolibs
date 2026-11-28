/**
 * `Bio.Blast._writers`: BLAST records written back out as XML, in the original format or as XML2.
 *
 * Nearly every method of Biopython's two writers puts down one line — a tag, indented, around a value formatted
 * one way. Those lines are data (`data/writer-templates.ts`, read out of Biopython's source), and what is here
 * is the rest: the order things are written in, and how an alignment's coordinates become BLAST's one-based
 * ranges and reading frames again.
 */
import { AttributeError, IndexError, KeyError, type PyFloat, UnboundLocalError, ValueError, pyFloatRepr, pyFormatG, pyRepr } from "@biolibs/core";
import { pyAssert } from "@biolibs/entrez";
import { type Seq, UndefinedSequenceError } from "@biolibs/seq";
import type { SimpleLocation } from "@biolibs/seqfeature";
import type { SeqRecord } from "@biolibs/seqrecord";
import { XML2_TEMPLATES, XML_TEMPLATES } from "../data/writer-templates.js";
import { encodeReference } from "./html.js";
import type { HSP, Hit, Parameters, Record as BlastRecord, Statistics } from "./records.js";

/** Somewhere to write bytes. */
export interface BinaryTarget {
  /** Take some bytes. */
  write(data: Uint8Array): unknown;
}

/** What a writer is given: the records, and what describes the run. */
export interface WritableRecords extends Iterable<BlastRecord> {
  /** The BLAST program. */
  program?: string;
  /** Its version. */
  version?: string;
  /** The paper to cite. */
  reference?: string;
  /** The database searched. */
  db?: string;
  /** The query, where there is one for the whole run. */
  query?: SeqRecord;
  /** The parameters of the run. */
  param?: Parameters;
  /** Mega BLAST's statistics. */
  mbstat?: Statistics;
}

/** The methods Biopython's base class defines to do nothing, which a format may leave that way. */
const OPTIONAL = new Set(["_write_definition", "_write_iteration_query_masking", "_write_parameters_cbs", "_write_parameters_query_gencode",
  "_write_parameters_db_gencode", "_write_parameters_bl2seq_mode", "_write_hit_taxid", "_write_hit_sciname"]);

/** Python's `a % b`, whose result takes the sign of `b`. */
const mod = (a: number, b: number): number => ((a % b) + b) % b;

/** Python's attribute lookup on a value that has to be there. */
function attribute<T>(value: T | undefined, owner: string, name: string): T {
  if (value === undefined) throw new AttributeError(`'${owner}' object has no attribute '${name}'`);
  return value;
}

/** Python's `d[key]`. */
function item<V>(map: Map<string, V>, key: string): V {
  if (!map.has(key)) throw new KeyError(pyRepr(key));
  return map.get(key) as V;
}

/** Python's `value.encode()`, which a number does not have. */
function encode(value: unknown): string {
  if (typeof value !== "string") throw new AttributeError(`'${typeof value === "number" ? (Number.isInteger(value) ? "int" : "float") : typeof value}' object has no attribute 'encode'`);
  return value;
}

/** A `coded_by` qualifier, read back into the range it names and the reading frame that range is in. */
function codedBy(record: SeqRecord, length: number | null): { from: number; to: number; frame: number } {
  const feature = record.features[0];
  if (feature === undefined) throw new IndexError("list index out of range");
  let coded = item(feature.qualifiers as Map<string, unknown>, "coded_by") as string;
  let strand = 1;
  if (coded.startsWith("complement(")) {
    pyAssert(coded.endsWith(")"));
    coded = coded.slice(11, -1);
    strand = -1;
  }
  const parts = coded.split(":");
  if (parts.length !== 2) throw new ValueError(parts.length < 2 ? `not enough values to unpack (expected 2, got ${parts.length})` : `too many values to unpack (expected 2, got ${parts.length})`);
  const range = parts[1]!.split("..");
  if (range.length !== 2) throw new ValueError(range.length < 2 ? `not enough values to unpack (expected 2, got ${range.length})` : `too many values to unpack (expected 2, got ${range.length})`);
  const from = Number(range[0]);
  const to = Number(range[1]);
  const frame = strand === 1 ? mod(from - 1, 3) + 1 : mod(to - (length as number), -3) - 1;
  return { from, to, frame };
}

/** XML Writer, abstract base class: `Bio.Blast._writers.BaseXMLWriter`. */
export abstract class BaseXMLWriter {
  /** What each method writes. */
  protected abstract readonly templates: Readonly<{ [method: string]: string }>;
  /** The class's Python name, for the error when a format has no such method. */
  protected abstract readonly className: string;
  /** The program of the records being written. */
  protected program?: string;
  private readonly encoder = new TextEncoder();

  /** @param stream - Where to write. */
  constructor(protected readonly stream: BinaryTarget) {}

  /** Write some text, which is all ASCII or was encoded by the caller's choice of what to pass. */
  protected raw(text: string): void {
    this.stream.write(this.encoder.encode(text));
  }

  /**
   * Call one of the format's methods: write its line, with the value formatted as its conversion says.
   *
   * @param method - Biopython's name for the method.
   * @param value - What to put in the line, if the line takes anything.
   */
  protected emit(method: string, value?: unknown): void {
    if (!Object.hasOwn(this.templates, method)) {
      if (OPTIONAL.has(method)) return;
      throw new AttributeError(`'${this.className}' object has no attribute '${method}'`);
    }
    const template = this.templates[method]!;
    this.raw(template.replace(/%([bdgrs])/, (_whole, conversion: string) => {
      if (conversion === "d") return String(Math.trunc(Number((value as { value?: number }).value ?? value)));
      if (conversion === "g") return pyFormatG(value as number);
      // The three values written this way are Karlin-Altschul parameters, which are floats even when they are whole.
      if (conversion === "r") return typeof value === "number" ? pyFloatRepr(value) : pyRepr(value);
      return String(value);
    }));
  }

  /** How a float is written where Biopython writes `str(value)`. */
  protected static float(value: number | PyFloat): string {
    return typeof value === "number" ? pyFloatRepr(value) : value.toString();
  }

  /** Begin a record. */
  protected abstract startIteration(record: BlastRecord): void;
  /** End a record. */
  protected abstract endIteration(): void;

  /** Write a masked range of the query, in a format that has somewhere to put one. */
  protected writeQueryMasking(location: SimpleLocation): void {
    void location;
  }

  /**
   * Write the records.
   *
   * @param records - The records, with what describes the run.
   * @returns How many records were written.
   */
  write(records: WritableRecords): number {
    const program = attribute(records.program, "Records", "program");
    this.program = program;
    this.raw('<?xml version="1.0"?>\n');
    this.emit("_write_definition");
    this.emit("_start_blastoutput");
    this.emit("_write_program", encode(program));
    this.emit("_write_version", encode(attribute(records.version, "Records", "version")));
    this.emit("_write_reference", encodeReference(attribute(records.reference, "Records", "reference")));
    this.emit("_write_db", encode(attribute(records.db, "Records", "db")));
    const query = records.query;
    if (query !== undefined) {
      // XML only: XML2 has no query for the whole run
      this.emit("_write_query_id", encode(query.id));
      this.emit("_write_query_def", encode(query.description));
      this.emit("_write_query_len", query.length);
      let sequence: string | null = null;
      try {
        sequence = (query.seq as Seq).toString();
      } catch (e) {
        if (!(e instanceof UndefinedSequenceError)) throw e;
      }
      if (sequence !== null) this.emit("_write_query_seq", sequence);
    }
    this.writeParams(attribute(records.param, "Records", "param"));
    this.emit("_start_iterations");
    let count = 0;
    for (const record of records) {
      this.writeRecord(record);
      count += 1;
    }
    this.emit("_end_iterations");
    if (records.mbstat !== undefined) {
      this.emit("_start_mbstat");
      this.writeStatistics(records.mbstat);
      this.emit("_end_mbstat");
    }
    this.emit("_end_blastoutput");
    return count;
  }

  /** Write the parameters of the run, in BLAST's order. */
  private writeParams(param: Parameters): void {
    this.emit("_start_param");
    const optional = (key: string, method: string, convert: (value: number | string) => unknown = (value) => value): void => {
      const value = param.get(key);
      if (value !== undefined && value !== null) this.emit(method, convert(value));
    };
    optional("matrix", "_write_parameters_matrix", encode);
    this.emit("_write_parameters_expect", item(param, "expect"));
    optional("include", "_write_parameters_include");
    optional("sc-match", "_write_parameters_sc_match");
    optional("sc-mismatch", "_write_parameters_sc_mismatch");
    optional("gap-open", "_write_parameters_gap_open");
    optional("gap-extend", "_write_parameters_gap_extend");
    optional("filter", "_write_parameters_filter", encode);
    optional("pattern", "_write_parameters_pattern", encode);
    optional("entrez-query", "_write_parameters_entrez_query", encode);
    optional("cbs", "_write_parameters_cbs");
    optional("query-gencode", "_write_parameters_query_gencode");
    optional("db-gencode", "_write_parameters_db_gencode");
    optional("bl2seq-mode", "_write_parameters_bl2seq_mode", encode);
    this.emit("_end_param");
  }

  /** Write one record. */
  private writeRecord(record: BlastRecord): void {
    this.startIteration(record);
    const query = record.query;
    let queryLength: number | null = null;
    if (query !== null) {
      queryLength = (query.seq as Seq).length;
      this.emit("_write_iteration_query_id", encode(query.id));
      if (query.description !== "<unknown description>") this.emit("_write_iteration_query_def", encode(query.description));
      this.emit("_write_iteration_query_len", queryLength);
      for (const feature of query.features) if (feature.type === "masking") this.writeQueryMasking(feature.location as SimpleLocation);
    }
    this.emit("_start_iteration_hits");
    for (const hit of record) this.writeHit(hit, queryLength);
    this.emit("_end_iteration_hits");
    if (record.stat !== undefined) {
      this.emit("_start_iteration_stat");
      this.writeStatistics(record.stat);
      this.emit("_end_iteration_stat");
    }
    this.endIteration();
  }

  /** Write one hit. */
  private writeHit(hit: Hit, queryLength: number | null): void {
    const target = hit.target;
    const targetLength = (target.seq as Seq).length;
    this.emit("_start_iteration_hit");
    this.emit("_write_hit_num", attribute(hit.num, "Hit", "num"));
    if (hit.targets === undefined) {
      // XML
      this.emit("_write_hit_id", encode(target.id));
      this.emit("_write_hit_def", encode(target.description));
      this.emit("_write_hit_accession", encode(target.name));
    } else {
      // XML2
      this.emit("_start_hit_targets");
      for (const each of hit.targets) {
        this.emit("_start_hitdescr");
        this.emit("_write_hit_id", encode(each.id));
        this.emit("_write_hit_accession", encode(each.name));
        this.emit("_write_hit_def", encode(each.description));
        const taxid = each.annotations.get("taxid");
        if (taxid !== undefined && taxid !== null) this.emit("_write_hit_taxid", taxid);
        const sciname = each.annotations.get("sciname");
        if (sciname !== undefined && sciname !== null) this.emit("_write_hit_sciname", encode(sciname));
        this.emit("_end_hitdescr");
      }
      this.emit("_end_hit_targets");
    }
    this.emit("_write_hit_len", targetLength);
    this.emit("_start_hit_hsps");
    for (const hsp of hit) this.writeHsp(hsp as HSP, queryLength, targetLength);
    this.emit("_end_hit_hsps");
    this.emit("_end_iteration_hit");
  }

  /** Write one HSP: its coordinates as one-based ranges and frames, its counts, and its three lines. */
  private writeHsp(hsp: HSP, queryLength: number | null, targetLength: number): void {
    const program = this.program;
    const coordinates = hsp.coordinates as number[][];
    let queryFrom = 0;
    let queryTo = 0;
    let hitFrom = 0;
    let hitTo = 0;
    let hseq = "";
    let qseq = "";
    let queryFrame: number | null = null;
    let hitFrame: number | null = null;
    let alignLen: number | null = null;
    if (coordinates[0]!.length > 0) {
      hitFrom = coordinates[0]![0]!;
      queryFrom = coordinates[1]![0]!;
      hitTo = coordinates[0]!.at(-1)!;
      queryTo = coordinates[1]!.at(-1)!;
      const unbound = (name: string): never => {
        throw new UnboundLocalError(`cannot access local variable '${name}' where it is not associated with a value`);
      };
      let hitFrameSet = true;
      if (program === "blastn" || program === "megablast") {
        if (hitFrom <= hitTo) { hitFrame = 1; hitFrom += 1; } else { hitFrame = -1; hitTo += 1; }
      } else if (program === "blastp" || program === "blastx" || program === "rpsblast" || program === "psiblast") {
        hitFrom += 1;
        hitFrame = 0;
      } else if (program === "tblastn" || program === "tblastx") {
        ({ from: hitFrom, to: hitTo, frame: hitFrame } = codedBy(hsp.target as SeqRecord, targetLength));
      } else hitFrameSet = false;
      let queryFrameSet = true;
      if (program === "blastn" || program === "megablast") {
        if (queryFrom <= queryTo) { queryFrom += 1; queryFrame = 1; } else { queryTo += 1; queryFrame = -1; }
      } else if (program === "blastp" || program === "tblastn" || program === "rpsblast" || program === "psiblast") {
        queryFrom += 1;
        queryFrame = 0;
      } else if (program === "blastx" || program === "tblastx") {
        ({ from: queryFrom, to: queryTo, frame: queryFrame } = codedBy(hsp.query as SeqRecord, queryLength));
      } else queryFrameSet = false;
      hseq = hsp.get(0) as string;
      qseq = hsp.get(1) as string;
      alignLen = hseq.length;
      // An unknown program leaves Python's frames unassigned, which it finds out when it comes to write them.
      if (!queryFrameSet) unbound("query_frame");
      if (!hitFrameSet) unbound("hit_frame");
    }
    const annotations = hsp.annotations;
    const bitScore = item(annotations, "bit score") as number;
    const evalue = item(annotations, "evalue") as number;
    const identity = item(annotations, "identity");
    const present = (key: string): unknown => annotations.get(key) ?? null;
    this.emit("_start_hsp");
    this.emit("_write_hsp_num", attribute(hsp.num as number | undefined, "HSP", "num"));
    this.emit("_write_hsp_bit_score", BaseXMLWriter.float(bitScore));
    this.emit("_write_hsp_score", attribute(hsp.score, "HSP", "score"));
    this.emit("_write_hsp_evalue", BaseXMLWriter.float(evalue));
    this.emit("_write_hsp_query_from", queryFrom);
    this.emit("_write_hsp_query_to", queryTo);
    this.emit("_write_hsp_hit_from", hitFrom);
    this.emit("_write_hsp_hit_to", hitTo);
    if (queryFrame !== null) this.emit("_write_hsp_query_frame", queryFrame);
    if (hitFrame !== null) this.emit("_write_hsp_hit_frame", hitFrame);
    this.emit("_write_hsp_identity", identity);
    if (present("positive") !== null) this.emit("_write_hsp_positive", present("positive"));
    if (present("gaps") !== null) this.emit("_write_hsp_gaps", present("gaps"));
    if (alignLen !== null) this.emit("_write_hsp_align_len", alignLen);
    this.emit("_write_hsp_qseq", qseq);
    this.emit("_write_hsp_hseq", hseq);
    if (present("midline") !== null) this.emit("_write_hsp_midline", encode(present("midline")));
    this.emit("_end_hsp");
  }

  /** Write a set of statistics. */
  private writeStatistics(stat: Statistics): void {
    this.raw("    <Statistics>\n");
    this.emit("_write_statistics_db_num", item(stat, "db-num"));
    this.emit("_write_statistics_db_len", item(stat, "db-len"));
    this.emit("_write_statistics_hsp_len", item(stat, "hsp-len"));
    this.emit("_write_statistics_eff_space", String(item(stat, "eff-space")));
    this.emit("_write_statistics_kappa", item(stat, "kappa"));
    this.emit("_write_statistics_lambda", item(stat, "lambda"));
    this.emit("_write_statistics_entropy", item(stat, "entropy"));
    this.raw("    </Statistics>\n");
  }
}

/**
 * XML Writer: `Bio.Blast._writers.XMLWriter`, BLAST's original XML format.
 *
 * @example
 * ```ts
 * new XMLWriter(target).write(records);   // how many records were written
 * ```
 */
export class XMLWriter extends BaseXMLWriter {
  protected readonly templates = XML_TEMPLATES;
  protected readonly className = "XMLWriter";

  protected startIteration(record: BlastRecord): void {
    this.raw("<Iteration>\n");
    this.emit("_write_iteration_num", attribute(record.num, "Record", "num"));
  }

  protected endIteration(): void {
    this.emit("_end_iteration");
  }
}

/**
 * XML2 Writer: `Bio.Blast._writers.XML2Writer`, BLAST's newer XML format.
 *
 * @example
 * ```ts
 * new XML2Writer(target).write(records);   // how many records were written
 * ```
 */
export class XML2Writer extends BaseXMLWriter {
  protected readonly templates = XML2_TEMPLATES;
  protected readonly className = "XML2Writer";

  protected startIteration(record: BlastRecord): void {
    if (record.num !== undefined) {
      // PSIBLAST
      this.raw("            <Iteration>\n");
      this.emit("_write_iteration_num", record.num);
    }
    this.raw("      <search>\n        <Search>\n");
  }

  protected endIteration(): void {
    this.raw("        </Search>\n      </search>\n");
    if (this.program === "psiblast") this.raw("            </Iteration>\n");
  }

  protected override writeQueryMasking(location: SimpleLocation): void {
    const start = Number(location.start) + 1;
    const end = Number(location.end);
    this.raw(`              <query-masking>\n                <Range>\n                  <from>${start}</from>\n                  <to>${end}</to>\n                </Range>\n              </query-masking>\n`);
  }
}
