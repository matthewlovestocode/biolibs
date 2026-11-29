/**
 * `Bio.SearchIO.QueryResult`: everything a search found for one query, as the hits in the order the tool gave
 * them, each also reachable by its id.
 */
import { AssertionError, IndexError, KeyError, pyPercent, pyRepr, pyStr, ValueError } from "@biolibs/core";
import type { PySlice } from "@biolibs/seq";
import { BaseSearchObject, deepCopy, isSlice, sliceList, sortedBy } from "./base.js";
import type { HSPFragment } from "./fragment.js";
import { Hit } from "./hit.js";
import type { HSP } from "./hsp.js";

/** What a hit is filed under: its id, unless the caller says otherwise. */
export type HitKeyFunction = (hit: Hit) => string;

const hitKeyFunc: HitKeyFunction = (hit) => hit.id as string;

/**
 * Mirrors `Bio.SearchIO.QueryResult`.
 *
 * It is a list and a dictionary at once: `get(0)` is the first hit and `get("gi|123|")` the hit with that id,
 * or with that among its other ids. The readers attach what the tool said about the search as plain properties
 * — `program`, `version` and `target` always, and whatever else a format has.
 *
 * @example
 * ```ts
 * const qresult = new QueryResult([hit]);
 * qresult.id;                 // the query's id, from the hit
 * qresult.get(0) === hit;     // true
 * qresult.has(hit.id);        // true
 * ```
 */
export class QueryResult extends BaseSearchObject {
  /** The program that ran the search. */
  program = "<unknown program>";
  /** What was searched: a database, usually. */
  target = "<unknown target>";
  /** The program's version. */
  version = "<unknown version>";
  private _id: string | null;
  private _hitKeyFunction: HitKeyFunction;
  private _items: Map<string, Hit> = new Map();
  private _description: string | null = null;
  // Biopython means this not to be carried to a copy and, through a slip over a name, carries it: a slice of a
  // QueryResult shares the original's table of alternative ids.
  private _altHitIds: Map<string, string> = new Map();

  /**
   * @param hits - The hits, which must all be for the same query.
   * @param id - The query's id; taken from the hits when not given.
   * @param hitKeyFunction - What to file each hit under; its id by default.
   * @throws ValueError for a hit of another query, or two hits that would be filed under one key.
   */
  constructor(hits: Iterable<Hit> = [], id: string | null = null, hitKeyFunction: HitKeyFunction | null = null) {
    super();
    this._id = id;
    this._hitKeyFunction = hitKeyFunction ?? hitKeyFunc;
    for (const hit of hits) this.append(hit);
  }

  protected override nonStickyAttrs(): readonly string[] {
    return ["_items"];
  }

  /** @returns The hits, in order. */
  [Symbol.iterator](): IterableIterator<Hit> {
    return this.hits[Symbol.iterator]();
  }

  /** The hits, as a new list. */
  get hits(): Hit[] { return [...this._items.values()]; }
  /** The keys the hits are filed under, as a new list. */
  get hitKeys(): string[] { return [...this._items.keys()]; }
  /** Each key with its hit, as a new list. */
  get items(): [string, Hit][] { return [...this._items]; }

  /** @returns The hits, one at a time. */
  iterhits(): IterableIterator<Hit> { return this._items.values(); }
  /** @returns The keys, one at a time. */
  iterhitKeys(): IterableIterator<string> { return this._items.keys(); }
  /** @returns Each key with its hit, one at a time. */
  iteritems(): IterableIterator<[string, Hit]> { return this._items.entries(); }

  /**
   * Python's `key in qresult`: a hit, a key, or one of a hit's other ids.
   *
   * @param hitKey - A hit or an id.
   * @returns Whether it is here.
   */
  has(hitKey: unknown): boolean {
    if (hitKey instanceof Hit) return this._items.has(this._hitKeyFunction(hitKey));
    return this._items.has(hitKey as string) || this._altHitIds.has(hitKey as string);
  }

  /** How many hits there are: Python's `len(qresult)`. */
  get length(): number {
    return this._items.size;
  }

  /** @returns Python's `repr`. */
  repr(): string {
    return `QueryResult(id=${pyRepr(this.id)}, ${this.length} hits)`;
  }

  /** @returns Python's `str`: the program, the query, the target, and a table of the hits — the first thirty and the last three. */
  toString(): string {
    const lines = [`Program: ${pyStr(this.program)} (${pyStr(this.version)})`];
    let qidLine = `  Query: ${pyStr(this.id)}`;
    if (this.seqLen !== undefined) qidLine += pyPercent(" (%i)", this.seqLen);
    lines.push(qidLine);
    if (this.description) {
      const line = `         ${this.description}`;
      lines.push(line.length > 80 ? line.slice(0, 77) + "..." : line);
    }
    lines.push(` Target: ${pyStr(this.target)}`);
    const hits = this.hits;
    if (hits.length === 0) {
      lines.push("   Hits: 0");
      return lines.join("\n");
    }
    lines.push(pyPercent("   Hits: %s  %s  %s", "-".repeat(4), "-".repeat(5), "-".repeat(58)));
    const pattern = "%13s  %5s  %s";
    lines.push(pyPercent(pattern, "#", "# HSP", "ID + description"));
    lines.push(pyPercent(pattern, "-".repeat(4), "-".repeat(5), "-".repeat(58)));
    hits.forEach((hit, idx) => {
      if (idx < 30 || idx > hits.length - 4) {
        let line = `${pyStr(hit.id)}  ${pyStr(hit.description)}`;
        if (line.length > 58) line = line.slice(0, 55) + "...";
        lines.push(pyPercent(pattern, idx, hit.length, line));
      } else if (idx === 30) lines.push(pyPercent("%14s", "~~~"));
    });
    return lines.join("\n");
  }

  /** A QueryResult of some hits, with this one's attributes. */
  private derive(hits: Hit[]): QueryResult {
    const obj = new QueryResult(hits, this.id, this._hitKeyFunction);
    this.transferAttrs(obj);
    return obj;
  }

  /**
   * Python's `qresult[key]`: a hit by position or by id, or a QueryResult of some of the hits by slice.
   *
   * @param hitKey - A position (negative counts from the end), a key or other id, or a slice.
   * @returns The hit, or the new QueryResult.
   * @throws IndexError for a position with no hit; KeyError for an id no hit has.
   */
  get(hitKey: number | string): Hit;
  get(hitKey: PySlice): QueryResult;
  get(hitKey: unknown): Hit | QueryResult {
    if (isSlice(hitKey)) return this.derive(sliceList(this.hits, hitKey));
    if (typeof hitKey === "number" && Number.isInteger(hitKey)) {
      const hits = this.hits;
      const idx = hitKey < 0 ? hits.length + hitKey : hitKey;
      if (idx < 0 || idx >= hits.length) throw new IndexError("list index out of range");
      return hits[idx]!;
    }
    const direct = this._items.get(hitKey as string);
    if (direct !== undefined) return direct;
    const alt = this._altHitIds.get(hitKey as string);
    const hit = alt === undefined ? undefined : this._items.get(alt);
    if (hit === undefined) throw new KeyError(pyRepr(alt ?? hitKey));
    return hit;
  }

  /**
   * Python's `qresult[key] = hit`: file a hit under a key, replacing whatever was there.
   *
   * @param hitKey - The key.
   * @param hit - The hit.
   * @throws TypeError for a key that is not text or a value that is not a hit; ValueError for a hit of another query.
   */
  set(hitKey: string, hit: Hit): void {
    if (typeof hitKey !== "string") throw new TypeError("QueryResult object keys must be a string.");
    if (!(hit instanceof Hit)) throw new TypeError("QueryResult objects can only contain Hit objects.");
    const qid = this.id;
    const hqid = hit.queryId;
    if (qid !== null) {
      if (hqid !== qid) throw new ValueError(`Expected Hit with query ID ${pyRepr(qid)}, found ${pyRepr(hqid)} instead.`);
    } else this.id = hqid;
    const qdesc = this.description;
    const hqdesc = hit.queryDescription;
    if (qdesc !== null) {
      if (hqdesc !== qdesc) throw new ValueError(`Expected Hit with query description ${pyRepr(qdesc)}, found ${pyRepr(hqdesc)} instead.`);
    } else this.description = hqdesc;
    // remove alt ids if the hit is replaced, and the key itself if it was an alt id
    const old = this._items.get(hitKey);
    if (old !== undefined) {
      for (const altKey of old.idAll.slice(1)) {
        if (!this._altHitIds.has(altKey as string)) throw new KeyError(pyRepr(altKey));
        this._altHitIds.delete(altKey as string);
      }
    }
    this._altHitIds.delete(hitKey);
    this._items.set(hitKey, hit);
    for (const altId of hit.idAll.slice(1)) this._altHitIds.set(altId as string, hitKey);
  }

  /**
   * Python's `del qresult[key]`: remove a hit by position, key, other id, or slice.
   *
   * @param hitKey - What to remove.
   * @throws KeyError if there is no such hit.
   */
  delete(hitKey: number | string | PySlice): void {
    let keys: string[];
    if (typeof hitKey === "number") {
      const all = this.hitKeys;
      const idx = hitKey < 0 ? all.length + hitKey : hitKey;
      if (idx < 0 || idx >= all.length) throw new IndexError("list index out of range");
      keys = [all[idx]!];
    } else if (isSlice(hitKey)) keys = sliceList(this.hitKeys, hitKey);
    else keys = [hitKey];
    for (const key of keys) {
      let deleted = false;
      if (this._items.has(key)) {
        this._items.delete(key);
        deleted = true;
      }
      if (this._altHitIds.has(key)) {
        const main = this._altHitIds.get(key)!;
        if (!this._items.has(main)) throw new KeyError(pyRepr(main));
        this._items.delete(main);
        this._altHitIds.delete(key);
        deleted = true;
      }
      if (!deleted) throw new KeyError(pyRepr(pyRepr(key)));
    }
  }

  /** The query's id. With hits it is theirs, and setting it sets theirs. */
  get id(): string | null { return this._items.size > 0 ? this.hits[0]!.queryId : this._id; }
  set id(value: string | null) { this._id = value; for (const hit of this._items.values()) hit.queryId = value; }
  /** The query's description. With hits it is theirs, and setting it sets theirs. */
  get description(): string | null { return this._items.size > 0 ? this.hits[0]!.queryDescription : this._description; }
  set description(value: string | null) { this._description = value; for (const hit of this._items.values()) hit.queryDescription = value; }

  /** Every HSP of every hit, in the order the tool reported them. */
  get hsps(): HSP[] {
    return sortedBy(this.hits.flatMap((hit) => hit.hsps), (hsp) => hsp.outputIndex);
  }

  /** Every fragment of every HSP. */
  get fragments(): HSPFragment[] {
    return this.hsps.flatMap((hsp) => hsp.fragments);
  }

  /**
   * Add a hit, or if a hit with its id is already here, add its HSPs to that one: `QueryResult.absorb`.
   *
   * @param hit - The hit.
   */
  absorb(hit: Hit): void {
    try {
      this.append(hit);
    } catch (e) {
      if (!(e instanceof ValueError)) throw e;
      if (!this.has(hit.id)) throw new AssertionError("");
      for (const hsp of hit) this.get(hit.id as string).append(hsp);
    }
  }

  /**
   * Add a hit at the end.
   *
   * @param hit - The hit.
   * @throws ValueError if its key, or any of its other ids, is already here.
   */
  append(hit: Hit): void {
    const hitKey = this._hitKeyFunction(hit);
    if (this.has(hitKey) || hit.idAll.slice(1).some((pid) => this.has(pid))) {
      throw new ValueError(`The ID or alternative IDs of Hit ${pyRepr(hitKey)} exists in this QueryResult.`);
    }
    this.set(hitKey, hit);
  }

  /**
   * A QueryResult of the hits a function accepts: `QueryResult.hit_filter`.
   *
   * @param func - Says whether to keep a hit. Without one, a hit is kept if it has any HSPs.
   * @returns The new QueryResult.
   */
  hitFilter(func: ((hit: Hit) => unknown) | null = null): QueryResult {
    return this.derive(this.hits.filter((hit) => (func === null ? hit.length > 0 : Boolean(func(hit)))));
  }

  /**
   * A QueryResult of what a function makes of a copy of each hit: `QueryResult.hit_map`.
   *
   * @param func - Makes a hit from a hit. It is given a deep copy, so it may change what it is given.
   * @returns The new QueryResult.
   */
  hitMap(func: ((hit: Hit) => Hit) | null = null): QueryResult {
    const hits = this.hits.map((hit) => deepCopy(hit));
    return this.derive(func === null ? hits : hits.map((hit) => func(hit)));
  }

  /**
   * A QueryResult of the HSPs a function accepts; a hit left with none is dropped: `QueryResult.hsp_filter`.
   *
   * @param func - Says whether to keep an HSP.
   * @returns The new QueryResult.
   */
  hspFilter(func: ((hsp: HSP) => unknown) | null = null): QueryResult {
    return this.derive(this.hits.map((hit) => hit.filter(func)).filter((hit): hit is Hit => hit !== null && hit.length > 0));
  }

  /**
   * A QueryResult of what a function makes of each HSP: `QueryResult.hsp_map`.
   *
   * @param func - Makes an HSP from an HSP.
   * @returns The new QueryResult.
   */
  hspMap(func: ((hsp: HSP) => HSP) | null = null): QueryResult {
    return this.derive(this.hits.map((hit) => hit.map(func)).filter((hit): hit is Hit => hit !== null && hit.length > 0));
  }

  /**
   * Python's `qresult.pop(key, default)`: remove a hit and return it.
   *
   * @param hitKey - A position, a key or another id; the last hit by default.
   * @param fallback - What to return if there is no such hit, instead of raising.
   * @returns The hit, or the fallback.
   * @throws IndexError for a position when there are no hits; KeyError for an unknown id with no fallback.
   */
  pop(hitKey: number | string = -1, ...fallback: [unknown?]): Hit | unknown {
    let key: string;
    if (typeof hitKey === "number") {
      if (this._items.size === 0) throw new IndexError("pop from empty list");
      const all = this.hitKeys;
      const idx = hitKey < 0 ? all.length + hitKey : hitKey;
      if (idx < 0 || idx >= all.length) throw new IndexError("list index out of range");
      key = all[idx]!;
    } else key = hitKey;
    const hit = this._items.get(key);
    if (hit !== undefined) {
      this._items.delete(key);
      for (const altId of hit.idAll.slice(1)) this._altHitIds.delete(altId as string);
      return hit;
    }
    const alt = this._altHitIds.get(key);
    if (alt !== undefined) {
      try {
        return this.pop(alt);
      } catch (e) {
        if (!(e instanceof KeyError)) throw e;
      }
    }
    if (fallback.length > 0) return fallback[0];
    throw new KeyError(pyRepr(key));
  }

  /**
   * Python's `qresult.index(key)`: the position of a hit.
   *
   * @param hitKey - A hit, a key, or another id.
   * @returns The position.
   * @throws ValueError if there is no such hit.
   */
  index(hitKey: Hit | string): number {
    const keys = this.hitKeys;
    const wanted = hitKey instanceof Hit ? (hitKey.id as string) : hitKey;
    const i = keys.indexOf(wanted);
    if (i !== -1) return i;
    if (!(hitKey instanceof Hit)) {
      const alt = this._altHitIds.get(hitKey);
      if (alt !== undefined) return this.index(alt);
    }
    throw new ValueError("list.index(x): x not in list");
  }

  /**
   * Sort the hits: `QueryResult.sort`.
   *
   * @param key - What to sort each hit by. Without one the order is kept, or reversed.
   * @param reverse - Largest first.
   * @param inPlace - Sort this QueryResult, which is the default, or return a sorted copy.
   * @returns Nothing when sorting in place; otherwise the new QueryResult.
   */
  sort(key: ((hit: Hit) => unknown) | null = null, reverse = false, inPlace = true): QueryResult | undefined {
    const sorted = key === null ? (reverse ? this.hits.reverse() : this.hits) : sortedBy(this.hits, key, reverse);
    if (!inPlace) return this.derive(sorted);
    this._items = new Map(sorted.map((hit) => [this._hitKeyFunction(hit), hit]));
    return undefined;
  }
}
