/**
 * A node of the SCOP hierarchy, ported from `Bio.SCOP.Node`.
 *
 * Every level of the classification is a node: the root, a class, a fold, a superfamily, a family, a
 * protein, a species, and finally a domain, which is a {@link Domain} rather than a plain node. A node
 * knows its parent, its children, its type, and the text SCOP describes it with.
 */
import { AttributeError } from "@biolibs/core";
import * as Des from "./des.js";
import * as Hie from "./hie.js";
import { nodetypeToCode } from "./tables.js";
import type { Scop } from "./scop.js";

/**
 * One node in the SCOP hierarchy.
 *
 * With no {@link Scop} given, the whole tree is assumed to be in memory and `parent` and `children`
 * hold nodes. With one, they hold sunids instead and are looked up through it, which is how the SQL
 * backend builds only the part of the tree that is asked for.
 *
 * @example
 * ```ts
 * const node = scop.getNodeBySunid(46457)!;
 * node.type;                       // "cf"
 * node.description;                // "Globin-like"
 * node.getAscendent("class")!.sccs;  // "a"
 * ```
 */
export class Node {
  /** The SCOP unique identifier, e.g. `14986`. `""` on a node nothing has been read into. */
  sunid: number | string = "";

  /** The parent node, or its sunid when this node came from a {@link Scop} with a database behind it. */
  parent: Node | number | string | null = null;

  /** The child nodes, or their sunids with a database behind them. */
  children: (Node | number | string)[] = [];

  /** The SCOP concise classification string, e.g. `"a.1.1.2"`. */
  sccs = "";

  /** The two-letter node type, e.g. `"px"` for a domain. */
  type = "";

  /** The description SCOP gives this node. */
  description = "";

  /** The hierarchy this node belongs to, when it is to be read from a database as needed. */
  scop: Scop | null;

  /**
   * Make a node.
   *
   * @param scop - The hierarchy to look relatives up through. Leave it out when the whole tree is in
   * memory, which is what the file readers build.
   */
  constructor(scop: Scop | null = null) {
    this.scop = scop;
  }

  /** The node as text: its sunid, classification, type and description. @returns Those four, space separated. */
  toString(): string {
    return [String(this.sunid), this.sccs, this.type, this.description].join(" ");
  }

  /**
   * This node as a record of the HIE file.
   *
   * @returns A {@link Hie.Record} holding this node's sunid, its parent's (`-` at the root) and its
   * children's, all as text.
   */
  toHieRecord(): Hie.Record {
    const rec = new Hie.Record();
    rec.sunid = String(this.sunid);
    const parent = this.getParent();
    rec.parent = parent ? String(parent.sunid) : "-"; // Not root node
    for (const c of this.getChildren()) {
      // With a database behind the node a child it does not hold comes back as null, and Python then
      // fails reaching for `.sunid` on it.
      if (c === null) throw new AttributeError("'NoneType' object has no attribute 'sunid'");
      rec.children.push(String(c.sunid));
    }
    return rec;
  }

  /**
   * This node as a record of the DES file.
   *
   * @returns A {@link Des.Record} holding this node's sunid, type, classification and description.
   */
  toDesRecord(): Des.Record {
    const rec = new Des.Record();
    rec.sunid = String(this.sunid);
    rec.nodetype = this.type;
    rec.sccs = this.sccs;
    rec.description = this.description;
    return rec;
  }

  /**
   * This node's children.
   *
   * @returns The child nodes. With a {@link Scop} behind this node the sunids are looked up through
   * it, which can give `null` for a child the database does not have.
   */
  getChildren(): (Node | null)[] {
    if (this.scop === null) return this.children as Node[];
    return this.children.map((x) => this.scop!.getNodeBySunid(x as number));
  }

  /**
   * This node's parent.
   *
   * @returns The parent node, or `null` at the root. With a {@link Scop} behind this node the sunid is
   * looked up through it.
   */
  getParent(): Node | null {
    if (this.scop === null) return this.parent as Node | null;
    return this.scop.getNodeBySunid(this.parent as number);
  }

  /**
   * Every descendant of a given type.
   *
   * The hierarchy is walked down one level at a time until the nodes reached are of that type, so the
   * answer is a whole level of the tree below this node.
   *
   * @param nodeType - A two-letter code or the longer name, e.g. `"fa"` or `"family"`.
   * @returns Those nodes; empty if this node is a domain, which has nothing below it.
   */
  getDescendents(nodeType: string): Node[] {
    const type = Object.hasOwn(nodetypeToCode, nodeType) ? nodetypeToCode[nodeType]! : nodeType;

    let nodes: Node[] = [this];
    if (this.scop) return this.scop.getDescendentsFromSQL(this, type);
    while (nodes[0]!.type !== type) {
      if (nodes[0]!.type === "px") return []; // Fell of the bottom of the hierarchy
      // Biopython rebinds `nodes` to the list it is filling, from inside the loop that fills it. The
      // rebinding is harmless -- the loop still walks the list it started on -- so a pass gathers
      // every child of the level, as it does here. A level with no children at all leaves `nodes`
      // untouched, which in Biopython is an endless loop; SCOP's own files never have one.
      const childList: Node[] = [];
      for (const n of nodes) for (const child of n.getChildren()) childList.push(child as Node);
      if (childList.length > 0) nodes = childList;
    }

    return nodes;
  }

  /**
   * The ancestor of a given type.
   *
   * @param nodeType - A two-letter code or the longer name, e.g. `"cf"` or `"fold"`.
   * @returns That ancestor, or `null` if this node is itself of that type or the root is reached first.
   */
  getAscendent(nodeType: string): Node | null {
    const type = Object.hasOwn(nodetypeToCode, nodeType) ? nodetypeToCode[nodeType]! : nodeType;

    if (this.scop) return this.scop.getAscendentFromSQL(this, type);

    let n: Node | null = this;
    if (n.type === type) return null;

    while (n!.type !== type) {
      if (n!.type === "ro") return null; // Fell of the top of the hierarchy
      n = n!.getParent();
    }

    return n;
  }
}
