/** `CodonSeq`: a coding sequence that remembers where each of its codons begins. */

import { IndexError, PyFloat, pyTypeName, RuntimeError, UnboundLocalError, ValueError } from "@biolibs/core";
import { CodonTable, Seq, type PySlice, type SeqAbstractBaseClass, type SeqDataLike, type TableArg } from "@biolibs/seq";
import { isRfFloat, rfInt, rfNumber, type RfPos } from "./rf-table.js";

/** Python's `%`, whose result takes the sign of the divisor. */
const pyMod = (a: number, b: number): number => ((a % b) + b) % b;

/** `list(range(start, stop, step))`, empty when the stop is already behind the start. */
const rangeList = (start: number, stop: number, step: number): number[] => {
  const out: number[] = [];
  for (let i = start; i < stop; i += step) out.push(i);
  return out;
};

/** A list element, raising Python's own error for an index past the end rather than giving `undefined`. */
const at = <T>(items: readonly T[], index: number): T => {
  if (index < 0 || index >= items.length) throw new IndexError("list index out of range");
  return items[index]!;
};

/** The data as Python's `data.upper()` leaves it: a string uppercases, a sequence answers with its own method. */
const upperOf = (data: string | SeqAbstractBaseClass | Uint8Array): string | Seq | Uint8Array => {
  if (typeof data === "string") return data.toUpperCase();
  if (data instanceof Uint8Array) return new Seq(data).upper().toBytes();
  return data.upper() as Seq;
};

/**
 * A coding sequence, with a reading-frame table saying where its codons start.
 *
 * The table is what separates a `CodonSeq` from a plain {@link Seq}: `translate` walks it rather than
 * stepping three letters at a time, so a sequence whose codons are *not* evenly spaced — one with a
 * frameshift in it — still translates. Given no table, the sequence must be a whole number of codons long
 * and the table is every third position of it with the gaps taken out.
 *
 * Beware that the table applies to the *ungapped* sequence, so that it does not change when the sequence is
 * moved around inside an alignment, while {@link CodonSeq.getFullRfTable} gives the gap-aware version.
 *
 * @example
 * ```ts
 * const codonSeq = new CodonSeq("AAATTTGGGCCAAATTT", "-", [0, 3, 6, 8, 11, 14]);
 * codonSeq.translate();            // "KFGAKF" -- the eighth position starts a codon, not the ninth
 * new CodonSeq("AAATTT").rfTable;  // [0, 3]
 * ```
 */
export class CodonSeq extends Seq {
  /** The gap character, as given to the constructor. */
  gapChar: string;
  /** Where each codon starts, counted along the ungapped sequence. */
  rfTable: RfPos[];

  /**
   * @param data - The sequence, uppercased on the way in.
   * @param gapChar - The gap character.
   * @param rfTable - Where the codons start; given `null`, every third position of an ungapped sequence.
   * @throws {@link ValueError} if no table is given and the length is not a multiple of three.
   * @throws TypeError if `rfTable` is not an array, or holds anything but integers.
   */
  constructor(data: string | SeqAbstractBaseClass | Uint8Array = "", gapChar = "-", rfTable: RfPos[] | null = null) {
    super(upperOf(data));
    this.gapChar = gapChar;
    if (rfTable === null) {
      const length = this.length;
      if (length % 3 !== 0) throw new ValueError("Sequence length is not a multiple of three (i.e. a whole number of codons)");
      this.rfTable = rangeList(0, length - this.count(gapChar), 3);
    } else {
      if (!Array.isArray(rfTable)) throw new TypeError("rf_table should be a tuple or list object");
      if (!rfTable.every((i) => typeof i === "number" && Number.isInteger(i))) {
        throw new TypeError("Elements in rf_table should be int that specify the codon positions of the sequence");
      }
      // Python keeps the caller's own list here, so later edits to it are seen by both.
      this.rfTable = rfTable;
    }
  }

  /**
   * A new `CodonSeq` of this kind, which is what Python's `self.__class__(data)` builds.
   *
   * Every inherited operation that returns a sequence — slicing, concatenation, `upper`, `replace` — comes
   * through here, so each one re-runs the constructor: the result is uppercased, its table is computed
   * afresh from its own length, and an operation that leaves a length not divisible by three raises.
   *
   * @param data - The new content. @returns The sequence.
   */
  protected override make(data: SeqDataLike): this {
    return new CodonSeq(new Seq(data).toString()) as unknown as this;
  }

  /**
   * One codon, or a run of them.
   *
   * @param index - Which codon; `-1` is everything from the last codon on. A slice selects codons rather
   *   than letters, so that a reversing slice still comes back in whole codons.
   * @returns The codon as text, or the selected codons as a `CodonSeq`.
   * @throws {@link RuntimeError} if the codons are not all in the same frame, which this indexing cannot express.
   */
  getCodon(index: number | PySlice): string | CodonSeq {
    if (new Set(this.rfTable.map((i) => pyMod(rfNumber(i), 3))).size !== 1) {
      throw new RuntimeError("frameshift detected. CodonSeq object is not able to deal with codon sequence with frameshift. Please use normal slice option.");
    }
    if (typeof index === "number") {
      if (index !== -1) return this.get({ start: index * 3, stop: (index + 1) * 3 }).toString();
      return this.get({ start: index * 3 }).toString();
    }
    // Python maps the slice onto `range(len(self) // 3)` and then expands each amino acid back into its
    // three letters, so the unit of the slice is the codon.
    const count = Math.floor(this.length / 3);
    const [start, stop, step] = sliceRange(index, count);
    let text = "";
    for (let i = start; step > 0 ? i < stop : i > stop; i += step) text += this.get({ start: i * 3, stop: i * 3 + 3 }).toString();
    return new CodonSeq(text);
  }

  /**
   * How many codons the table names.
   *
   * @returns The count.
   */
  getCodonNum(): number {
    return this.rfTable.length;
  }

  /**
   * The protein this sequence codes for, read along a reading-frame table.
   *
   * @param codonTable - The genetic code; the standard one by default.
   * @param stopSymbol - What a stop codon becomes.
   * @param rfTable - The table to read along; this sequence's own by default. A float entry becomes a `-`.
   * @param ungapSeq - Whether to take the gaps out before reading, which the sequence's own table expects.
   * @returns The amino acids as text.
   * @throws {@link RuntimeError} for a codon the table does not know.
   * @throws {@link UnboundLocalError} where Biopython's own loop leaves its codon variable unset: a gapped
   *   codon whose distance from the previous one is neither three nor more than three.
   * @throws TypeError if `codonTable` is one of the shorthands {@link Seq.translate} accepts — a table's name
   *   or number — rather than a table: Biopython reaches for the object's `stop_codons` and finds none. The
   *   parameters are typed to take those shorthands only because TypeScript compares this method with the
   *   one it replaces, which this one has nothing else in common with: it reads a reading-frame table, and
   *   its answer is text rather than a sequence (hence the `never`, as the base promises a sequence).
   */
  override translate(codonTable: TableArg | CodonTable.CodonTable | null = null, stopSymbol = "*", rfTable: RfPos[] | boolean | null = null, ungapSeq: boolean | number = true, _gap?: string | null): never {
    return this.translateCodons(asCodonTable(codonTable), stopSymbol, Array.isArray(rfTable) ? rfTable : null, Boolean(ungapSeq)) as never;
  }

  /**
   * The body of {@link CodonSeq.translate}, under a name whose types say what it does.
   *
   * @param codonTable - The genetic code, or null for the standard one.
   * @param stopSymbol - What a stop codon becomes.
   * @param rfTable - The table to read along, or null for this sequence's own.
   * @param ungapSeq - Whether to take the gaps out first.
   * @returns The amino acids as text.
   */
  translateCodons(codonTable: CodonTable.CodonTable | null = null, stopSymbol = "*", rfTable: RfPos[] | null = null, ungapSeq = true): string {
    if (codonTable === null) codonTable = CodonTable.genericById.get(1)!;
    const aminoAcids: string[] = [];
    const trSeq = ungapSeq ? this.toString().split(this.gapChar).join("") : this.toString();
    if (rfTable === null) rfTable = this.rfTable;
    let p = -1;
    let codon: string | undefined;
    for (const entry of rfTable) {
      if (isRfFloat(entry)) {
        aminoAcids.push("-");
        continue;
      }
      const i = rfNumber(entry);
      if (trSeq.slice(i, i + 3).includes("-")) {
        // Two kinds of frameshift: one that carries on from the previous codon, and one that steps back.
        if (p === -1 || p - i === 3) {
          p = i;
          codon = trSeq.slice(i, i + 6).split("-").join("").slice(0, 3);
        } else if (p - i > 3) {
          codon = trSeq.slice(i, i + 3);
          p = i;
        }
      } else {
        codon = trSeq.slice(i, i + 3);
        p = i;
      }
      if (codon === undefined) throw new UnboundLocalError("cannot access local variable 'codon' where it is not associated with a value");
      if (codonTable.stopCodons.includes(codon)) {
        aminoAcids.push(stopSymbol);
        continue;
      }
      const aa = codonTable.forwardTable.get(codon);
      if (aa === undefined) throw new RuntimeError(`Unknown codon detected (${codon}). Did you forget to specify the ungap_seq argument?`);
      aminoAcids.push(aa);
    }
    return aminoAcids.join("");
  }

  /**
   * The same letters as a plain {@link Seq}, with the reading frame forgotten.
   *
   * @returns The sequence.
   */
  toSeq(): Seq {
    return new Seq(this.toString());
  }

  /**
   * The reading-frame table with the gaps in it, which is what an alignment column needs.
   *
   * Where the plain table counts along the ungapped letters, this one counts along the sequence as it
   * stands and adds a float entry for every codon-sized gap, so that two rows of an alignment can be walked
   * side by side.
   *
   * @returns The table.
   * @throws {@link IndexError} if the table runs out before the sequence does, as Python's own indexing does.
   */
  getFullRfTable(): RfPos[] {
    const relativePos: number[] = [rfNumber(at(this.rfTable, 0))];
    for (let i = 1; i < this.rfTable.length; i++) relativePos.push(rfNumber(this.rfTable[i]!) - rfNumber(this.rfTable[i - 1]!));
    const fullRfTable: RfPos[] = [];
    let codonNum = 0;
    for (let i = 0; i < this.length; i += 3) {
      const here = this.get({ start: i, stop: i + 3 }).toString();
      if (here === this.gapChar.repeat(3)) {
        fullRfTable.push(new PyFloat(i));
      } else if (at(relativePos, codonNum) === 0) {
        fullRfTable.push(i);
        codonNum += 1;
      } else if (at(relativePos, codonNum) === -1 || at(relativePos, codonNum) === -2) {
        // How much of the previous codon was real tells us how far back this one actually starts.
        const gapStat = 3 - this.count("-", i - 3, i);
        if (gapStat === 3) fullRfTable.push(i + relativePos[codonNum]!);
        else if (gapStat === 2) fullRfTable.push(i + 1 + relativePos[codonNum]!);
        else if (gapStat === 1) fullRfTable.push(i + 2 + relativePos[codonNum]!);
        codonNum += 1;
      } else if (at(relativePos, codonNum) > 0) {
        fullRfTable.push(new PyFloat(i));
      }
      // Python guards only this step, and reaching the last codon is how the guard is meant to fire.
      if (codonNum < relativePos.length) relativePos[codonNum]! -= 3 - this.count("-", i, i + 3);
    }
    return fullRfTable;
  }

  /**
   * The protein with the gaps kept, read along {@link CodonSeq.getFullRfTable}.
   *
   * @param codonTable - The genetic code; the standard one by default.
   * @param stopSymbol - What a stop codon becomes.
   * @returns The amino acids as text, gaps included.
   */
  fullTranslate(codonTable: CodonTable.CodonTable | null = null, stopSymbol = "*"): string {
    if (codonTable === null) codonTable = CodonTable.genericById.get(1)!;
    return this.translateCodons(codonTable, stopSymbol, this.getFullRfTable(), false);
  }

  /**
   * A copy with the gaps taken out, keeping this sequence's table.
   *
   * @param gap - The character to remove.
   * @returns The ungapped sequence.
   * @throws {@link ValueError} if `gap` is not a single character.
   */
  ungap(gap = "-"): CodonSeq {
    if (gap.length !== 1 || typeof gap !== "string") throw new ValueError(`Unexpected gap character, '${gap}'`);
    return new CodonSeq(this.toString().split(gap).join(""), "-", this.rfTable);
  }

  /**
   * A `CodonSeq` from any sequence's letters.
   *
   * @param seq - The sequence. @param rfTable - Where the codons start, or `null` for every third position.
   * @returns The codon sequence.
   */
  static fromSeq(seq: SeqAbstractBaseClass | string, rfTable: RfPos[] | null = null): CodonSeq {
    const text = typeof seq === "string" ? seq : seq.toString();
    return rfTable === null ? new CodonSeq(text) : new CodonSeq(text, "-", rfTable);
  }
}

/**
 * A table argument narrowed to a table.
 *
 * `Seq.translate` also takes a table's name or number; `CodonSeq.translate` does not, and Biopython fails on
 * the shorthand the moment it asks the object for its stop codons. It asks from inside its loop, so a
 * sequence with no codons in it would not raise there, where this raises straight away.
 *
 * @param table - What the caller passed. @returns The table, or null. @throws TypeError for a shorthand.
 */
function asCodonTable(table: TableArg | CodonTable.CodonTable | null): CodonTable.CodonTable | null {
  if (table === null || table === undefined) return null;
  if (table instanceof CodonTable.CodonTable) return table;
  throw new TypeError(`'${pyTypeName(table)}' object has no attribute 'stop_codons'`);
}

/** `slice.indices(length)` for the codon slice, without reaching into `@biolibs/seq`'s byte layer. */
function sliceRange(s: PySlice, length: number): [number, number, number] {
  const step = s.step ?? 1;
  if (step === 0) throw new ValueError("slice step cannot be zero");
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
  const lower = step < 0 ? -1 : 0;
  const upper = step < 0 ? length - 1 : length;
  const norm = (v: number | null | undefined, dflt: number) =>
    v === null || v === undefined ? dflt : clamp(v < 0 ? v + length : v, lower, upper);
  return [norm(s.start, step < 0 ? upper : lower), norm(s.stop, step < 0 ? lower : upper), step];
}

/**
 * The codons of a sequence, read along its gap-aware table, which is what the dN/dS counters work from.
 *
 * @param codonseq - The sequence.
 * @returns One three-letter string per entry of the table; a codon-sized gap comes back as `---`.
 */
export function getCodonList(codonseq: CodonSeq): string[] {
  const fullRfTable = codonseq.getFullRfTable();
  const codonLst: string[] = [];
  for (let i = 0; i < fullRfTable.length; i++) {
    const k = fullRfTable[i]!;
    if (!isRfFloat(k)) {
      const start = rfNumber(k);
      const end = i + 1 < fullRfTable.length ? rfInt(fullRfTable[i + 1]!) : start + 3;
      const thisCodon = codonseq.get({ start, stop: end }).toString();
      // Biopython calls `.ungap()` on the string in the other branch, which no string has; a codon of any
      // length but three therefore raises there, and does so here too.
      if (thisCodon.length === 3) codonLst.push(thisCodon);
      else throw new TypeError("'str' object has no attribute 'ungap'");
    } else if (codonseq.get({ start: rfInt(k), stop: rfInt(k) + 3 }).toString() === "---") {
      codonLst.push("---");
    } else {
      // No codon is expected to land here, and Biopython says as much; it keeps whatever it found.
      codonLst.push(codonseq.get({ start: rfInt(k), stop: rfInt(k) + 3 }).toString());
    }
  }
  return codonLst;
}
