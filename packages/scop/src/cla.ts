/**
 * The SCOP CLAssification file, which places every SCOP domain in the hierarchy. Ported from
 * `Bio.SCOP.Cla`.
 *
 * A CLA line has six tab-separated fields: the domain's SCOP id, the PDB id, the residues the domain is
 * made of, the concise classification string, the domain's SCOP unique id, and its place in the
 * hierarchy as `cl=46456,cf=46457,...`.
 */
import { KeyError, pyInt, ValueError } from "@biolibs/core";
import { Residues } from "./residues.js";
import { byteLength, lineAt, lineOffsets, splitLines } from "./lines.js";

/**
 * One SCOP domain, as the CLA file describes it.
 *
 * @example
 * ```ts
 * const record = new Record("d1dlwa_\t1dlw\tA:\ta.1.1.1\t14982\tcl=46456,cf=46457,sf=46458,fa=46459,dm=46460,sp=46461,px=14982");
 * record.sid;              // "d1dlwa_"
 * record.residues.pdbid;   // "1dlw"
 * record.hierarchy.cl;     // 46456
 * ```
 */
export class Record {
  /** The SCOP domain identifier, e.g. `"d1danl2"`. */
  sid = "";

  /** The domain definition: which residues of which PDB entry make it up. */
  residues: Residues | null = null;

  /** The SCOP concise classification string, e.g. `"b.1.2.1"`. */
  sccs = "";

  /** The SCOP unique identifier of this domain. `""` until a line is read, then a number. */
  sunid: number | string = "";

  /**
   * Where this domain sits in the hierarchy: a node type (`cl`, `cf`, `sf`, `fa`, `dm`, `sp`, `px`)
   * against the sunid of the ancestor of that type.
   *
   * A line read from a file gives numbers; {@link Domain.toClaRecord} fills them in as text, as
   * Biopython does. It made this a dictionary in 1.55; before that it was a list of pairs.
   */
  hierarchy: { [nodetype: string]: number | string } = {};

  /**
   * Read one line of a CLA file.
   *
   * @param line - The line. Omit it for an empty record.
   * @throws {@link ValueError} if the line does not have six tab-separated fields.
   */
  constructor(line?: string | null) {
    if (line) this.process(line);
  }

  /**
   * Read a CLA line into this record (private in Biopython).
   *
   * @param line - The line to read. @throws {@link ValueError} for the wrong number of fields.
   */
  private process(line: string): void {
    const columns = line.replace(/\s+$/u, "").split("\t"); // no trailing whitespace, then the tab-delimited cols
    if (columns.length !== 6) throw new ValueError(`I don't understand the format of ${line.replace(/\s+$/u, "")}`);

    const [sid, pdbid, residues, sccs, sunid, hierarchy] = columns as [string, string, string, string, string, string];
    this.sid = sid;
    this.sccs = sccs;
    this.residues = new Residues(residues);
    this.residues.pdbid = pdbid;
    this.sunid = pyInt(sunid);

    for (const ht of hierarchy.split(",")) {
      const parts = ht.split("=");
      // Python unpacks into exactly two names, so anything but one `=` is a ValueError of its own.
      if (parts.length !== 2) {
        throw new ValueError(
          parts.length < 2
            ? "not enough values to unpack (expected 2, got 1)"
            : `too many values to unpack (expected 2, got ${parts.length})`,
        );
      }
      this.hierarchy[parts[0]!] = pyInt(parts[1]!);
    }
  }

  /**
   * Write the record back as a CLA line.
   *
   * @returns The six fields separated by tabs, with a trailing newline. The residues field is written
   * as the PDB id and the fragments in two fields, as the file has them.
   */
  toString(): string {
    const s: (string | number)[] = [];
    s.push(this.sid);
    // `str(residues).split(" ")` gives the pdbid and the fragments as two fields -- or, with no pdbid,
    // one field, which is a line Biopython writes and cannot read back. An unset `residues` is written
    // as Python prints `None`, which is the string form of an empty record.
    s.push(...(this.residues === null ? "None" : String(this.residues)).split(" "));
    s.push(this.sccs);
    s.push(this.sunid);
    s.push(Object.entries(this.hierarchy).map(([key, value]) => `${key}=${value}`).join(","));
    return `${s.map(String).join("\t")}\n`;
  }
}

/**
 * Read a CLA file, one record for each line.
 *
 * @param text - The file's text. Lines that begin with `#` are skipped.
 * @yields One {@link Record} per line.
 * @example
 * ```ts
 * for (const record of parse(claText)) console.log(record.sid, record.sccs);
 * ```
 */
export function* parse(text: string): Generator<Record> {
  for (const line of splitLines(text)) {
    if (line.startsWith("#")) continue;
    yield new Record(line);
  }
}

/**
 * A CLA file indexed by SCOP domain identifier, for looking a domain up without parsing the rest.
 *
 * Biopython's version is a dictionary of byte offsets into a file it reopens for every lookup; this one
 * holds the text and the same offsets. {@link positions} is that dictionary.
 *
 * @example
 * ```ts
 * const index = new Index(claText);
 * index.get("d1dlwa_").sccs;   // "a.1.1.1"
 * ```
 */
export class Index {
  /** Where each domain's line starts, in bytes from the beginning of the file. */
  readonly positions = new Map<string, number>();

  /** The file's text, kept so that a lookup can read the line again. */
  private readonly text: string;

  /**
   * Index a CLA file.
   *
   * @param text - The file's text. Lines that begin with `#` are skipped, though the offset recorded
   * for the record after them is not advanced past them, as Biopython's is not.
   * @throws {@link ValueError} if any line that is not a comment is malformed, since the index parses
   * every line as it goes.
   */
  constructor(text: string) {
    this.text = text;
    // Biopython reads the next offset at the end of the loop, which a comment line skips over: the
    // first record after a run of comments is therefore recorded at the start of that run, and reading
    // it back raises on the comment. That is kept here, offset for offset.
    let position = 0;
    for (const [line, start] of lineOffsets(text)) {
      if (line.startsWith("#")) continue;
      const record = new Record(line);
      this.positions.set(record.sid, position);
      position = start + byteLength(line);
    }
  }

  /**
   * Look a domain up by its SCOP identifier.
   *
   * @param key - The sid, e.g. `"d1dlwa_"`.
   * @returns The record, parsed afresh from the line.
   * @throws {@link KeyError} if the file has no such domain.
   */
  get(key: string): Record {
    const position = this.positions.get(key);
    if (position === undefined) throw new KeyError(key);
    return new Record(lineAt(this.text, position));
  }

  /** Whether the file holds this domain. @param key - The sid to look for. @returns `true` if it does. */
  has(key: string): boolean {
    return this.positions.has(key);
  }

  /** The number of domains indexed. */
  get size(): number {
    return this.positions.size;
  }

  /** The domain identifiers, in the order the file lists them. @yields Each sid. */
  *[Symbol.iterator](): Generator<string> {
    yield* this.positions.keys();
  }
}
