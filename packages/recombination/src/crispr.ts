/**
 * Cas9 and its guides: `pydna.crispr`.
 *
 * A CRISPR nuclease is pointed at a target by a guide RNA, whose first twenty bases — the protospacer —
 * pair with one strand of the DNA. Cas9 cuts wherever a protospacer match is followed by `NGG`, the
 * PAM, three bases downstream; the cut is blunt and falls three bases inside the match.
 *
 * pydna models the nuclease as a restriction enzyme: the same `search` method, the same `fst5`, `fst3`
 * and `size`, so that everything which already knows how to cut with an enzyme can cut with Cas9 as
 * well. This port keeps that, which is why {@link casCutsites} returns what `Dseq.getCutsites` returns.
 */

import { type CutSite, type Dseq, cutsiteIsValid } from "@biolibs/dseq";
import { Dseqrecord } from "@biolibs/dseqrecord";
import { computeRegexSite, dseqrecordFinditer } from "./regex.js";

/**
 * A CRISPR nuclease aimed at one target.
 *
 * `size`, `fst5` and `fst3` mean what they mean for a restriction enzyme in Biopython: how long the
 * recognised stretch is, and where each strand is cut inside it.
 */
export abstract class Cas {
  /** The scaffold the guide RNA carries after its protospacer. */
  static readonly scaffold: string = "ND";
  /** The PAM the nuclease needs downstream of the match, as a pattern. */
  static readonly pam: string = "ND";
  /** How many bases the protospacer is. */
  static readonly size: number = 0;
  /** Where the upper strand is cut, counted from the start of the match. */
  static readonly fst5: number = 0;
  /** Where the lower strand is cut, counted from the end of the match. */
  static readonly fst3: number = 0;

  /** The protospacer this one is aimed at, in upper case. */
  readonly protospacer: string;
  /** Protospacer and PAM together, as a pattern. */
  readonly compsite: string;

  /** @param protospacer - The guide's protospacer. */
  constructor(protospacer: string) {
    this.protospacer = protospacer.toUpperCase();
    this.compsite = computeRegexSite(`${this.protospacer}${(this.constructor as typeof Cas).pam}`);
  }

  /** The scaffold of the class this nuclease belongs to. */
  get scaffold(): string { return (this.constructor as typeof Cas).scaffold; }
  /** Its PAM. */
  get pam(): string { return (this.constructor as typeof Cas).pam; }
  /** Its protospacer length. */
  get size(): number { return (this.constructor as typeof Cas).size; }
  /** Where it cuts the upper strand. */
  get fst5(): number { return (this.constructor as typeof Cas).fst5; }
  /** Where it cuts the lower strand. */
  get fst3(): number { return (this.constructor as typeof Cas).fst3; }

  /**
   * Where this nuclease cuts a molecule, as `Bio.Restriction` reports cuts: 1-based positions of the
   * first base after the cut.
   *
   * @param dna - The molecule. @param linear - Whether to treat it as linear.
   * @returns The positions.
   */
  abstract search(dna: Dseq, linear?: boolean): number[];

  /** @returns The nuclease as pydna prints one. */
  repr(): string {
    return `${this.constructor.name}(${this.protospacer.slice(0, 3)}..${this.protospacer.slice(-3)})`;
  }

  /** @returns The guide as pydna writes it out: the protospacer and the scaffold. */
  toString(): string {
    return `>${this.constructor.name} protospacer scaffold\n${this.protospacer} ${this.scaffold}`;
  }
}

/**
 * Cas9, the nuclease of *Streptococcus pyogenes*.
 *
 * ```text
 *        fst5              --|fst3
 *        |----------------
 *                             PAM
 *   5'-NNGGAAGAGTAATACACTA-AAANGGNN-3'
 *      ||||||||||||||||||| ||||||||
 *   3'-NNCCTTCTCATTATGTGAT-TTTNCCNN-5'
 * ```
 *
 * @example
 * ```ts
 * const enzyme = new cas9("ttcaatgcaaacagtaatga");
 * casCutsites(new Dseqrecord("aaccggttcaatgcaaacagtaatgatggatgacattcaaagcac").dseq, enzyme);
 * ```
 *
 * Named as pydna names it: the class is written in lower case there, and `repr` prints the class's own
 * name, so a port that renamed it would print something else — which the recorded cases compare.
 */
export class cas9 extends Cas {
  /** The scaffold of an S. pyogenes guide RNA. */
  static override readonly scaffold = "GTTTTAGAGCTAGAAATAGCAAGTTAAAATAAGG";
  /** `NGG`, written as a pattern. */
  static override readonly pam = ".GG";
  /** Twenty bases of protospacer. */
  static override readonly size = 20;
  /** The upper strand is cut 17 bases into the match. */
  static override readonly fst5 = 17;
  /** The lower strand three bases from its end, which is the same place: a blunt cut. */
  static override readonly fst3 = -3;
  /** Blunt, which is what those two add up to. */
  static readonly ovhg = cas9.fst5 - (cas9.size + cas9.fst3);

  /** The overhang the cut leaves, which is none. */
  get ovhg(): number { return cas9.ovhg; }

  /**
   * Where Cas9 cuts, on both strands.
   *
   * A match on the lower strand is found by searching the molecule's reverse complement, and its
   * position is read back onto the upper strand. The molecule's own topology is ignored, as upstream:
   * `linear` alone decides whether a site may span the origin.
   *
   * @param dna - The molecule.
   * @param linear - Whether to treat it as linear. False also finds sites across the origin.
   * @returns The cut positions, 1-based, in the order the two strands were searched.
   * @throws TypeError - If given something that is not a sequence, as upstream does.
   */
  override search(dna: Dseq, linear = true): number[] {
    if (typeof (dna as { code?: unknown } | null)?.code !== "string") throw new TypeError("");
    const results: number[] = [];
    const query = new Dseqrecord(dna, !linear);
    for (const match of dseqrecordFinditer(this.compsite, query)) {
      results.push((match.start + cas9.fst5 + 1) % dna.length);
    }
    for (const match of dseqrecordFinditer(this.compsite, query.reverseComplement())) {
      results.push((dna.length - (match.start + cas9.fst5) + 1) % dna.length);
    }
    return results;
  }
}

/**
 * Every place a nuclease can cut a molecule, as `Dseq.getCutsites` reports them.
 *
 * This is `Dseq.get_cutsites` for a nuclease rather than a restriction enzyme: the same validity check
 * — the cut and the whole recognised stretch have to be double stranded — and the same ordering.
 *
 * @param d - The molecule. @param cas - The nuclease.
 * @returns The cuts, in order along the molecule.
 * @throws TypeError - If two cuts fall in the same place, which is where Python would compare two
 *   nucleases to break the tie and find that it cannot.
 */
export function casCutsites(d: Dseq, cas: cas9): CutSite[] {
  const cuts: CutSite[] = cas.search(d, !d.circular)
    .map((position) => ({ watson: position - 1, ovhg: cas.ovhg, enzyme: cas as unknown as CutSite["enzyme"] }))
    .filter((cut) => cutsiteIsValid(d, cut));
  const sorted = [...cuts].sort((a, b) => a.watson - b.watson || (a.ovhg ?? 0) - (b.ovhg ?? 0));
  for (let at = 1; at < sorted.length; at++) {
    if (sorted[at]!.watson === sorted[at - 1]!.watson && sorted[at]!.ovhg === sorted[at - 1]!.ovhg) {
      throw new TypeError(`'<' not supported between instances of '${cas.constructor.name}' and '${cas.constructor.name}'`);
    }
  }
  return sorted;
}

/**
 * The protospacers a guide construct carries.
 *
 * A plasmid expressing a guide holds the protospacer immediately before the scaffold, so the scaffold
 * is what the search anchors on; both strands are read, since the construct may be either way round,
 * and a circular construct is read past its origin so that a guide spanning it is still found.
 *
 * @param guideConstruct - The construct.
 * @param cas - Which nuclease's guides to look for; Cas9 by default.
 * @returns The protospacers, those on the upper strand first.
 * @example
 * ```ts
 * protospacer(new Dseqrecord("acgt".repeat(5) + cas9.scaffold));   // ["ACGTACGTACGTACGTACGT"]
 * ```
 */
export function protospacer(guideConstruct: Dseqrecord, cas: typeof cas9 = cas9): string[] {
  let construct = guideConstruct;
  if (construct.circular) {
    const total = cas.size + cas.scaffold.length;
    construct = construct.slice().add(construct.slice(null, total - 1));
  }
  const out: string[] = [];
  const pattern = new RegExp(`(?<ps>.{${cas.size}})(?:${cas.scaffold})`, "g");
  for (const strand of [construct.dseq.watson.toUpperCase(), construct.dseq.crick.toUpperCase()]) {
    for (const match of strand.matchAll(pattern)) out.push(match.groups!["ps"]!);
  }
  return out;
}
