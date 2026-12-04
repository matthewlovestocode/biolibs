/** Cellosaurus, the knowledge resource on cell lines: Biopython's `Bio.ExPASy.cellosaurus`. */

import { PyTuple, pyRepr, pyRstrip, pyStrip, ValueError } from "@biolibs/core";
import { from, started, TextHandle, unpack, upTo } from "./py.js";

/** A value in a Cellosaurus record: a string, a list of strings, or the list of cross-reference pairs. */
export type CellosaurusValue = string | string[] | PyTuple<string>[];

/** The line codes whose value is one string; a code that repeats has its lines run together. */
const STRINGS = new Set(["AC", "AS", "SY", "SX", "AG", "CA", "DT"]);
/** The line codes whose value is a list, one item for each line. */
const LISTS = new Set(["RX", "WW", "CC", "ST", "DI", "OX", "HI", "OI"]);

/**
 * One cell line: Biopython's `Bio.ExPASy.cellosaurus.Record`, a dictionary keyed by line code.
 *
 * Strings: `ID` the name, `AC` the accession, `AS` secondary accessions, `SY` synonyms, `SX` sex, `AG` age
 * of the donor, `CA` category, `DT` dates. Lists of strings: `RX` references, `WW` web pages, `CC` comments,
 * `ST` the STR profile, `DI` diseases, `OX` species, `HI` hierarchy, `OI` lines from the same individual.
 * `DR`, the cross-references, is a list of `(database, identifier)` pairs.
 */
export class Record extends Map<string, CellosaurusValue> {
  /** A record with every key present and empty. */
  constructor() {
    super();
    for (const key of ["ID", "AC", "AS", "SY"]) this.set(key, "");
    for (const key of ["DR", "RX", "WW", "CC", "ST", "DI", "OX", "HI", "OI"]) this.set(key, []);
    for (const key of ["SX", "AG", "CA", "DT"]) this.set(key, "");
  }

  /** @returns Python's `repr(record)`: `Record (#15310-LN, CVCL_E548)`. */
  repr(): string {
    const id = this.get("ID") as string;
    const ac = this.get("AC") as string;
    if (id === "") return "Record ( )";
    return ac !== "" ? `Record (${id}, ${ac})` : `Record (${id})`;
  }

  /** @returns Python's `str(record)`: every key and its value on one line. */
  override toString(): string {
    let out = "ID: " + (this.get("ID") as string);
    for (const key of ["AC", "AS", "SY"]) out += ` ${key}: ` + (this.get(key) as string);
    for (const key of ["DR", "RX", "WW", "CC", "ST", "DI", "OX", "HI", "OI"]) out += ` ${key}: ` + pyRepr(this.get(key));
    for (const key of ["SX", "AG", "CA", "DT"]) out += ` ${key}: ` + (this.get(key) as string);
    return out;
  }
}

/**
 * Read one record, up to and including its `//`.
 *
 * @returns The record, or `null` if the file ended with none started.
 */
function readOne(handle: TextHandle): Record | null {
  let record: Record | null = null;
  for (const line of handle) {
    const key = upTo(line, 2);
    const value = pyRstrip(from(line, 5));
    if (key === "ID") {
      record = new Record();
      record.set("ID", value);
    } else if (STRINGS.has(key)) {
      const r = started(record);
      r.set(key, (r.get(key) as string) + value);
    } else if (LISTS.has(key)) {
      (started(record).get(key) as string[]).push(value);
    } else if (key === "DR") {
      const [k, v] = unpack(value.split(";"), 2);
      (started(record).get("DR") as PyTuple<string>[]).push(PyTuple.from([pyStrip(k!), pyStrip(v!)]) as PyTuple<string>);
    } else if (key === "//") {
      if (record !== null) return record;
    }
  }
  if (record !== null) throw new ValueError("Unexpected end of stream");
  return null;
}

/**
 * Read every record of a Cellosaurus file: Biopython's `Bio.ExPASy.cellosaurus.parse`.
 *
 * Lines before the first `ID` that carry no known line code — the banner at the head of the file — are
 * passed over.
 *
 * @param text - The file's contents.
 * @returns The records, lazily.
 * @throws {@link ValueError} if the file ends inside a record, or a `DR` line is not `database; identifier`.
 * @throws TypeError if a line with a known code comes before the first `ID`.
 * @example
 * ```ts
 * for (const record of parse(text)) if ((record.get("OX") as string[])[0]?.includes("Homo sapiens")) console.log(record.get("ID"));
 * ```
 */
export function* parse(text: string): Generator<Record> {
  const handle = new TextHandle(text);
  for (let record = readOne(handle); record !== null; record = readOne(handle)) yield record;
}

/**
 * Read a Cellosaurus file that holds exactly one record: Biopython's `Bio.ExPASy.cellosaurus.read`.
 *
 * @param text - The file's contents.
 * @returns The record, or `null` if the file has none — Biopython returns `None` here and does not raise.
 * @throws {@link ValueError} ("More than one cell line record found") if anything follows the record's `//`.
 * @throws As {@link parse} for a malformed record.
 */
export function read(text: string): Record | null {
  const handle = new TextHandle(text);
  const record = readOne(handle);
  if (handle.read() !== "") throw new ValueError("More than one cell line record found");
  return record;
}
