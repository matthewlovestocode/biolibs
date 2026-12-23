/**
 * Recognition sites as patterns: `pydna.sequence_regex`.
 *
 * A recombinase site is written with IUPAC ambiguity codes — `N` for any base, `W` for A or T, and so
 * on — so finding one means matching a pattern rather than a string. These two functions are how every
 * site search in this package starts: one turns a site into a pattern, the other runs that pattern over
 * a molecule, round the origin if the molecule is a circle.
 */

import { IUPACData, Seq } from "@biolibs/seq";
import type { Dseqrecord } from "@biolibs/dseqrecord";

/**
 * The ambiguity codes, without the four plain bases.
 *
 * pydna deletes `A`, `C`, `G` and `T` from Biopython's table before substituting, so that a site's own
 * bases are left alone and only the ambiguous letters become character classes.
 */
const AMBIGUOUS_ONLY: Record<string, string> = Object.fromEntries(
  Object.entries(IUPACData.ambiguousDnaValues).filter(([code]) => !"ACGT".includes(code)));

/** What `computeRegexSite` puts in front of every pattern: Python's inline flag for a case-insensitive match. */
const IGNORE_CASE = "(?i)";

/**
 * A site as a regular expression.
 *
 * The site is upper-cased, every ambiguity code is replaced by the bases it stands for as a character
 * class, and the whole is marked case-insensitive. The marker is Python's inline `(?i)`, which is part
 * of the string pydna returns and so part of what a port has to return; {@link dseqrecordFinditer}
 * takes it off again and asks for the same thing in JavaScript's own way.
 *
 * Only codes that stand for more than one base are substituted, so a site written with `A` keeps its
 * `A`. The replacements never introduce a letter that is itself a code, so the order of the table makes
 * no difference to the answer.
 *
 * @param site - The site, with or without ambiguity codes, in either case.
 * @returns The pattern.
 * @example
 * ```ts
 * computeRegexSite("ATAACTTCGTATANNN");   // "(?i)ATAACTTCGTATA[GATC][GATC][GATC]"
 * ```
 */
export function computeRegexSite(site: string): string {
  let pattern = site.toUpperCase();
  for (const [code, bases] of Object.entries(AMBIGUOUS_ONLY)) {
    if (bases.length > 1) pattern = pattern.split(code).join(`[${bases}]`);
  }
  return `${IGNORE_CASE}${pattern}`;
}

/** One match of a site on a molecule: where it starts, where it ends, and the bases it matched. */
export interface SiteMatch {
  /** Where the match starts, which may be at or past the origin of a circle. */
  start: number;
  /** Where it ends, which for a circular molecule may be past its length. */
  end: number;
  /** The bases matched, as they are written in the molecule. */
  text: string;
}

/**
 * Every match of a pattern on a molecule.
 *
 * A circular molecule is searched over its sequence written twice, so that a site spanning the origin
 * is found; a match that starts past the end of the molecule is the same site found a second time and
 * is dropped. Matches do not overlap: as in Python, the search carries on from the end of each one.
 *
 * @param pattern - A pattern, as {@link computeRegexSite} returns one.
 * @param seq - The molecule to search.
 * @returns The matches, in the order they were found.
 */
export function dseqrecordFinditer(pattern: string, seq: Dseqrecord): SiteMatch[] {
  const text = seq.seq?.toString() ?? "";
  const query = seq.circular ? text + text : text;
  const source = pattern.startsWith(IGNORE_CASE) ? pattern.slice(IGNORE_CASE.length) : pattern;
  const out: SiteMatch[] = [];
  for (const match of query.matchAll(new RegExp(source, "gi"))) {
    if (match.index > seq.length) continue;
    out.push({ start: match.index, end: match.index + match[0].length, text: match[0] });
  }
  return out;
}

/**
 * A stretch of DNA read the other way round.
 *
 * Biopython maps the ambiguity codes too — `W` (A or T) stays `W`, `M` (A or C) becomes `K` (G or T) —
 * which is what makes it right for a site written with them, and it keeps each letter's case.
 *
 * @param text - Bases, in either case.
 * @returns Their reverse complement.
 */
export function reverseComplementText(text: string): string {
  return new Seq(text).reverseComplement().toString();
}
