/**
 * Infernal's outputs: `Bio.SearchIO.InfernalIO`.
 *
 * - `tab.ts`: its table of hits, in any of its three layouts (`infernal-tab`)
 * - `text.ts`: its report, with the alignments (`infernal-text`)
 * - `base.ts`: gathering a query's matches by target, which both do
 *
 * @packageDocumentation
 */
export { InfernalTabParser, inferTabularFormat, type InfernalTabOptions } from "./tab.js";
export { InfernalTextParser } from "./text.js";
export { addHitToDict, hitToList, type Attrs, type HitDict } from "./base.js";
