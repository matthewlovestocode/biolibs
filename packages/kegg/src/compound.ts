/** KEGG's compound entries: Biopython's `Bio.KEGG.Compound`. */

import { pySplit, pyStrip, UnboundLocalError } from "@biolibs/core";
import { last, linesOf, stripSemi, unpack } from "./py.js";
import { defaultWrap, NAME_WRAP, structWrap, wrapKegg, writeKegg } from "./wrap.js";

/** A database and the identifiers a record has in it: `[database, identifiers]`. */
export type Links = [database: string, ids: string[]];

/** A pathway a compound takes part in: `["PATH", map identifier, name]`. */
export type Pathway = [database: string, id: string, name: string];

/** One compound: Biopython's `Bio.KEGG.Compound.Record`. */
export class Record {
  /** The entry identifier, such as `"C00023"`. */
  entry = "";
  /** The compound's names. */
  name: string[] = [];
  /** The chemical formula. */
  formula = "";
  /** The molecular weight, as written; from a `MASS` or an `EXACT_MASS` line. */
  mass = "";
  /** The pathways the compound takes part in. */
  pathway: Pathway[] = [];
  /** EC numbers of the enzymes that act on it. */
  enzyme: string[] = [];
  /** Structure databases and identifiers. No line of a compound file fills this; it is written if set. */
  structures: Links[] = [];
  /** Other databases and the compound's identifiers in them. */
  dblinks: Links[] = [];

  /**
   * The record in KEGG's layout: Python's `str(record)`. Items with nothing in them are left out, long
   * values are wrapped, and the text ends with `///`.
   *
   * @throws RuntimeError for a value Biopython's wrapping never finishes on; see `wrapKegg`.
   */
  toString(): string {
    return (
      writeKegg("ENTRY", [this.entry]) +
      writeKegg("NAME", this.name.map((line) => wrapKegg(line, NAME_WRAP))) +
      writeKegg("FORMULA", [this.formula]) +
      writeKegg("MASS", [this.mass]) +
      writeKegg("PATHWAY", this.pathway.map((e) => wrapKegg(e[0] + "  " + e[1], defaultWrap(16)))) +
      writeKegg("ENZYME", this.enzyme.map((line) => wrapKegg(line, NAME_WRAP))) +
      writeKegg("STRUCTURES", this.structures.map((e) => wrapKegg(e[0] + ": " + e[1].join("  ") + "  ", structWrap(5)))) +
      writeKegg("DBLINKS", this.dblinks.map((e) => wrapKegg(e[0] + ": " + e[1].join(" "), defaultWrap(9)))) +
      "///"
    );
  }
}

/**
 * A `DBLINKS` line: `database: id id`, or more identifiers for the database on the line above.
 *
 * @param links - The record's links so far.
 * @param data - The line's data.
 * @param sep - What Biopython splits the database from its identifiers at, which differs between modules.
 */
export function readLinks(links: Links[], data: string, sep: string): void {
  if (data.includes(":")) {
    const [key, values] = unpack(data.split(sep), 2);
    links.push([key!, pySplit(values!)]);
  } else {
    last(links)[1].push(...pySplit(data));
  }
}

/**
 * The keyword a line belongs to.
 *
 * @throws {@link UnboundLocalError} if the file's first line is a continuation, so there is no keyword yet.
 */
export function current(keyword: string | undefined): string {
  if (keyword === undefined) throw new UnboundLocalError("cannot access local variable 'keyword' where it is not associated with a value");
  return keyword;
}

/**
 * Read every entry of a KEGG compound file: Biopython's `Bio.KEGG.Compound.parse`.
 *
 * A line's first twelve characters are its keyword, or blank to continue the keyword above; `///` ends an
 * entry. Lines with a keyword the parser does not know are passed over. An entry the file ends in the middle
 * of is not given.
 *
 * @param text - The file's contents.
 * @returns The entries, lazily.
 * @throws ValueError if a `PATHWAY` line is not an identifier, two spaces and a name, or a `DBLINKS` line has
 * more than one colon.
 * @throws IndexError if an `ENTRY` line has nothing after the keyword, or a `DBLINKS` line with no colon
 * comes first.
 * @example
 * ```ts
 * for (const record of parse(text)) console.log(record.entry, record.name[0]);
 * ```
 */
export function* parse(text: string): Generator<Record> {
  let record = new Record();
  let keyword: string | undefined;
  for (const line of linesOf(text)) {
    if (line.slice(0, 3) === "///") {
      yield record;
      record = new Record();
      continue;
    }
    if (line.slice(0, 12) !== "            ") keyword = line.slice(0, 12);
    let data = pyStrip(line.slice(12));
    const key = current(keyword);
    if (key === "ENTRY       ") {
      record.entry = last(pySplit(data).slice(0, 1));
    } else if (key === "NAME        ") {
      record.name.push(stripSemi(data));
    } else if (key === "ENZYME      ") {
      // EC numbers are laid out in columns sixteen characters wide.
      while (data !== "") {
        record.enzyme.push(pyStrip(data.slice(0, 16)));
        data = data.slice(16);
      }
    } else if (key === "PATHWAY     ") {
      const [map, name] = unpack(data.split("  "), 2);
      record.pathway.push(["PATH", map!, name!]);
    } else if (key === "FORMULA     ") {
      record.formula = data;
    } else if (key === "MASS        " || key === "EXACT_MASS  ") {
      record.mass = data;
    } else if (key === "DBLINKS     ") {
      readLinks(record.dblinks, data, ":");
    }
  }
}
