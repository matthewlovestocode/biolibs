/** ENZYME, the nomenclature database of EC numbers: Biopython's `Bio.ExPASy.Enzyme`. */

import { AssertionError, pyRepr, pyRstrip, pyStrip, ValueError } from "@biolibs/core";
import { from, rstripSemi, started, TextHandle, unpack, upTo } from "./py.js";

/** A value in an ENZYME record: a string, a list of strings, or the list of Swiss-Prot pairs. */
export type EnzymeValue = string | string[] | [string, string][];

/**
 * One ENZYME entry: Biopython's `Bio.ExPASy.Enzyme.Record`, a dictionary with these keys.
 *
 * - `ID`: the EC number
 * - `DE`: the recommended name
 * - `AN`: alternative names, a list
 * - `CA`: the catalytic activity
 * - `CF`: cofactors
 * - `CC`: comments, a list, one for each `-!-`
 * - `PR`: PROSITE documentation entries, a list of accessions
 * - `DR`: Swiss-Prot entries, a list of `[accession, name]`
 */
export class Record extends Map<string, EnzymeValue> {
  /** An entry with every key present and empty. */
  constructor() {
    super();
    this.set("ID", "");
    this.set("DE", "");
    this.set("AN", []);
    this.set("CA", "");
    this.set("CF", "");
    this.set("CC", []);
    this.set("PR", []);
    this.set("DR", []);
  }

  /** A string field. */
  private text(key: string): string {
    return this.get(key) as string;
  }

  /** A list field. */
  private list(key: string): string[] {
    return this.get(key) as string[];
  }

  /** @returns Python's `repr(record)`: `Record (1.1.1.1, alcohol dehydrogenase.)`. */
  repr(): string {
    if (this.text("ID") === "") return "Record ( )";
    return this.text("DE") !== "" ? `Record (${this.text("ID")}, ${this.text("DE")})` : `Record (${this.text("ID")})`;
  }

  /** @returns Python's `str(record)`: one line for each key, with the Swiss-Prot entries only counted. */
  override toString(): string {
    return [
      "ID: " + this.text("ID"),
      "DE: " + this.text("DE"),
      "AN: " + pyRepr(this.list("AN")),
      "CA: '" + this.text("CA") + "'",
      "CF: " + this.text("CF"),
      "CC: " + pyRepr(this.list("CC")),
      "PR: " + pyRepr(this.list("PR")),
      `DR: ${this.list("DR").length} Records`,
    ].join("\n");
  }
}

/**
 * Read one entry, up to and including its `//`.
 *
 * @returns The entry, or `null` if the file ended with none started.
 */
function readOne(handle: TextHandle): Record | null {
  let record: Record | null = null;
  for (const line of handle) {
    const key = upTo(line, 2);
    let value = pyRstrip(from(line, 5));
    if (key === "ID") {
      record = new Record();
      record.set("ID", value);
    } else if (key === "DE") {
      const r = started(record);
      r.set("DE", (r.get("DE") as string) + value);
    } else if (key === "AN") {
      const names = started(record).get("AN") as string[];
      // A name runs on to the next line until one ends in a full stop.
      if (names.length > 0 && !names[names.length - 1]!.endsWith(".")) names[names.length - 1] += " " + value;
      else names.push(value);
    } else if (key === "CA") {
      const r = started(record);
      r.set("CA", (r.get("CA") as string) + value);
    } else if (key === "DR") {
      for (const pair of rstripSemi(value).split(";")) {
        const [t1, t2] = unpack(pair.split(","), 2);
        (started(record).get("DR") as [string, string][]).push([pyStrip(t1!), pyStrip(t2!)]);
      }
    } else if (key === "CF") {
      const r = started(record);
      r.set("CF", r.get("CF") !== "" ? (r.get("CF") as string) + " " + value : value);
    } else if (key === "PR") {
      if (!value.startsWith("PROSITE; ")) throw new AssertionError("");
      value = rstripSemi(from(value, 9));
      (started(record).get("PR") as string[]).push(value);
    } else if (key === "CC") {
      if (value.startsWith("-!- ")) {
        (started(record).get("CC") as string[]).push(from(value, 4));
      } else if (value.startsWith("    ")) {
        const comments = started(record).get("CC") as string[];
        if (comments.length > 0) comments[comments.length - 1] += from(value, 3);
      }
      // Any other comment line is the copyright notice at the head of the file, and is skipped.
    } else if (key === "//") {
      if (record !== null) return record;
      // Otherwise this closes the copyright notice.
    }
  }
  if (record !== null) throw new ValueError("Unexpected end of stream");
  return null;
}

/**
 * Read every entry of an ENZYME file: Biopython's `Bio.ExPASy.Enzyme.parse`.
 *
 * @param text - The file's contents.
 * @returns The entries, lazily: a fault in a later entry is raised only when that entry is asked for.
 * @throws {@link ValueError} if the file ends inside an entry, or a `DR` line is not pairs of `accession, name;`.
 * @throws {@link AssertionError} if a `PR` line does not start `PROSITE; `.
 * @throws TypeError if a line other than `ID` or a comment comes before the first entry.
 * @example
 * ```ts
 * for (const record of parse(text)) console.log(record.get("ID"), record.get("DE"));
 * ```
 */
export function* parse(text: string): Generator<Record> {
  const handle = new TextHandle(text);
  for (let record = readOne(handle); record !== null; record = readOne(handle)) yield record;
}

/**
 * Read an ENZYME file that holds exactly one entry: Biopython's `Bio.ExPASy.Enzyme.read`.
 *
 * @param text - The file's contents.
 * @returns The entry, or `null` if the file has none — Biopython returns `None` here and does not raise.
 * @throws {@link ValueError} ("More than one ENZYME record found") if anything follows the entry's `//`.
 * @throws As {@link parse} for a malformed entry.
 */
export function read(text: string): Record | null {
  const handle = new TextHandle(text);
  const record = readOne(handle);
  if (handle.read() !== "") throw new ValueError("More than one ENZYME record found");
  return record;
}
