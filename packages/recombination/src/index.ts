/**
 * @packageDocumentation
 * `@biolibs/recombination`: site-specific recombination — where two molecules will join when an enzyme,
 * rather than a polymerase or a ligase, is what joins them.
 *
 * A recombinase recognises a pair of sites and swaps the DNA between them. Each site is two arms around
 * a short core, and two sites recombine only where their cores agree; the core is all that ends up
 * shared, so it is also the overlap an assembly is built on. That one idea covers Cre acting on lox
 * sites, the Gateway clonase acting on att sites, and any phage integrase whose two sites are known —
 * which is why they are all the same class here, differing only in the sites handed to it.
 *
 * What every one of them gives the assembly engine is an overlap finder, `(x, y) => [[onX, onY, length]]`,
 * the same shape a Gibson or a ligation gives. The engine joins molecules; this package only says where.
 *
 * - `regex.ts` — a site as a pattern: `computeRegexSite`, `dseqrecordFinditer`, `reverseComplementText`
 * - `recombinase.ts` — `Recombinase`, `RecombinaseCollection`: any recombinase, from its two sites
 * - `crelox.ts` — Cre and lox: `creLoxPOverlap`, `findLoxPSites`, `annotateLoxPSites`, the consensus
 * - `gateway.ts` — Gateway: the att site tables, `gatewayOverlap`, `findGatewaySites`
 * - `crispr.ts` — `cas9`, `casCutsites`, `protospacer`: where a guide RNA aims the nuclease
 *
 * The reactions themselves — integrating a plasmid into a genome, excising one back out, swapping
 * fragments between two plasmids — are in [`@biolibs/assembly2`](../assembly2), which takes the overlap
 * finders from here.
 *
 * @example
 * ```ts
 * import { Dseqrecord } from "@biolibs/dseqrecord";
 * import { LOXP_SEQUENCE, creLoxPOverlap } from "@biolibs/recombination";
 *
 * const genome = new Dseqrecord(`cccccc${LOXP_SEQUENCE}aaaaa`);
 * const plasmid = new Dseqrecord(`${LOXP_SEQUENCE}bbbbb`, true);
 * creLoxPOverlap(genome, plasmid);   // [[19, 13, 8], [19, 52, 8]] — the core, on each
 * ```
 */

export * from "./regex.js";
export * from "./recombinase.js";
export * from "./crelox.js";
export * from "./gateway.js";
export * from "./crispr.js";
