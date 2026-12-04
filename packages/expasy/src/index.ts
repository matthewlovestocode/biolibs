/**
 * @packageDocumentation
 * `@biolibs/expasy`: the flat files of four ExPASy databases, ported from Biopython's `Bio.ExPASy`.
 *
 * Each database has a module of its own with a `parse`, which gives every record of a file, a `read`, for a
 * file that holds one, and a `Record`. They are exported under Biopython's module names, since the four
 * `parse` functions cannot share one.
 *
 * - `enzyme.ts`: `Enzyme` — ENZYME, the nomenclature of EC numbers; its `Record` is a `Map` by line code
 * - `prosite.ts`: `Prosite` — PROSITE patterns, matrices and rules; its `Record` has a field for each kind of line
 * - `prodoc.ts`: `Prodoc` — the PROSITE documentation; `Record` and its `Reference`s
 * - `cellosaurus.ts`: `cellosaurus` — cell lines; its `Record` is a `Map` by line code
 * - `py.ts`: `PyException`, the bare Python `Exception` two of the parsers raise
 *
 * A file is given as its text. `Bio.ExPASy`'s own functions, which fetch entries from the ExPASy servers, and
 * `Bio.ExPASy.ScanProsite` are not ported.
 *
 * @example
 * ```ts
 * import { Enzyme, Prosite } from "@biolibs/expasy";
 *
 * for (const record of Enzyme.parse(enzymeDat)) console.log(record.get("ID"), record.get("DE"));
 * const entry = Prosite.read(prositeEntry);
 * console.log(entry?.accession, entry?.pattern);
 * ```
 */
export * as cellosaurus from "./cellosaurus.js";
export * as Enzyme from "./enzyme.js";
export * as Prodoc from "./prodoc.js";
export * as Prosite from "./prosite.js";
export { PyException } from "./py.js";
