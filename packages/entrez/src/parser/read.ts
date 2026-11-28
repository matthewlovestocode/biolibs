/** `Bio.Entrez.read` and `Bio.Entrez.parse`: NCBI's XML as lists, dictionaries, strings and integers. */
import type { EntrezElement } from "./elements.js";
import { StreamModeError } from "./errors.js";
import { DataHandler } from "./handler.js";

/** The options `read` and `parse` take, which are Biopython's keyword arguments. */
export interface ReadOptions {
  /**
   * Validate the XML against its DTD, which is the default: a tag the DTD does not define is an error. When
   * false such tags are skipped.
   */
  validate?: boolean;
  /** Replace `&`, `<` and `>` in text by their HTML escapes, so that every string is a valid HTML fragment. */
  escape?: boolean;
  /** Keep an error message found in the XML as an `ErrorElement` instead of raising it. */
  ignoreErrors?: boolean;
}

/** What `read` and `parse` take: bytes, or anything that hands back bytes, such as an `EntrezHandle`. */
export type XmlSource = Uint8Array | { read(): Uint8Array | string } | string;

/**
 * The bytes of a source. Text is refused, as Python refuses a file opened in text mode: an XML document names
 * its own encoding, and text has already been decoded by someone who did not ask it.
 *
 * @param source - What the caller passed.
 * @returns Its bytes.
 * @throws StreamModeError if the source is, or yields, text.
 */
function bytesOf(source: XmlSource): Uint8Array {
  const data = source instanceof Uint8Array || typeof source === "string" ? source : source.read();
  if (typeof data === "string") throw new StreamModeError("the XML file must be opened in binary mode.");
  return data;
}

/**
 * Parse an XML file from the NCBI Entrez Utilities into objects: `Bio.Entrez.read`.
 *
 * The result is a multilevel structure of lists and dictionaries, strings and integers, each of which also
 * carries the `tag` and `attributes` of the element it came from. Which is which is decided by the document's
 * DTD: the port carries every DTD Biopython does, and `registerDtd` adds another.
 *
 * @param source - The document as bytes, or a handle from one of the E-utilities. Not text: see {@link XmlSource}.
 * @param options - `validate` (default true), `escape` and `ignoreErrors` (default false).
 * @returns The record.
 * @throws StreamModeError if the source is text.
 * @throws NotXMLError if the data is not XML; CorruptedXMLError if it is XML that goes wrong.
 * @throws ValidationError if a tag is not in the DTD and `validate` is on.
 * @throws RuntimeError carrying NCBI's message if the XML reports an error and `ignoreErrors` is off.
 * @example
 * ```ts
 * const handle = await esearch("pubmed", { term: "biopython" });
 * const record = read(handle) as DictionaryElement;
 * record.get("Count")?.toString();   // "69", say
 * ```
 */
export function read(source: XmlSource, options: ReadOptions = {}): EntrezElement {
  const handler = new DataHandler(options.validate ?? true, options.escape ?? false, options.ignoreErrors ?? false);
  return handler.read(bytesOf(source));
}

/**
 * Parse an XML file from the NCBI Entrez Utilities a record at a time: `Bio.Entrez.parse`.
 *
 * For a document that is a list of records — a `PubmedArticleSet`, a `TaxaSet`. Where {@link read} returns the
 * whole list, this yields its members one by one, each as soon as the next has begun.
 *
 * @param source - The document as bytes, or a handle from one of the E-utilities. Not text: see {@link XmlSource}.
 * @param options - `validate` (default true), `escape` and `ignoreErrors` (default false).
 * @yields Each record.
 * @throws ValueError if the document is not a list; otherwise as {@link read}.
 * @example
 * ```ts
 * const handle = await efetch("taxonomy", { id: "9615,9685", retmode: "xml" });
 * for (const record of parse(handle)) (record as DictionaryElement).get("ScientificName")?.toString();
 * ```
 */
export function* parse(source: XmlSource, options: ReadOptions = {}): Generator<EntrezElement | EntrezElement[]> {
  const handler = new DataHandler(options.validate ?? true, options.escape ?? false, options.ignoreErrors ?? false);
  yield* handler.parse(bytesOf(source));
}
