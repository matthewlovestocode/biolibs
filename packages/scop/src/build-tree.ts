/**
 * Building the hierarchy out of the three parsable files, which is the bulk of `Bio.SCOP.Scop`'s
 * constructor: the DES file supplies the nodes, the HIE file glues them together, and the CLA file
 * fills in which residues each domain is made of.
 */
import { KeyError, ValueError } from "@biolibs/core";
import * as Cla from "./cla.js";
import * as Des from "./des.js";
import * as Hie from "./hie.js";
import { Domain } from "./domain.js";
import { Node } from "./node.js";

/** What building the tree produces, beyond the node map it fills in as it goes. */
export interface BuiltTree {
  /** The root node, sunid 0, which the files do not describe and Biopython makes itself. */
  root: Node;
  /** Every domain, in the order the DES file lists them. */
  domains: readonly Domain[];
  /** Every domain by its SCOP identifier, as the CLA file names them. */
  sidDict: Map<string, Domain>;
}

/**
 * Read the three files into a tree.
 *
 * @param sunidDict - The map to fill in, keyed by sunid; the root is added to it first.
 * @param cla - The CLA file's text. @param des - The DES file's text. @param hie - The HIE file's text.
 * @returns The root, the domains, and the domains by identifier.
 * @throws {@link KeyError} if the HIE or CLA file names a node the DES file does not have; for a
 * HIE line Biopython prints the sunid first, which is kept.
 * @throws {@link ValueError} if a node's parent or child is one the DES file does not have.
 * @throws {@link AssertionError} if a CLA line disagrees with the DES file about a domain.
 */
export function buildTree(sunidDict: Map<number | string, Node>, cla: string, des: string, hie: string): BuiltTree {
  const root = new Node();
  const domains: Domain[] = [];
  root.sunid = 0;
  root.type = "ro";
  sunidDict.set(root.sunid, root);
  root.description = "SCOP Root";

  // Build the rest of the nodes using the DES file
  for (const record of Des.parse(des)) {
    let n: Node;
    if (record.nodetype === "px") {
      const d = new Domain();
      d.sid = record.name;
      domains.push(d);
      n = d;
    } else {
      n = new Node();
    }
    n.sunid = record.sunid;
    n.type = record.nodetype;
    n.sccs = record.sccs;
    n.description = record.description;

    sunidDict.set(n.sunid, n);
  }

  // Glue all of the Nodes together using the HIE file
  for (const record of Hie.parse(hie)) {
    // Biopython prints the sunid of a node the DES file did not have, then fails looking it up.
    if (!sunidDict.has(record.sunid)) console.log(String(record.sunid));

    const n = sunidDict.get(record.sunid);
    if (n === undefined) throw new KeyError(String(record.sunid));

    if (record.parent !== "") {
      // Not root node
      if (!sunidDict.has(record.parent)) throw new ValueError("Incomplete data?");
      n.parent = sunidDict.get(record.parent)!;
    }

    for (const c of record.children) {
      if (!sunidDict.has(c)) throw new ValueError("Incomplete data?");
      n.children.push(sunidDict.get(c)!);
    }
  }

  // Fill in the gaps with information from the CLA file
  const sidDict = new Map<string, Domain>();
  for (const record of Cla.parse(cla)) {
    const n = sunidDict.get(record.sunid) as Domain | undefined;
    if (n === undefined) throw new KeyError(String(record.sunid));
    if (n.sccs !== record.sccs) throw new AssertionErrorLike();
    if (n.sid !== record.sid) throw new AssertionErrorLike();
    n.residues = record.residues;
    sidDict.set(n.sid, n);
  }

  return { root, domains, sidDict };
}

/** Python's `assert` failing, where a CLA line disagrees with the DES file. */
class AssertionErrorLike extends Error {
  /** Python's bare `assert` carries no message. */
  constructor() {
    super("");
    this.name = "AssertionError";
  }
}
