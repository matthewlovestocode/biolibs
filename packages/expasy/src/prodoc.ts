/** Prodoc, the documentation entries of PROSITE: Biopython's `Bio.ExPASy.Prodoc`. */

import { IndexError, pyRstrip, pyStrip, ValueError } from "@biolibs/core";
import { from, PyException, TextHandle, unpack } from "./py.js";

/** One citation of a Prodoc entry: Biopython's `Bio.ExPASy.Prodoc.Reference`. */
export class Reference {
  /** The reference's number as written, such as `"1"` or `"E1"`. */
  number = "";
  /** The authors; empty for an electronic reference, which has an address in place of authors. */
  authors = "";
  /** The title and journal, with their line breaks; for an electronic reference, the address. */
  citation = "";
}

/** One Prodoc entry: Biopython's `Bio.ExPASy.Prodoc.Record`. */
export class Record {
  /** The accession, such as `"PDOC00100"`. */
  accession = "";
  /** The PROSITE entries documented here, each `[accession, name]`. */
  prositeRefs: [string, string][] = [];
  /** The free text, up to the first reference, with its line breaks. */
  text = "";
  /** The references, in order. */
  references: Reference[] = [];
}

/** How the lines of one part of an entry are read; `false` says the part is over. */
type LineReader = (record: Record, line: string) => boolean;

/** The character at `i`, or Python's complaint that the line is too short to have one. */
function charAt(line: string, i: number): string {
  if (i < 0 || i >= line.length) throw new IndexError("string index out of range");
  return line[i]!;
}

/** A `{PS…; NAME}` line, naming a PROSITE entry this one documents. */
function readPrositeReference(record: Record, raw: string): void {
  const line = pyRstrip(raw);
  if (!line.endsWith("}")) throw new ValueError(`I don't understand the Prosite reference on line\n${line}`);
  const [acc, name] = unpack(line.slice(1, -1).split("; "), 2);
  record.prositeRefs.push([acc!, name!]);
}

/** A line of the free text. */
const readText: LineReader = (record, line) => {
  record.text += line;
  return true;
};

/** The first line of a reference: `[ 1] Authors`, or `[E1] address`. */
function readReferenceStart(record: Record, line: string): void {
  const reference = new Reference();
  reference.number = pyStrip(line.slice(1, 3));
  // An electronic reference has its address where the others have authors.
  if (line[1] === "E") reference.citation = pyStrip(from(line, 4));
  else reference.authors = pyStrip(from(line, 4));
  record.references.push(reference);
}

/** A further line of a reference; a blank line ends the references. */
const readReference: LineReader = (record, line) => {
  if (pyStrip(line) === "") return false;
  const reference = record.references[record.references.length - 1]!;
  if (line.startsWith("     ")) {
    // The authors run on while their last line ended in a comma; after that it is the citation.
    if (charAt(reference.authors, reference.authors.length - 1) === ",") reference.authors += pyRstrip(from(line, 4));
    else reference.citation += from(line, 5);
    return true;
  }
  throw new PyException(`I don't understand the reference line\n${line}`);
};

/** A line of the copyright notice, which is not kept. */
const readCopyright: LineReader = () => true;

/**
 * Read one entry, from its `{PDOC…}` line to its `{END}`.
 *
 * @returns The entry, or `null` if only blank lines and `//` remain.
 */
function readOne(handle: TextHandle): Record | null {
  let line: string | undefined;
  for (const raw of handle) {
    const stripped = pyRstrip(raw);
    if (stripped !== "" && !stripped.startsWith("//")) { line = stripped; break; }
  }
  if (line === undefined) return null;
  const record = new Record();
  if (!line.startsWith("{PDOC")) throw new ValueError(`Line does not start with '{PDOC':\n${line}`);
  if (!line.endsWith("}")) throw new ValueError(`I don't understand accession line\n${line}`);
  record.accession = line.slice(1, -1);

  line = undefined;
  for (const raw of handle) {
    if (raw.startsWith("{PS")) readPrositeReference(record, raw);
    else { line = raw; break; }
  }
  if (line === undefined) throw new ValueError("Unexpected end of stream.");
  if (!line.startsWith("{BEGIN")) throw new ValueError(`Line does not start with '{BEGIN':\n${line}`);

  let readLine: LineReader | null = readText;
  for (const raw of handle) {
    if (raw.startsWith("{END}")) {
      for (const reference of record.references) {
        reference.citation = pyRstrip(reference.citation);
        reference.authors = pyRstrip(reference.authors);
      }
      return record;
    } else if (raw[0] === "[" && charAt(raw, 3) === "]" && charAt(raw, 4) === " ") {
      readReferenceStart(record, raw);
      readLine = readReference;
    } else if (raw.startsWith("+----")) {
      readLine = readCopyright;
    } else if (readLine !== null) {
      if (!readLine(record, raw)) readLine = null;
    }
  }
  throw new ValueError("Unexpected end of stream.");
}

/**
 * Read every entry of a Prodoc file: Biopython's `Bio.ExPASy.Prodoc.parse`.
 *
 * An entry is a `{PDOC…}` line, a `{PS…; NAME}` line for each PROSITE entry it documents, `{BEGIN}`, free
 * text, numbered references, a copyright notice and `{END}`. Text between the references and the notice is
 * not kept.
 *
 * @param text - The file's contents.
 * @returns The entries, lazily.
 * @throws {@link ValueError} if a line is not where the layout puts it, or the file ends inside an entry.
 * @throws {@link PyException} if a line among the references is not indented by five spaces.
 * @throws {@link IndexError} if a line starting `[` is too short to be a reference, or a reference with no
 * authors is continued.
 * @example
 * ```ts
 * for (const record of parse(text)) console.log(record.accession, record.prositeRefs, record.references.length);
 * ```
 */
export function* parse(text: string): Generator<Record> {
  const handle = new TextHandle(text);
  for (let record = readOne(handle); record !== null; record = readOne(handle)) yield record;
}

/**
 * Read a Prodoc file that holds exactly one entry: Biopython's `Bio.ExPASy.Prodoc.read`.
 *
 * @param text - The file's contents.
 * @returns The entry, or `null` if the file has none — Biopython returns `None` here and does not raise.
 * @throws {@link ValueError} ("More than one Prodoc record found") if any line follows the entry's `{END}`.
 * @throws As {@link parse} for a malformed entry.
 */
export function read(text: string): Record | null {
  const handle = new TextHandle(text);
  const record = readOne(handle);
  if (handle.readline() !== "") throw new ValueError("More than one Prodoc record found");
  return record;
}
