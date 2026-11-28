/**
 * The DTDs and XML Schemas the parser can find without a network: the ones Biopython ships, and any a caller
 * adds. This is the port's `open_dtd_file` and `open_xsd_file`, with a table where Biopython has two directories.
 */
import { inflateRaw } from "@biolibs/core";
import { DTDS } from "./data/dtds.js";
import { XSDS } from "./data/xsds.js";

/** Files a caller has added, which are looked in first, as Biopython looks in its local cache first. */
const localDtds = new Map<string, Uint8Array>();
const localXsds = new Map<string, Uint8Array>();
/** Bundled files that have been asked for, unpacked. */
const unpacked = new Map<string, Uint8Array>();

/** Unpack one bundled file: base64, then inflate. */
function unpack(table: Readonly<Record<string, string>>, kind: string, filename: string): Uint8Array | null {
  if (!Object.hasOwn(table, filename)) return null;
  const key = `${kind}/${filename}`;
  let bytes = unpacked.get(key);
  if (bytes === undefined) {
    bytes = inflateRaw(Uint8Array.from(atob(table[filename]!), (c) => c.charCodeAt(0)));
    unpacked.set(key, bytes);
  }
  return bytes;
}

const toBytes = (content: Uint8Array | string): Uint8Array => (typeof content === "string" ? new TextEncoder().encode(content) : content);

/**
 * Find a DTD by file name: one added with {@link registerDtd} first, then the ones Biopython ships.
 *
 * @param filename - The file name, without any directory.
 * @returns Its bytes, or null if there is no such file.
 * @example
 * ```ts
 * openDtdFile("esearch.dtd") !== null;   // true
 * ```
 */
export function openDtdFile(filename: string): Uint8Array | null {
  return localDtds.get(filename) ?? unpack(DTDS, "dtd", filename);
}

/**
 * Find an XML Schema by file name: one added with {@link registerXsd} first, then the ones Biopython ships.
 *
 * @param filename - The file name, without any directory.
 * @returns Its bytes, or null if there is no such file.
 */
export function openXsdFile(filename: string): Uint8Array | null {
  return localXsds.get(filename) ?? unpack(XSDS, "xsd", filename);
}

/**
 * Add a DTD the parser should know about. Where Biopython would download a DTD it does not have, this port
 * cannot: parsing is not asynchronous, so a document that names an unknown DTD is refused. Fetch the DTD
 * yourself and register it under its file name, and the document parses.
 *
 * @param filename - The file name the document's DOCTYPE ends in.
 * @param content - The DTD, as bytes or as text.
 * @example
 * ```ts
 * registerDtd("mine.dtd", "<!ELEMENT Result (Id*)> <!ELEMENT Id (#PCDATA)>");
 * ```
 */
export function registerDtd(filename: string, content: Uint8Array | string): void {
  localDtds.set(filename, toBytes(content));
}

/**
 * Add an XML Schema the parser should know about, as {@link registerDtd} adds a DTD.
 *
 * @param filename - The file name the document's `noNamespaceSchemaLocation` ends in.
 * @param content - The schema, as bytes or as text.
 */
export function registerXsd(filename: string, content: Uint8Array | string): void {
  localXsds.set(filename, toBytes(content));
}

/**
 * Forget everything added with {@link registerDtd} and {@link registerXsd}.
 *
 * @example
 * ```ts
 * clearRegisteredSchemas();
 * ```
 */
export function clearRegisteredSchemas(): void {
  localDtds.clear();
  localXsds.clear();
}

/**
 * The file names of every DTD Biopython ships.
 *
 * @returns The names, sorted.
 */
export function bundledDtdNames(): string[] {
  return Object.keys(DTDS);
}
