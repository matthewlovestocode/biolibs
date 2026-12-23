/**
 * Adding and subtracting wells, which `WellRecord.__add__` and `__sub__` do time point by time point.
 */
import { WellRecord } from "./well-record.js";

/**
 * Combine two wells over the union of their times.
 *
 * A time only one of them sampled is interpolated in the other, and outside that well's range the
 * interpolation gives `NaN`, so the combined well carries `NaN` there — which is upstream's answer too.
 *
 * @param left - The well whose id the result takes. @param right - The other well.
 * @param op - What to do with the two signals at a time.
 * @returns The new well.
 * @throws {@link TypeError} if `right` is not a well, with upstream's wording.
 */
export function combineWells(
  left: WellRecord, right: WellRecord, op: (a: number, b: number) => number,
): WellRecord {
  if (!(right instanceof WellRecord)) throw new TypeError("Expecting a WellRecord object");
  const times = [...new Set([...left.signals.keys(), ...right.signals.keys()])].sort((a, b) => a - b);
  const signals = new Map<number, number>();
  for (const t of times) signals.set(t, op(left.interpolate(t), right.interpolate(t)));
  return new WellRecord(left.id, undefined, signals);
}
