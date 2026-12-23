/**
 * The PM JSON writer: `Bio.phenotype.phen_micro.JsonWriter` and the `_toOPM` conversion behind it.
 *
 * A plate is written as the opm library writes one: its metadata, with the `csv_data` block replaced by
 * one holding only the plate type, and a `measurements` block whose `Hour` list is the union of every
 * well's times and whose well lists are read off at those times.
 */
import { AttributeError, PyFloat, ValueError } from "@biolibs/core";
import { CSV_DATA, HOUR, MEASUREMENTS, PLATE } from "./json-iterator.js";
import { PlateRecord } from "./plate-record.js";
import { type JsonValue, dumpNumber, pyJsonDumps } from "./py-json.js";

/** Somewhere to write to: anything with a `write` method, as upstream takes a file handle. */
export interface WriteHandle {
  /** Take the text. */
  write(text: string): void;
}

/** A handle that keeps what was written, for a caller that wants the text rather than a file. */
export class StringHandle implements WriteHandle {
  /** Everything written so far. */
  value = "";

  /** @param text - The text to append. */
  write(text: string): void {
    this.value += text;
  }
}

/**
 * Turn a plate into the object the JSON format holds.
 *
 * The plate's own metadata goes in first, then `csv_data` is **replaced** with a block naming only the
 * plate, which is why a round trip through the writer loses the strain and file metadata the CSV carried.
 * A time that one well never recorded is written as `NaN` for that well.
 *
 * @param plate - The plate.
 * @returns The object, ready to be written.
 * @throws {@link AttributeError} for anything that is not a plate, as Python does when it reaches for
 * the metadata: `write` hands a well's own contents straight here, and those are pairs.
 */
export function toOPM(plate: PlateRecord): { [key: string]: JsonValue } {
  if (!(plate instanceof PlateRecord)) {
    throw new AttributeError(`'${pyTypeName(plate)}' object has no attribute 'qualifiers'`);
  }
  const d: { [key: string]: JsonValue } = { ...(plate.qualifiers as { [key: string]: JsonValue }) };
  d[CSV_DATA] = { [PLATE]: plate.id };

  const measurements: { [key: string]: JsonValue } = { [HOUR]: [] };
  const times = new Set<number>();
  for (const [wid, w] of plate.wells) {
    measurements[wid] = [];
    for (const hour of w.signals.keys()) times.add(hour);
  }

  for (const hour of [...times].sort((a, b) => a - b)) {
    // The time keeps the kind of number it arrived as, so a file read in comes back out unchanged.
    const anyWell = [...plate.wells.values()].find((w) => w.integerTimes.has(hour));
    (measurements[HOUR] as JsonValue[]).push(anyWell === undefined ? new PyFloat(hour) : hour);
    for (const [wid, w] of plate.wells) {
      const signal = w.signals.has(hour) ? w.interpolate(hour) : Number.NaN;
      (measurements[wid] as JsonValue[]).push(new PyFloat(signal));
    }
  }
  d[MEASUREMENTS] = measurements;
  return d;
}

/**
 * The Python name of what was handed over, for the message above. A well iterates as pairs, and a pair
 * is a tuple in Python.
 *
 * @param x - The value. @returns Its type's name.
 */
function pyTypeName(x: unknown): string {
  if (x === null || x === undefined) return "NoneType";
  if (Array.isArray(x)) return "tuple";
  switch (typeof x) {
    case "string": return "str";
    case "number": return Number.isInteger(x) ? "int" : "float";
    case "boolean": return "bool";
    default: return (x as object).constructor.name;
  }
}

/**
 * Write plates as PM JSON.
 *
 * Upstream writes the whole set as one JSON list followed by a newline, however many plates there are.
 *
 * @param plates - The plates. @param handle - Where to write.
 * @returns How many plates were written.
 * @throws {@link ValueError} if a plate cannot be turned into the format.
 */
export function writeJson(plates: Iterable<PlateRecord>, handle: WriteHandle): number {
  const out = [...plates].map((plate) => {
    try {
      return toOPM(plate);
    } catch (e) {
      // Upstream turns any ValueError from the conversion into one of its own, and lets everything else
      // through.
      if (e instanceof ValueError) throw new ValueError("Could not export plate(s) in JSON format");
      throw e;
    }
  });
  handle.write(`${pyJsonDumps(out)}\n`);
  return out.length;
}

/** Re-exported so a caller can format one number the way the writer does. */
export { dumpNumber };
