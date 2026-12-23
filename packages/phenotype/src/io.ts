/**
 * `Bio.phenotype`'s own layer: `parse`, `read` and `write`, with the format names and their checks.
 *
 * Upstream takes a file name or a handle; this port takes the text, as every reader in this repository
 * does, and writes to anything with a `write` method.
 */
import { ValueError } from "@biolibs/core";
import { csvIterator } from "./csv-iterator.js";
import { jsonIterator } from "./json-iterator.js";
import { type WriteHandle, writeJson } from "./json-writer.js";
import { PlateRecord } from "./plate-record.js";

/** The formats that can be read. */
export const FORMAT_TO_ITERATOR: { [format: string]: (text: string) => IterableIterator<PlateRecord> } = {
  "pm-csv": csvIterator,
  "pm-json": jsonIterator,
};

/** The formats that can be written: JSON only, as upstream says. */
export const FORMAT_TO_WRITER: {
  [format: string]: (plates: Iterable<PlateRecord>, handle: WriteHandle) => number;
} = { "pm-json": writeJson };

/**
 * Check a format name the way both `parse` and `write` check it.
 *
 * @param format - The name.
 * @throws {@link ValueError} for an empty name or one that is not lower case, with upstream's wording.
 */
function checkFormat(format: string): void {
  if (typeof format !== "string") throw new TypeError("Need a string for the file format (lower case)");
  if (!format) throw new ValueError("Format required (lower case string)");
  if (format !== format.toLowerCase()) throw new ValueError(`Format string '${format}' should be lower case`);
}

/**
 * Read phenotype data into plates.
 *
 * @param text - The file's text. @param format - `pm-csv` or `pm-json`.
 * @returns The plates.
 * @throws {@link ValueError} for an unknown or badly spelled format.
 */
export function* parse(text: string, format: string): IterableIterator<PlateRecord> {
  checkFormat(format);
  const iterator = FORMAT_TO_ITERATOR[format];
  if (iterator === undefined) throw new ValueError(`Unknown format '${format}'`);
  yield* iterator(text);
}

/**
 * Read a file that holds exactly one plate.
 *
 * @param text - The file's text. @param format - `pm-csv` or `pm-json`.
 * @returns The plate.
 * @throws {@link ValueError} if the file holds no plate or more than one.
 */
export function read(text: string, format: string): PlateRecord {
  const iterator = parse(text, format);
  const first = iterator.next();
  if (first.done === true) throw new ValueError("No records found in handle");
  const second = iterator.next();
  if (second.done !== true) throw new ValueError("More than one record found in handle");
  return first.value;
}

/**
 * Write plates out.
 *
 * @param plates - One plate, or several. @param handle - Where to write. @param format - `pm-json`.
 * @returns How many plates were written.
 * @throws {@link ValueError} for any other format.
 */
export function write(
  plates: PlateRecord | Iterable<PlateRecord>, handle: WriteHandle, format: string,
): number {
  checkFormat(format);
  const writer = FORMAT_TO_WRITER[format];
  if (writer === undefined) throw new ValueError(`Unknown format '${format}'`);
  // A plate is itself iterable — over its wells — so a single one is wrapped before anything iterates it.
  const many: Iterable<PlateRecord> = plates instanceof PlateRecord ? [plates] : plates;
  return writer(many, handle);
}
