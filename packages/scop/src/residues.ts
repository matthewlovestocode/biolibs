/**
 * A collection of residues from a PDB structure, ported from `Bio.SCOP.Residues`.
 *
 * A SCOP domain is defined concisely as one or more chain fragments, as in `"1bba A:10-20,B:"` —
 * residues 10 to 20 of chain A, and all of chain B, in PDB entry 1bba. The PDB id and the surrounding
 * brackets are both optional.
 */
import { ValueError } from "@biolibs/core";

/** A PDB id at the front of a domain definition, and whatever follows it. */
const PDBID_RE = /^(\w\w\w\w)(?:$|\s+|_)(.*)/;

/** One chain fragment: an optional `chain:`, a start and an end residue id, and anything left over. */
const FRAGMENT_RE = /^\(?(\w:)?(-?\w*)-?(-?\w*)\)?(.*)/;

/** One fragment of a chain: the chain id (empty for an unnamed chain), and the first and last residue ids. */
export type Fragment = readonly [chain: string, start: string, end: string];

/**
 * A collection of residues from a PDB structure: zero or more chain fragments, with an optional PDB id.
 *
 * No fragments at all means the whole of a structure with one unnamed chain, which is how SCOP writes a
 * domain that is a whole chain. Start and end residue ids are kept as text, since a PDB residue id is a
 * sequence number with an optional insertion code: `"12"`, `"-1"`, `"1a"`, `"1000"`.
 *
 * @example
 * ```ts
 * const residues = new Residues("(1bba A:10-20,B:)");
 * residues.pdbid;       // "1bba"
 * residues.fragments;   // [["A", "10", "20"], ["B", "", ""]]
 * residues.toString();  // "1bba A:10-20,B:"
 * ```
 */
export class Residues {
  /** The PDB id these residues come from, or `""` if the definition did not name one. */
  pdbid = "";

  /** The chain fragments, in the order they were written. Empty for a whole unnamed chain. */
  fragments: readonly Fragment[] = [];

  /**
   * Parse a domain definition.
   *
   * @param text - The definition, e.g. `"1bba A:10-20"`. Omit it for an empty collection.
   * @throws {@link ValueError} if a fragment cannot be read.
   */
  constructor(text?: string | null) {
    if (text !== undefined && text !== null) this.parse(text);
  }

  /**
   * Read a definition into `pdbid` and `fragments` (private in Biopython).
   *
   * @param text - The definition to read. @throws {@link ValueError} for a fragment it cannot read.
   */
  private parse(text: string): void {
    let rest = text.trim();

    // Is there a pdbid at the front? e.g. "1bba A:1-100"
    const m = PDBID_RE.exec(rest);
    if (m) {
      this.pdbid = m[1]!;
      rest = m[2]!; // Everything else
    }

    // No fragments: the whole sequence.
    if (rest === "" || rest === "-" || rest === "(-)") return;

    const fragments: Fragment[] = [];
    for (const fragment of rest.split(",")) {
      const f = FRAGMENT_RE.exec(fragment);
      // Every group is optional, so the pattern can only fail on a fragment that begins with a
      // newline — which is also when Python's own `match` fails, since `.` stops at one.
      if (!f) throw new ValueError(`I don't understand the format of ${fragment}`);
      let [, chain, start, end, postfix] = f as unknown as [string, string | undefined, string, string, string];

      if (postfix !== "") throw new ValueError(`I don't understand the format of ${fragment}`);

      if (chain) {
        if (chain[chain.length - 1] !== ":") throw new ValueError(`I don't understand the chain in ${fragment}`);
        chain = chain.slice(0, -1); // chop off the ':'
      } else {
        chain = "";
      }

      fragments.push([chain, start, end]);
    }
    this.fragments = fragments;
  }

  /**
   * Write the definition back in SCOP's form.
   *
   * @returns The PDB id, if there is one, then the fragments separated by commas; `-` where there are
   * no fragments.
   */
  toString(): string {
    const prefix = this.pdbid ? `${this.pdbid} ` : "";
    if (this.fragments.length === 0) return `${prefix}-`;

    const strs: string[] = [];
    for (const [chain, start, end] of this.fragments) {
      const s: string[] = [];
      if (chain) s.push(`${chain}:`);
      if (start) s.push(`${start}-${end}`);
      strs.push(s.join(""));
    }
    return prefix + strs.join(",");
  }
}
