/**
 * `Bio.SearchIO.HSP`: a high-scoring pair — one region of a query that a search tool found to resemble one
 * region of a hit — as a list of the fragments it is made of.
 *
 * What an HSP has of its own are the tool's statistics for the match: an e-value, a bit score, whatever the
 * tool reports, attached by the reader as plain properties. Sequences and coordinates belong to the fragments,
 * and the HSP answers for them: for its one fragment when there is one, and across all of them otherwise.
 */
import type { MultipleSeqAlignment } from "@biolibs/align";
import { AttributeError, ValueError, pyPercent, pyRepr, warn } from "@biolibs/core";
import type { PySlice } from "@biolibs/seq";
import type { SeqFeature } from "@biolibs/seqfeature";
import type { SeqRecord } from "@biolibs/seqrecord";
import { at, getattrStr, isSlice, sliceList } from "./base.js";
import { BaseHSP, HSPFragment, type SeqType, type Strand } from "./fragment.js";

type Coord = number | null;
type Range = [Coord, Coord];

/** Python's `min` or `max` of a list that may hold `None`, which it cannot compare with a number. */
function extreme(values: Coord[], pick: (...xs: number[]) => number): Coord {
  if (values.length === 0) throw new ValueError(`${pick === Math.min ? "min" : "max"}() iterable argument is empty`);
  if (values.length > 1 && values.includes(null)) throw new TypeError("'<' not supported between instances of 'NoneType' and 'int'");
  return values[0] === null ? null : pick(...(values as number[]));
}

/**
 * Mirrors `Bio.SearchIO.HSP`.
 *
 * @example
 * ```ts
 * const hsp = new HSP([new HSPFragment("hit1", "query1", "ACGT", "ACGT")]);
 * hsp.evalue = 1e-20;      // a statistic, as a reader would attach it
 * hsp.hitId;               // "hit1"
 * hsp.length;              // 1 fragment
 * ```
 */
export class HSP extends BaseHSP {
  /** Where the HSP came in the tool's output, counting from zero; -1 when that is not known. */
  outputIndex: number;
  private _items: HSPFragment[] = [];

  /**
   * @param fragments - The fragments, which must agree on the query, the hit and the molecule type.
   * @param outputIndex - Where the HSP came in the tool's output.
   * @throws ValueError for no fragments, or fragments that disagree.
   * @throws TypeError for something that is not a fragment.
   */
  constructor(fragments: readonly HSPFragment[] = [], outputIndex = -1) {
    super();
    if (fragments.length === 0) throw new ValueError("HSP objects must have at least one HSPFragment object.");
    const attrs: [string, (f: HSPFragment) => unknown][] = [["query_id", (f) => f.queryId], ["query_description", (f) => f.queryDescription], ["hit_id", (f) => f.hitId],
      ["hit_description", (f) => f.hitDescription], ["molecule_type", (f) => f.moleculeType]];
    for (const [attr, read] of attrs) {
      if (new Set(fragments.map(read)).size !== 1) throw new ValueError(`HSP object can not contain fragments with more than one ${attr}.`);
    }
    this.outputIndex = outputIndex;
    for (const fragment of fragments) {
      this.validateFragment(fragment);
      this._items.push(fragment);
    }
  }

  protected override nonStickyAttrs(): readonly string[] {
    return ["_items"];
  }

  protected headerStrands(): [unknown, unknown] {
    // With several fragments there is no one strand, and the first fragment's is printed.
    return this._items.length > 1 ? [this.queryStrandAll[0], this.hitStrandAll[0]] : [this.queryStrand, this.hitStrand];
  }

  /** @returns Python's `repr`. */
  repr(): string {
    return `HSP(hit_id=${pyRepr(this.hitId)}, query_id=${pyRepr(this.queryId)}, ${this.length} fragments)`;
  }

  /** @returns The fragments, in order. */
  [Symbol.iterator](): IterableIterator<HSPFragment> {
    return this._items[Symbol.iterator]();
  }

  /**
   * Python's `fragment in hsp`.
   *
   * @param fragment - A fragment.
   * @returns Whether the HSP holds it.
   */
  has(fragment: unknown): boolean {
    return this._items.includes(fragment as HSPFragment);
  }

  /** How many fragments the HSP has: Python's `len(hsp)`. */
  get length(): number {
    return this._items.length;
  }

  /** @returns Python's `str`: the header, the statistics, and the alignment or a table of the fragments. */
  toString(): string {
    const lines: string[] = [];
    const evalue = getattrStr(() => this.evalue, "%.2g");
    const bitscore = getattrStr(() => this.bitscore, "%.2f");
    lines.push(`Quick stats: evalue ${evalue}; bitscore ${bitscore}`);
    if (this._items.length === 1) return [this.strHspHeader(), lines.join("\n"), this._items[0]!.strAln()].join("\n");
    const rule = ["-".repeat(3), "-".repeat(14), "-".repeat(22), "-".repeat(22)];
    lines.push(pyPercent("  Fragments: %s  %s  %s  %s", ...rule));
    const pattern = "%16s  %14s  %22s  %22s";
    lines.push(pyPercent(pattern, "#", "Span", "Query range", "Hit range"));
    lines.push(pyPercent(pattern, ...rule));
    this._items.forEach((block, idx) => {
      const range = (start: string, end: string) => {
        const text = `[${start}:${end}]`;
        return text.length > 22 ? text.slice(0, 20) + "~]" : text;
      };
      lines.push(pyPercent(pattern, String(idx), getattrStr(() => block.alnSpan), range(getattrStr(() => block.queryStart), getattrStr(() => block.queryEnd)),
        range(getattrStr(() => block.hitStart), getattrStr(() => block.hitEnd))));
    });
    return this.strHspHeader() + "\n" + lines.join("\n");
  }

  /**
   * Python's `hsp[index]`: a fragment by position, or an HSP of some of the fragments by slice.
   *
   * @param index - A position (negative counts from the end) or a slice.
   * @returns The fragment, or the new HSP.
   */
  get(index: number): HSPFragment;
  get(index: PySlice): HSP;
  get(index: number | PySlice): HSPFragment | HSP {
    if (isSlice(index)) {
      const obj = new HSP(sliceList(this._items, index));
      this.transferAttrs(obj);
      return obj;
    }
    return at(this._items, index);
  }

  /**
   * Python's `hsp[index] = fragment`.
   *
   * @param index - The position to replace.
   * @param fragment - The fragment to put there.
   */
  set(index: number, fragment: HSPFragment): void {
    this.validateFragment(fragment);
    at(this._items, index, "list assignment index out of range");
    this._items[index < 0 ? index + this._items.length : index] = fragment;
  }

  /**
   * Python's `del hsp[index]`.
   *
   * @param index - The position to remove.
   */
  delete(index: number): void {
    at(this._items, index, "list assignment index out of range");
    this._items.splice(index < 0 ? index + this._items.length : index, 1);
  }

  /** Check that a fragment belongs with the ones already here. */
  private validateFragment(fragment: unknown): asserts fragment is HSPFragment {
    if (!(fragment instanceof HSPFragment)) throw new TypeError("HSP objects can only contain HSPFragment objects.");
    if (this._items.length === 0) return;
    // Biopython words the first two complaints with attributes an HSP does not have, and so never gets to make them.
    if (fragment.hitId !== this.hitId) throw new AttributeError("'HSP' object has no attribute 'id'");
    if (fragment.hitDescription !== this.hitDescription) throw new AttributeError("'HSP' object has no attribute 'description'");
    if (fragment.queryId !== this.queryId) throw new ValueError(`Expected HSPFragment with query ID ${pyRepr(this.queryId)}, found ${pyRepr(fragment.queryId)} instead.`);
    if (fragment.queryDescription !== this.queryDescription) {
      throw new ValueError(`Expected HSP with query description ${pyRepr(this.queryDescription)}, found ${pyRepr(fragment.queryDescription)} instead.`);
    }
  }

  /** The total number of columns in all the fragments. */
  get alnSpan(): number {
    return this._items.reduce((sum, fragment) => sum + fragment.alnSpan, 0);
  }

  /** One coordinate of every fragment, with a warning if any of them is unknown. */
  private coords(seqType: SeqType, coordType: "start" | "end"): Coord[] {
    const coords = this._items.map((f) => (seqType === "hit" ? (coordType === "start" ? f.hitStart : f.hitEnd) : coordType === "start" ? f.queryStart : f.queryEnd));
    if (coords.includes(null)) warn(`'None' exist in ${seqType}_${coordType} coordinates; ignored`, "BiopythonWarning");
    return coords;
  }

  /** The smallest start of all the hit fragments. */
  get hitStart(): Coord { return extreme(this.coords("hit", "start"), Math.min); }
  /** The smallest start of all the query fragments. */
  get queryStart(): Coord { return extreme(this.coords("query", "start"), Math.min); }
  /** The largest end of all the hit fragments. */
  get hitEnd(): Coord { return extreme(this.coords("hit", "end"), Math.max); }
  /** The largest end of all the query fragments. */
  get queryEnd(): Coord { return extreme(this.coords("query", "end"), Math.max); }

  /** How many residues of the hit the HSP covers, gaps between fragments included; null if an end is unknown. */
  get hitSpan(): Coord {
    return HSP.span(() => this.hitEnd, () => this.hitStart);
  }

  /** How many residues of the query the HSP covers; null if an end is unknown. */
  get querySpan(): Coord {
    return HSP.span(() => this.queryEnd, () => this.queryStart);
  }

  /** An end less a start, or null where Python could not do the sum: an unknown end, or ends it could not compare. */
  private static span(readEnd: () => Coord, readStart: () => Coord): Coord {
    try {
      const end = readEnd();
      const start = readStart();
      return end === null || start === null ? null : end - start;
    } catch (e) {
      if (e instanceof TypeError) return null;
      throw e;
    }
  }

  /** The hit's start and end, as a pair. */
  get hitRange(): Range { return [this.hitStart, this.hitEnd]; }
  /** The query's start and end, as a pair. */
  get queryRange(): Range { return [this.queryStart, this.queryEnd]; }

  /** The stretches between one fragment and the next, on one of the sequences. */
  private interRanges(seqType: SeqType): [number, number][] {
    const strand = (seqType === "hit" ? this.hitStrandAll : this.queryStrandAll)[0];
    const coords = (seqType === "hit" ? this.hitRangeAll : this.queryRangeAll) as [number, number][];
    const [startOf, endOf] = strand === -1 ? [Math.min, Math.max] : [Math.max, Math.min];
    const out: [number, number][] = [];
    for (let idx = 0; idx < coords.length - 1; idx++) {
      if ([...coords[idx]!, ...coords[idx + 1]!].some((c) => c === null)) throw new TypeError("'>' not supported between instances of 'NoneType' and 'NoneType'");
      const start = startOf(...coords[idx]!);
      const end = endOf(...coords[idx + 1]!);
      out.push([Math.min(start, end), Math.max(start, end)]);
    }
    return out;
  }

  /** The stretches of the hit that lie between fragments: introns, in a spliced alignment. */
  get hitInterRanges(): [number, number][] { return this.interRanges("hit"); }
  /** The stretches of the query that lie between fragments. */
  get queryInterRanges(): [number, number][] { return this.interRanges("query"); }
  /** The lengths of the stretches of the hit between fragments. */
  get hitInterSpans(): number[] { return this.hitInterRanges.map(([start, end]) => end - start); }
  /** The lengths of the stretches of the query between fragments. */
  get queryInterSpans(): number[] { return this.queryInterRanges.map(([start, end]) => end - start); }
  /** Whether the HSP has more than one fragment. */
  get isFragmented(): boolean { return this._items.length > 1; }

  /** The first fragment, which answers for what every fragment shares. */
  private first(): HSPFragment {
    return at(this._items, 0);
  }

  /** The only fragment, for what has no meaning across several. */
  private single(): HSPFragment {
    if (this._items.length > 1) throw new ValueError("More than one HSPFragment objects found in HSP");
    return at(this._items, 0);
  }

  /** The hit's description. Setting it sets every fragment's. */
  get hitDescription(): string | null { return this.first().hitDescription; }
  set hitDescription(value: string | null) { for (const item of this._items) item.hitDescription = value; }
  /** The query's description. Setting it sets every fragment's. */
  get queryDescription(): string | null { return this.first().queryDescription; }
  set queryDescription(value: string | null) { for (const item of this._items) item.queryDescription = value; }
  /** The hit's id. Setting it sets every fragment's. */
  get hitId(): string | null { return this.first().hitId; }
  set hitId(value: string | null) { for (const item of this._items) item.hitId = value; }
  /** The query's id. Setting it sets every fragment's. */
  get queryId(): string | null { return this.first().queryId; }
  set queryId(value: string | null) { for (const item of this._items) item.queryId = value; }
  /** The kind of molecule. Setting it sets every fragment's. */
  get moleculeType(): string | null { return this.first().moleculeType; }
  set moleculeType(value: string | null) { for (const item of this._items) item.moleculeType = value; }

  /** The only fragment. @throws ValueError if there are several. */
  get fragment(): HSPFragment { return this.single(); }
  /** The hit's aligned sequence, for an HSP of one fragment. */
  get hit(): SeqRecord | null { return this.single().hit; }
  /** The query's aligned sequence, for an HSP of one fragment. */
  get query(): SeqRecord | null { return this.single().query; }
  /** The alignment, for an HSP of one fragment. */
  get aln(): MultipleSeqAlignment | null { return this.single().aln; }
  /** The alignment's annotations, for an HSP of one fragment. */
  get alnAnnotation(): Map<string, unknown> { return this.single().alnAnnotation; }
  /** The hit's features, for an HSP of one fragment. */
  get hitFeatures(): SeqFeature[] { return this.single().hitFeatures; }
  /** The query's features, for an HSP of one fragment. */
  get queryFeatures(): SeqFeature[] { return this.single().queryFeatures; }
  /** The hit's strand, for an HSP of one fragment. */
  get hitStrand(): Strand { return this.single().hitStrand; }
  /** The query's strand, for an HSP of one fragment. */
  get queryStrand(): Strand { return this.single().queryStrand; }
  /** The hit's reading frame, for an HSP of one fragment. */
  get hitFrame(): number | null { return this.single().hitFrame; }
  /** The query's reading frame, for an HSP of one fragment. */
  get queryFrame(): number | null { return this.single().queryFrame; }

  /** Every fragment: the list itself. */
  get fragments(): HSPFragment[] { return this._items; }
  /** Every fragment's hit sequence. */
  get hitAll(): (SeqRecord | null)[] { return this._items.map((f) => f.hit); }
  /** Every fragment's query sequence. */
  get queryAll(): (SeqRecord | null)[] { return this._items.map((f) => f.query); }
  /** Every fragment's alignment. */
  get alnAll(): (MultipleSeqAlignment | null)[] { return this._items.map((f) => f.aln); }
  /** Every fragment's alignment annotations. */
  get alnAnnotationAll(): Map<string, unknown>[] { return this._items.map((f) => f.alnAnnotation); }
  /** Every fragment's hit features. */
  get hitFeaturesAll(): SeqFeature[][] { return this._items.map((f) => f.hitFeatures); }
  /** Every fragment's query features. */
  get queryFeaturesAll(): SeqFeature[][] { return this._items.map((f) => f.queryFeatures); }
  /** Every fragment's hit strand. */
  get hitStrandAll(): Strand[] { return this._items.map((f) => f.hitStrand); }
  /** Every fragment's query strand. */
  get queryStrandAll(): Strand[] { return this._items.map((f) => f.queryStrand); }
  /** Every fragment's hit reading frame. */
  get hitFrameAll(): Coord[] { return this._items.map((f) => f.hitFrame); }
  /** Every fragment's query reading frame. */
  get queryFrameAll(): Coord[] { return this._items.map((f) => f.queryFrame); }
  /** Every fragment's hit start. */
  get hitStartAll(): Coord[] { return this._items.map((f) => f.hitStart); }
  /** Every fragment's query start. */
  get queryStartAll(): Coord[] { return this._items.map((f) => f.queryStart); }
  /** Every fragment's hit end. */
  get hitEndAll(): Coord[] { return this._items.map((f) => f.hitEnd); }
  /** Every fragment's query end. */
  get queryEndAll(): Coord[] { return this._items.map((f) => f.queryEnd); }
  /** Every fragment's hit span. */
  get hitSpanAll(): Coord[] { return this._items.map((f) => f.hitSpan); }
  /** Every fragment's query span. */
  get querySpanAll(): Coord[] { return this._items.map((f) => f.querySpan); }
  /** Every fragment's hit start and end. */
  get hitRangeAll(): Range[] { return this._items.map((f) => f.hitRange); }
  /** Every fragment's query start and end. */
  get queryRangeAll(): Range[] { return this._items.map((f) => f.queryRange); }
}
