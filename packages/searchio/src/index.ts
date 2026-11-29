/**
 * @packageDocumentation
 * `@biolibs/searchio`: sequence search results from any tool in one model — a port of `Bio.SearchIO`.
 *
 * BLAST, HMMER, BLAT, Exonerate and the rest each write what they found in a format of their own, and each means
 * much the same thing by it: a query, the database sequences it resembled, and for each of those the regions
 * that matched. `Bio.SearchIO` reads them all into four classes, so that code written for one tool's output
 * works on another's.
 *
 * - `model/`: `QueryResult`, `Hit`, `HSP`, `HSPFragment` — the four classes
 * - `io/`: `parse`, `read`, `write`, `convert`, `toDict`
 * - `blast/`: BLAST's tabular and XML formats (`blast-tab`, `blast-xml`)
 * - `blat/`: BLAT's PSL and PSLX (`blat-psl`)
 * - `exonerate/`: Exonerate's alignments and its vulgar and cigar lines (`exonerate-text`, `exonerate-vulgar`, `exonerate-cigar`)
 * - `fasta/`: the FASTA programs' `-m 10` output (`fasta-m10`)
 * - `hhsuite/`: HHsuite's report (`hhsuite2-text`, `hhsuite3-text`)
 * - `infernal/`: Infernal's table and report (`infernal-tab`, `infernal-text`)
 * - `interproscan/`: InterProScan's XML (`interproscan-xml`)
 * - `hmmer/`: HMMER 3's tables and report, and HMMER 2's report (`hmmer3-tab`, the three `-domtab`s, `hmmer3-text`, `hmmer2-text`)
 *
 * - `indexing/`: `index`, and each format's indexer
 *
 * Every format Biopython reads is here. `index_db`, which keeps its index in an SQLite file, is not.
 *
 * @example
 * ```ts
 * import { HSP, HSPFragment, Hit, QueryResult } from "@biolibs/searchio";
 *
 * const fragment = new HSPFragment("hit1", "query1", "ACGT-A", "ACGTTA");
 * const qresult = new QueryResult([new Hit([new HSP([fragment])])]);
 * qresult.get("hit1").get(0).alnSpan;   // 6
 * ```
 */
export * from "./model/index.js";
export * from "./io/index.js";
export * from "./blast/index.js";
export * from "./blat/index.js";
export * from "./hmmer/index.js";
export * from "./exonerate/index.js";
export * from "./fasta/index.js";
export * from "./hhsuite/index.js";
export * from "./interproscan/index.js";
export * from "./infernal/index.js";
export * from "./indexing/index.js";
