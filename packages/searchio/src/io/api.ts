/**
 * The functions of `Bio.SearchIO` itself: `parse`, `read`, `write`, `convert` and `to_dict`.
 *
 * Each takes a format by Biopython's name for it and hands the work to that format's reader or writer.
 */
import { NotImplementedError, pyPercent, ValueError } from "@biolibs/core";
import { BlastTabParser, BlastTabWriter, BlastXmlParser, BlastXmlWriter, type BlastTabOptions, type BlastXmlParserOptions, type BlastXmlWriterOptions } from "../blast/index.js";
import { BlatPslParser, BlatPslWriter, type BlatPslParserOptions, type BlatPslWriterOptions } from "../blat/index.js";
import { Hmmer2TextParser, Hmmer3DomtabParser, Hmmer3DomtabWriter, Hmmer3TabParser, Hmmer3TabWriter, Hmmer3TextParser } from "../hmmer/index.js";
import { ExonerateCigarParser, ExonerateTextParser, ExonerateVulgarParser } from "../exonerate/index.js";
import { FastaM10Parser } from "../fasta/index.js";
import { Hhsuite2TextParser } from "../hhsuite/index.js";
import { InterproscanXmlParser } from "../interproscan/index.js";
import { InfernalTabParser, InfernalTextParser, type InfernalTabOptions } from "../infernal/index.js";
import { QueryResult } from "../model/index.js";
import { asHandle, type Source, type WriteTarget } from "./handle.js";

/** Biopython's formats it can read, in its order. */
const ITERATOR_FORMATS = [
  "blast-tab", "blast-xml", "blat-psl", "exonerate-cigar", "exonerate-text", "exonerate-vulgar", "fasta-m10", "hhsuite2-text", "hhsuite3-text", "hmmer2-text",
  "hmmer3-text", "hmmer3-tab", "hmmscan3-domtab", "hmmsearch3-domtab", "infernal-tab", "infernal-text", "interproscan-xml", "phmmer3-domtab",
];
/** Biopython's formats it can write, in its order. */
const WRITER_FORMATS = ["blast-tab", "blast-xml", "blat-psl", "hmmer3-tab", "hmmscan3-domtab", "hmmsearch3-domtab", "phmmer3-domtab"];

/** What any reader may be told. Each format takes its own and ignores the rest. */
export type ParseOptions = BlastTabOptions & BlastXmlParserOptions & BlatPslParserOptions & InfernalTabOptions;
/** What any writer may be told. Each format takes its own and ignores the rest. */
export type WriteOptions = BlastTabOptions & BlastXmlWriterOptions & BlatPslWriterOptions;

const ITERATORS: { [format: string]: (source: Source, options: ParseOptions) => Iterable<QueryResult> } = {
  "blast-tab": (source, options) => new BlastTabParser(asHandle(source), options),
  "blast-xml": (source, options) => new BlastXmlParser(source, options),
  "blat-psl": (source, options) => new BlatPslParser(asHandle(source), options),
  "exonerate-cigar": (source) => new ExonerateCigarParser(asHandle(source)),
  "exonerate-text": (source) => new ExonerateTextParser(asHandle(source)),
  "exonerate-vulgar": (source) => new ExonerateVulgarParser(asHandle(source)),
  "fasta-m10": (source) => new FastaM10Parser(asHandle(source)),
  "hhsuite2-text": (source) => new Hhsuite2TextParser(asHandle(source)),
  "hhsuite3-text": (source) => new Hhsuite2TextParser(asHandle(source)),
  "infernal-tab": (source, options) => new InfernalTabParser(asHandle(source), options),
  "infernal-text": (source) => new InfernalTextParser(asHandle(source)),
  "interproscan-xml": (source) => new InterproscanXmlParser(source),
  "hmmer2-text": (source) => new Hmmer2TextParser(asHandle(source)),
  "hmmer3-text": (source) => new Hmmer3TextParser(asHandle(source)),
  "hmmer3-tab": (source) => new Hmmer3TabParser(asHandle(source)),
  "hmmscan3-domtab": (source) => new Hmmer3DomtabParser(asHandle(source), true),
  "hmmsearch3-domtab": (source) => new Hmmer3DomtabParser(asHandle(source), false),
  "phmmer3-domtab": (source) => new Hmmer3DomtabParser(asHandle(source), false),
};

const WRITERS: { [format: string]: (target: WriteTarget, options: WriteOptions) => { writeFile(qresults: Iterable<QueryResult>): [number, number, number, number] } } = {
  "blast-tab": (target, options) => new BlastTabWriter(target, options),
  "blast-xml": (target, options) => new BlastXmlWriter(target, options),
  "blat-psl": (target, options) => new BlatPslWriter(target, options),
  "hmmer3-tab": (target) => new Hmmer3TabWriter(target),
  "hmmscan3-domtab": (target) => new Hmmer3DomtabWriter(target, true),
  "hmmsearch3-domtab": (target) => new Hmmer3DomtabWriter(target, false),
  "phmmer3-domtab": (target) => new Hmmer3DomtabWriter(target, false),
};

/**
 * `get_processor`: what a format is read, written or indexed with — or Biopython's complaint about the format.
 *
 * @param format - The format asked for. @param known - Biopython's formats for the purpose. @param ported - What each is done with here.
 * @returns What the format is done with.
 * @throws ValueError if the format is missing, not in lower case, or not one of the known.
 * @example
 * ```ts
 * getProcessor("blast-tab", ["blast-tab"], { "blast-tab": 1 });   // 1
 * ```
 */
export function getProcessor<T>(format: unknown, known: readonly string[], ported: { [format: string]: T }): T {
  if (typeof format === "string" && known.includes(format)) {
    if (!Object.hasOwn(ported, format)) throw new NotImplementedError(`Format '${format}' is not ported yet`);
    return ported[format]!;
  }
  // handle the errors with helpful messages
  if (format === null || format === undefined) throw new ValueError("Format required (lower case string)");
  if (typeof format !== "string") throw new TypeError("Need a string for the file format (lower case)");
  if (format !== format.toLowerCase()) throw new ValueError(pyPercent("Format string %r should be lower case", format));
  throw new ValueError(pyPercent("Unknown format %r. Supported formats are %r", format, known.join("', '")));
}

/**
 * Iterate over search tool output file as QueryResult objects: `Bio.SearchIO.parse`.
 *
 * @param source - The file's contents, or a handle on them.
 * @param format - Biopython's name for the format, in lower case.
 * @param options - What that format's reader takes.
 * @returns Each query's results, read as they are asked for.
 * @throws ValueError if the format is missing, not in lower case, or unknown.
 * @example
 * ```ts
 * for (const qresult of parse("q1\th1\t100.00\t4\t0\t0\t1\t4\t10\t13\t1e-5\t20.0\n", "blast-tab")) {
 *   qresult.id;   // "q1"
 * }
 * ```
 */
export function* parse(source: Source, format: string | null = null, options: ParseOptions = {}): Generator<QueryResult> {
  // get the iterator object and do error checking
  const iterator = getProcessor(format, ITERATOR_FORMATS, ITERATORS);
  // and start iterating
  yield* iterator(source, options);
}

/**
 * Turn a search output file containing one query into a single QueryResult: `Bio.SearchIO.read`.
 *
 * @param source - The file's contents, or a handle on them.
 * @param format - Biopython's name for the format, in lower case.
 * @param options - What that format's reader takes.
 * @returns The one query's results.
 * @throws ValueError if the file has no query results, or more than one.
 * @example
 * ```ts
 * read("q1\th1\t100.00\t4\t0\t0\t1\t4\t10\t13\t1e-5\t20.0\n", "blast-tab").length;   // 1
 * ```
 */
export function read(source: Source, format: string | null = null, options: ParseOptions = {}): QueryResult {
  const queryResults = parse(source, format, options);
  const first = queryResults.next();
  if (first.done) throw new ValueError("No query results found in handle");
  if (!queryResults.next().done) throw new ValueError("More than one query result found in handle");
  return first.value;
}

/**
 * Turn a QueryResult iterator or list into a dictionary: `Bio.SearchIO.to_dict`.
 *
 * @param qresults - The query results.
 * @param keyFunction - What to file each under; its id when not given.
 * @returns The query results by key, in the order they came.
 * @throws ValueError if two have the same key.
 * @example
 * ```ts
 * toDict(parse(text, "blast-tab")).get("q1");
 * ```
 */
export function toDict<K = string | null>(qresults: Iterable<QueryResult>, keyFunction: ((qresult: QueryResult) => K) | null = null): Map<K, QueryResult> {
  const key = keyFunction ?? ((qresult: QueryResult) => qresult.id as K);
  const qdict = new Map<K, QueryResult>();
  for (const qresult of qresults) {
    const k = key(qresult);
    if (qdict.has(k)) throw new ValueError(pyPercent("Duplicate key %r", k));
    qdict.set(k, qresult);
  }
  return qdict;
}

/**
 * Write QueryResult objects to a file in the given format: `Bio.SearchIO.write`.
 *
 * @param qresults - One query's results, or many.
 * @param target - Where to write: anything with a `write(text)`, such as a `TextSink`.
 * @param format - Biopython's name for the format, in lower case.
 * @param options - What that format's writer takes.
 * @returns The numbers of query results, hits, HSPs and fragments written.
 * @throws ValueError if the format is missing, not in lower case, or not one that can be written.
 * @example
 * ```ts
 * const out = new TextSink();
 * write(qresult, out, "blast-tab");   // [1, 1, 1, 1]
 * ```
 */
export function write(qresults: QueryResult | Iterable<QueryResult>, target: WriteTarget, format: string | null = null, options: WriteOptions = {}): [number, number, number, number] {
  // turn qresults into an iterator if it's a single QueryResult object
  const many: Iterable<QueryResult> = qresults instanceof QueryResult ? [qresults] : qresults;
  if (typeof (many as { [Symbol.iterator]?: unknown })[Symbol.iterator] !== "function") throw new TypeError("object is not iterable");
  // get the writer object and do error checking
  const writer = getProcessor(format, WRITER_FORMATS, WRITERS);
  // write to the handle
  return writer(target, options).writeFile(many);
}

/**
 * Convert between two search output formats, return number of records: `Bio.SearchIO.convert`.
 *
 * @param inFile - The file to read.
 * @param inFormat - Its format.
 * @param outFile - Where to write.
 * @param outFormat - The format to write.
 * @param inOptions - What the reader takes.
 * @param outOptions - What the writer takes.
 * @returns The numbers of query results, hits, HSPs and fragments written.
 * @example
 * ```ts
 * const out = new TextSink();
 * convert(xml, "blast-xml", out, "blast-tab");
 * ```
 */
export function convert(
  inFile: Source, inFormat: string | null, outFile: WriteTarget, outFormat: string | null, inOptions: ParseOptions = {}, outOptions: WriteOptions = {},
): [number, number, number, number] {
  return write(parse(inFile, inFormat, inOptions), outFile, outFormat, outOptions);
}
