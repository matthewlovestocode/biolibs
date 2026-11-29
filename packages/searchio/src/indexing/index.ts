/**
 * `Bio.SearchIO.index`: dictionary-like access to the query results of a large file, over the file's contents.
 *
 * - `index.ts`: `index` (this file)
 * - `dict.ts`: `IndexedSearchFileDict`, what it returns
 * - `indexer.ts`: `SearchIndexer`, what each format's indexer is
 * - `tables.ts`: the indexers of the formats that are tables
 * - `reports.ts`: the indexers of the formats that are not
 * - `bytes.ts`: a file as bytes, read by line and by position
 *
 * @packageDocumentation
 */
import { pyRepr } from "@biolibs/core";
import type { BlastTabOptions, BlastXmlParserOptions } from "../blast/index.js";
import type { BlatPslParserOptions } from "../blat/index.js";
import { getProcessor } from "../io/api.js";
import { IndexedSearchFileDict, type KeyFunction } from "./dict.js";
import type { SearchIndexer } from "./indexer.js";
import {
  BlastXmlIndexer, ExonerateCigarIndexer, ExonerateTextIndexer, ExonerateVulgarIndexer, FastaM10Indexer, Hmmer2TextIndexer, Hmmer3TextIndexer, InfernalTextIndexer,
} from "./reports.js";
import { BlastTabIndexer, BlatPslIndexer, Hmmer3DomtabIndexer, Hmmer3TabIndexer, InfernalTabIndexer } from "./tables.js";

export { IndexedSearchFileDict, type KeyFunction } from "./dict.js";
export { SearchIndexer, type Entry } from "./indexer.js";
export { BlastTabIndexer, BlatPslIndexer, Hmmer3DomtabIndexer, Hmmer3TabIndexer, InfernalTabIndexer } from "./tables.js";
export {
  BlastXmlIndexer, ExonerateCigarIndexer, ExonerateTextIndexer, ExonerateVulgarIndexer, FastaM10Indexer, Hmmer2TextIndexer, Hmmer3TextIndexer, InfernalTextIndexer,
} from "./reports.js";
export { ByteLines } from "./bytes.js";

/** What {@link index} may be told: how to key the queries, what to call the file, and what the format's reader takes. */
export interface IndexOptions extends BlastTabOptions, BlastXmlParserOptions, BlatPslParserOptions {
  /** What to file each query under, given its id; the id itself when not given. */
  keyFunction?: KeyFunction | null;
  /** The file's name, which is only shown: in `repr()`. `<memory>` when not given. */
  name?: string;
}

/** Biopython's formats it can index, in its order. */
const INDEXER_FORMATS = [
  "blast-tab", "blast-xml", "blat-psl", "exonerate-cigar", "exonerate-text", "exonerate-vulgar", "fasta-m10", "hmmer2-text", "hmmer3-text", "hmmer3-tab",
  "hmmscan3-domtab", "hmmsearch3-domtab", "infernal-tab", "infernal-text", "phmmer3-domtab",
];

type Source = string | Uint8Array;
const INDEXERS: { [format: string]: (source: Source, options: IndexOptions) => SearchIndexer } = {
  "blast-tab": (source, options) => new BlastTabIndexer(source, options),
  "blast-xml": (source, options) => new BlastXmlIndexer(source, options),
  "blat-psl": (source, options) => new BlatPslIndexer(source, options),
  "exonerate-cigar": (source) => new ExonerateCigarIndexer(source),
  "exonerate-text": (source) => new ExonerateTextIndexer(source),
  "exonerate-vulgar": (source) => new ExonerateVulgarIndexer(source),
  "fasta-m10": (source) => new FastaM10Indexer(source),
  "hmmer2-text": (source) => new Hmmer2TextIndexer(source),
  "hmmer3-text": (source) => new Hmmer3TextIndexer(source),
  "hmmer3-tab": (source) => new Hmmer3TabIndexer(source),
  "hmmscan3-domtab": (source) => new Hmmer3DomtabIndexer(source, true),
  "hmmsearch3-domtab": (source) => new Hmmer3DomtabIndexer(source, false),
  "infernal-tab": (source) => new InfernalTabIndexer(source),
  "infernal-text": (source) => new InfernalTextIndexer(source),
  "phmmer3-domtab": (source) => new Hmmer3DomtabIndexer(source, false),
};

/**
 * Indexes a search output file and returns a dictionary-like object: `Bio.SearchIO.index`.
 *
 * The file is walked once to find where each query's results start; a query's results are read when they are
 * asked for, and not before. For a file too big to want all of in memory as objects, that is the point.
 *
 * @param source - The file's contents: bytes, or text (which is encoded as UTF-8, so that offsets are in bytes).
 * @param format - Biopython's name for the format, in lower case.
 * @param options - How to key the queries, and what the format's reader takes.
 * @returns The index.
 * @throws ValueError if the format is missing, not in lower case, or not one that can be indexed; or if two queries have the same key.
 * @example
 * ```ts
 * const idx = index("q1\th1\t100.00\t4\t0\t0\t1\t4\t10\t13\t1e-5\t20.0\n", "blast-tab");
 * [...idx.keys()];        // ["q1"]
 * idx.get("q1").length;   // 1
 * ```
 */
export function index(source: Source, format: string | null = null, options: IndexOptions = {}): IndexedSearchFileDict {
  const proxyClass = getProcessor(format, INDEXER_FORMATS, INDEXERS);
  const keyFunction = options.keyFunction ?? null;
  const repr = `SearchIO.index(${pyRepr(options.name ?? "<memory>")}, ${pyRepr(format)}, key_function=${keyFunction === null ? "None" : "<function>"})`;
  return new IndexedSearchFileDict(proxyClass(source, options), keyFunction, repr);
}
