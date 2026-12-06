/** `Node` and `Tree`: a hierarchical clustering solution, as `Bio.Cluster` presents it. */
import { IndexError, pyFormatG, ValueError } from "@biolibs/core";
import { cuttree, sorttree, type RawNode } from "./hierarchy.js";

/** Smallest positive normal double: C's `DBL_MIN`, where `Tree.scale` starts its search for the maximum. */
const DBL_MIN = 2.2250738585072014e-308;

/**
 * One join in a hierarchical clustering tree.
 *
 * `left` and `right` are the two members joined: an item's index if zero or more, or `-(i + 1)` for the
 * tree's node `i`. `distance` is the distance between them.
 */
export class Node implements RawNode {
  /** The first member. */
  left: number;
  /** The second member. */
  right: number;
  /** The distance between the two members. */
  distance: number;

  /**
   * @param left - The first member.
   * @param right - The second member.
   * @param distance - The distance between them.
   */
  constructor(left: number, right: number, distance = 0.0) {
    this.left = left;
    this.right = right;
    this.distance = distance;
  }

  /** The node as Python's `repr` shows it: `(left, right): distance`, the distance to six significant digits. */
  toString(): string {
    return `(${this.left}, ${this.right}): ${pyFormatG(this.distance, 6)}`;
  }
}

/**
 * A hierarchical clustering solution: n - 1 nodes over n items.
 *
 * The tree keeps its own copy of the nodes and hands out copies; to change a tree, take `nodes()`, change
 * them, and make a new `Tree`.
 */
export class Tree {
  /** The tree's own nodes. */
  readonly #nodes: RawNode[];

  /**
   * @param nodes - The nodes, each joining items or nodes before it, none used twice. Leave out for an
   * empty tree.
   * @throws TypeError if `nodes` is not an array of `Node`s.
   * @throws ValueError if the array is empty (`List is empty`) or is not a tree (`Inconsistent tree`).
   */
  constructor(nodes?: readonly Node[]) {
    this.#nodes = [];
    if (nodes === undefined) return;
    if (!Array.isArray(nodes)) throw new TypeError("Argument should be a list of Node objects");
    const n = nodes.length;
    if (n < 1) throw new ValueError("List is empty");
    for (let i = 0; i < n; i++) {
      const row = nodes[i];
      if (!(row instanceof Node)) throw new TypeError(`Row ${i} in list is not a Node object`);
      this.#nodes.push({ left: row.left, right: row.right, distance: row.distance });
    }
    const flag = new Uint8Array(2 * n + 1);
    let i: number;
    for (i = 0; i < n; i++) {
      let stop = false;
      for (let j of [this.#nodes[i]!.left, this.#nodes[i]!.right]) {
        if (j < 0) {
          j = -j - 1;
          if (j >= i) { stop = true; break; }
        } else j += n;
        if (flag[j]) { stop = true; break; }
        flag[j] = 1;
      }
      if (stop) break;
    }
    if (i < n) throw new ValueError("Inconsistent tree");
  }

  /** A tree over nodes produced by the clustering routines, taken as they are. */
  static fromRaw(nodes: RawNode[]): Tree {
    const tree = new Tree();
    for (const node of nodes) tree.#nodes.push({ left: node.left, right: node.right, distance: node.distance });
    return tree;
  }

  /** How many nodes the tree has: one fewer than its items. */
  get length(): number {
    return this.#nodes.length;
  }

  /**
   * A copy of one node.
   *
   * @param i - Its index; negative counts from the end.
   * @throws IndexError `tree index out of range`.
   */
  get(i: number): Node {
    if (i < 0) i += this.#nodes.length;
    if (i < 0 || i >= this.#nodes.length) throw new IndexError("tree index out of range");
    const node = this.#nodes[i]!;
    return new Node(node.left, node.right, node.distance);
  }

  /** Copies of all the nodes, in order: Python's `tree[:]`. */
  nodes(): Node[] {
    return this.#nodes.map((node) => new Node(node.left, node.right, node.distance));
  }

  /** Copies of the nodes, one at a time. */
  *[Symbol.iterator](): Generator<Node> {
    for (let i = 0; i < this.#nodes.length; i++) yield this.get(i);
  }

  /** The nodes, one to a line, as Python's `str(tree)`. */
  toString(): string {
    return this.#nodes.map((node) => `(${node.left}, ${node.right}): ${pyFormatG(node.distance, 6)}`).join("\n");
  }

  /** Divide every distance by the largest, so that they lie between zero and one. */
  scale(): void {
    let maximum = DBL_MIN;
    for (const node of this.#nodes) if (node.distance > maximum) maximum = node.distance;
    if (maximum !== 0.0) for (const node of this.#nodes) node.distance /= maximum;
  }

  /**
   * Divide the items into clusters by undoing the last joins.
   *
   * @param nclusters - How many clusters; by default one for each item.
   * @returns Each item's cluster number.
   * @throws ValueError if `nclusters` is less than one or more than the number of items.
   */
  cut(nclusters?: number): number[] {
    const n = this.#nodes.length + 1;
    const indices = new Int32Array(n).fill(1);
    if (nclusters === undefined) nclusters = n;
    if (nclusters < 1) throw new ValueError("requested number of clusters should be positive");
    if (nclusters > n) throw new ValueError("more clusters requested than items available");
    cuttree(n, this.#nodes, nclusters, indices);
    return Array.from(indices);
  }

  /**
   * Order the items for a dendrogram, swapping the two members of a node where that puts the smaller
   * `order` values to the left. **The tree's nodes are changed.**
   *
   * @param order - A value for each item; by default all equal, which keeps the tree as it is.
   * @returns The items from left to right.
   * @throws ValueError if the tree is empty or `order` has the wrong length.
   */
  sort(order?: ArrayLike<number>): number[] {
    const n = this.#nodes.length + 1;
    const indices = new Int32Array(n).fill(1);
    const values = order === undefined ? new Float64Array(n).fill(1) : Float64Array.from(order as ArrayLike<number>, Number);
    if (this.#nodes.length === 0) throw new ValueError("tree is empty");
    if (values.length !== n) throw new ValueError(`order array has incorrect size ${values.length} (expected ${n})`);
    sorttree(n - 1, this.#nodes, values, indices);
    return Array.from(indices);
  }
}
