/**
 * A SCOP domain, ported from `Bio.SCOP.Domain`: the leaf of the hierarchy, and the only node that
 * stands for an actual piece of a structure.
 */
import * as Cla from "./cla.js";
import type * as Des from "./des.js";
import { Node } from "./node.js";
import type { Residues } from "./residues.js";
import type { Scop } from "./scop.js";

/**
 * One SCOP domain: a {@link Node} that also knows its SCOP domain identifier and which residues of
 * which PDB entry it is made of.
 *
 * @example
 * ```ts
 * const domain = scop.getDomainBySid("d1dlwa_")!;
 * domain.sid;                  // "d1dlwa_"
 * String(domain.residues);     // "1dlw A:"
 * domain.toString();           // "d1dlwa_ a.1.1.1 (1dlw A:) Protozoan/bacterial hemoglobin {Paramecium caudatum}"
 * ```
 */
export class Domain extends Node {
  /** The SCOP domain identifier, e.g. `"d5hbib_"`. */
  sid = "";

  /** Which PDB atoms make up this domain. */
  residues: Residues | null = null;

  /**
   * Make a domain.
   *
   * @param scop - The hierarchy to look relatives up through, as {@link Node} takes one.
   */
  constructor(scop: Scop | null = null) {
    super(scop);
  }

  /**
   * The domain as an ASTRAL header reads: its identifier, classification and residues, then what it is
   * and, in braces, the species it is from.
   *
   * @returns That line. A domain with no parent gives its own description instead, since the protein
   * and species descriptions are its grandparent's and parent's.
   */
  override toString(): string {
    const s: string[] = [this.sid, this.sccs, `(${String(this.residues)})`];

    const sp = this.getParent();
    if (!sp) {
      s.push(this.description);
    } else {
      const dm = sp.getParent()!;
      s.push(dm.description);
      s.push(`{${sp.description}}`);
    }

    return s.join(" ");
  }

  /**
   * This domain as a record of the DES file.
   *
   * @returns A {@link Des.Record} as {@link Node.toDesRecord} builds it, with the domain's sid as its
   * name.
   */
  override toDesRecord(): Des.Record {
    const rec = super.toDesRecord();
    rec.name = this.sid;
    return rec;
  }

  /**
   * This domain as a record of the CLA file.
   *
   * The hierarchy field is filled in by walking up to the root, so it holds the sunid of this domain's
   * ancestor at every level.
   *
   * @returns A {@link Cla.Record} for this domain.
   */
  toClaRecord(): Cla.Record {
    const rec = new Cla.Record();
    rec.sid = this.sid;
    rec.residues = this.residues;
    rec.sccs = this.sccs;
    rec.sunid = this.sunid;

    let n: Node = this;
    while (n.sunid !== 0) {
      // Not root node
      rec.hierarchy[n.type] = String(n.sunid);
      n = n.getParent()!;
    }

    // Order does not matter in the hierarchy field; see SCOP's own release notes.
    return rec;
  }
}
