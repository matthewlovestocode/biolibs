/**
 * Python's slice, and list slicing by one, for the plate indexing `Bio.phenotype` copied from NumPy.
 *
 * The same shape as `@biolibs/seq`'s `PySlice`; it is written again here so that this package depends on
 * `@biolibs/core` alone.
 */
import { ValueError } from "@biolibs/core";

/** A Python slice: `plate[1:5:2]` is `{ start: 1, stop: 5, step: 2 }`, and `plate[:]` is `{}`. */
export interface Slice {
  /** First index; negative counts from the end; omitted means the start in the direction of travel. */
  start?: number | null;
  /** Stop index, excluded; negative counts from the end; omitted means the far end. */
  stop?: number | null;
  /** Stride; negative walks backwards; zero is invalid. Omitted means 1. */
  step?: number | null;
}

/** Anything that is a {@link Slice} rather than an index: an object, as Python tells them apart by type. */
export const isSlice = (x: unknown): x is Slice => typeof x === "object" && x !== null;

/**
 * Python's `items[start:stop:step]`.
 *
 * @param items - The list. @param s - The slice.
 * @returns The items it selects, which may be none.
 * @throws {@link ValueError} for a zero step, as Python does.
 */
export function sliceList<T>(items: readonly T[], s: Slice): T[] {
  const n = items.length;
  const step = s.step ?? 1;
  if (step === 0) throw new ValueError("slice step cannot be zero");
  const clamp = (v: number | null | undefined, lo: number, hi: number, dflt: number): number => {
    if (v === null || v === undefined) return dflt;
    const w = v < 0 ? v + n : v;
    return Math.min(Math.max(w, lo), hi);
  };
  const out: T[] = [];
  if (step > 0) {
    for (let i = clamp(s.start, 0, n, 0); i < clamp(s.stop, 0, n, n); i += step) out.push(items[i]!);
  } else {
    for (let i = clamp(s.start, -1, n - 1, n - 1); i > clamp(s.stop, -1, n - 1, -1); i += step) {
      out.push(items[i]!);
    }
  }
  return out;
}
