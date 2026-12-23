/**
 * The two text forms of a well: Python's `repr`, and the summary `print` writes.
 */
import { ValueError, pyFloatRepr, pyFormatFixed } from "@biolibs/core";
import type { TimeSignal, WellRecord } from "./well-record.js";

/**
 * A truncated view of a well's signals, as Python's `repr` writes it.
 *
 * More than seven time points are shown as the first five, an ellipsis, and the last.
 *
 * @param well - The well. @returns The text.
 */
export function wellRepr(well: WellRecord): string {
  const raw = well.getRaw();
  // A time that a JSON file gave as a whole number is a Python int, and `repr` writes an int as `0`
  // where it writes the float as `0.0`.
  const time = (t: number): string => (well.integerTimes.has(t) ? String(t) : pyFloatRepr(t));
  const pair = (p: TimeSignal): string => `(${time(p[0])}, ${pyFloatRepr(p[1])})`;
  if (raw.length > 7) {
    return `WellRecord('${raw.slice(0, 5).map(pair).join(", ")}, ..., ${pair(raw[raw.length - 1]!)}')`;
  }
  return `WellRecord(${raw.map(pair).join(", ")})`;
}

/**
 * A well as `print(well)` writes it.
 *
 * The two signal lines report the pair in the order the record holds it — time first — while the text
 * says signal first, so a well whose smallest signal is 13 at time 0.25 prints `Minum signal 0.25 at
 * time 13.00`. The misspelling and the transposition are both upstream's, and both are kept, because the
 * point of this port is to answer as Biopython answers.
 *
 * @param well - The well. @returns The summary.
 * @throws {@link ValueError} for a well with no time points, as Python's `min` of an empty sequence does.
 */
export function wellStr(well: WellRecord): string {
  const lines: string[] = [];
  // Upstream tests the plate itself first, and a plate with no wells is falsy, so a well whose plate was
  // never filled in prints no plate line even when that plate has an id.
  if (well.plate.size > 0 && well.plate.id) lines.push(`Plate ID: ${well.plate.id}`);
  if (well.id) lines.push(`Well ID: ${well.id}`);
  lines.push(`Time points: ${well.length}`);
  const pairs = well.getRaw();
  const lowest = extremum(pairs, (a, b) => a < b);
  const highest = extremum(pairs, (a, b) => a > b);
  lines.push(`Minum signal ${fixed(lowest[0])} at time ${fixed(lowest[1])}`);
  lines.push(`Maximum signal ${fixed(highest[0])} at time ${fixed(highest[1])}`);
  lines.push(wellRepr(well));
  return lines.join("\n");
}

/** `"%.2f" % x`. */
const fixed = (x: number): string => pyFormatFixed(x, 2);

/**
 * Python's `min`/`max` with `key=lambda x: x[1]`: the first pair whose signal wins.
 *
 * @param pairs - The time and signal pairs. @param better - Whether the first signal beats the second.
 * @returns The winning pair.
 * @throws {@link ValueError} for an empty well.
 */
function extremum(pairs: readonly TimeSignal[], better: (a: number, b: number) => boolean): TimeSignal {
  if (pairs.length === 0) throw new ValueError("min() iterable argument is empty");
  let best = pairs[0]!;
  for (const pair of pairs.slice(1)) if (better(pair[1], best[1])) best = pair;
  return best;
}
