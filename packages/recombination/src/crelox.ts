/**
 * Cre and its lox sites: `pydna.cre_lox`.
 *
 * Cre recombinase acts on loxP, a 34-base site made of two 13-base arms around an 8-base core. Two loxP
 * sites recombine where their cores agree, and because the arms are what Cre grips, the mutant sites
 * lox66 and lox71 — each with one arm spoiled — still recombine with a wild-type partner. Integrating
 * lox66 into lox71 leaves one wild-type site and one doubly-mutant site behind, which Cre can barely
 * grip at all; that is how an integration is made to stick.
 *
 * So the search is for a consensus of the three sites, with the core left ambiguous, and two matches
 * count as a pair only where the eight bases of their cores are the same.
 */

import { IUPACData } from "@biolibs/seq";
import { SimpleLocation } from "@biolibs/seqfeature";
import type { Location } from "@biolibs/seqfeature";
import { Dseqrecord, shiftLocation } from "@biolibs/dseqrecord";
import { computeRegexSite, dseqrecordFinditer, reverseComplementText } from "./regex.js";
import { type SequenceOverlap, annotateSite } from "./recombinase.js";

/**
 * Which ambiguity code stands for a given set of bases, the bases sorted.
 *
 * The reverse of Biopython's table, which pydna builds to work out a consensus: given the letters seen
 * at one position of several sites, which single code covers exactly those.
 */
export const ambiguousBaseCodes: Record<string, string> = (() => {
  const out: Record<string, string> = {};
  for (const [code, bases] of Object.entries(IUPACData.ambiguousDnaValues)) {
    out[[...bases].sort().join("")] = code;
  }
  // `N` is its own answer: a position where every site already has `N` stays `N`.
  out["N"] = "N";
  return out;
})();

/** The wild-type loxP site, which is what Cre acts on in nature. */
export const LOXP_SEQUENCE = "ATAACTTCGTATAGCATACATTATACGAAGTTAT";

/** The three sites Cre recognises, each with its core written as `NNNTANNN`. */
export const loxPSequences: readonly string[] = [
  // loxP itself. https://blog.addgene.org/plasmids-101-cre-lox
  "ATAACTTCGTATANNNTANNNTATACGAAGTTAT",
  // lox66, whose right arm is spoiled. PMID:12202778
  "ATAACTTCGTATANNNTANNNTATACGAACGGTA",
  // lox71, whose left arm is spoiled.
  "TACCGTTCGTATANNNTANNNTATACGAAGTTAT",
];

/**
 * One site covering all three, position by position.
 *
 * At each position the bases the three sites allow are gathered and replaced by the single code that
 * stands for them, so a match of this site is a match of any of the three — and of the doubly-mutant
 * site the three can leave behind.
 */
export const loxPConsensus: string = (() => {
  let out = "";
  for (let at = 0; at < LOXP_SEQUENCE.length; at++) {
    const letters = new Set(loxPSequences.map((site) => site[at]!));
    out += ambiguousBaseCodes[[...letters].sort().join("")]!;
  }
  return out;
})();

/** The consensus as a pattern, on each strand. */
export const loxPRegex: readonly [forward: string, reverse: string] = [
  computeRegexSite(loxPConsensus),
  computeRegexSite(reverseComplementText(loxPConsensus)),
];

/** Where the core begins inside a lox site. */
const CORE_START = 13;
/** How long the core is. */
const CORE_LENGTH = 8;

/**
 * Where two molecules can be joined by Cre.
 *
 * Every lox site on each is found, on both strands, and a pair whose cores read the same is a place the
 * two can join — over the core, which is all that is exchanged.
 *
 * @param x - The first molecule. @param y - The second.
 * @param _limit - Ignored: a lox core is eight bases, whatever is asked for.
 * @returns Where they can join, each place once.
 * @example
 * ```ts
 * creLoxPOverlap(new Dseqrecord(`cccccc${LOXP_SEQUENCE}aaaaa`), new Dseqrecord(`${LOXP_SEQUENCE}bbbbb`));
 * // [[19, 13, 8], [19, 52, 8]]
 * ```
 */
export function creLoxPOverlap(x: Dseqrecord, y: Dseqrecord, _limit: number | null = null): SequenceOverlap[] {
  const out: SequenceOverlap[] = [];
  for (const pattern of loxPRegex) {
    const onX = dseqrecordFinditer(pattern, x);
    const onY = dseqrecordFinditer(pattern, y);
    for (const matchX of onX) {
      for (const matchY of onY) {
        const coreX = matchX.text.slice(CORE_START, CORE_START + CORE_LENGTH);
        const coreY = matchY.text.slice(CORE_START, CORE_START + CORE_LENGTH);
        if (coreX === coreY) out.push([matchX.start + CORE_START, matchY.start + CORE_START, CORE_LENGTH]);
      }
    }
  }
  const seen = new Set<string>();
  return out.filter((one) => {
    const key = one.join(",");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The lox sites by name, cores left ambiguous: the three Cre acts on, and the one an integration leaves. */
export const loxPDict: Record<string, string> = {
  loxP: "ATAACTTCGTATANNNTANNNTATACGAAGTTAT",
  lox66: "ATAACTTCGTATANNNTANNNTATACGAACGGTA",
  lox71: "TACCGTTCGTATANNNTANNNTATACGAAGTTAT",
  loxP_mutant: "TACCGTTCGTATANNNTANNNTATACGAACGGTA",
};

/** A site's patterns: one for each strand, or none for the lower strand of a palindrome. */
export interface SitePatterns {
  /** The site as written. */
  forwardRegex: string;
  /** Its reverse complement, or null where that is the same site again. */
  reverseRegex: string | null;
}

/**
 * The patterns for a table of named sites.
 *
 * A palindromic site reads the same on both strands, so looking for its reverse complement would find
 * every occurrence a second time; such a site gets no reverse pattern at all.
 *
 * @param sites - The sites by name.
 * @returns Their patterns by name.
 */
export function getRegexDict(sites: Record<string, string>): Record<string, SitePatterns> {
  const out: Record<string, SitePatterns> = {};
  for (const [name, site] of Object.entries(sites)) {
    const reverse = reverseComplementText(site);
    out[name] = {
      forwardRegex: computeRegexSite(site),
      reverseRegex: site === reverse ? null : computeRegexSite(reverse),
    };
  }
  return out;
}

/**
 * Every lox site on a molecule.
 *
 * @param seq - The molecule.
 * @returns The places, by site name, only for the sites that were found.
 */
export function findLoxPSites(seq: Dseqrecord): Map<string, Location[]> {
  const out = new Map<string, Location[]>();
  const patterns = getRegexDict(loxPDict);
  for (const name of Object.keys(loxPDict)) {
    for (const which of ["forwardRegex", "reverseRegex"] as const) {
      const pattern = patterns[name]![which];
      if (pattern === null) continue;
      for (const match of dseqrecordFinditer(pattern, seq)) {
        const strand = which === "forwardRegex" ? 1 : -1;
        const location = shiftLocation(new SimpleLocation(match.start, match.end, strand), 0, seq.length);
        const found = out.get(name);
        if (found === undefined) out.set(name, [location]);
        else found.push(location);
      }
    }
  }
  return out;
}

/**
 * Write a molecule's lox sites onto it.
 *
 * Unlike a recombinase's own `annotate`, this changes the molecule it is given, as pydna's does.
 *
 * @param seq - The molecule.
 * @returns It, with a `protein_bind` feature for each site it was not already carrying.
 */
export function annotateLoxPSites(seq: Dseqrecord): Dseqrecord {
  for (const [name, locations] of findLoxPSites(seq)) {
    for (const location of locations) annotateSite(seq, location, name);
  }
  return seq;
}
