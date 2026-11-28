/**
 * `Bio.Blast._parser`: the handlers that turn BLAST XML into records.
 *
 * Biopython does not hard-code which tag is handled by what. It reads BLAST's own DTD (or, for XML2, its XML
 * Schema), and for each element it declares derives a method name — `Hsp_bit-score` becomes `_end_bit_score` —
 * and looks that method up. A tag the DTD does not declare has no method and is refused. The port keeps the
 * arrangement: the tables below are the methods, and `dtdMethods` and `schemaMethods` build the lookup from the
 * same two files, which `@biolibs/entrez` carries.
 */
import { Alignment } from "@biolibs/align";
import { AttributeError, IndexError, KeyError, PyFloat, RuntimeError, UnboundLocalError, ValueError, pyFloat, pyInt, pyRepr, pyStrip } from "@biolibs/core";
import { type Attributes, ExpatParser, openDtdFile, openXsdFile, pyAssert } from "@biolibs/entrez";
import { Seq } from "@biolibs/seq";
import { SeqFeature, SimpleLocation } from "@biolibs/seqfeature";
import { SeqRecord } from "@biolibs/seqrecord";
import { htmlUnescape } from "./html.js";
import { HSP, Hit, type Parameters, Record as BlastRecord, type Statistics } from "./records.js";

/** What the handlers need of the `Records` they fill. */
export interface RecordsTarget {
  /** Finished records not yet handed out; absent until the first iteration begins. */
  cache?: BlastRecord[];
  /** The BLAST program. */
  program?: string;
  /** Its version. */
  version?: string;
  /** The paper to cite. */
  reference?: string;
  /** The database searched. */
  db?: string;
  /** The query, where the file gives one for the whole run. */
  query?: SeqRecord;
  /** The parameters of the run. */
  param?: Parameters;
  /** Mega BLAST's statistics. */
  mbstat?: Statistics;
}

/** The fields of an `<Hsp>`, as read, before they are made into an alignment. */
interface HspCache {
  num?: number; bitScore?: number; score?: number; evalue?: number; identity?: number; positive?: number;
  queryFrom?: number; queryTo?: number; queryFrame?: number; queryStrand?: string; hitFrom?: number; hitTo?: number;
  hitFrame?: number; hitStrand?: string; qseq?: string; hseq?: string; gaps?: number; alignLen?: number;
  density?: number; midline?: string; patternFrom?: number; patternTo?: number;
}

type Start = (h: XMLHandler, name: string, attributes: Attributes) => void;
type End = (h: XMLHandler, name: string) => void;
/** The start and end method for each element name. */
export type Methods = [Map<string, Start>, Map<string, End>];

const NAMESPACE = "http://www.ncbi.nlm.nih.gov";
const SCHEMA_NAMESPACE = "http://www.w3.org/2001/XMLSchema-instance";

/** Python's attribute lookup on something that is not there. */
const missing = (what: string, attribute: string): never => {
  throw new AttributeError(`'${what}' object has no attribute '${attribute}'`);
};

/** What nearly every start method does: check that only white space came before the tag, and forget it. */
const reset: Start = (h) => {
  pyAssert(pyStrip(h.text()) === "");
  h.characters = "";
};
/** What the end method of a container does: the same. */
const blank: End = (h) => {
  pyAssert(pyStrip(h.text()) === "");
  h.characters = "";
};
const nothing = (): void => {};

/** The text of the element that is ending, which is then forgotten. */
function take(h: XMLHandler): string {
  const text = h.text();
  h.characters = "";
  return text;
}

/** An end method that stores the element's text, converted, somewhere. */
const store = <T>(convert: (text: string) => T, put: (h: XMLHandler, value: T) => void): End => (h) => {
  const value = convert(h.text());
  put(h, value);
  h.characters = "";
};
const text = (s: string): string => s;
const param = (key: string, convert: (text: string) => number | string): End => store(convert, (h, value) => h.params().set(key, value));
const stat = (key: string, convert: (text: string) => number | PyFloat): End => store(convert, (h, value) => h.stats().set(key, value));
const hsp = <K extends keyof HspCache>(key: K, convert: (text: string) => HspCache[K]): End => store(convert, (h, value) => { h.hspCache()[key] = value; });

const START: { [method: string]: Start } = {
  _start_parameters: (h, n, a) => { reset(h, n, a); h.records.param = new Map(); },
  _start_iterations: (h, n, a) => { h.records.cache = []; reset(h, n, a); },
  _start_iteration: (h, name) => {
    if (h.programName() === "psiblast" && name === `${NAMESPACE} Search`) return;
    h.record = new BlastRecord();
  },
  _start_hit: (h, n, a) => { reset(h, n, a); h.alignments = new Hit(); },
  _start_description: (h) => { h.hit().targets = []; },
  _start_hitdescr: nothing,
  _start_hsp: (h, n, a) => { reset(h, n, a); h.hsp = {}; },
  _start_statistics: (h, n, a) => { reset(h, n, a); h.stat = new Map(); },
  _start_report: nothing,
  _start_search_target: nothing,
  _start_target: nothing,
  _start_results: nothing,
  _start_blastxml2: (h, name, attributes) => h.startBlastXml2(name, attributes),
};
/** Every start method that only resets. */
for (const method of ["blastoutput", "program", "version", "reference", "db", "blastoutput_query_id", "blastoutput_query_def", "mbstat", "param",
  "matrix", "expect", "sc_match", "sc_mismatch", "include", "gap_open", "gap_extend", "filter", "cbs", "db_gencode", "query_gencode",
  "bl2seq_mode", "query_masking", "range", "from", "to", "pattern", "entrez_query", "blastoutput_query_len", "query_seq", "iter_num", "query_id",
  "query_def", "query_len", "hits", "num", "id", "def", "taxid", "sciname", "hsps", "len", "accession", "bit_score", "score", "evalue",
  "query_from", "query_to", "query_strand", "hit_from", "hit_to", "hit_strand", "pattern_from", "pattern_to", "query_frame", "hit_frame",
  "identity", "positive", "gaps", "align_len", "density", "qseq", "hseq", "midline", "stat", "message", "db_num", "db_len", "hsp_len",
  "eff_space", "kappa", "lambda", "entropy"]) START[`_start_${method}`] = reset;

/** The frames each program may report, for the query and for the hit. */
const QUERY_FRAMES: [string[], number[]][] = [[["blastn", "megablast"], [1]], [["blastx", "tblastx"], [-3, -2, -1, 1, 2, 3]], [["blastp", "tblastn", "rpsblast", "psiblast"], [0]]];
const HIT_FRAMES: [string[], number[]][] = [[["blastn", "megablast"], [-1, 1]], [["blastp", "blastx", "rpsblast", "psiblast"], [0]], [["tblastn", "tblastx"], [-3, -2, -1, 1, 2, 3]]];
const frame = (key: "queryFrame" | "hitFrame", tag: string, allowed: [string[], number[]][]): End => (h) => {
  const value = pyInt(h.text());
  const program = h.programName();
  if (!allowed.some(([programs, frames]) => programs.includes(program) && frames.includes(value))) {
    throw new ValueError(`unexpected value ${value} in tag <${tag}> for program ${program}`);
  }
  h.hspCache()[key] = value;
  h.characters = "";
};

const END: { [method: string]: End } = {
  _end_blastoutput: (h) => h.endBlastOutput(),
  _end_blastoutput_xml2: (h) => { pyAssert(pyStrip(h.text()) === ""); },
  _end_blastxml2: (h) => h.endBlastOutput(),
  _end_program: (h) => { h.program = h.records.program = take(h); },
  _end_version: store(text, (h, v) => { h.records.version = v; }),
  _end_reference: store(htmlUnescape, (h, v) => { h.records.reference = v; }),
  _end_db: store(text, (h, v) => { h.records.db = v; }),
  _end_blastoutput_query_id: store(text, (h, v) => { h.records.query = new SeqRecord(null, v); }),
  _end_blastoutput_query_def: store(text, (h, v) => { h.runQuery().description = v; }),
  _end_blastoutput_query_len: store(pyInt, (h, v) => { h.runQuery().seq = new Seq(null, v); }),
  _end_query_seq: (h) => {
    const seq = new Seq(take(h));
    const query = h.runQuery();
    pyAssert(seq.length === (query.seq as Seq).length);
    query.seq = seq;
  },
  _end_mbstat: (h, n) => { blank(h, n); h.records.mbstat = h.stats(); delete h.stat; },
  _end_param: blank,
  _end_parameters: blank,
  _end_matrix: param("matrix", text),
  _end_expect: param("expect", pyFloat),
  _end_sc_match: param("sc-match", pyInt),
  _end_sc_mismatch: param("sc-mismatch", pyInt),
  _end_include: param("include", pyFloat),
  _end_gap_open: param("gap-open", pyInt),
  _end_gap_extend: param("gap-extend", pyInt),
  _end_filter: param("filter", text),
  _end_cbs: param("cbs", pyInt),
  _end_db_gencode: param("db-gencode", pyInt),
  _end_bl2seq_mode: param("bl2seq-mode", pyInt),
  _end_query_gencode: param("query-gencode", pyInt),
  _end_pattern: param("pattern", text),
  _end_entrez_query: param("entrez-query", text),
  _end_query_masking: (h, n) => {
    blank(h, n);
    if (h.location === undefined) return missing("XMLHandler", "_location");
    const location = h.location;
    delete h.location;
    h.currentQuery().features.push(new SeqFeature(location, "masking"));
  },
  _end_range: (h) => {
    if (h.from === undefined) return missing("XMLHandler", "_from");
    const start = h.from - 1;
    delete h.from;
    if (h.to === undefined) return missing("XMLHandler", "_to");
    const end = h.to;
    delete h.to;
    h.location = new SimpleLocation(start, end);
  },
  _end_from: store(pyInt, (h, v) => { h.from = v; }),
  _end_to: store(pyInt, (h, v) => { h.to = v; }),
  _end_iterations: blank,
  _end_iteration: (h, name) => {
    blank(h, name);
    if (h.programName() === "psiblast" && name === `${NAMESPACE} Search`) return;
    if (h.records.cache === undefined) return missing("Records", "_cache");
    h.records.cache.push(h.currentRecord());
    delete h.record;
  },
  _end_iter_num: store(pyInt, (h, v) => { h.currentRecord().num = v; }),
  _end_query_id: store(text, (h, v) => { h.currentRecord().query = new SeqRecord(null, v); }),
  _end_query_def: store(text, (h, v) => { h.currentQuery().description = v; }),
  _end_query_len: store(pyInt, (h, v) => { h.currentQuery().seq = new Seq(null, v); }),
  _end_hits: blank,
  _end_hit: (h, n) => {
    blank(h, n);
    const hit = h.hit();
    delete h.alignments;
    h.currentRecord().push(hit);
  },
  _end_description: (h) => {
    const hit = h.hit();
    if (hit.targets === undefined) return missing("Hit", "targets");
    if (hit.targets.length === 0) throw new IndexError("list index out of range");
    hit.target = hit.targets[0]!;
  },
  _end_hitdescr: (h) => {
    const hit = h.hit();
    if (hit.targets === undefined) return missing("Hit", "targets");
    hit.targets.push(h.target());
  },
  _end_id: store(text, (h, v) => { h.hit().target = new SeqRecord(null, v); }),
  _end_def: store(text, (h, v) => { h.target().description = v; }),
  _end_taxid: store(pyInt, (h, v) => { h.target().annotations.set("taxid", v); }),
  _end_sciname: store(text, (h, v) => { h.target().annotations.set("sciname", v); }),
  _end_accession: store(text, (h, v) => { h.target().name = v; }),
  _end_len: store(pyInt, (h, length) => {
    const seq = new Seq(null, length);
    const hit = h.hit();
    if (hit.targets === undefined) h.target().seq = seq;
    else for (const target of hit.targets) target.seq = seq;
  }),
  _end_hsps: blank,
  _end_num: store(pyInt, (h, v) => {
    if (h.hsp !== undefined) h.hsp.num = v;
    else h.hit().num = v;
  }),
  _end_bit_score: hsp("bitScore", pyFloat),
  _end_score: hsp("score", pyFloat),
  _end_evalue: hsp("evalue", pyFloat),
  _end_query_from: hsp("queryFrom", pyInt),
  _end_query_to: hsp("queryTo", pyInt),
  _end_query_strand: store(text, (h, v) => { pyAssert(v === "Plus"); h.hspCache().queryStrand = v; }),
  _end_hit_from: hsp("hitFrom", pyInt),
  _end_hit_to: hsp("hitTo", pyInt),
  _end_hit_strand: store(text, (h, v) => { pyAssert(v === "Plus" || v === "Minus"); h.hspCache().hitStrand = v; }),
  // Biopython's cache for an HSP has no slot for either end of a PHI-BLAST pattern, so reading one fails.
  _end_pattern_from: (h) => { pyInt(h.text()); h.hspCache(); return missing("_HSP_cache", "pattern_from"); },
  _end_pattern_to: (h) => { pyInt(h.text()); h.hspCache(); return missing("_HSP_cache", "pattern_to"); },
  _end_query_frame: frame("queryFrame", "Hsp_query-frame", QUERY_FRAMES),
  _end_hit_frame: frame("hitFrame", "Hsp_hit-frame", HIT_FRAMES),
  _end_identity: hsp("identity", pyInt),
  _end_positive: hsp("positive", pyInt),
  _end_gaps: hsp("gaps", pyInt),
  _end_align_len: hsp("alignLen", pyInt),
  _end_density: hsp("density", pyInt),
  _end_qseq: hsp("qseq", text),
  _end_hseq: hsp("hseq", text),
  _end_midline: hsp("midline", text),
  _end_hsp: (h, n) => { blank(h, n); h.endHsp(); },
  _end_stat: (h, n) => { blank(h, n); h.currentRecord().stat = h.stats(); delete h.stat; },
  _end_message: store(text, (h, v) => { h.currentRecord().message = v; }),
  _end_statistics: blank,
  _end_db_num: stat("db-num", pyInt),
  _end_db_len: stat("db-len", pyInt),
  _end_hsp_len: stat("hsp-len", pyInt),
  // A whole number is an int, and anything else — BLAST writes large search spaces as 8.24e+10 — a float.
  _end_eff_space: stat("eff-space", (s) => (/^\p{Nd}+$/u.test(s) ? pyInt(s) : new PyFloat(pyFloat(s)))),
  _end_eff_space_xml2: stat("eff-space", pyInt),
  _end_kappa: stat("kappa", pyFloat),
  _end_lambda: stat("lambda", pyFloat),
  _end_entropy: stat("entropy", pyFloat),
  _end_report: nothing,
  _end_search_target: nothing,
  _end_target: nothing,
  _end_results: nothing,
};

/** Python's `getattr(XMLHandler, name)`. */
function method<T>(table: { [name: string]: T }, name: string): T {
  if (!Object.hasOwn(table, name)) throw new AttributeError(`type object 'XMLHandler' has no attribute '${name}'`);
  return table[name]!;
}

let dtdCache: Methods | null = null;
let schemaCache: Methods | null = null;

/** A shipped file, or the error Python's `open` gives for one that is not there. */
function shipped(open: (name: string) => Uint8Array | null, directory: string, filename: string): Uint8Array {
  const bytes = open(filename);
  if (bytes === null) throw new Error(`[Errno 2] No such file or directory: '${directory}/${filename}'`);
  return bytes;
}

/**
 * The method for each element BLAST's DTD declares: `Bio.Blast._parser.DTDHandler`, run once and remembered.
 *
 * @returns The start and end methods, by element name.
 */
export function dtdMethods(): Methods {
  if (dtdCache !== null) return dtdCache;
  const methods: Methods = [new Map(), new Map()];
  const parser = new ExpatParser();
  const parseFile = (filename: string): void => {
    const sub = parser.ExternalEntityParserCreate(null);
    sub.ElementDeclHandler = (name) => {
      let methodName = name;
      if (name !== "BlastOutput_query-ID" && name !== "BlastOutput_query-def" && name !== "BlastOutput_query-len") {
        for (const prefix of ["BlastOutput_", "Iteration_", "Parameters_", "Statistics_", "Hit_", "Hsp_"]) methodName = methodName.replaceAll(prefix, "");
      }
      methodName = methodName.toLowerCase().replaceAll("-", "_");
      methods[0].set(name, method(START, "_start_" + methodName));
      methods[1].set(name, method(END, "_end_" + methodName));
    };
    sub.ParseFile(shipped(openDtdFile, "DTDs", filename));
  };
  parser.ExternalEntityRefHandler = (context, base, systemId) => {
    pyAssert(context === null);
    pyAssert(base === null);
    parseFile(systemId as string);
    return 1;
  };
  parseFile("NCBI_BlastOutput.dtd");
  dtdCache = methods;
  return methods;
}

/** The XML2 tags Biopython gives another tag's methods. */
const RENAMED: { [tag: string]: string } = { params: "param", search: "iterations", Search: "Iteration", "query-title": "query-def", title: "def" };
/** The XML2 tags it has no methods for yet. */
const NOT_YET = ["error", "Err", "code", "message", "subjects", "bl2seq"];

/**
 * The method for each element BLAST's XML Schema declares: `Bio.Blast._parser.SchemaHandler`, run once and
 * remembered.
 *
 * @param filename - The schema the document names.
 * @returns The start and end methods, by namespaced element name.
 */
export function schemaMethods(filename: string): Methods {
  if (schemaCache !== null) return schemaCache;
  const methods: Methods = [new Map(), new Map()];
  const startElement = (name: string, attributes: Attributes): void => {
    if (name === "http://www.w3.org/2001/XMLSchema include") {
      const location = attributes.get("schemaLocation");
      if (location === undefined) throw new KeyError(pyRepr("schemaLocation"));
      parse(location);
    } else if (name === "http://www.w3.org/2001/XMLSchema element") {
      let tag = attributes.get("name");
      if (tag === undefined) return;
      const key = `${NAMESPACE} ${tag}`;
      if (tag === "BlastOutput2") {
        methods[0].set(key, method(START, "_start_blastoutput"));
        methods[1].set(key, method(END, "_end_blastoutput_xml2"));
      } else if (!NOT_YET.includes(tag)) {
        tag = RENAMED[tag] ?? tag;
        const methodName = tag.toLowerCase().replaceAll("-", "_");
        methods[0].set(key, method(START, "_start_" + methodName));
        methods[1].set(key, method(END, "_end_" + methodName + (tag === "eff-space" ? "_xml2" : "")));
      }
    }
  };
  const parse = (name: string): void => {
    const parser = new ExpatParser();
    parser.StartElementHandler = startElement;
    parser.ParseFile(shipped(openXsdFile, "XSDs", name));
  };
  parse(filename);
  schemaCache = methods;
  return methods;
}

/**
 * Handler for BLAST XML data: `Bio.Blast._parser.XMLHandler`. It installs itself on a parser, and fills the
 * {@link RecordsTarget} it is given as the document goes by.
 */
export class XMLHandler {
  /** The parser being driven; gone once the document's root element has ended. */
  parser?: ExpatParser;
  /** The text read since the last tag; gone once the document's root element has ended. */
  characters?: string;
  /** The program, once its tag has been read. */
  program?: string;
  /** The record being built. */
  record?: BlastRecord;
  /** The hit being built. */
  alignments?: Hit;
  /** The fields of the HSP being read. */
  hsp?: HspCache;
  /** The statistics being read. */
  stat?: Statistics;
  /** A masked range's start, one-based, until its end arrives. */
  from?: number;
  /** A masked range's end. */
  to?: number;
  /** A masked range, until its `query-masking` element ends. */
  location?: SimpleLocation;
  private methods?: Methods;

  /**
   * @param parser - The parser to install on.
   * @param records - What to fill.
   */
  constructor(parser: ExpatParser, readonly records: RecordsTarget) {
    parser.XmlDeclHandler = this.xmlDeclHandler;
    this.parser = parser;
  }

  /** The live parser. */
  private live(): ExpatParser {
    return this.parser ?? missing("XMLHandler", "_parser");
  }

  /** @returns The program, which a document has to name before anything that depends on it. */
  programName(): string {
    return this.program ?? missing("XMLHandler", "_program");
  }

  /** @returns The text read since the last tag. */
  text(): string {
    return this.characters ?? missing("XMLHandler", "_characters");
  }

  /** @returns The run's parameters. */
  params(): Parameters {
    return this.records.param ?? missing("Records", "param");
  }

  /** @returns The statistics being read. */
  stats(): Statistics {
    return this.stat ?? missing("XMLHandler", "_stat");
  }

  /** @returns The fields of the HSP being read. */
  hspCache(): HspCache {
    return this.hsp ?? missing("XMLHandler", "_hsp");
  }

  /** @returns The hit being built. */
  hit(): Hit {
    return this.alignments ?? missing("XMLHandler", "_alignments");
  }

  /** @returns The target of the hit being built. */
  target(): SeqRecord {
    return (this.hit().target as SeqRecord | undefined) ?? missing("Hit", "target");
  }

  /** @returns The record being built. */
  currentRecord(): BlastRecord {
    return this.record ?? missing("XMLHandler", "_record");
  }

  /** @returns The query of the record being built. */
  currentQuery(): SeqRecord {
    const query = this.currentRecord().query;
    if (query === null) throw new TypeError("'NoneType' object has no attribute 'description'");
    return query;
  }

  /** @returns The query the file gives for the whole run. */
  runQuery(): SeqRecord {
    return this.records.query ?? missing("Records", "query");
  }

  /** Set the handlers once the XML declaration has been seen. */
  private xmlDeclHandler = (): void => {
    const parser = this.live();
    parser.ExternalEntityRefHandler = this.externalEntityRefHandler;
    parser.StartNamespaceDeclHandler = this.startNamespaceDeclHandler;
    parser.EndNamespaceDeclHandler = nothing;
    parser.StartElementHandler = this.startElementHandler;
    parser.EndElementHandler = this.endElementHandler;
    parser.CharacterDataHandler = this.characterDataHandler;
    this.characters = "";
    parser.XmlDeclHandler = null;
  };

  /** A namespace declaration: the XML Schema instance namespace means this is XML2. */
  private startNamespaceDeclHandler = (_prefix: string | null, uri: string | null): void => {
    if (uri === SCHEMA_NAMESPACE) this.live().StartElementHandler = (name, attributes) => this.startBlastXml2(name, attributes);
  };

  /**
   * Process the XML schema (before processing the element).
   *
   * @param name - The root element's name. @param attributes - Its attributes.
   */
  startBlastXml2(name: string, attributes: Attributes): void {
    const parts = name.split(" ");
    if (parts.length !== 2) throw new ValueError(parts.length < 2 ? `not enough values to unpack (expected 2, got ${parts.length})` : `too many values to unpack (expected 2, got ${parts.length})`);
    pyAssert(parts[0] === NAMESPACE);
    pyAssert(parts[1] === "BlastXML2" || parts[1] === "BlastOutput2");
    const key = `${SCHEMA_NAMESPACE} schemaLocation`;
    const location = attributes.get(key);
    if (location === undefined) throw new KeyError(pyRepr(key));
    const pieces = location.split(/\s+/).filter((piece) => piece !== "");
    if (pieces.length !== 2) throw new ValueError(pieces.length < 2 ? `not enough values to unpack (expected 2, got ${pieces.length})` : `too many values to unpack (expected 2, got ${pieces.length})`);
    pyAssert(pieces[0] === NAMESPACE);
    this.methods = schemaMethods(pieces[1]!.slice(pieces[1]!.lastIndexOf("/") + 1));
    const parser = this.live();
    parser.StartElementHandler = this.startElementHandler;
    parser.EndElementHandler = this.endElementHandler;
    parser.CharacterDataHandler = this.characterDataHandler;
    this.characters = "";
  }

  /** The root element has ended: let go of the parser and of everything else. */
  endBlastOutput(): void {
    pyAssert(pyStrip(this.text()) === "");
    const parser = this.live();
    parser.StartElementHandler = null;
    parser.EndElementHandler = null;
    parser.CharacterDataHandler = null;
    delete this.characters;
    delete this.parser;
  }

  /** Handle the DTD declaration. */
  private externalEntityRefHandler = (context: string | null, base: string | null, systemId: string | null, publicId: string | null): number => {
    pyAssert(context === null);
    pyAssert(base === null);
    if (systemId !== "NCBI_BlastOutput.dtd" && systemId !== "http://www.ncbi.nlm.nih.gov/dtd/NCBI_BlastOutput.dtd" && systemId !== "https://www.ncbi.nlm.nih.gov/dtd/NCBI_BlastOutput.dtd") {
      throw new ValueError("output from legacy BLAST program");
    }
    pyAssert(publicId === "-//NCBI//NCBI BlastOutput/EN");
    if (dtdCache === null) {
      dtdMethods();
      this.live().ExternalEntityRefHandler = null;
    }
    this.methods = dtdMethods();
    return 1;
  };

  /** Found XML start tag. */
  private startElementHandler = (name: string, attributes: Attributes): void => {
    if (this.methods === undefined) return missing("XMLHandler", "_start_methods");
    const start = this.methods[0].get(name);
    if (start === undefined) {
      const keys = [...this.methods[0].keys()].map((key) => pyRepr(key)).join(", ");
      throw new ValueError(`Failed to find method for ${name} (dict_keys([${keys}]))`);
    }
    start(this, name, attributes);
  };

  /** Found XML end tag. */
  private endElementHandler = (name: string): void => {
    if (this.methods === undefined) return missing("XMLHandler", "_end_methods");
    const end = this.methods[1].get(name);
    if (end === undefined) throw new ValueError(`Failed to find method for ${name}`);
    end(this, name);
  };

  /** Found some text. */
  private characterDataHandler = (characters: string): void => {
    this.characters = this.text() + characters;
  };

  /** An `<Hsp>` has ended: make its fields into an alignment and add it to the hit. */
  endHsp(): void {
    const cache = this.hspCache();
    delete this.hsp;
    const field = <K extends keyof HspCache>(key: K, name: string): NonNullable<HspCache[K]> => cache[key] ?? missing("_HSP_cache", name);
    const program = this.programName();
    const recordQuery = this.currentRecord().query ?? this.runQuery();
    const queryId = recordQuery.id as string;
    const queryLength = (recordQuery.seq as Seq).length;
    const query = new SeqRecord(null, queryId, undefined, recordQuery.description);
    const hitTarget = this.target();
    const targetId = hitTarget.id as string;
    const targetLength = (hitTarget.seq as Seq).length;
    const target = new SeqRecord(null, targetId, hitTarget.name, hitTarget.description);
    const encoder = new TextEncoder();
    const querySeqAligned = encoder.encode(field("qseq", "qseq"));
    const targetSeqAligned = encoder.encode(field("hseq", "hseq"));
    let querySeqData: Uint8Array | { [start: number]: Uint8Array } | null;
    let coordinates: number[][];
    if (cache.alignLen === undefined) {
      // PSIBLAST XML2
      pyAssert(querySeqAligned.length === 0);
      pyAssert(targetSeqAligned.length === 0);
      querySeqData = null;
      target.seq = new Seq(null, targetLength);
      coordinates = [[], []];
    } else {
      pyAssert(querySeqAligned.length === cache.alignLen);
      pyAssert(targetSeqAligned.length === cache.alignLen);
      const parsed = Alignment.parsePrintedAlignment([targetSeqAligned, querySeqAligned]);
      const targetSeqData = parsed.sequences[0]!;
      const queryData = parsed.sequences[1]!;
      coordinates = parsed.coordinates.map((row) => Array.from(row));
      const queryFrom = field("queryFrom", "query_from");
      const queryStart = queryFrom - 1;
      const queryEnd = field("queryTo", "query_to");
      if (program === "blastx" || program === "tblastx") {
        pyAssert(queryEnd - queryStart === 3 * queryData.length);
        let codedBy = `${queryId}:${queryFrom}..${queryEnd}`;
        const queryFrame = field("queryFrame", "query_frame");
        if (queryFrame > 0) pyAssert(queryStart % 3 === queryFrame - 1);
        else if (queryFrame < 0) {
          pyAssert((((queryLength - queryEnd) % 3) + 3) % 3 === -queryFrame - 1);
          codedBy = `complement(${codedBy})`;
        }
        query.features.push(new SeqFeature(new SimpleLocation(0, queryData.length), "CDS", undefined, new Map([["coded_by", codedBy]])));
        querySeqData = queryData;
      } else {
        coordinates[1] = coordinates[1]!.map((x) => x + queryStart);
        pyAssert(queryEnd - queryStart === queryData.length);
        querySeqData = { [queryStart]: queryData };
        if (program === "blastn" && cache.queryStrand !== undefined) pyAssert(cache.queryStrand === "Plus");
      }
      const hitFrom = (): number => field("hitFrom", "hit_from");
      const hitTo = (): number => field("hitTo", "hit_to");
      if (program === "blastn" || program === "megablast") {
        let targetStrand = cache.hitStrand;
        if (targetStrand === undefined) {
          const targetFrame = field("hitFrame", "hit_frame");
          if (targetFrame === 1) targetStrand = "Plus";
          else if (targetFrame === -1) targetStrand = "Minus";
          else throw new UnboundLocalError("cannot access local variable 'target_strand' where it is not associated with a value");
        }
        if (targetStrand === "Plus") {
          const targetStart = hitFrom() - 1;
          const targetEnd = hitTo();
          coordinates[0] = coordinates[0]!.map((x) => x + targetStart);
          pyAssert(targetEnd - targetStart === targetSeqData.length);
          target.seq = new Seq({ [targetStart]: targetSeqData }, targetLength);
        } else if (targetStrand === "Minus") {
          const targetStart = hitTo() - 1;
          const targetEnd = hitFrom();
          coordinates[0] = coordinates[0]!.map((x) => targetEnd - x);
          pyAssert(targetEnd - targetStart === targetSeqData.length);
          target.seq = new Seq({ [targetLength - targetEnd]: targetSeqData }, targetLength).reverseComplement() as Seq;
        }
      } else if (program === "blastp" || program === "blastx" || program === "rpsblast" || program === "psiblast") {
        const targetStart = hitFrom() - 1;
        const targetEnd = hitTo();
        coordinates[0] = coordinates[0]!.map((x) => x + targetStart);
        pyAssert(targetEnd - targetStart === targetSeqData.length);
        target.seq = new Seq({ [targetStart]: targetSeqData }, targetLength);
      } else if (program === "tblastn" || program === "tblastx") {
        const targetStart = hitFrom() - 1;
        const targetEnd = hitTo();
        pyAssert(targetEnd - targetStart === 3 * targetSeqData.length);
        let codedBy = `${targetId}:${hitFrom()}..${hitTo()}`;
        const targetFrame = field("hitFrame", "hit_frame");
        if (targetFrame >= 0) pyAssert(targetStart % 3 === targetFrame - 1);
        else {
          pyAssert((((targetLength - targetEnd) % 3) + 3) % 3 === -targetFrame - 1);
          codedBy = `complement(${codedBy})`;
        }
        target.features.push(new SeqFeature(new SimpleLocation(0, targetLength), "CDS", undefined, new Map([["coded_by", codedBy]])));
        target.seq = new Seq(targetSeqData, targetLength);
      } else {
        throw new RuntimeError(`Unexpected program name '${program}'`);
      }
    }
    query.seq = new Seq(querySeqData, queryLength);
    const alignment = new HSP([target, query], coordinates);
    alignment.num = field("num", "num");
    alignment.score = field("score", "score");
    const annotations = new Map<string, unknown>();
    annotations.set("bit score", field("bitScore", "bit_score"));
    annotations.set("evalue", field("evalue", "evalue"));
    annotations.set("identity", field("identity", "identity"));
    if (cache.positive !== undefined) annotations.set("positive", cache.positive);
    if (cache.gaps !== undefined) annotations.set("gaps", cache.gaps);
    if (cache.midline !== undefined) annotations.set("midline", cache.midline);
    alignment.annotations = annotations;
    this.hit().push(alignment);
  }
}
