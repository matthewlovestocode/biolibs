/**
 * Exonerate's outputs: `Bio.SearchIO.ExonerateIO`.
 *
 * - `text.ts`: the alignments as printed (`exonerate-text`)
 * - `vulgar.ts`, `cigar.ts`: its two one-line summaries of an alignment (`exonerate-vulgar`, `exonerate-cigar`)
 * - `base.ts`: what the three readers share — walking the file, the header, the grouping
 * - `fragments.ts`: an alignment's fragments, from what any of them gathered
 *
 * @packageDocumentation
 */
export { ExonerateTextParser } from "./text.js";
export { ExonerateVulgarParser, parseVulgarComp } from "./vulgar.js";
export { ExonerateCigarParser } from "./cigar.js";
export { BaseExonerateParser, type Parsed } from "./base.js";
export { createHsp, strandOf, type Dict } from "./fragments.js";
