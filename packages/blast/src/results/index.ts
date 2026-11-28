/**
 * @packageDocumentation
 * Reading BLAST's results: `Bio.Blast.parse`, `read` and `write`, and the records they deal in.
 *
 * - `io.ts`: `parse`, `read`, `write`
 * - `records-list.ts`: `Records` — one BLAST run, as an iterator and as a list; `NotXMLError`, `CorruptedXMLError`
 * - `records.ts`: `Record`, `Hit`, `HSP` — a query's results, one target's, and one alignment
 * - `handler.ts`: `XMLHandler`, `dtdMethods`, `schemaMethods` — the XML handlers, looked up through BLAST's DTD or schema
 * - `writers.ts`: `XMLWriter`, `XML2Writer` — records written back out in either format
 * - `html.ts`: `htmlUnescape`, `htmlEscape`, `encodeReference` — Python's `html`, for the BLAST reference
 */
export * from "./html.js";
export * from "./records.js";
export * from "./handler.js";
export * from "./records-list.js";
export * from "./writers.js";
export * from "./io.js";
export { PyFloat } from "@biolibs/core";
export { StreamModeError } from "@biolibs/entrez";
