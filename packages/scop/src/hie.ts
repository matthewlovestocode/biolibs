/**
 * The SCOP HIErarchy file, which links each node of the hierarchy to its parent and children. Ported
 * from `Bio.SCOP.Hie`.
 *
 * A HIE line has three tab-separated fields: the node's SCOP unique id, its parent's, and its
 * children's as a comma-separated list. A `-` stands in for a missing parent or no children.
 */
import { pyInt, ValueError } from "@biolibs/core";
import { splitLines } from "./lines.js";

/**
 * One node's place in the hierarchy, as the HIE file describes it.
 *
 * @example
 * ```ts
 * const record = new Record("49267\t49266\t49268,49269");
 * record.sunid;      // 49267
 * record.parent;     // 49266
 * record.children;   // [49268, 49269]
 * ```
 */
export class Record {
  /** This node's SCOP unique identifier. `""` for the file's `-`. */
  sunid: number | string = "";

  /** The parent's SCOP unique identifier. `""` for the root, whose parent field is `-`. */
  parent: number | string = "";

  /**
   * The children's SCOP unique identifiers, in the order the file lists them. Numbers when a line was
   * read; {@link Node.toHieRecord} fills them in as text, as Biopython does.
   */
  children: (number | string)[] = [];

  /**
   * Read one line of a HIE file.
   *
   * @param line - The line. Omit it for an empty record.
   * @throws {@link ValueError} if the line does not have three tab-separated fields.
   */
  constructor(line?: string | null) {
    if (line) this.process(line);
  }

  /**
   * Read a HIE line into this record (private in Biopython).
   *
   * @param line - The line to read. @throws {@link ValueError} for the wrong number of fields.
   */
  private process(line: string): void {
    const stripped = line.replace(/\s+$/u, ""); // no trailing whitespace
    const columns = stripped.split("\t"); // separate the tab-delineated cols
    if (columns.length !== 3) throw new ValueError(`I don't understand the format of ${stripped}`);

    const [sunid, parent, children] = columns as [string, string, string];

    this.sunid = sunid === "-" ? "" : pyInt(sunid);
    this.parent = parent === "-" ? "" : pyInt(parent);
    this.children = children === "-" ? [] : children.split(",").map((x) => pyInt(x));
  }

  /**
   * Write the record back as a HIE line.
   *
   * @returns The three fields separated by tabs, with a trailing newline. A node with no parent is
   * written as a child of the root, `0`, unless it is the root itself, whose parent field is `-`.
   */
  toString(): string {
    const s: string[] = [String(this.sunid)];

    if (this.parent) {
      s.push(String(this.parent));
    } else {
      // An empty sunid is not 0 in Python either, so an empty record claims the root as its parent.
      s.push(this.sunid !== 0 ? "0" : "-");
    }

    s.push(this.children.length > 0 ? this.children.join(",") : "-");

    return `${s.join("\t")}\n`;
  }
}

/**
 * Read a HIE file, one record for each line.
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
