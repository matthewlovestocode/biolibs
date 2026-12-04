/**
 * @packageDocumentation
 * `@biolibs/medline`: Medline records, the tagged text that PubMed exports, ported from Biopython's
 * `Bio.Medline`.
 *
 * Each line of a record is a mnemonic of up to four letters, a dash and a value; a line indented by six
 * spaces continues the one before. A record becomes a `Record`, a `Map` from mnemonic to a string or a list
 * of strings.
 *
 * - `parse.ts`: `parse`, every record of a file, and `read`, the first
 * - `record.ts`: `Record`, and `TEXT_KEYS`, the mnemonics whose value is one string
 * - `lines.ts`: `MedlineSource`, what the two functions accept, and how it is split into lines
 * - `errors.ts`: `StopIteration`
 *
 * @example
 * ```ts
 * import { parse } from "@biolibs/medline";
 *
 * for (const record of parse(text)) {
 *   console.log(record.get("PMID"), record.get("TI"), record.get("AU"));
 * }
 * ```
 */
export { StopIteration } from "./errors.js";
export { linesOf, slice, type MedlineSource } from "./lines.js";
export { parse, read } from "./parse.js";
export { Record, TEXT_KEYS } from "./record.js";
