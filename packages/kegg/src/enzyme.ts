/** KEGG's enzyme entries: Biopython's `Bio.KEGG.Enzyme`. */

import { IndexError, pySplit, pyStrip, ValueError } from "@biolibs/core";
import { current, readLinks, type Links } from "./compound.js";
import { last, linesOf, splitWords, stripSemi, unpack } from "./py.js";
import { defaultWrap, NAME_WRAP, RXN_WRAP, structWrap, wrapKegg, writeKegg } from "./wrap.js";

/** Something named in another database: `[database, identifier, name]`. */
export type Named = [database: string, id: string, name: string];

/** One enzyme: Biopython's `Bio.KEGG.Enzyme.Record`. */
export class Record {
  /** The EC number, without the `EC ` before it. */
  entry = "";
  /** The enzyme's names. */
  name: string[] = [];
  /** The classification, one term to a line. */
  classname: string[] = [];
  /** The systematic name. */
  sysname: string[] = [];
  /** The reactions catalysed. */
  reaction: string[] = [];
  /** The substrates. */
  substrate: string[] = [];
  /** The products. */
  product: string[] = [];
  /** The inhibitors. */
  inhibitor: string[] = [];
  /** The cofactors. */
  cofactor: string[] = [];
  /** The effectors. */
  effector: string[] = [];
  /** The comment, a line to an item. */
  comment: string[] = [];
  /** The pathways the enzyme takes part in. */
  pathway: Named[] = [];
  /** Organisms and the genes that encode the enzyme in each. */
  genes: Links[] = [];
  /** Diseases the enzyme is associated with. */
  disease: Named[] = [];
  /** Structure databases and identifiers. */
  structures: Links[] = [];
  /** Other databases and the enzyme's identifiers in them. */
  dblinks: Links[] = [];

  /**
   * The record in KEGG's layout: Python's `str(record)`. Items with nothing in them are left out, long
   * values are wrapped, and the text ends with `///`.
   *
   * @throws RuntimeError for a value Biopython's wrapping never finishes on; see `wrapKegg`.
   */
  toString(): string {
    const names = (item: string, values: string[]): string => writeKegg(item, values.map((line) => wrapKegg(line, NAME_WRAP)));
    return (
      writeKegg("ENTRY", ["EC " + this.entry]) +
      names("NAME", this.name) +
      writeKegg("CLASS", this.classname) +
      names("SYSNAME", this.sysname) +
      writeKegg("REACTION", this.reaction.map((line) => wrapKegg(line, RXN_WRAP))) +
      names("SUBSTRATE", this.substrate) +
      names("PRODUCT", this.product) +
      names("INHIBITOR", this.inhibitor) +
      names("COFACTOR", this.cofactor) +
      names("EFFECTOR", this.effector) +
      writeKegg("COMMENT", this.comment.map((line) => wrapKegg(line, defaultWrap(0)))) +
      writeKegg("PATHWAY", this.pathway.map((e) => wrapKegg(e[0] + ": " + e[1] + "  " + e[2], defaultWrap(16)))) +
      writeKegg("GENES", this.genes.map((e) => wrapKegg(e[0] + ": " + e[1].join(" "), defaultWrap(5)))) +
      writeKegg("DISEASE", this.disease.map((e) => wrapKegg(e[0] + ": " + e[1] + "  " + e[2], defaultWrap(13)))) +
      writeKegg("STRUCTURES", this.structures.map((e) => wrapKegg(e[0] + ": " + e[1].join("  ") + "  ", structWrap(5)))) +
      // Not wrapped: Biopython writes one line for each database.
      writeKegg("DBLINKS", this.dblinks.map((e) => e[0] + ": " + e[1].join("  "))) +
      "///"
    );
  }
}

/** A gene identifier without the name that follows it in brackets. */
const bare = (value: string): string => value.split("(")[0]!;

/**
 * Read every entry of a KEGG enzyme file: Biopython's `Bio.KEGG.Enzyme.parse`.
 *
 * @param text - The file's contents.
 * @returns The entries, lazily. An entry the file ends in the middle of is not given.
 * @throws ValueError if a `DBLINKS`, `DISEASE` or `PATHWAY` line does not have the parts its layout needs.
 * @throws IndexError if an `ENTRY` line has no EC number after `EC`, or a line that continues a `DBLINKS`,
 * `DISEASE`, `GENES` or `STRUCTURES` item comes before any such item.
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
      const words = pySplit(data);
      if (words.length < 2) throw new IndexError("list index out of range");
      record.entry = words[1]!;
    } else if (key === "CLASS       ") record.classname.push(data);
    else if (key === "COFACTOR    ") record.cofactor.push(data);
    else if (key === "COMMENT     ") record.comment.push(data);
    else if (key === "DBLINKS     ") readLinks(record.dblinks, data, ":");
    else if (key === "DISEASE     ") {
      if (data.includes(":")) {
        const [database, rest] = unpack(data.split(":"), 2);
        const [number, name] = unpack(splitWords(rest!, 1), 2);
        record.disease.push([database!, number!, name!]);
      } else {
        const row = last(record.disease);
        row[2] = row[2] + " " + data;
      }
    } else if (key === "EFFECTOR    ") record.effector.push(stripSemi(data));
    else if (key === "GENES       ") {
      // An organism code is three or four letters, a colon and a space; anything else continues the last.
      if (data.slice(3, 5) === ": " || data.slice(4, 6) === ": ") {
        const at = data.indexOf(":");
        record.genes.push([data.slice(0, at), pySplit(data.slice(at + 1)).map(bare)]);
      } else {
        const row = last(record.genes);
        for (const value of pySplit(data)) row[1].push(bare(value));
      }
    } else if (key === "INHIBITOR   ") record.inhibitor.push(stripSemi(data));
    else if (key === "NAME        ") record.name.push(stripSemi(data));
    else if (key === "PATHWAY     ") {
      if (data.slice(0, 5) === "PATH:") {
        const [, mapNum, name] = unpack(splitWords(data, 2), 3);
        record.pathway.push(["PATH", mapNum!, name!]);
      } else {
        const [ecNum, name] = unpack(splitWords(data, 1), 2);
        record.pathway.push(["PATH", ecNum!, name!]);
      }
    } else if (key === "PRODUCT     ") record.product.push(stripSemi(data));
    else if (key === "REACTION    ") record.reaction.push(stripSemi(data));
    else if (key === "STRUCTURES  ") {
      if (data.slice(0, 4) === "PDB:") record.structures.push([data.slice(0, 3), pySplit(data.slice(4))]);
      else last(record.structures)[1].push(...pySplit(data));
    } else if (key === "SUBSTRATE   ") record.substrate.push(stripSemi(data));
    else if (key === "SYSNAME     ") record.sysname.push(stripSemi(data));
  }
}

/**
 * Read a KEGG enzyme file that holds exactly one entry: Biopython's `Bio.KEGG.Enzyme.read`.
 *
 * @param text - The file's contents.
 * @returns The entry.
 * @throws {@link ValueError} ("No records found in handle") if there is no complete entry, and ("More than
 * one record found in handle") if there is a second.
 * @throws As {@link parse} for a malformed entry.
 */
export function read(text: string): Record {
  const records = parse(text);
  const first = records.next();
  if (first.done === true) throw new ValueError("No records found in handle");
  if (records.next().done !== true) throw new ValueError("More than one record found in handle");
  return first.value;
}
