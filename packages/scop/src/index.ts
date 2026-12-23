/**
 * @packageDocumentation
 * `@biolibs/scop`: the SCOP hierarchy — the Structural Classification of Proteins — ported from
 * Biopython's `Bio.SCOP`.
 *
 * SCOP sorts every known protein structure into a hand-built hierarchy: class, fold, superfamily,
 * family, protein, species, and finally the domain, a piece of a PDB entry. The classification is
 * published as four parsable files; {@link Scop} reads three of them into a tree and writes them back
 * out, and {@link Astral} adds the sequences and the non-redundant subsets ASTRAL derives from it.
 *
 * - `scop.ts`: `Scop`, the hierarchy built from the CLA, DES and HIE files
 * - `scop-sql.ts`: the same hierarchy read from and written to a database
 * - `node.ts`, `domain.ts`: `Node` and `Domain`, the levels of the tree
 * - `astral.ts`: `Astral`, the sequences and the clusterings by identity and by E-value
 * - `cla.ts`, `des.ts`, `dom.ts`, `hie.ts`: the four parsable files, exported under Biopython's module
 *   names since each has a `parse` and a `Record` of its own
 * - `raf/`: `Raf` — ASTRAL's sequence maps, which line SEQRES up against the atoms that were seen
 * - `residues.ts`: `Residues`, a domain's definition as chain fragments
 * - `sccs.ts`: `cmpSccs` and `parseDomain`, SCOP's shorthand read and ordered
 * - `tables.ts`: the node codes and the ASTRAL clustering levels
 * - `db.ts`, `files.ts`, `handles.ts`, `lines.ts`: the database, directory and file a port has to
 *   stand in for
 *
 * A file is given as its text, and a writer is handed any object with a `write(text)` method, such as
 * {@link StringHandle}. A directory of SCOP files is given as an object from path to text, so the names
 * Biopython builds from a release version are still built here. The MySQL backend is an interface,
 * {@link DbHandle}: the statements and the order they are run in are Biopython's, whichever client
 * carries them out.
 *
 * @example
 * ```ts
 * import { Scop, StringHandle } from "@biolibs/scop";
 *
 * const scop = new Scop({ cla: claText, des: desText, hie: hieText });
 * const domain = scop.getDomainBySid("d1dlwa_")!;
 * domain.getAscendent("superfamily")!.description;   // "Globin-like"
 *
 * const handle = new StringHandle();
 * scop.writeCla(handle);                             // the CLA file again
 * ```
 */
export * as Cla from "./cla.js";
export * as Des from "./des.js";
export * as Dom from "./dom.js";
export * as Hie from "./hie.js";
export * as Raf from "./raf/index.js";
export { Astral, type AstralOptions } from "./astral.js";
export { Domain } from "./domain.js";
export { Node } from "./node.js";
export { Residues, type Fragment } from "./residues.js";
export { Scop, type ScopOptions } from "./scop.js";
export { cmpSccs, parseDomain } from "./sccs.js";
export {
  astralBibIds, astralEvToFile, astralEvToSql, astralEvs, nodeCodeDict, nodeCodeOrder, nodetypeToCode,
} from "./tables.js";
export { FileNotFoundError, joinPath, openFile, scopFilePath, type DirectoryFiles } from "./files.js";
export { StringHandle, type WriteHandle } from "./handles.js";
export { byteLength, lineAt, lineOffsets, splitLines } from "./lines.js";
export type { DbCursor, DbHandle } from "./db.js";
