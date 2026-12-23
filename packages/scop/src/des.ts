/**
 * The SCOP DEScription file, which names every node of the hierarchy. Ported from `Bio.SCOP.Des`.
 *
 * A DES line has five tab-separated fields: the node's SCOP unique id, its two-letter type, its concise
 * classification string, its name (the SCOP id for a domain, `-` for everything else) and its
 * description.
 */
import { pyInt, ValueError } from "@biolibs/core";
import { splitLines } from "./lines.js";

/**
 * One node of the SCOP hierarchy, as the DES file describes it.
 *
 * @example
 * ```ts
 * const record = new Record("48724\tcl\tb\t-\tAll beta proteins");
 * record.sunid;         // 48724
 * record.nodetype;      // "cl"
 * record.name;          // "" -- the file's "-"
 * record.description;   // "All beta proteins"
 * ```
 */
export class Record {
  /** The node's SCOP unique identifier. `""` until a line is read, then a number. */
  sunid: number | string = "";

  /**
   * The two-letter node type: `cl` (class), `cf` (fold), `sf` (superfamily), `fa` (family),
   * `dm` (protein), `sp` (species) or `px` (domain). SCOP may add others.
   */
  nodetype = "";

  /** The SCOP concise classification string, e.g. `"b.1.2.1"`. */
  sccs = "";

  /** The SCOP id (sid) of a domain, e.g. `"d1anu1"`; empty for every other node type. */
  name = "";

  /** The node's description, e.g. `"All beta proteins"` or `"Fibronectin type III"`. */
  description = "";

  /**
   * Read one line of a DES file.
   *
   * @param line - The line. Omit it for an empty record.
   * @throws {@link ValueError} if the line does not have five tab-separated fields.
   */
  constructor(line?: string | null) {
    if (line) this.process(line);
  }

  /**
   * Read a DES line into this record (private in Biopython).
   *
   * @param line - The line to read. @throws {@link ValueError} for the wrong number of fields.
   */
  private process(line: string): void {
    const stripped = line.replace(/\s+$/u, ""); // no trailing whitespace
    const columns = stripped.split("\t"); // separate the tab-delineated cols
    if (columns.length !== 5) throw new ValueError(`I don't understand the format of ${stripped}`);

    const [sunid, nodetype, sccs, name, description] = columns as [string, string, string, string, string];
    this.nodetype = nodetype;
    this.sccs = sccs;
    this.name = name === "-" ? "" : name;
    this.description = description;
    this.sunid = pyInt(sunid);
  }

  /**
   * Write the record back as a DES line.
   *
   * @returns The five fields separated by tabs, with a trailing newline; an empty name is written as
   * `-`, the way the file has it.
   */
  toString(): string {
    const s: (string | number)[] = [this.sunid, this.nodetype, this.sccs, this.name || "-", this.description];
    return `${s.map(String).join("\t")}\n`;
  }
}

/**
 * Read a DES file, one record for each line.
 *
 * @param text - The file's text. Lines that begin with `#` are skipped.
 * @yields One {@link Record} per line.
 */
export function* parse(text: string): Generator<Record> {
  for (const line of splitLines(text)) {
    if (line.startsWith("#")) continue;
    yield new Record(line);
  }
}
