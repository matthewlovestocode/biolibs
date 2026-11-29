/**
 * BLAST's two machine-readable outputs: `Bio.SearchIO.BlastIO`.
 *
 * - `tab.ts`: the tabular format (`-outfmt 6` and `7`), read and written
 * - `xml-parser.ts`, `xml-writer.ts`: the XML format (`-outfmt 5`), over the tables in `xml-maps.ts`
 *
 * @packageDocumentation
 */
export { BlastTabParser, BlastTabWriter, DEFAULT_FIELDS, type BlastTabOptions } from "./tab.js";
export { BlastXmlParser, extractIdsAndDescs, type BlastXmlParserOptions } from "./xml-parser.js";
export { BlastXmlWriter, type BlastXmlWriterOptions } from "./xml-writer.js";
