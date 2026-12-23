/**
 * Gateway cloning: `pydna.gateway`.
 *
 * Gateway moves a fragment between plasmids by recombining att sites, which is the integration and
 * excision chemistry of phage lambda put to work. Two reactions matter: B×P, where an attB site and an
 * attP site recombine to give attL and attR, and its reverse L×R, which gives back attB and attP. The
 * sites come numbered, and a site only recombines with the partner carrying its own number, so two
 * fragments flanked by att1 and att2 swap exactly the stretch between them.
 *
 * Each att site is a recombinase site like any other: arms around a seven-base core, written here with
 * IUPAC codes because the real sites of a Gateway kit vary. So the whole module is four numbered pairs
 * of {@link Recombinase} objects per reaction, and the overlap finder is theirs.
 *
 * The attP sites come in two readings. The conservative one spells out the whole 230-base site; the
 * greedy one keeps only the part attL and attR share, so it matches more loosely — a fragment that is
 * not really an attP site can match it, which is why it is not the default.
 */

import type { Location } from "@biolibs/seqfeature";
import type { Dseqrecord } from "@biolibs/dseqrecord";
import { Recombinase, RecombinaseCollection, type SequenceOverlap } from "./recombinase.js";

/** Which Gateway reaction: attB with attP, or attL with attR. */
export type GatewayReaction = "BP" | "LR";

/**
 * The att sites both readings agree on: attB, attL and attR, numbered 1 to 5, and the cores.
 *
 * Written as pydna writes them, the shared core in lower case so that {@link Recombinase} can find it.
 */
export const GATEWAY_COMMON_SITES: Record<string, string> = {
  attB1: "CHWVTWTgtacaaaAAANNNG",
  attB2: "CHWVTWTgtacaagAAANNNG",
  attB3: "CHWVTWTgtataatAAANNNG",
  attB4: "CHWVTWTgtatagaAAANNNG",
  attB5: "CHWVTWTgtatacaAAANNNG",
  attL1: "VAAWWAWKRWTTTWWTTYGACTGATAGTGACCTGTWCGTYGMAACAVATTGATRAGCAATKMTTTYYTATAWTGHCMASTWTgtacaaaAAANNNG",
  attL2: "VAAWWAWKRWTTTWWTTYGACTGATAGTGACCTGTWCGTYGMAACAVATTGATRAGCAATKMTTTYYTATAWTGHCMASTWTgtacaagAAANNNG",
  attL3: "VAAWWAWKRWTTTWWTTYGACTGATAGTGACCTGTWCGTYGMAACAVATTGATRAGCAATKMTTTYYTATAWTGHCMASTWTgtataatAAANNNG",
  attL4: "VAAWWAWKRWTTTWWTTYGACTGATAGTGACCTGTWCGTYGMAACAVATTGATRAGCAATKMTTTYYTATAWTGHCMASTWTgtatagaAAANNNG",
  attL5: "VAAWWAWKRWTTTWWTTYGACTGATAGTGACCTGTWCGTYGMAACAVATTGATRAGCAATKMTTTYYTATAWTGHCMASTWTgtatacaAAANNNG",
  attR1: "CHWVTWTgtacaaaAAAGYWGARCGAGAARCGTAARRTGATATAAATATCAATATATTAAATTAGAYTTTGCATAAAAAACAGACTACATAATRCTGTAARACACAACATATBCAGTCV",
  attR2: "CHWVTWTgtacaagAAAGYWGARCGAGAARCGTAARRTGATATAAATATCAATATATTAAATTAGAYTTTGCATAAAAAACAGACTACATAATRCTGTAARACACAACATATBCAGTCV",
  attR3: "CHWVTWTgtataatAAAGYWGARCGAGAARCGTAARRTGATATAAATATCAATATATTAAATTAGAYTTTGCATAAAAAACAGACTACATAATRCTGTAARACACAACATATBCAGTCV",
  attR4: "CHWVTWTgtatagaAAAGYWGARCGAGAARCGTAARRTGATATAAATATCAATATATTAAATTAGAYTTTGCATAAAAAACAGACTACATAATRCTGTAARACACAACATATBCAGTCV",
  attR5: "CHWVTWTgtatacaAAAGYWGARCGAGAARCGTAARRTGATATAAATATCAATATATTAAATTAGAYTTTGCATAAAAAACAGACTACATAATRCTGTAARACACAACATATBCAGTCV",
  overlap_1: "TWTgtacaaaAAA",
  overlap_2: "TWTgtacaagAAA",
  overlap_3: "TWTgtataatAAA",
  overlap_4: "TWTgtatagaAAA",
  overlap_5: "TWTgtatacaAAA",
};

/** The attP sites of the greedy reading: only what attL and attR have in common. */
export const GATEWAY_GREEDY_ATTP: Record<string, string> = {
  attP1: "VAAWWAWKRWTTTWWTTYGACTGATAGTGACCTGTWCGTYGMAACAVATTGATRAGCAATKMTTTYYTATAWTGHCMASTWTgtacaaaAAAGYWGARCGAGAARCGTAARRTGATATAAATATCAATATATTAAATTAGAYTTTGCATAAAAAACAGACTACATAATRCTGTAARACACAACATATBCAGTCV",
  attP2: "VAAWWAWKRWTTTWWTTYGACTGATAGTGACCTGTWCGTYGMAACAVATTGATRAGCAATKMTTTYYTATAWTGHCMASTWTgtacaagAAAGYWGARCGAGAARCGTAARRTGATATAAATATCAATATATTAAATTAGAYTTTGCATAAAAAACAGACTACATAATRCTGTAARACACAACATATBCAGTCV",
  attP3: "VAAWWAWKRWTTTWWTTYGACTGATAGTGACCTGTWCGTYGMAACAVATTGATRAGCAATKMTTTYYTATAWTGHCMASTWTgtataatAAAGYWGARCGAGAARCGTAARRTGATATAAATATCAATATATTAAATTAGAYTTTGCATAAAAAACAGACTACATAATRCTGTAARACACAACATATBCAGTCV",
  attP4: "VAAWWAWKRWTTTWWTTYGACTGATAGTGACCTGTWCGTYGMAACAVATTGATRAGCAATKMTTTYYTATAWTGHCMASTWTgtatagaAAAGYWGARCGAGAARCGTAARRTGATATAAATATCAATATATTAAATTAGAYTTTGCATAAAAAACAGACTACATAATRCTGTAARACACAACATATBCAGTCV",
  attP5: "VAAWWAWKRWTTTWWTTYGACTGATAGTGACCTGTWCGTYGMAACAVATTGATRAGCAATKMTTTYYTATAWTGHCMASTWTgtatacaAAAGYWGARCGAGAARCGTAARRTGATATAAATATCAATATATTAAATTAGAYTTTGCATAAAAAACAGACTACATAATRCTGTAARACACAACATATBCAGTCV",
};

/** The attP sites of the conservative reading: the whole site. */
export const GATEWAY_CONSERVATIVE_ATTP: Record<string, string> = {
  attP1: "AAAWWAWKRWTTTWWTTTGACTGATAGTGACCTGTTCGTTGCAACAMATTGATRAGCAATGCTTTYTTATAATGCCMASTTTgtacaaaAAAGYWGAACGAGAARCGTAAARTGATATAAATATCAATATATTAAATTAGAYTTTGCATAAAAAACAGACTACATAATACTGTAAAACACAACATATSCAGTCACTATGAAYCAACTACTTAGATGGTATTAGTGACCTGTA",
  attP2: "AAAWWAWKRWTTTWWTTTGACTGATAGTGACCTGTTCGTTGCAACAMATTGATRAGCAATGCTTTYTTATAATGCCMASTTTgtacaagAAAGYWGAACGAGAARCGTAAARTGATATAAATATCAATATATTAAATTAGAYTTTGCATAAAAAACAGACTACATAATACTGTAAAACACAACATATSCAGTCACTATGAAYCAACTACTTAGATGGTATTAGTGACCTGTA",
  attP3: "AAAWWAWKRWTTTWWTTTGACTGATAGTGACCTGTTCGTTGCAACAMATTGATRAGCAATGCTTTYTTATAATGCCMASTTTgtataatAAAGYWGAACGAGAARCGTAAARTGATATAAATATCAATATATTAAATTAGAYTTTGCATAAAAAACAGACTACATAATACTGTAAAACACAACATATSCAGTCACTATGAAYCAACTACTTAGATGGTATTAGTGACCTGTA",
  attP4: "AAAWWAWKRWTTTWWTTTGACTGATAGTGACCTGTTCGTTGCAACAMATTGATRAGCAATGCTTTYTTATAATGCCMASTTTgtatagaAAAGYWGAACGAGAARCGTAAARTGATATAAATATCAATATATTAAATTAGAYTTTGCATAAAAAACAGACTACATAATACTGTAAAACACAACATATSCAGTCACTATGAAYCAACTACTTAGATGGTATTAGTGACCTGTA",
  attP5: "AAAWWAWKRWTTTWWTTTGACTGATAGTGACCTGTTCGTTGCAACAMATTGATRAGCAATGCTTTYTTATAATGCCMASTTTgtatacaAAAGYWGAACGAGAARCGTAAARTGATATAAATATCAATATATTAAATTAGAYTTTGCATAAAAAACAGACTACATAATACTGTAAAACACAACATATSCAGTCACTATGAAYCAACTACTTAGATGGTATTAGTGACCTGTA",
};

/** Every att site of the greedy reading. */
export const GATEWAY_GREEDY_SITES: Record<string, string> = { ...GATEWAY_COMMON_SITES, ...GATEWAY_GREEDY_ATTP };

/** Every att site of the conservative reading. */
export const GATEWAY_CONSERVATIVE_SITES: Record<string, string> = { ...GATEWAY_COMMON_SITES, ...GATEWAY_CONSERVATIVE_ATTP };

/** How many numbered att pairs there are. */
const PAIRS = 5;

/** The recombinases of each reaction, in each reading. */
export interface GatewayRecombinases {
  /** The whole attP site, which matches only a real one. */
  conservative: RecombinaseCollection;
  /** The part attL and attR share, which matches more. */
  greedy: RecombinaseCollection;
}

/**
 * Build the recombinases of both reactions.
 *
 * For B×P that is attB1 with attP1, attB2 with attP2 and so on; for L×R, attL with attR. The two
 * letters of the reaction name are the two sites, which is how pydna picks them out.
 *
 * @returns The recombinases, by reaction and reading.
 */
export function createRecombinaseDict(): Record<GatewayReaction, GatewayRecombinases> {
  const out = {} as Record<GatewayReaction, GatewayRecombinases>;
  for (const reaction of ["BP", "LR"] as const) {
    const [left, right] = [reaction[0], reaction[1]];
    const conservative: Recombinase[] = [];
    const greedy: Recombinase[] = [];
    for (let i = 1; i <= PAIRS; i++) {
      const site1 = `att${left}${i}`;
      const site2 = `att${right}${i}`;
      conservative.push(new Recombinase(GATEWAY_CONSERVATIVE_SITES[site1]!, GATEWAY_CONSERVATIVE_SITES[site2]!, site1, site2));
      greedy.push(new Recombinase(GATEWAY_GREEDY_SITES[site1]!, GATEWAY_GREEDY_SITES[site2]!, site1, site2));
    }
    out[reaction] = {
      conservative: new RecombinaseCollection(conservative),
      greedy: new RecombinaseCollection(greedy),
    };
  }
  return out;
}

/** The recombinases themselves, built once. */
export const recombinaseDict: Record<GatewayReaction, GatewayRecombinases> = createRecombinaseDict();

/**
 * Every att site of a reading, both reactions together.
 *
 * @param greedy - Which reading of attP to use.
 * @returns The recombinases as one.
 */
function allSites(greedy: boolean): RecombinaseCollection {
  const mode = greedy ? "greedy" : "conservative";
  return new RecombinaseCollection([...recombinaseDict["BP"][mode].recombinases,
                                    ...recombinaseDict["LR"][mode].recombinases]);
}

/**
 * Where two molecules can be joined by a Gateway reaction.
 *
 * @param seqx - The first molecule. @param seqy - The second.
 * @param reaction - Which reaction. @param greedy - Which reading of attP to use.
 * @returns Where they can join: the core each att pair shares.
 * @example
 * ```ts
 * gatewayOverlap(new Dseqrecord(`aaa${attB1}ccc`), new Dseqrecord(`aaa${attP1}ccc`), "BP", false);
 * ```
 */
export function gatewayOverlap(seqx: Dseqrecord, seqy: Dseqrecord, reaction: GatewayReaction,
                               greedy: boolean): SequenceOverlap[] {
  return recombinaseDict[reaction][greedy ? "greedy" : "conservative"].overlap(seqx, seqy);
}

/**
 * Every att site on a molecule.
 *
 * @param seq - The molecule. @param greedy - Which reading of attP to use.
 * @returns The places, by site name.
 */
export function findGatewaySites(seq: Dseqrecord, greedy: boolean): Map<string, Location[]> {
  return allSites(greedy).find(seq);
}

/**
 * A copy of a molecule with its att sites written on it.
 *
 * @param seq - The molecule. @param greedy - Which reading of attP to use.
 * @returns The copy.
 */
export function annotateGatewaySites(seq: Dseqrecord, greedy: boolean): Dseqrecord {
  return allSites(greedy).annotate(seq);
}
