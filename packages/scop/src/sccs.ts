/**
 * Working with SCOP's own shorthand: the concise classification string, and the one-line description
 * ASTRAL puts at the head of a sequence.
 */
import { pyInt, ValueError } from "@biolibs/core";
import { Domain } from "./domain.js";
import { Residues } from "./residues.js";

/**
 * Order two SCOP concise classification strings.
 *
 * A sccs such as `a.4.5.11` holds a domain's whole classification: a letter for the class, then
 * numbers for the fold, superfamily and family. The numbers are compared as numbers, so `a.4.5.11`
 * comes after `a.4.5.1` rather than before it.
 *
 * @param sccs1 - One classification string. @param sccs2 - The other.
 * @returns `-1`, `0` or `+1`, as Python's old three-way comparisons did.
 * @throws {@link ValueError} if a field that should be a number is not.
 * @example
 * ```ts
 * cmpSccs("a.4.5.1", "a.4.5.11");   // -1
 * cmpSccs("b.1.1.1", "a.4.5.11");   // 1
 * ```
 */
export function cmpSccs(sccs1: string, sccs2: string): number {
  const s1 = sccs1.split(".");
  const s2 = sccs2.split(".");

  const c1 = s1[0]!;
  const c2 = s2[0]!;
  if (c1 < c2) return -1;
  if (c1 > c2) return +1;

  // `zip` stops at the shorter string, so a shorter classification that agrees so far sorts first.
  const n = Math.min(s1.length, s2.length) - 1;
  for (let k = 1; k <= n; k++) {
    const i1 = pyInt(s1[k]!);
    const i2 = pyInt(s2[k]!);
    if (i1 < i2) return -1;
    if (i1 > i2) return +1;
  }

  if (s1.length < s2.length) return -1;
  if (s1.length > s2.length) return +1;

  return 0;
}

/** An ASTRAL header: the domain id, its classification, its residues in brackets, and a description. */
const DOMAIN_RE = /^>?([\w_.]*)\s+([\w.]*)\s+\(([^)]*)\) (.*)/;

/**
 * Read an ASTRAL header into a SCOP domain.
 *
 * The header carries most of what SCOP knows about a domain, but not where it sits in the hierarchy:
 * the domain comes back with no parent, and its description is the protein and species descriptions run
 * together. A {@link Domain} written back out as text takes much the same form.
 *
 * @param term - The header, e.g. `">d1tpt_1 a.46.2.1 (1-70) Thymidine phosphorylase {Escherichia coli}"`.
 * @returns The domain it describes.
 * @throws {@link ValueError} if the header cannot be read.
 * @example
 * ```ts
 * const domain = parseDomain(">d1tpt_1 a.46.2.1 (1-70) Thymidine phosphorylase {Escherichia coli}");
 * domain.sid;                 // "d1tpt_1"
 * domain.residues!.pdbid;     // "1tpt" -- taken from the sid, since the header did not say
 * ```
 */
export function parseDomain(term: string): Domain {
  const m = DOMAIN_RE.exec(term);
  if (!m) throw new ValueError(`Domain: ${term}`);

  const dom = new Domain();
  dom.sid = m[1]!;
  dom.sccs = m[2]!;
  dom.residues = new Residues(m[3]!);
  if (!dom.residues.pdbid) dom.residues.pdbid = dom.sid.slice(1, 5);
  dom.description = m[4]!.trim();

  return dom;
}
