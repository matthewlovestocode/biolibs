/**
 * {@link WellRecord}: the time course of one well of a Phenotype Microarray plate.
 *
 * A well is a dictionary from time to signal, and everything else follows from it: a signal between two
 * sampled times is interpolated, one outside them is `NaN`, and two wells are added or subtracted time
 * point by time point over the union of their times.
 */
import { ValueError, pyFloat } from "@biolibs/core";
import { makeEmptyPlate } from "./empty-plate.js";
import { arange, interp } from "./numpy.js";
import { type Slice, isSlice } from "./slice.js";
import { combineWells } from "./well-math.js";
import { wellRepr, wellStr } from "./well-str.js";
import { DEFAULT_MODELS, fitWell } from "./well-fit.js";
import type { PlateRecord } from "./plate-record.js";

/** A time point and the signal measured at it, as `getRaw` gives them. */
export type TimeSignal = readonly [time: number, signal: number];

/** The sigmoid models `fit` can try, in the order it tries them by default. */
export type SigmoidName = "gompertz" | "logistic" | "richards";

/**
 * One well's time course, with the curve parameters that fitting fills in.
 *
 * @example
 * ```ts
 * const well = new WellRecord("A01", undefined, new Map([[0, 10], [1, 20], [2, 30]]));
 * well.get(0.5);          // 15
 * well.get(1250);         // NaN — outside the sampled range
 * well.getRaw();          // [[0, 10], [1, 20], [2, 30]]
 * ```
 */
export class WellRecord {
  /** The plate this well belongs to; an empty one where no plate was given, as upstream does. */
  plate: PlateRecord;

  /** The well identifier, `A01` and so on. */
  id: string;

  /** The largest signal, once {@link fit} has run. */
  max: number | null = null;

  /** The smallest signal, once {@link fit} has run. */
  min: number | null = null;

  /** The mean of every signal, once {@link fit} has run. */
  averageHeight: number | null = null;

  /** The area under the curve; needs the fitting code. */
  area: number | null = null;

  /** The fitted plateau, `A`. */
  plateau: number | null = null;

  /** The fitted maximum slope, `u`. */
  slope: number | null = null;

  /** The fitted lag time, `d`. */
  lag: number | null = null;

  /** The fitted shape parameter, which only Richards' model uses. */
  v: number | null = null;

  /** The fitted offset, `y0`. */
  y0: number | null = null;

  /** Which sigmoid was fitted, or null if none was tried or none fitted. */
  model: SigmoidName | null = null;

  /**
   * The times a PM JSON file gave as whole numbers rather than as floats.
   *
   * Python keeps the two apart, and `json.dumps` writes `11` and `11.0` differently, so the writer has
   * to know which it was; nothing else looks at this.
   */
  readonly integerTimes = new Set<number>();

  /**
   * The signals by time, in the order they were set.
   *
   * Upstream keeps the caller's own dictionary rather than a copy, and equality compares the keys in
   * insertion order, so the order is part of the record and this map is shared the same way.
   */
  readonly signals: Map<number, number>;

  /**
   * @param wellid - The well identifier.
   * @param plate - The plate it belongs to; an empty `PlateRecord(null)` where none is given.
   * @param signals - The signals by time, kept by reference.
   */
  constructor(wellid: string, plate?: PlateRecord | null, signals?: Map<number, number>) {
    this.plate = plate ?? makeEmptyPlate();
    this.id = wellid;
    this.signals = signals ?? new Map();
  }

  /** The sampled times, ascending. */
  getTimes(): number[] {
    return [...this.signals.keys()].sort((a, b) => a - b);
  }

  /** The signals, ordered by the time they were collected at. */
  getSignals(): number[] {
    return this.getTimes().map((t) => this.signals.get(t)!);
  }

  /** The time and signal pairs, ascending by time. */
  getRaw(): TimeSignal[] {
    return this.getTimes().map((t) => [t, this.signals.get(t)!] as TimeSignal);
  }

  /** How many time points were sampled. */
  get length(): number {
    return this.signals.size;
  }

  /**
   * Linear interpolation of the signal at a time, `NaN` outside the sampled range.
   *
   * @param time - The time to read at.
   * @returns The signal there.
   */
  interpolate(time: number): number {
    const times = this.getTimes();
    return interp(time, times, times.map((t) => this.signals.get(t)!));
  }

  /**
   * Set the signal at a time, as `well[time] = signal` does.
   *
   * @param time - The time point; a string is read as a number, as Python's `float()` reads it.
   * @param signal - The signal.
   * @throws {@link ValueError} when either is not a number, with upstream's wording.
   */
  set(time: number | string, signal: number | string): void {
    let t: number;
    try {
      t = typeof time === "number" ? time : pyFloat(time);
    } catch {
      throw new ValueError("Time point should be a number");
    }
    let s: number;
    try {
      s = typeof signal === "number" ? signal : pyFloat(signal);
    } catch {
      throw new ValueError("Signal should be a number");
    }
    this.signals.set(t, s);
  }

  /**
   * The signal at a time, or the signals over a range of times.
   *
   * A slice gives one signal every `step` from `start` (0 by default) up to `stop` (the last sampled
   * time by default), each interpolated; `step` of `undefined` means 1, as a Python slice without one
   * does. A number gives the one interpolated signal.
   *
   * @param time - The time, or the slice of times.
   * @returns One signal, or the list of them.
   * @throws {@link ValueError} for anything else, as upstream's `__getitem__` does.
   */
  get(time: number): number;
  get(time: Slice): number[];
  get(time: number | Slice): number | number[] {
    if (isSlice(time)) {
      const start = time.start ?? 0;
      const stop = time.stop ?? Math.max(...this.getTimes());
      return arange(start, stop, time.step ?? 1).map((t) => this.interpolate(t));
    }
    if (typeof time === "number") return this.interpolate(time);
    throw new ValueError("Invalid index");
  }

  /** The time and signal pairs, ascending, so that a well can be iterated over. */
  *[Symbol.iterator](): IterableIterator<TimeSignal> {
    for (const t of this.getTimes()) yield [t, this.signals.get(t)!];
  }

  /**
   * Whether two wells hold the same signals at the same times.
   *
   * The times must have been set in the same order, since upstream compares the dictionaries' keys as
   * lists; two `NaN` signals at the same time count as equal.
   *
   * @param other - The other well, or anything else, which is never equal.
   * @returns Whether they are equal.
   */
  equals(other: unknown): boolean {
    if (!(other instanceof WellRecord)) return false;
    const mine = [...this.signals.keys()];
    const theirs = [...other.signals.keys()];
    if (mine.length !== theirs.length || mine.some((k, i) => k !== theirs[i])) return false;
    for (const k of mine) {
      const a = this.interpolate(k);
      const b = other.interpolate(k);
      if (Number.isNaN(a) && Number.isNaN(b)) continue;
      if (a !== b) return false;
    }
    return true;
  }

  /**
   * Add another well's signals to this one's, over the union of their times.
   *
   * A time only one well sampled is interpolated in the other, which outside its range gives `NaN`.
   *
   * @param well - The other well.
   * @returns A new well with this one's id.
   * @throws {@link TypeError} if `well` is not a well.
   */
  add(well: WellRecord): WellRecord {
    return combineWells(this, well, (a, b) => a + b);
  }

  /**
   * Subtract another well's signals from this one's, over the union of their times.
   *
   * @param well - The other well.
   * @returns A new well with this one's id.
   * @throws {@link TypeError} if `well` is not a well.
   */
  subtract(well: WellRecord): WellRecord {
    return combineWells(this, well, (a, b) => a - b);
  }

  /**
   * Fit a sigmoid to this well and fill in its curve parameters.
   *
   * @param functions - The models to try, in order; null or an empty list fits nothing, and then only
   * {@link min}, {@link max} and {@link averageHeight} are filled in.
   * @throws {@link ValueError} for a name that is not one of the three models, and a `RuntimeError` if
   * none of them could be fitted.
   */
  fit(functions: readonly SigmoidName[] | null = DEFAULT_MODELS): void {
    fitWell(this, functions);
  }

  /** A truncated view of the signals, as Python's `repr` writes it. */
  toRepr(): string {
    return wellRepr(this);
  }

  /**
   * A human-readable summary, as `print(well)` writes it.
   *
   * @returns The summary, transposed signal lines and all; see {@link wellStr}.
   */
  toString(): string {
    return wellStr(this);
  }
}
