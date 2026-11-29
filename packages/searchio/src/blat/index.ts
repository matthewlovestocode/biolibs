/**
 * BLAT's output: `Bio.SearchIO.BlatIO`.
 *
 * - `psl-parser.ts`: PSL and PSLX, read
 * - `psl-writer.ts`: and written
 *
 * @packageDocumentation
 */
export { BlatPslParser, reorientStarts, type BlatPslParserOptions } from "./psl-parser.js";
export { BlatPslWriter, type BlatPslWriterOptions } from "./psl-writer.js";
