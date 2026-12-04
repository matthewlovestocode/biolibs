/** `parse` and `read`: Medline text into records. */

import { KeyError, pyRepr, pyRstrip } from "@biolibs/core";
import { StopIteration } from "./errors.js";
import { linesOf, slice, type MedlineSource } from "./lines.js";
import { Record, TEXT_KEYS } from "./record.js";

/**
 * A record's lines so far for one mnemonic.
 *
 * @throws {@link KeyError} naming the mnemonic if the record has none: a continuation line came before any
 * line it could continue.
 */
function entries(record: Record, key: string): string[] {
  const held = record.get(key);
  if (held === undefined) throw new KeyError(pyRepr(key));
  return held as string[];
}

/**
 * Join the single-valued fields of a finished record.
 *
 * @returns The last key of the record. Biopython's loop here reuses the variable that holds the current
 * mnemonic, so a continuation line straight after a blank line is filed under whichever key the record
 * before it happened to end on — and fails, since the new record has no such key yet.
 */
function finish(record: Record, key: string): string {
  for (const k of record.keys()) {
    key = k;
    if (TEXT_KEYS.has(k)) record.set(k, (record.get(k) as string[]).join(" "));
  }
  return key;
}

/**
 * Read Medline records one at a time: Biopython's `Bio.Medline.parse`.
 *
 * A line that starts with six spaces continues the line before it; any other line that is not blank starts
 * a value, its first four characters being the mnemonic and its text starting at the seventh. A blank line
 * ends a record. A continuation of a MeSH term (`MH`) or an affiliation (`AD`) is appended to that entry,
 * and a continuation of anything else becomes a further entry; one that is nothing but its indent stands for
 * a line break. Trailing whitespace is dropped from every line.
 *
 * @param source - A Medline file's text, or its lines.
 * @returns The records, lazily: a fault in the third record is raised only when the third is asked for.
 * @throws {@link KeyError} if a continuation line has nothing to continue.
 * @example
 * ```ts
 * for (const record of parse(text)) console.log(record.get("PMID"), record.get("TI"));
 * ```
 */
export function* parse(source: MedlineSource): Generator<Record> {
  let key = "";
  let record = new Record();
  for (const raw of linesOf(source)) {
    if (slice(raw, 0, 6) === "      ") {
      let line = pyRstrip(raw);
      // A continuation line that is all blank is a line break in the value, not an end of record.
      if (line === "") line = "      \n";
      if (key === "MH" || key === "AD") {
        const held = entries(record, key);
        // From the sixth character, so the space that separates the two parts is kept.
        held[held.length - 1] += slice(line, 5);
      } else {
        entries(record, key).push(slice(line, 6));
      }
    } else if (raw !== "\n" && raw !== "\r\n") {
      const line = pyRstrip(raw);
      key = pyRstrip(slice(line, 0, 4));
      if (!record.has(key)) record.set(key, []);
      (record.get(key) as string[]).push(slice(line, 6));
    } else if (record.size > 0) {
      key = finish(record, key);
      yield record;
      record = new Record();
    }
  }
  if (record.size > 0) {
    finish(record, key);
    yield record;
  }
}

/**
 * Read the first Medline record of a source: Biopython's `Bio.Medline.read`.
 *
 * Unlike most of Biopython's `read` functions this one does not object to there being more than one record;
 * the rest are simply not read.
 *
 * @param source - A Medline file's text, or its lines.
 * @returns The first record.
 * @throws {@link StopIteration} if there is no record.
 * @throws {@link KeyError} if a continuation line in the first record has nothing to continue.
 * @example
 * ```ts
 * read("PMID- 12230038\nTI  - The Bio* toolkits--a brief overview.\n").get("PMID");   // "12230038"
 * ```
 */
export function read(source: MedlineSource): Record {
  const first = parse(source).next();
  if (first.done === true) throw new StopIteration();
  return first.value;
}
