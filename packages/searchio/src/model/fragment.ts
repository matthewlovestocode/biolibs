/**
 * `Bio.SearchIO.HSPFragment`: one unbroken stretch of a query lined up against one unbroken stretch of a hit.
 *
 * Most search tools report an alignment as a single block, and then an HSP has one fragment. A tool that aligns
 * across introns, or reports the blocks of a spliced alignment separately, gives an HSP several. The fragment is
 * where the sequences and the coordinates live.
 */
import { MultipleSeqAlignment } from "@biolibs/align";
import { AssertionError, AttributeError, ValueError, pyPercent, pyRepr } from "@biolibs/core";
import { type PySlice, Seq } from "@biolibs/seq";
import type { SeqFeature } from "@biolibs/seqfeature";
import { SeqRecord } from "@biolibs/seqrecord";
import { BaseSearchObject, getattrStr, isSlice, sliceList } from "./base.js";

/** Which of the two sequences. */
export type SeqType = "hit" | "query";
/** A strand: minus, none, plus, or not known. */
export type Strand = -1 | 0 | 1 | null;

/** Python's `assert`. */
function pyAssert(condition: boolean): asserts condition {
  if (!condition) throw new AssertionError("");
}

/** The first line or two of an HSP's or a fragment's summary: who, and where. */
export abstract class BaseHSP extends BaseSearchObject {
  /** The query's id. */
  abstract queryId: string | null;
  /** The query's description. */
  abstract queryDescription: string | null;
  /** The hit's id. */
  abstract hitId: string | null;
  /** The hit's description. */
  abstract hitDescription: string | null;
  /** Where the query stretch starts. */
  abstract readonly queryStart: number | null;
  /** Where it ends. */
  abstract readonly queryEnd: number | null;
  /** Where the hit stretch starts. */
  abstract readonly hitStart: number | null;
  /** Where it ends. */
  abstract readonly hitEnd: number | null;

  /** The strands to print: the only fragment's, or the first one's when there are several. */
  protected abstract headerStrands(): [unknown, unknown];

  /** @returns The header of Python's `str`: the query, the hit, and the range on each. */
  strHspHeader(): string {
    const clip = (line: string) => (line.length > 80 ? line.slice(0, 77) + "..." : line);
    const [qstrand, hstrand] = this.headerStrands();
    return [
      clip(`      Query: ${this.queryId ?? "None"} ${this.queryDescription ?? "None"}`),
      clip(`        Hit: ${this.hitId ?? "None"} ${this.hitDescription ?? "None"}`),
      `Query range: [${getattrStr(() => this.queryStart)}:${getattrStr(() => this.queryEnd)}] (${pyRepr(qstrand)})`,
      `  Hit range: [${getattrStr(() => this.hitStart)}:${getattrStr(() => this.hitEnd)}] (${pyRepr(hstrand)})`,
    ].join("\n");
  }
}

/**
 * Mirrors `Bio.SearchIO.HSPFragment`.
 *
 * @example
 * ```ts
 * const fragment = new HSPFragment("hit1", "query1", "ACGT-A", "ACGTTA");
 * fragment.alnSpan;        // 6
 * fragment.hit?.id;        // "hit1"
 * fragment.queryStart = 10;
 * ```
 */
export class HSPFragment extends BaseHSP {
  /** Annotations of the alignment, each as long as the alignment: a similarity line, a secondary structure. */
  alnAnnotation: Map<string, unknown> = new Map();
  private _moleculeType: string | null;
  private _hitId: string | null;
  private _queryId: string | null;
  private _queryDescription: string | null = "<unknown description>";
  private _queryFeatures: SeqFeature[] = [];
  private _hitDescription: string | null = "<unknown description>";
  private _hitFeatures: SeqFeature[] = [];
  private _queryStrand: Strand = null;
  private _queryFrame: number | null = null;
  private _queryStart: number | null = null;
  private _queryEnd: number | null = null;
  private _hitStrand: Strand = null;
  private _hitFrame: number | null = null;
  private _hitStart: number | null = null;
  private _hitEnd: number | null = null;
  private _query: SeqRecord | null = null;
  private _hit: SeqRecord | null = null;
  private _alnSpan?: number;

  /**
   * @param hitId - The hit's id.
   * @param queryId - The query's id.
   * @param hit - The hit's aligned sequence, gaps included, as text or a record.
   * @param query - The query's aligned sequence.
   * @param moleculeType - The kind of molecule: `DNA`, `RNA`, `protein`.
   * @throws TypeError for a sequence that is neither text nor a record; ValueError if the two differ in length.
   */
  constructor(hitId: string | null = "<unknown id>", queryId: string | null = "<unknown id>", hit: string | SeqRecord | null = null, query: string | SeqRecord | null = null, moleculeType: string | null = null) {
    super();
    this._moleculeType = moleculeType;
    this._hitId = hitId;
    this._queryId = queryId;
    this.query = query === "" ? null : query;
    this.hit = hit === "" ? null : hit;
  }

  protected headerStrands(): [unknown, unknown] {
    return [this.queryStrand, this.hitStrand];
  }

  /** @returns Python's `repr`. */
  repr(): string {
    let info = `hit_id=${pyRepr(this.hitId)}, query_id=${pyRepr(this.queryId)}`;
    try {
      info += pyPercent(", %i columns", this.length);
    } catch (e) {
      if (!(e instanceof AttributeError)) throw e;
    }
    return `HSPFragment(${info})`;
  }

  /** How many columns the alignment has: Python's `len(fragment)`. */
  get length(): number {
    return this.alnSpan;
  }

  /** @returns Python's `str`: the header, and the two sequences with what lies between them. */
  toString(): string {
    return this.strHspHeader() + "\n" + this.strAln();
  }

  /**
   * Python's `fragment[index]`: the same fragment cut down to some of its columns. The coordinates are not
   * carried over, since a column range says nothing certain about them.
   *
   * @param index - A column, or a slice of columns.
   * @returns The new fragment.
   * @throws TypeError if the fragment has no sequences to cut.
   */
  get(index: number | PySlice): HSPFragment {
    if (this.aln === null) throw new TypeError("Slicing for HSP objects without alignment is not supported.");
    const obj = new HSPFragment(this.hitId, this.queryId, null, null, this.moleculeType);
    const cut = (record: SeqRecord): string | SeqRecord => (isSlice(index) ? record.get(index) : record.get(index));
    if (this.query !== null) {
      obj.query = cut(this.query);
      obj.queryFeatures = obj.query!.features;
    }
    if (this.hit !== null) {
      obj.hit = cut(this.hit);
      obj.hitFeatures = obj.hit!.features;
    }
    obj.hitDescription = this.hitDescription;
    obj.queryDescription = this.queryDescription;
    obj.hitStrand = this.hitStrand;
    obj.queryStrand = this.queryStrand;
    obj.hitFrame = this.hitFrame;
    obj.queryFrame = this.queryFrame;
    obj.alnAnnotation = new Map();
    for (const [key, value] of this.alnAnnotation) {
      const part = typeof value === "string"
        ? (isSlice(index) ? sliceList([...value], index).join("") : ([...value].at(index) ?? ""))
        : (isSlice(index) ? sliceList(value as unknown[], index) : (value as unknown[]).at(index));
      if (typeof part !== "string" && !Array.isArray(part)) throw new TypeError(`object of type '${typeof part === "number" ? "int" : typeof part}' has no len()`);
      pyAssert(part.length === obj.length);
      obj.alnAnnotation.set(key, part);
    }
    return obj;
  }

  /** @returns The alignment part of Python's `str`. */
  strAln(): string {
    const lines = [`  Fragments: 1 (${getattrStr(() => this.alnSpan)} columns)`];
    if (this.query !== null && this.hit !== null) {
      const qseq = this.query.seq === null ? "None" : this.query.seq.toString();
      const hseq = this.hit.seq === null ? "None" : this.hit.seq.toString();
      const similarity = this.alnAnnotation.get("similarity");
      const simil = typeof similarity === "string" ? similarity : "";
      if (this.alnSpan <= 67) {
        lines.push(pyPercent("%10s - %s", "Query", qseq));
        if (simil) lines.push(`             ${simil}`);
        lines.push(pyPercent("%10s - %s", "Hit", hseq));
      } else {
        // Too long for a line: the first 59 columns, a mark, and the last five.
        const cont = "~".repeat(Math.min(3, this.alnSpan - 66));
        const ends = (text: string) => text.slice(0, 59) + cont + text.slice(-5);
        lines.push(pyPercent("%10s - %s", "Query", ends(qseq)));
        if (simil) lines.push(`             ${ends(simil)}`);
        lines.push(pyPercent("%10s - %s", "Hit", ends(hseq)));
      }
    }
    return lines.join("\n");
  }

  /** Make a sequence into the record the fragment keeps: named, described and typed as the fragment says. */
  private setSeq(seq: unknown, seqType: SeqType): SeqRecord | null {
    if (seq === null || seq === undefined) return null;
    if (typeof seq !== "string" && !(seq instanceof SeqRecord)) throw new TypeError(`${seqType} sequence must be a string or a SeqRecord object.`);
    const oppType = seqType === "query" ? "hit" : "query";
    const oppSeq = oppType === "hit" ? this._hit : this._query;
    if (oppSeq !== null && oppSeq !== undefined && seq.length !== oppSeq.length) {
      throw new ValueError(`Sequence lengths do not match. Expected: ${oppSeq.length} (${oppType}); found: ${seq.length} (${seqType}).`);
    }
    const id = seqType === "hit" ? this._hitId : this._queryId;
    const description = seqType === "hit" ? this._hitDescription : this._queryDescription;
    const features = seqType === "hit" ? this._hitFeatures : this._queryFeatures;
    const name = `aligned ${seqType} sequence`;
    if (seq instanceof SeqRecord) {
      seq.id = id;
      seq.description = description as string;
      seq.name = name;
      seq.features = features;
      seq.annotations.set("molecule_type", this._moleculeType);
      return seq;
    }
    return new SeqRecord(new Seq(seq), id, name, description as string, null, features, new Map([["molecule_type", this._moleculeType]]));
  }

  /** The hit's aligned sequence as a record, or null. Text given here is made into a record. */
  get hit(): SeqRecord | null {
    return this._hit;
  }
  set hit(value: string | SeqRecord | null) {
    this._hit = this.setSeq(value, "hit");
  }

  /** The query's aligned sequence as a record, or null. Text given here is made into a record. */
  get query(): SeqRecord | null {
    return this._query;
  }
  set query(value: string | SeqRecord | null) {
    this._query = this.setSeq(value, "query");
  }

  /** The query and the hit as an alignment of two rows, or of one if only one is known, or null. */
  get aln(): MultipleSeqAlignment | null {
    if (this._query === null && this._hit === null) return null;
    const msa = new MultipleSeqAlignment(this._hit === null ? [this._query!] : this._query === null ? [this._hit] : [this._query, this._hit]);
    if (this._moleculeType !== null) (msa as unknown as { moleculeType: string }).moleculeType = this._moleculeType;
    return msa;
  }

  /** The kind of molecule, which is also written into both records' annotations. */
  get moleculeType(): string | null {
    return this._moleculeType;
  }
  set moleculeType(value: string | null) {
    this._moleculeType = value;
    this._query?.annotations.set("molecule_type", value);
    this._hit?.annotations.set("molecule_type", value);
  }

  /** How many columns the alignment has: set by a reader, or else the length of a sequence. */
  get alnSpan(): number {
    if (this._alnSpan === undefined) {
      if (this._query !== null) this._alnSpan = this._query.length;
      else if (this._hit !== null) this._alnSpan = this._hit.length;
      else throw new AttributeError("'HSPFragment' object has no attribute '_aln_span'");
    }
    return this._alnSpan;
  }
  set alnSpan(value: number) {
    this._alnSpan = value;
  }

  /** The hit's description, which is also its record's. */
  get hitDescription(): string | null { return this._hitDescription; }
  set hitDescription(value: string | null) { this._hitDescription = value; if (this._hit !== null) this._hit.description = value as string; }
  /** The query's description, which is also its record's. */
  get queryDescription(): string | null { return this._queryDescription; }
  set queryDescription(value: string | null) { this._queryDescription = value; if (this._query !== null) this._query.description = value as string; }
  /** The hit's id, which is also its record's. */
  get hitId(): string | null { return this._hitId; }
  set hitId(value: string | null) { this._hitId = value; if (this._hit !== null) this._hit.id = value; }
  /** The query's id, which is also its record's. */
  get queryId(): string | null { return this._queryId; }
  set queryId(value: string | null) { this._queryId = value; if (this._query !== null) this._query.id = value; }
  /** The hit's features, which are also its record's. */
  get hitFeatures(): SeqFeature[] { return this._hitFeatures; }
  set hitFeatures(value: SeqFeature[]) { this._hitFeatures = value; if (this._hit !== null) this._hit.features = value; }
  /** The query's features, which are also its record's. */
  get queryFeatures(): SeqFeature[] { return this._queryFeatures; }
  set queryFeatures(value: SeqFeature[]) { this._queryFeatures = value; if (this._query !== null) this._query.features = value; }

  /** A strand that has not been given is worked out from the reading frame, and then remembered. */
  private strandOf(seqType: SeqType): Strand {
    let strand = seqType === "hit" ? this._hitStrand : this._queryStrand;
    if (strand === null) {
      const frame = seqType === "hit" ? this._hitFrame : this._queryFrame;
      if (frame !== null) {
        strand = (frame === 0 ? 0 : Math.sign(frame)) as Strand;
        if (seqType === "hit") this.hitStrand = strand;
        else this.queryStrand = strand;
      }
    }
    return strand;
  }

  private static prepStrand(strand: unknown): Strand {
    if (strand !== -1 && strand !== 0 && strand !== 1 && strand !== null) throw new ValueError(`Strand should be -1, 0, 1, or None; not ${pyRepr(strand)}`);
    return strand;
  }

  /** The hit's strand: -1, 0, 1, or null. */
  get hitStrand(): Strand { return this.strandOf("hit"); }
  set hitStrand(value: Strand) { this._hitStrand = HSPFragment.prepStrand(value); }
  /** The query's strand: -1, 0, 1, or null. */
  get queryStrand(): Strand { return this.strandOf("query"); }
  set queryStrand(value: Strand) { this._queryStrand = HSPFragment.prepStrand(value); }

  private static prepFrame(frame: unknown): number | null {
    if (frame !== null && !(typeof frame === "number" && Number.isInteger(frame) && frame >= -3 && frame <= 3)) {
      throw new ValueError(`Strand should be an integer between -3 and 3, or None; not ${pyRepr(frame)}`);
    }
    return frame as number | null;
  }

  /** The hit's reading frame: an integer from -3 to 3, or null. */
  get hitFrame(): number | null { return this._hitFrame; }
  set hitFrame(value: number | null) { this._hitFrame = HSPFragment.prepFrame(value); }
  /** The query's reading frame: an integer from -3 to 3, or null. */
  get queryFrame(): number | null { return this._queryFrame; }
  set queryFrame(value: number | null) { this._queryFrame = HSPFragment.prepFrame(value); }

  /** A coordinate is a whole number, and a start may not come after its end. */
  private static prepCoord(coord: unknown, opposite: number | null, startNotAfterEnd: (coord: number, opposite: number) => boolean): number | null {
    if (coord === null) return null;
    pyAssert(typeof coord === "number" && Number.isInteger(coord));
    if (opposite !== null) pyAssert(startNotAfterEnd(coord, opposite));
    return coord;
  }

  /** Where the hit stretch starts, counting from zero; never after its end. */
  get hitStart(): number | null { return this._hitStart; }
  set hitStart(value: number | null) { this._hitStart = HSPFragment.prepCoord(value, this._hitEnd, (a, b) => a <= b); }
  /** Where the query stretch starts, counting from zero; never after its end. */
  get queryStart(): number | null { return this._queryStart; }
  set queryStart(value: number | null) { this._queryStart = HSPFragment.prepCoord(value, this._queryEnd, (a, b) => a <= b); }
  /** Where the hit stretch ends; never before its start. */
  get hitEnd(): number | null { return this._hitEnd; }
  set hitEnd(value: number | null) { this._hitEnd = HSPFragment.prepCoord(value, this._hitStart, (a, b) => a >= b); }
  /** Where the query stretch ends; never before its start. */
  get queryEnd(): number | null { return this._queryEnd; }
  set queryEnd(value: number | null) { this._queryEnd = HSPFragment.prepCoord(value, this._queryStart, (a, b) => a >= b); }

  /** How many residues of the hit the fragment covers, or null if either end is unknown. */
  get hitSpan(): number | null { return this._hitEnd === null || this._hitStart === null ? null : this._hitEnd - this._hitStart; }
  /** How many residues of the query the fragment covers, or null if either end is unknown. */
  get querySpan(): number | null { return this._queryEnd === null || this._queryStart === null ? null : this._queryEnd - this._queryStart; }
  /** The hit's start and end, as a pair. */
  get hitRange(): [number | null, number | null] { return [this._hitStart, this._hitEnd]; }
  /** The query's start and end, as a pair. */
  get queryRange(): [number | null, number | null] { return [this._queryStart, this._queryEnd]; }
}
