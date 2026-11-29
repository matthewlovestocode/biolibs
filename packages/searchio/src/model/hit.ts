/**
 * `Bio.SearchIO.Hit`: one database sequence a query was found to resemble, as a list of the HSPs found in it.
 */
import { pyPercent, pyRepr, pyStr, ValueError } from "@biolibs/core";
import type { PySlice } from "@biolibs/seq";
import { at, BaseSearchObject, getattrStr, isSlice, sliceList, sortedBy } from "./base.js";
import type { HSPFragment } from "./fragment.js";
import { HSP } from "./hsp.js";

/**
 * Mirrors `Bio.SearchIO.Hit`.
 *
 * A hit knows its own id and description and the query's, and so does every HSP in it: they are kept in step,
 * so that setting one on the hit sets it on everything below. A tool that gives a sequence several names puts
 * the others in `idAll` and `descriptionAll`.
 *
 * @example
 * ```ts
 * const hit = new Hit([hsp]);
 * hit.id;            // the HSP's hit id
 * hit.length;        // 1
 * hit.get(0);        // the HSP
 * ```
 */
export class Hit extends BaseSearchObject {
  /** What the tool said about the hit that has no other home, by name. */
  attributes: Map<string, unknown> = new Map();
  /** Cross-references to other databases. */
  dbxrefs: string[] = [];
  private _id: string | null;
  private _idAlt: string[] = [];
  private _queryId: string | null;
  private _description: string | null = null;
  private _descriptionAlt: string[] = [];
  private _queryDescription: string | null = null;
  private _items: HSP[] = [];

  /**
   * @param hsps - The HSPs, which must agree on the query and the hit.
   * @param id - The hit's id; taken from the HSPs when not given.
   * @param queryId - The query's id; taken from the HSPs when not given.
   * @throws ValueError for HSPs that disagree; TypeError for something that is not an HSP.
   */
  constructor(hsps: readonly HSP[] = [], id: string | null = null, queryId: string | null = null) {
    super();
    this._id = id;
    this._queryId = queryId;
    const attrs: [string, (h: HSP) => unknown][] = [["query_id", (h) => h.queryId], ["query_description", (h) => h.queryDescription], ["hit_id", (h) => h.hitId], ["hit_description", (h) => h.hitDescription]];
    for (const [attr, read] of attrs) {
      if (new Set(hsps.map(read)).size > 1) throw new ValueError(`Hit object can not contain HSPs with more than one ${attr}.`);
    }
    for (const hsp of hsps) {
      this.validateHsp(hsp);
      this.append(hsp);
    }
  }

  protected override nonStickyAttrs(): readonly string[] {
    return ["_items"];
  }

  /** @returns Python's `repr`. */
  repr(): string {
    return `Hit(id=${pyRepr(this.id)}, query_id=${pyRepr(this.queryId)}, ${this.length} hsps)`;
  }

  /** @returns The HSPs, in order. */
  [Symbol.iterator](): IterableIterator<HSP> {
    return this._items[Symbol.iterator]();
  }

  /** How many HSPs the hit has: Python's `len(hit)`. */
  get length(): number {
    return this._items.length;
  }

  /**
   * Python's `hsp in hit`.
   *
   * @param hsp - An HSP.
   * @returns Whether the hit holds it.
   */
  has(hsp: unknown): boolean {
    return this._items.includes(hsp as HSP);
  }

  /** @returns Python's `str`: the query, the hit, what else is known of it, and a table of the HSPs. */
  toString(): string {
    const clip = (line: string) => (line.length > 80 ? line.slice(0, 77) + "..." : line);
    const lines = [`Query: ${pyStr(this.queryId)}`];
    if (this.queryDescription) lines.push(clip(`       ${this.queryDescription}`));
    let hidLine = `  Hit: ${pyStr(this.id)}`;
    if (this.seqLen !== undefined) hidLine += pyPercent(" (%i)", this.seqLen);
    lines.push(hidLine);
    if (this.description) lines.push(clip(`       ${this.description}`));
    for (const [key, value] of [...this.attributes].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) lines.push(` ${key}: ${pyStr(value)}`);
    if (this.dbxrefs.length > 0) lines.push("Database cross-references: " + this.dbxrefs.join(", "));
    if (this._items.length === 0) {
      lines.push(" HSPs: ?");
      return lines.join("\n");
    }
    const rule = ["-".repeat(4), "-".repeat(8), "-".repeat(9), "-".repeat(6), "-".repeat(15), "-".repeat(21)];
    lines.push(pyPercent(" HSPs: %s  %s  %s  %s  %s  %s", ...rule));
    const pattern = "%11s  %8s  %9s  %6s  %15s  %21s";
    lines.push(pyPercent(pattern, "#", "E-value", "Bit score", "Span", "Query range", "Hit range"));
    lines.push(pyPercent(pattern, ...rule));
    this._items.forEach((hsp, idx) => {
      let queryRange = `[${getattrStr(() => hsp.queryStart)}:${getattrStr(() => hsp.queryEnd)}]`;
      if (queryRange.length > 15) queryRange = queryRange.slice(0, 13) + "~]";
      let hitRange = `[${getattrStr(() => hsp.hitStart)}:${getattrStr(() => hsp.hitEnd)}]`;
      if (hitRange.length > 21) hitRange = hitRange.slice(0, 19) + "~]";
      lines.push(pyPercent(pattern, idx, getattrStr(() => hsp.evalue, "%.2g"), getattrStr(() => hsp.bitscore, "%.2f"), getattrStr(() => hsp.alnSpan), queryRange, hitRange));
    });
    return lines.join("\n");
  }

  /**
   * Python's `hit[index]`: an HSP by position, or a hit of some of the HSPs by slice.
   *
   * @param index - A position (negative counts from the end) or a slice.
   * @returns The HSP, or the new hit.
   */
  get(index: number): HSP;
  get(index: PySlice): Hit;
  get(index: number | PySlice): HSP | Hit {
    if (isSlice(index)) {
      const obj = new Hit(sliceList(this._items, index));
      this.transferAttrs(obj);
      return obj;
    }
    return at(this._items, index);
  }

  /**
   * Python's `hit[index] = hsp`.
   *
   * @param index - The position to replace.
   * @param hsp - The HSP to put there.
   */
  set(index: number, hsp: HSP): void {
    this.validateHsp(hsp);
    at(this._items, index, "list assignment index out of range");
    this._items[index < 0 ? index + this._items.length : index] = hsp;
  }

  /**
   * Python's `del hit[index]`.
   *
   * @param index - The position to remove.
   */
  delete(index: number): void {
    at(this._items, index, "list assignment index out of range");
    this._items.splice(index < 0 ? index + this._items.length : index, 1);
  }

  /** Check that an HSP belongs with the ones already here, taking from it what the hit does not yet know. */
  private validateHsp(hsp: unknown): asserts hsp is HSP {
    if (!(hsp instanceof HSP)) throw new TypeError("Hit objects can only contain HSP objects.");
    // HSP attributes must match the others in the hit, and so they are only checked once there is one.
    if (this._items.length === 0) return;
    const expect = (what: string, mine: unknown, theirs: unknown): void => {
      if (theirs !== mine) throw new ValueError(`Expected HSP with ${what} ${pyRepr(mine)}, found ${pyRepr(theirs)} instead.`);
    };
    if (this.id !== null) expect("hit ID", this.id, hsp.hitId);
    else this.id = hsp.hitId;
    if (this.description !== null) expect("hit description", this.description, hsp.hitDescription);
    else this.description = hsp.hitDescription;
    if (this.queryId !== null) expect("query ID", this.queryId, hsp.queryId);
    else this.queryId = hsp.queryId;
    if (this.queryDescription !== null) expect("query description", this.queryDescription, hsp.queryDescription);
    else this.queryDescription = hsp.queryDescription;
  }

  /** The hit's description. With HSPs it is theirs, and setting it sets theirs. */
  get description(): string | null { return this._items.length > 0 ? this._items[0]!.hitDescription : this._description; }
  set description(value: string | null) { this._description = value; for (const item of this._items) item.hitDescription = value; }
  /** The query's description. With HSPs it is theirs, and setting it sets theirs. */
  get queryDescription(): string | null { return this._items.length > 0 ? this._items[0]!.queryDescription : this._queryDescription; }
  set queryDescription(value: string | null) { this._queryDescription = value; for (const item of this._items) item.queryDescription = value; }
  /** The hit's id. With HSPs it is theirs, and setting it sets theirs. */
  get id(): string | null { return this._items.length > 0 ? this._items[0]!.hitId : this._id; }
  set id(value: string | null) { this._id = value; for (const item of this._items) item.hitId = value; }
  /** The query's id. With HSPs it is theirs, and setting it sets theirs. */
  get queryId(): string | null { return this._items.length > 0 ? this._items[0]!.queryId : this._queryId; }
  set queryId(value: string | null) { this._queryId = value; for (const item of this._items) item.queryId = value; }

  /** The HSPs: the list itself. */
  get hsps(): HSP[] { return this._items; }
  /** The hit's id and every other id it goes by. */
  get idAll(): (string | null)[] { return [this.id, ...this._idAlt]; }
  /** The hit's description and every other one it goes by. */
  get descriptionAll(): (string | null)[] { return [this.description, ...this._descriptionAlt]; }
  /** Every fragment of every HSP. */
  get fragments(): HSPFragment[] { return this._items.flatMap((hsp) => hsp.fragments); }

  /**
   * Add an HSP at the end.
   *
   * @param hsp - The HSP.
   * @throws ValueError if it is for another hit or another query.
   */
  append(hsp: HSP): void {
    this.validateHsp(hsp);
    this._items.push(hsp);
  }

  /**
   * A hit holding the HSPs a function accepts, or null if it accepts none: `Hit.filter`.
   *
   * @param func - Says whether to keep an HSP. Without one, all are kept.
   * @returns The new hit, or null.
   */
  filter(func: ((hsp: HSP) => unknown) | null = null): Hit | null {
    return this.derive(func === null ? [...this._items] : this._items.filter((hsp) => Boolean(func(hsp))));
  }

  /**
   * Python's `hit.index(hsp)`.
   *
   * @param hsp - An HSP.
   * @returns Its position.
   * @throws ValueError if the hit does not hold it.
   */
  index(hsp: HSP): number {
    const i = this._items.indexOf(hsp);
    if (i === -1) throw new ValueError("list.index(x): x not in list");
    return i;
  }

  /**
   * A hit holding what a function makes of each HSP, or null if there are none: `Hit.map`.
   *
   * @param func - Makes an HSP from an HSP. Without one, the HSPs are used as they are.
   * @returns The new hit, or null.
   */
  map(func: ((hsp: HSP) => HSP) | null = null): Hit | null {
    return this.derive(func === null ? [...this._items] : this._items.map((hsp) => func(hsp)));
  }

  /** A hit of some HSPs, with this hit's attributes; null for none. */
  private derive(hsps: HSP[]): Hit | null {
    if (hsps.length === 0) return null;
    const obj = new Hit(hsps);
    this.transferAttrs(obj);
    return obj;
  }

  /**
   * Python's `hit.pop(index)`: remove an HSP and return it.
   *
   * @param index - The position; the last by default.
   * @returns The HSP.
   */
  pop(index = -1): HSP {
    const hsp = at(this._items, index, this._items.length === 0 ? "pop from empty list" : "pop index out of range");
    this._items.splice(index < 0 ? index + this._items.length : index, 1);
    return hsp;
  }

  /**
   * Sort the HSPs: `Hit.sort`.
   *
   * @param key - What to sort each HSP by. HSPs have no order of their own, so more than one needs a key.
   * @param reverse - Largest first.
   * @param inPlace - Sort this hit, which is the default, or return a sorted copy.
   * @returns Nothing when sorting in place; otherwise the new hit.
   */
  sort(key: ((hsp: HSP) => unknown) | null = null, reverse = false, inPlace = true): Hit | undefined {
    if (key === null && this._items.length > 1) throw new TypeError("'<' not supported between instances of 'HSP' and 'HSP'");
    const sorted = key === null ? [...this._items] : sortedBy(this._items, key, reverse);
    if (inPlace) {
      this._items.splice(0, this._items.length, ...sorted);
      return undefined;
    }
    const obj = new Hit(sorted);
    this.transferAttrs(obj);
    return obj;
  }
}
