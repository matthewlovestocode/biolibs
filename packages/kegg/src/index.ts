/**
 * @packageDocumentation
 * `@biolibs/kegg`: KEGG's flat-file entries for compounds, enzymes and genes, ported from Biopython's
 * `Bio.KEGG`.
 *
 * Each kind of entry has a module of its own with a `parse`, which gives every entry of a file, and a
 * `Record`, whose `toString()` writes the entry back in KEGG's layout. They are exported under Biopython's
 * module names, since the three `parse` functions cannot share one.
 *
 * - `compound.ts`: `Compound` — `parse`, `Record`
 * - `enzyme.ts`: `Enzyme` — `parse`, `read` for a file of one entry, `Record`
 * - `gene.ts`: `Gene` — `parse`, `Record`
 * - `wrap.ts`: `wrapKegg` and `writeKegg`, the line wrapping behind `toString()`, and its rules
 * - `py.ts`: the Python behaviour the parsers rely on
 *
 * A file is given as its text. `Bio.KEGG.REST`, which asks the KEGG server, `Bio.KEGG.KGML`, the pathway
 * maps in XML, and `Bio.KEGG.Map` are not ported.
 *
 * @example
 * ```ts
 * import { Enzyme } from "@biolibs/kegg";
 *
 * for (const record of Enzyme.parse(text)) console.log(record.entry, record.name[0], record.genes);
 * ```
 */
export * as Compound from "./compound.js";
export * as Enzyme from "./enzyme.js";
export * as Gene from "./gene.js";
export {
  defaultWrap, KEGG_DATA_LENGTH, KEGG_ITEM_LENGTH, KEGG_LINE_LENGTH, NAME_WRAP, RXN_WRAP, structWrap, wrapKegg, writeKegg,
  type SplitRule, type WrapRule,
} from "./wrap.js";
