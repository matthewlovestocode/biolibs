/** KEGG's gene entries: Biopython's `Bio.KEGG.Gene`. */

import { pySplit, pyStrip } from "@biolibs/core";
import { current, readLinks, type Links } from "./compound.js";
import { last, linesOf, stripSemi, unpack } from "./py.js";
import { defaultWrap, NAME_WRAP, wrapKegg, writeKegg } from "./wrap.js";

/** One gene: Biopython's `Bio.KEGG.Gene.Record`. */
export class Record {
  /** The entry identifier, such as `"b1174"`. */
  entry = "";
  /** The gene's names. */
  name: string[] = [];
  /** What the gene is. */
  definition = "";
  /** The orthology groups it belongs to: `[identifier, role]`. */
  orthology: [string, string][] = [];
  /** The organism: `[identifier, name]`, or `""` until an `ORGANISM` line gives it. */
  organism: [string, string] | "" = "";
  /** Where the gene lies. */
  position = "";
  /** Motif databases and the motifs found. */
  motif: Links[] = [];
  /** Other databases and the gene's identifiers in them. */
  dblinks: Links[] = [];

  /**
   * The record in KEGG's layout: Python's `str(record)`. Biopython writes only the entry, the names and the
   * database links.
   *
   * @throws RuntimeError for a value Biopython's wrapping never finishes on; see `wrapKegg`.
   */
  toString(): string {
    return (
      writeKegg("ENTRY", [this.entry]) +
      writeKegg("NAME", this.name.map((line) => wrapKegg(line, NAME_WRAP))) +
      writeKegg("DBLINKS", this.dblinks.map((e) => wrapKegg(e[0] + ": " + e[1].join(" "), defaultWrap(9)))) +
      "///"
    );
  }
}

/**
 * Read every entry of a KEGG gene file: Biopython's `Bio.KEGG.Gene.parse`.
 *
 * @param text - The file's contents.
 * @returns The entries, lazily. An entry the file ends in the middle of is not given.
 * @throws ValueError if an `ORTHOLOGY` or `ORGANISM` line is not an identifier, two spaces and a name, or a
 * `MOTIF` or `DBLINKS` line is not a database, a colon, a space and identifiers.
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
    const data = pyStrip(line.slice(12));
    const key = current(keyword);
    if (key === "ENTRY       ") {
      record.entry = last(pySplit(data).slice(0, 1));
    } else if (key === "NAME        ") {
      record.name.push(stripSemi(data));
    } else if (key === "DEFINITION  ") {
      record.definition = data;
    } else if (key === "ORTHOLOGY   ") {
      const [id, name] = unpack(data.split("  "), 2);
      record.orthology.push([id!, name!]);
    } else if (key === "ORGANISM    ") {
      const [id, name] = unpack(data.split("  "), 2);
      record.organism = [id!, name!];
    } else if (key === "POSITION    ") {
      record.position = data;
    } else if (key === "MOTIF       ") {
      const [k, values] = unpack(data.split(": "), 2);
      record.motif.push([k!, pySplit(values!)]);
    } else if (key === "DBLINKS     ") {
      readLinks(record.dblinks, data, ": ");
    }
  }
}
