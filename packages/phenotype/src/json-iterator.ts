/**
 * The PM JSON parser: `Bio.phenotype.phen_micro.JsonIterator`.
 *
 * A PM JSON file is what the opm library saves: one object per plate, or a single object, holding a
 * `csv_data` block of metadata and a `measurements` block whose `Hour` list gives the time points and
 * whose other keys are the wells.
 */
import { AttributeError, IndexError, KeyError, PyFloat, ValueError } from "@biolibs/core";
import { normalizePlateId } from "./plate-id.js";
import { PlateRecord, type Qualifiers } from "./plate-record.js";
import { pyJsonLoads } from "./py-json-loads.js";
import type { JsonValue } from "./py-json.js";
import { WellRecord } from "./well-record.js";

/** The key the metadata block sits under, as opm's authors set it. */
export const CSV_DATA = "csv_data";

/** The key the measurements sit under. */
export const MEASUREMENTS = "measurements";

/** The key of the time points inside the measurements. */
export const HOUR = "Hour";

/** The key of the plate type inside the metadata, which is where the plate id comes from. */
export const PLATE = "Plate Type";

/**
 * Read PM JSON text into plates.
 *
 * @param text - The file's text.
 * @returns The plates, one per object in the file.
 * @throws {@link ValueError} if the text is not JSON, {@link TypeError} if an entry is not an object,
 * and {@link KeyError} if the plate id or the time points are missing — each with upstream's wording.
 */
export function* jsonIterator(text: string): IterableIterator<PlateRecord> {
  let data: JsonValue;
  try {
    data = pyJsonLoads(text);
  } catch {
    throw new ValueError("Could not parse JSON file");
  }

  // One plate or several: a file holding a single object is read as a file of one. Anything else is
  // iterated as Python would iterate it, which for a number means not at all.
  let plates: JsonValue[];
  if (Array.isArray(data)) plates = data;
  else if (typeof data === "string") plates = [...data];
  else if (data !== null && typeof data === "object" && !(data instanceof PyFloat)) plates = [data];
  else throw new TypeError(`'${pyTypeName(data)}' object is not iterable`);

  for (const pobj of plates) {
    if (pobj === null || typeof pobj !== "object" || Array.isArray(pobj) || pobj instanceof PyFloat) {
      throw new TypeError("Malformed JSON input");
    }
    const record = pobj as { [key: string]: JsonValue };
    const csvData = record[CSV_DATA];
    if (csvData === undefined) throw new KeyError("Could not retrieve plate id");
    if (csvData === null || typeof csvData !== "object" || Array.isArray(csvData)) {
      throw new TypeError("Malformed JSON input");
    }
    const rawID = (csvData as { [key: string]: JsonValue })[PLATE];
    if (rawID === undefined) throw new KeyError("Could not retrieve plate id");
    if (typeof rawID !== "string") {
      // Upstream asks the id whether it starts with the prefix, which only a string answers.
      throw new AttributeError(`'${pyTypeName(rawID)}' object has no attribute 'startswith'`);
    }
    const plateID = normalizePlateId(rawID);

    const measurements = record[MEASUREMENTS];
    if (measurements === undefined || measurements === null || typeof measurements !== "object"
      || Array.isArray(measurements)) {
      throw new KeyError("Could not retrieve the time points");
    }
    const wellsIn = measurements as { [key: string]: JsonValue };
    const hours = wellsIn[HOUR];
    if (hours === undefined || !Array.isArray(hours)) throw new KeyError("Could not retrieve the time points");
    const times = hours.map(asNumber);

    const plate = new PlateRecord(plateID);
    for (const [k, column] of Object.entries(wellsIn)) {
      if (k === HOUR) continue;
      if (!Array.isArray(column)) throw new TypeError("Malformed JSON input");
      const signals = new Map<number, number>();
      const integers: number[] = [];
      for (let i = 0; i < times.length; i++) {
        const value = column[i];
        if (value === undefined) throw new IndexError("list index out of range");
        signals.set(times[i]!, asNumber(value));
        if (!(hours[i] instanceof PyFloat)) integers.push(times[i]!);
      }
      const well = new WellRecord(k, plate, signals);
      for (const t of integers) well.integerTimes.add(t);
      plate.set(k, well);
    }

    // The measurements are dropped and whatever else the object held becomes the metadata.
    const qualifiers: Qualifiers = {};
    for (const [k, v] of Object.entries(record)) if (k !== MEASUREMENTS) qualifiers[k] = v;
    plate.qualifiers = qualifiers;

    yield plate;
  }
}

/**
 * A measurement as a number, boxed or not.
 *
 * @param value - The JSON value.
 * @returns Its numeric value.
 * @throws {@link TypeError} if it is not a number, as Python's arithmetic on it would.
 */
function asNumber(value: JsonValue): number {
  if (typeof value === "number") return value;
  if (value instanceof PyFloat) return value.value;
  throw new TypeError("Malformed JSON input");
}

/**
 * The Python name of a JSON value's type, for the attribute error above.
 *
 * @param value - The value. @returns `int`, `float`, `list`, `dict`, `bool` or `NoneType`.
 */
function pyTypeName(value: JsonValue): string {
  if (value === null) return "NoneType";
  if (value instanceof PyFloat) return "float";
  if (Array.isArray(value)) return "list";
  if (typeof value === "boolean") return "bool";
  if (typeof value === "number") return "int";
  if (typeof value === "string") return "str";
  return "dict";
}
