/**
 * A recombinase, as `pydna.recombinase` defines one: two recognition sites that share a core.
 *
 * A site-specific recombinase — a phage integrase such as phiC31 or Bxb1, Cre acting on lox sites, the
 * Gateway clonase acting on att sites — cuts two sites and swaps the DNA between them. Each site is
 * written as a string whose **lowercase** middle is the core the two sites share; the upper-case parts
 * on either side are the arms the enzyme recognises but which are not themselves exchanged. Two sites
 * recombine only where their cores agree, which is why the core is what an assembly joins at.
 *
 * The one thing the assembly engine needs is {@link Recombinase.overlap}: given two molecules, where
 * could they join? That makes a recombinase an assembly algorithm like any other, so the engine needs
 * to know nothing about recombination to use one.
 */

import { ValueError } from "@biolibs/core";
import { SeqFeature, SimpleLocation } from "@biolibs/seqfeature";
import type { Location } from "@biolibs/seqfeature";
import { Dseqrecord, shiftLocation } from "@biolibs/dseqrecord";
import { computeRegexSite, dseqrecordFinditer, reverseComplementText as reverseComplement } from "./regex.js";

/**
 * Where two molecules can join: the position on each, and how many bases they share.
 *
 * pydna's own `SequenceOverlap`, which is what every assembly algorithm returns.
 */
export type SequenceOverlap = readonly [startX: number, startY: number, length: number];

/**
 * Where the shared core sits inside a site, and how long it is.
 *
 * @param site - A site: upper-case arm, lower-case core, upper-case arm.
 * @returns The core's offset and its length.
 * @throws ValueError - If the site is not written that way, including if it has no core at all.
 */
export function homologyOffsetAndLength(site: string): [offset: number, length: number] {
  if (!/^[A-Z]+[a-z]+[A-Z]+$/.test(site)) {
    throw new ValueError("Recombinase recognition site is not in the expected format."
      + "Expected format: [A-Z]+[a-z]+[A-Z]+, e.g. 'ATGCCCTAAaaTT'");
  }
  const core = /[a-z]+/.exec(site)!;
  return [core.index, core[0].length];
}

/** One way round a pair of sites can be looked for: a pattern for each, and where each one's core sits. */
type SiteConfig = readonly [patternX: string, patternY: string, offsetX: number, offsetY: number];

/**
 * A recombinase: the pair of sites it acts on, and what it can do with them.
 *
 * @example
 * ```ts
 * const rec = new Recombinase("ATGCCCTAAaaTT", "AAaaTTTTTTTCCCT");
 * rec.overlap(new Dseqrecord("aaaATGCCCTAAaaTTtt"), new Dseqrecord("tataAAaaTTTTTTTCCCTaaa"));
 * // [[12, 6, 2]] — the shared `aa`, on each molecule
 * ```
 */
export class Recombinase {
  /** The first site. */
  readonly site1: string;
  /** The second site. */
  readonly site2: string;
  /** What to label the first site, where sites are written onto a molecule. */
  readonly site1Name: string;
  /** What to label the second. */
  readonly site2Name: string;
  /** The recombinase's own name, which only a cloning plan uses. */
  readonly name: string;
  /** How many bases the two sites share. */
  private readonly homologyLength: number;
  /** The four ways round the pair can be looked for: either site first, on either strand. */
  private readonly configs: readonly SiteConfig[];

  /**
   * @param site1 - The first site, its core in lower case.
   * @param site2 - The second, with the same core.
   * @param site1Name - What to call the first. @param site2Name - What to call the second.
   * @param name - The recombinase's own name.
   * @throws ValueError - If either site is malformed, or the two cores differ.
   */
  constructor(site1: string, site2: string, site1Name = "site1", site2Name = "site2", name = "") {
    this.site1 = site1;
    this.site2 = site2;
    this.site1Name = site1Name;
    this.site2Name = site2Name;
    this.name = name;

    const [offset1, length1] = homologyOffsetAndLength(site1);
    const [offset2, length2] = homologyOffsetAndLength(site2);
    const core1 = site1.slice(offset1, offset1 + length1);
    const core2 = site2.slice(offset2, offset2 + length2);
    if (core1 !== core2) {
      throw new ValueError("Recombinase recognition sites do not have matching homology cores."
        + `Expected ${core1} == ${core2}`);
    }
    this.homologyLength = length1;

    const rc1 = reverseComplement(site1);
    const rc2 = reverseComplement(site2);
    const [offset1Reverse] = homologyOffsetAndLength(rc1);
    const [offset2Reverse] = homologyOffsetAndLength(rc2);
    const site1Forward = computeRegexSite(site1);
    const site1Reverse = computeRegexSite(rc1);
    const site2Forward = computeRegexSite(site2);
    const site2Reverse = computeRegexSite(rc2);
    this.configs = [
      [site1Forward, site2Forward, offset1, offset2],
      [site1Reverse, site2Reverse, offset1Reverse, offset2Reverse],
      [site2Forward, site1Forward, offset2, offset1],
      [site2Reverse, site1Reverse, offset2Reverse, offset1Reverse],
    ];
  }

  /** @returns The recombinase as pydna prints one. */
  repr(): string {
    return `Recombinase(site1=${this.site1}, site2=${this.site2}, site1_name=${this.site1Name}, site2_name=${this.site2Name})`;
  }

  /** @returns The recombinase as pydna prints one. */
  toString(): string { return this.repr(); }

  /**
   * The recombinase that undoes this one.
   *
   * Recombination leaves two new sites behind: the first site's left arm with the second's right arm,
   * and the other way about. A recombinase built from those two sites turns the product back into the
   * molecules it was made from — which is what makes integration reversible.
   *
   * The att sites of Gateway are named so that the reverse of a B×P reaction is an L×R one, and pydna
   * fills those names in when neither has been asked for; any other pair keeps the default names.
   *
   * @param site12Name - What to call the first new site.
   * @param site21Name - What to call the other.
   * @returns The reverse recombinase.
   * @example
   * ```ts
   * new Recombinase("ATGCCCTAAaaTT", "AAaaTTTTTTTCCCT").getReverseRecombinase().site1;
   * // "ATGCCCTAAaaTTTTTTTCCCT"
   * ```
   */
  getReverseRecombinase(site12Name = "site12", site21Name = "site21"): Recombinase {
    const [, , offset1, offset2] = this.configs[0]!;
    const site12 = this.site1.slice(0, offset1 + this.homologyLength) + this.site2.slice(offset2 + this.homologyLength);
    const site21 = this.site2.slice(0, offset2 + this.homologyLength) + this.site1.slice(offset1 + this.homologyLength);
    let first = site12Name;
    let second = site21Name;
    if (site12Name === "site12" && site21Name === "site21") {
      const pairs: Record<string, [string, string]> = {
        "attB|attP": ["attR", "attL"], "attP|attB": ["attL", "attR"],
        "attL|attR": ["attP", "attB"], "attR|attL": ["attB", "attP"],
      };
      const found = pairs[`${this.site1Name}|${this.site2Name}`];
      if (found !== undefined) [first, second] = found;
    }
    return new Recombinase(site12, site21, first, second);
  }

  /**
   * Where two molecules can be joined by this recombinase.
   *
   * Either site may be on either molecule and on either strand, so all four ways round are looked for,
   * and every pair of matches is a place the two could join: the core on each, as long as the core.
   * A match on a circle may begin before the origin and have its core past it, so the position is
   * taken round the molecule's length.
   *
   * @param seqx - The first molecule. @param seqy - The second.
   * @param _limit - Ignored: a recombinase site is as long as it is. Present because every assembly
   *   algorithm is asked for one.
   * @returns Where they can join, each place once, in the order found.
   */
  overlap(seqx: Dseqrecord, seqy: Dseqrecord, _limit: number | null = null): SequenceOverlap[] {
    const matches: SequenceOverlap[] = [];
    for (const [patternX, patternY, offsetX, offsetY] of this.configs) {
      const onX = dseqrecordFinditer(patternX, seqx);
      if (onX.length === 0) continue;
      const onY = dseqrecordFinditer(patternY, seqy);
      if (onY.length === 0) continue;
      for (const matchX of onX) {
        for (const matchY of onY) {
          matches.push([(matchX.start + offsetX) % seqx.length, (matchY.start + offsetY) % seqy.length,
                        this.homologyLength]);
        }
      }
    }
    const seen = new Set<string>();
    const unique: SequenceOverlap[] = [];
    for (const match of matches) {
      const key = match.join(",");
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(match);
    }
    return unique;
  }

  /**
   * Every place either site occurs on a molecule.
   *
   * @param seq - The molecule.
   * @returns The places, by site name; a site found on the lower strand is reported on that strand.
   */
  find(seq: Dseqrecord): Map<string, Location[]> {
    const out = new Map<string, Location[]>();
    for (const [name, site] of [[this.site1Name, this.site1], [this.site2Name, this.site2]] as const) {
      const forward = computeRegexSite(site);
      const reverse = computeRegexSite(reverseComplement(site));
      for (const [pattern, strand] of [[forward, 1], [reverse, -1]] as const) {
        for (const match of dseqrecordFinditer(pattern, seq)) {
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
   * A copy of a molecule with its sites written on it.
   *
   * @param seq - The molecule.
   * @returns The copy, with a `protein_bind` feature for each site it was not already carrying.
   */
  annotate(seq: Dseqrecord): Dseqrecord {
    const out = copyRecord(seq);
    for (const [name, locations] of this.find(out)) {
      for (const location of locations) annotateSite(out, location, name);
    }
    return out;
  }

  /** @returns This recombinase as a cloning plan records it. */
  toOpenCloningModel(): RecombinaseModel[] {
    return [{ name: this.name, site1: this.site1, site2: this.site2,
              site1_name: this.site1Name, site2_name: this.site2Name }];
  }
}

/**
 * A recombinase as the OpenCloning data model writes one down.
 *
 * A cloning plan that used a recombinase has to say which recombinase, and these five fields are what
 * it says: the two sites, what each is called, and the enzyme's own name.
 */
export interface RecombinaseModel {
  /** The recombinase's name. */
  name: string;
  /** The first site. */
  site1: string;
  /** The second. */
  site2: string;
  /** What the first is called. */
  site1_name: string;
  /** What the second is called. */
  site2_name: string;
}

/**
 * Several recombinases taken together, which answer as one does.
 *
 * Gateway is the reason this exists: a B×P reaction can act on any of five numbered att pairs, and what
 * the user means by "a Gateway reaction" is all of them at once.
 *
 * @example
 * ```ts
 * const collection = new RecombinaseCollection([new Recombinase("AAaaTTC", "CCaaTTC")]);
 * collection.overlap(x, y);
 * ```
 */
export class RecombinaseCollection {
  /** The recombinases, in the order they were given. */
  readonly recombinases: readonly Recombinase[];

  /** @param recombinases - The recombinases. @throws ValueError - If the list is empty or holds anything else. */
  constructor(recombinases: readonly Recombinase[]) {
    if (!Array.isArray(recombinases) || !recombinases.every((one) => one instanceof Recombinase)) {
      throw new ValueError("recombinases must be a list of Recombinase objects");
    }
    if (recombinases.length === 0) throw new ValueError("recombinases must be a non-empty list");
    this.recombinases = recombinases;
  }

  /**
   * @param seqx - The first molecule. @param seqy - The second. @param _limit - Ignored.
   * @returns Where any of them could join the two, each recombinase's answers in turn.
   */
  overlap(seqx: Dseqrecord, seqy: Dseqrecord, _limit: number | null = null): SequenceOverlap[] {
    return this.recombinases.flatMap((one) => one.overlap(seqx, seqy));
  }

  /** @param seq - A molecule. @returns Every site any of them recognises, by name. */
  find(seq: Dseqrecord): Map<string, Location[]> {
    const out = new Map<string, Location[]>();
    for (const recombinase of this.recombinases) {
      for (const [name, locations] of recombinase.find(seq)) {
        const found = out.get(name);
        if (found === undefined) out.set(name, [...locations]);
        else found.push(...locations);
      }
    }
    return out;
  }

  /**
   * @param seq - A molecule.
   * @returns A copy with every site any of them recognises written on it.
   */
  annotate(seq: Dseqrecord): Dseqrecord {
    let out = seq;
    for (const recombinase of this.recombinases) out = recombinase.annotate(out);
    return out;
  }

  /** @returns Every one of them as a cloning plan records it, in order. */
  toOpenCloningModel(): RecombinaseModel[] {
    return this.recombinases.flatMap((one) => one.toOpenCloningModel());
  }
}

/**
 * Write one site onto a molecule, unless it is already there.
 *
 * @param seq - The molecule, changed in place.
 * @param location - Where the site is. @param name - What to call it.
 */
export function annotateSite(seq: Dseqrecord, location: Location, name: string): void {
  const already = seq.features.some((feature) =>
    String(feature.location) === String(location) && feature.type === "protein_bind"
    && JSON.stringify(feature.qualifiers.get("label") ?? []) === JSON.stringify([name]));
  if (already) return;
  seq.features.push(new SeqFeature(location as SimpleLocation, "protein_bind", "<unknown id>",
                                   new Map<string, unknown>([["label", [name]]])));
}

/**
 * A molecule copied as deeply as Python's `copy.deepcopy` copies one.
 *
 * Annotating appends to the copy's features, so the copy needs its own list and its own features: the
 * shallow copy a record makes of itself shares both with the original.
 *
 * @param seq - The molecule.
 * @returns The copy.
 */
export function copyRecord(seq: Dseqrecord): Dseqrecord {
  const out = new Dseqrecord(seq.dseq, null, seq.n);
  out.id = seq.id;
  out.name = seq.name;
  out.description = seq.description;
  out.dbxrefs = [...seq.dbxrefs];
  out.annotations = new Map(seq.annotations);
  out.features = seq.features.map((feature) =>
    new SeqFeature(feature.location as SimpleLocation, feature.type, feature.id, new Map(feature.qualifiers)));
  // Where the molecule came from is copied too — a product annotated with its new sites is still that
  // product. The copy keeps its class, so the reaction can recast it afterwards, and gets its own list
  // of inputs, which a CRISPR reaction appends the guides to.
  const source = (seq as { source?: unknown }).source;
  if (source !== null && typeof source === "object") {
    const input = (source as { input?: unknown[] }).input;
    (out as { source?: unknown }).source = Object.assign(
      Object.create(Object.getPrototypeOf(source) as object) as object, source,
      input === undefined ? {} : { input: [...input] });
  }
  return out;
}
