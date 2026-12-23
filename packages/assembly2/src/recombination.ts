/**
 * Recombination: the reactions where an enzyme, not a ligase, decides where two molecules join.
 *
 * These are the same engine again, with a recombinase's sites in place of an overlap rule — but the
 * shapes the products take are different enough to be worth their own names. Three of them recur:
 *
 * - **integration**, where a circle goes into a genome. That comes out of the graph as an insertion, and
 *   only an insertion into the *first* fragment counts, because the first fragment is the genome.
 * - **excision or inversion**, where one molecule recombines with itself: the stretch between two sites
 *   leaves as a circle if the sites point the same way, and turns over where they point at each other.
 * - **assembly**, where no fragment is a genome and the products are read off as for any other method.
 *
 * Which overlap finder is used is all that separates homologous recombination from Cre-lox, from
 * Gateway, from a phage integrase; CRISPR is homologous recombination with a check that the guides
 * really cut inside the stretch being repaired.
 */

import { ValueError, warn } from "@biolibs/core";
import { Dseqrecord, locationBoundaries } from "@biolibs/dseqrecord";
import { type GatewayReaction, type Recombinase, type RecombinaseCollection, cas9, casCutsites,
         creLoxPOverlap, findGatewaySites, gatewayOverlap } from "@biolibs/recombination";
import type { AssemblyAlgorithm } from "./algorithms.js";
import { type EdgeAssembly, assemble, edgeToSubFragment } from "./assemble.js";
import { Assembly } from "./assembly.js";
import type { Fragment } from "./fragment.js";
import { createLocation } from "./locations.js";
import { commonSubStrings } from "./algorithms.js";
import { assemblyProducts, recast } from "./methods.js";
import { SingleFragmentAssembly } from "./single.js";
import { type AssemblySource, SOURCE_KINDS } from "./source.js";
import type { Primer } from "./primer.js";

/**
 * Whether an assembly recombined at two different sites on every fragment.
 *
 * Two plasmids each carrying two att sites are meant to swap the stretch between them, which takes both
 * sites. The reaction also has an intermediate where only one site has recombined and the two plasmids
 * are briefly one — a real molecule, but not the product anyone is after. The difference is visible in
 * the assembly: in the intermediate some fragment is entered and left at the same place.
 *
 * @param assembly - The joins.
 * @returns Whether every fragment was entered and left at different places.
 */
export function assemblyIsMultiSite(assembly: EdgeAssembly): boolean {
  if (assembly.length < 2) return false;
  const isCycle = assembly[0]![1] === assembly[assembly.length - 1]![0];
  return edgeToSubFragment(assembly, isCycle)
    .every(([, left, right]) => String(left) !== String(right));
}

/**
 * Gateway cloning: fragments flanked by att sites exchange what lies between them.
 *
 * @param fragments - The fragments.
 * @param reactionType - Which reaction: `"BP"` or `"LR"`.
 * @param greedy - Whether to use the looser reading of the attP site.
 * @param circularOnly - Whether to keep only the circular products.
 * @param multiSiteOnly - Whether to drop the single-site intermediates, keeping the products where
 *   every fragment recombined at both of its sites.
 * @returns The products.
 * @throws ValueError - If the reaction is neither B×P nor L×R, or if nothing can recombine, in which
 *   case the message lists the att sites each fragment does carry.
 * @example
 * ```ts
 * gatewayAssembly([entryClone, destinationVector], "LR", false, false, true);
 * ```
 */
export function gatewayAssembly(fragments: readonly Fragment[], reactionType: GatewayReaction,
                                greedy = false, circularOnly = false, multiSiteOnly = false): Dseqrecord[] {
  if (reactionType !== "BP" && reactionType !== "LR") {
    throw new ValueError(`Invalid reaction type: ${String(reactionType)}, can only be BP or LR`);
  }
  const algorithm: AssemblyAlgorithm = (x, y) => gatewayOverlap(x, y, reactionType, greedy) as ReturnType<AssemblyAlgorithm>;
  const products = recast(
    assemblyProducts(fragments, null, algorithm, circularOnly, multiSiteOnly ? assemblyIsMultiSite : null),
    SOURCE_KINDS.gateway, { reactionType, greedy });
  if (products.length === 0) {
    const listed = fragments.map((fragment, at) =>
      `fragment ${at + 1}: ${[...findGatewaySites(fragment as Dseqrecord, greedy).keys()].join(", ")}`);
    throw new ValueError(`Inputs are not compatible for ${reactionType} reaction.\n\n${listed.join("\n")}`);
  }
  return products;
}

/**
 * The products of integrating something into the first fragment.
 *
 * The genome is the first fragment, so an insertion anywhere else — into one of the inserts, say — is
 * not what was asked for and is dropped. A circular genome has no inside to insert into as far as this
 * is concerned: recombination all the way round it is an assembly, not an integration.
 *
 * @param fragments - The genome first, then what goes into it.
 * @param limit - The shortest homology that counts, or null where the sites fix it.
 * @param algorithm - Where two of them may recombine.
 * @returns The products.
 * @throws ValueError - If the genome is circular.
 */
export function commonFunctionIntegrationProducts(fragments: readonly Fragment[], limit: number | null,
                                                  algorithm: AssemblyAlgorithm): Dseqrecord[] {
  // Built before the genome is checked, as upstream: a fragment list the engine refuses is refused here.
  const assembly = fragments.length === 1
    ? new SingleFragmentAssembly(fragments, limit, algorithm)
    : new Assembly(fragments, limit, algorithm, false, true);
  if ((fragments[0] as Dseqrecord).circular) {
    throw new ValueError("Genome must be linear for integration assembly, use in vivo assembly instead");
  }
  return assembly.getInsertionAssemblies()
    .filter((one) => one[0]![0] === 1)
    .map((one) => assemble(fragments, one, true));
}

/**
 * Check the pieces of an integration before any of it is attempted.
 *
 * @param genome - The genome. @param inserts - What goes into it.
 * @returns The genome and the inserts, in the order the engine wants them.
 * @throws ValueError - If the genome is not a record, or the inserts are not a non-empty list of them.
 */
export function commonHandleInsertionFragments(genome: Dseqrecord, inserts: readonly Dseqrecord[]): Dseqrecord[] {
  if (!(genome instanceof Dseqrecord)) throw new ValueError("Genome must be a Dseqrecord object");
  if (!Array.isArray(inserts) || !inserts.every((one) => one instanceof Dseqrecord)) {
    throw new ValueError("Inserts must be a list of Dseqrecord objects");
  }
  if (inserts.length === 0) throw new ValueError("Inserts must be a non-empty list of Dseqrecord objects");
  return [genome, ...inserts];
}

/**
 * The products of one molecule recombining with itself.
 *
 * Both outcomes come back together: the circle that leaves, the genome left behind, and — where the two
 * sites face each other — the molecule with the stretch between them turned over.
 *
 * @param genome - The molecule.
 * @param limit - The shortest homology that counts, or null where the sites fix it.
 * @param algorithm - Where it may recombine with itself.
 * @returns The products.
 */
export function commonFunctionExcisionOrInversionProducts(genome: Dseqrecord, limit: number | null,
                                                          algorithm: AssemblyAlgorithm): Dseqrecord[] {
  const assembly = new SingleFragmentAssembly([genome], limit, algorithm);
  return [...assembly.assembleCircular(), ...assembly.assembleInsertion(), ...assembly.assembleInversion()];
}

/**
 * Homologous recombination: an insert with arms matching the genome replaces what lies between them.
 *
 * Several inserts are allowed, and are joined to each other by their own shared stretches first, which
 * is how a cassette assembled in the cell goes in as one.
 *
 * @param genome - The genome. @param inserts - What goes into it.
 * @param limit - How much homology an arm needs.
 * @returns The products.
 * @example
 * ```ts
 * homologousRecombinationIntegration(genome, [insert], 20);
 * ```
 */
export function homologousRecombinationIntegration(genome: Dseqrecord, inserts: readonly Dseqrecord[],
                                                   limit = 40): Dseqrecord[] {
  const fragments = commonHandleInsertionFragments(genome, inserts);
  return recast(commonFunctionIntegrationProducts(fragments, limit, commonSubStrings),
                SOURCE_KINDS.homologousRecombination);
}

/**
 * Homologous recombination between two stretches of one molecule: the loop comes out, or turns over.
 *
 * @param genome - The molecule. @param limit - How much homology the two stretches need.
 * @returns The products.
 */
export function homologousRecombinationExcisionOrInversion(genome: Dseqrecord, limit = 40): Dseqrecord[] {
  return recast(commonFunctionExcisionOrInversionProducts(genome, limit, commonSubStrings),
                SOURCE_KINDS.homologousRecombination);
}

/**
 * @param genome - The molecule. @param limit - How much homology the two stretches need.
 * @returns The products.
 * @deprecated Upstream renamed this: inversion is as much a product as excision. Use
 *   {@link homologousRecombinationExcisionOrInversion}.
 */
export function homologousRecombinationExcision(genome: Dseqrecord, limit = 40): Dseqrecord[] {
  warn("`homologous_recombination_excision` is deprecated and will be removed in a future "
       + "version; use `homologous_recombination_excision_or_inversion` instead.", "DeprecationWarning");
  return homologousRecombinationExcisionOrInversion(genome, limit);
}

/**
 * Cre-lox integration: a circle carrying a lox site goes into a genome carrying one.
 *
 * lox66 and lox71 work too, and are the usual way to make the integration stick: recombining them
 * leaves one wild-type site and one doubly-mutant site, and Cre can hardly act on the pair again.
 *
 * @param genome - The genome. @param inserts - What goes into it.
 * @returns The products.
 * @example
 * ```ts
 * creLoxIntegration(new Dseqrecord(`cccccc${LOXP_SEQUENCE}aaaaa`), [plasmid]);
 * ```
 */
export function creLoxIntegration(genome: Dseqrecord, inserts: readonly Dseqrecord[]): Dseqrecord[] {
  const fragments = commonHandleInsertionFragments(genome, inserts);
  return recast(commonFunctionIntegrationProducts(fragments, null, creLoxPOverlap as AssemblyAlgorithm),
                SOURCE_KINDS.creLox);
}

/**
 * Cre-lox excision or inversion: two lox sites on one molecule recombine.
 *
 * @param genome - The molecule.
 * @returns The products: the circle that leaves and what is left, or the inverted molecule.
 */
export function creLoxExcisionOrInversion(genome: Dseqrecord): Dseqrecord[] {
  return recast(commonFunctionExcisionOrInversionProducts(genome, null, creLoxPOverlap as AssemblyAlgorithm),
                SOURCE_KINDS.creLox);
}

/**
 * @param genome - The molecule. @returns The products.
 * @deprecated Upstream renamed this. Use {@link creLoxExcisionOrInversion}.
 */
export function creLoxExcision(genome: Dseqrecord): Dseqrecord[] {
  warn("`cre_lox_excision` is deprecated and will be removed in a future version; use "
       + "`cre_lox_excision_or_inversion` instead.", "DeprecationWarning");
  return creLoxExcisionOrInversion(genome);
}

/** Either one recombinase or several taken together, which is what every reaction here accepts. */
export type AnyRecombinase = Recombinase | RecombinaseCollection;

/**
 * Recombinase-mediated excision or inversion: two of the enzyme's sites on one molecule recombine.
 *
 * @param genome - The molecule, carrying two sites. @param recombinase - The enzyme.
 * @returns The products, with the sites they now carry written on them.
 */
export function recombinaseExcisionOrInversion(genome: Dseqrecord, recombinase: AnyRecombinase): Dseqrecord[] {
  const products = commonFunctionExcisionOrInversionProducts(
    genome, null, (x, y) => recombinase.overlap(x, y) as ReturnType<AssemblyAlgorithm>);
  return recast(products.map((one) => recombinase.annotate(one)), SOURCE_KINDS.recombinase, { recombinases: recombinase });
}

/**
 * @param genome - The molecule. @param recombinase - The enzyme. @returns The products.
 * @deprecated Upstream renamed this. Use {@link recombinaseExcisionOrInversion}.
 */
export function recombinaseExcision(genome: Dseqrecord, recombinase: AnyRecombinase): Dseqrecord[] {
  warn("`recombinase_excision` is deprecated and will be removed in a future version; use "
       + "`recombinase_excision_or_inversion` instead.", "DeprecationWarning");
  return recombinaseExcisionOrInversion(genome, recombinase);
}

/**
 * Recombinase-mediated integration: a circle carrying one of the enzyme's sites goes into a genome
 * carrying the other.
 *
 * @param genome - The genome. @param inserts - What goes into it. @param recombinase - The enzyme.
 * @returns The products, with the sites they now carry written on them.
 */
export function recombinaseIntegration(genome: Dseqrecord, inserts: readonly Dseqrecord[],
                                       recombinase: AnyRecombinase): Dseqrecord[] {
  const fragments = commonHandleInsertionFragments(genome, inserts);
  const products = commonFunctionIntegrationProducts(
    fragments, null, (x, y) => recombinase.overlap(x, y) as ReturnType<AssemblyAlgorithm>);
  return recast(products.map((one) => recombinase.annotate(one)), SOURCE_KINDS.recombinase, { recombinases: recombinase });
}

/**
 * Recombinase assembly: fragments none of which is a genome, joined at the enzyme's sites.
 *
 * @param fragments - The fragments. @param recombinase - The enzyme.
 * @param circularOnly - Whether to keep only the circular products.
 * @returns The products, with the sites they now carry written on them.
 */
export function recombinaseAssembly(fragments: readonly Fragment[], recombinase: AnyRecombinase,
                                    circularOnly = false): Dseqrecord[] {
  const products = assemblyProducts(fragments, null,
                                    (x, y) => recombinase.overlap(x, y) as ReturnType<AssemblyAlgorithm>, circularOnly);
  return recast(products.map((one) => recombinase.annotate(one)), SOURCE_KINDS.recombinase, { recombinases: recombinase });
}

/**
 * CRISPR integration: homologous recombination at a break the guides make.
 *
 * The recombination itself is the homologous-recombination one; what CRISPR adds is a reason for it to
 * happen where it does. So the products are worked out first and then kept only where every guide cuts
 * inside the stretch the insert replaces — a cut outside it would be repaired some other way, and a
 * product that needs one is not a product of this reaction. The guides that did the cutting are added
 * to the product's provenance, because the plan cannot be replayed without them.
 *
 * @param genome - The genome. @param inserts - What goes into it.
 * @param guides - The guide RNAs. @param limit - How much homology an arm needs.
 * @returns The products.
 * @throws ValueError - If there are no guides, if a guide does not cut the genome at all, or if a
 *   product needs a guide that also cuts outside the repaired stretch.
 * @example
 * ```ts
 * crisprIntegration(genome, [insert], [new Primer("ttcaatgcaaacagtaatga")], 8);
 * ```
 */
export function crisprIntegration(genome: Dseqrecord, inserts: readonly Dseqrecord[],
                                  guides: readonly Primer[], limit = 40): Dseqrecord[] {
  if (guides.length === 0) throw new ValueError("At least one guide RNA is required for CRISPR integration");
  const products = homologousRecombinationIntegration(genome, inserts, limit);

  // Where each guide cuts the genome, as positions on it.
  const guideCuts: number[][] = guides.map((guide) => {
    const enzyme = new cas9(guide.seq?.toString() ?? "");
    const cuts = casCutsites(genome.dseq, enzyme);
    if (cuts.length === 0) {
      throw new ValueError(`Could not find Cas9 cutsite in the target sequence using the guide: ${guide.name}`);
    }
    return cuts.map((cut) => cut.watson);
  });

  const kept: Dseqrecord[] = [];
  for (const product of products) {
    const source = product.source as AssemblySource;
    // The insert is the second input by convention, so the first and third are the two ends of the
    // genome and the stretch between their joins is what the insert replaced. The repair runs one base
    // past the last join, since a cut position is the boundary between two bases.
    const repairStart = locationBoundaries(source.input[0]!.rightLocation!)[0];
    const repairEnd = locationBoundaries(source.input[2]!.leftLocation!)[1] + 1;
    const repair = createLocation(repairStart, repairEnd, genome.length);
    const inRepair = guideCuts.map((cuts) => cuts.filter((cut) => locationHolds(repair, cut)));
    if (!inRepair.every((cuts) => cuts.length > 0)) continue;
    const whollyInside = inRepair.map((cuts, at) => cuts.length === guideCuts[at]!.length);
    kept.push(product);
    // Only the guides that cut nowhere else are recorded as having been used.
    for (const [at, guide] of guides.entries()) {
      if (whollyInside[at]!) {
        source.input.push({ sequence: guide, reverseComplemented: null, leftLocation: null,
                            rightLocation: null, assemblyFragment: false });
      }
    }
    if (!whollyInside.every(Boolean)) {
      throw new ValueError("Some guides cut outside the repair region, please check the guides");
    }
  }
  if (kept.length !== products.length) {
    warn("Some recombination products were discarded because they had off-target cuts", "UserWarning");
  }
  return recast(kept, SOURCE_KINDS.crispr);
}

/**
 * Whether a position falls inside a stretch, as Python's `in` asks it of a location.
 *
 * @param location - The stretch, which may run through the origin. @param position - The position.
 * @returns Whether it is in there.
 */
function locationHolds(location: { parts: readonly { start: unknown; end: unknown }[] }, position: number): boolean {
  return location.parts.some((part) => position >= Number(part.start) && position < Number(part.end));
}
