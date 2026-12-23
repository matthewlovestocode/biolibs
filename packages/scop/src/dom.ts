/**
 * The SCOP DOMain file, an older listing of domains with their place in the hierarchy written as a
 * dotted string. Ported from `Bio.SCOP.Dom`.
 *
 * A DOM line has four tab-separated fields: the domain's SCOP id, the PDB id, the residues, and the
 * hierarchy as `1.001.001.001.001.001`.
 */
import { ValueError } from "@biolibs/core";
import { Residues } from "./residues.js";
import { splitLines } from "./lines.js";

/**
 * One SCOP domain, as the DOM file describes it.
 *
 * @example
 * ```ts
 * const record = new Record("d1sctg_\t1sct\tg:\t1.001.001.001.001.001");
 * record.sid;                  // "d1sctg_"
 * String(record.residues);     // "1sct g:"
 * record.hierarchy;            // "1.001.001.001.001.001"
 * ```
 */
export class Record {
  /** The SCOP id of the entry, e.g. `"d1anu1"`. */
  sid = "";

  /**
   * The domain definition. An empty array until a line is read, which is Biopython's own starting
   * value and not a {@link Residues}.
   */
  residues: Residues | never[] = [];

  /** Where this domain sits in the hierarchy, as a dotted string. */
  hierarchy = "";

  /**
   * Read one line of a DOM file.
   *
   * @param line - The line. Omit it for an empty record.
   * @throws {@link ValueError} if the line does not have four tab-separated fields.
   */
  constructor(line?: string | null) {
    if (line) this.process(line);
  }

  /**
   * Read a DOM line into this record (private in Biopython).
   *
   * @param line - The line to read. @throws {@link ValueError} for the wrong number of fields.
   */
  private process(line: string): void {
    const stripped = line.replace(/\s+$/u, ""); // no trailing whitespace
    const columns = stripped.split("\t"); // separate the tab-delineated cols
    if (columns.length !== 4) throw new ValueError(`I don't understand the format of ${stripped}`);

    const [sid, pdbid, res, hierarchy] = columns as [string, string, string, string];
    this.sid = sid;
    this.hierarchy = hierarchy;
    const residues = new Residues(res);
    residues.pdbid = pdbid;
    this.residues = residues;
  }

  /**
   * Write the record back as a DOM line.
   *
   * @returns The fields separated by tabs, with a trailing newline. The residues are written with
   * their space turned into a tab, which splits the PDB id from the fragments.
   */
  toString(): string {
    // An unset `residues` is Biopython's empty list, which prints as `[]`.
    const written = this.residues instanceof Residues ? String(this.residues) : "[]";
    const s = [this.sid, written.replaceAll(" ", "\t"), this.hierarchy];
    return `${s.join("\t")}\n`;
  }
}

/**
 * Read a DOM file, one record for each line.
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
