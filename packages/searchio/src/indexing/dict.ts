/** The index itself: `Bio.File._IndexedSeqFileDict`, as `Bio.SearchIO.index` returns it. */
import { KeyError, pyRepr, ValueError } from "@biolibs/core";
import type { QueryResult } from "../model/index.js";
import { toBytes } from "./bytes.js";
import type { SearchIndexer } from "./indexer.js";

/** Turns a query's id into the key to file it under. */
export type KeyFunction = (id: string) => string;

/**
 * Read only dictionary interface to a search output file: keys and offsets are kept, and a query's results are
 * read only when asked for. Asking for the same key twice running gives the same object.
 *
 * @example
 * ```ts
 * const idx = index(text, "blast-tab");
 * [...idx.keys()];      // the query ids, in the file's order
 * idx.get("q1").length; // that query's hits, read now
 * ```
 */
export class IndexedSearchFileDict implements Iterable<string | null> {
  private readonly offsets = new Map<string | null, number>();
  private cached: [string | null | undefined, QueryResult | null] = [undefined, null];

  /**
   * @param proxy - The format's indexer.
   * @param keyFunction - What to file each query under, given its id; the id itself when null.
   * @param reprText - What {@link IndexedSearchFileDict.repr} returns.
   * @throws ValueError if two queries have the same key.
   */
  constructor(private readonly proxy: SearchIndexer, private readonly keyFunction: KeyFunction | null, private readonly reprText: string) {
    for (const [key0, offset] of proxy.iterate()) {
      const key = keyFunction ? keyFunction(key0 as string) : key0;
      if (this.offsets.has(key)) throw new ValueError(`Duplicate key '${key === null ? "None" : key}'`);
      this.offsets.set(key, offset);
    }
  }

  /** @returns Python's `repr()` of the index: the call that made it. */
  repr(): string {
    return this.reprText;
  }

  /** @returns `{'first key' : QueryResult(...), ...}`, or `{}` for an index of nothing. */
  toString(): string {
    return this.size > 0 ? `{${pyRepr([...this.offsets.keys()][0])} : QueryResult(...), ...}` : "{}";
  }

  /** How many queries the file has results for. */
  get size(): number {
    return this.offsets.size;
  }

  /** @returns The keys, in the file's order. */
  keys(): IterableIterator<string | null> {
    return this.offsets.keys();
  }

  /** @returns The keys, in the file's order. */
  [Symbol.iterator](): IterableIterator<string | null> {
    return this.offsets.keys();
  }

  /**
   * Python's `key in index`, which is answered by reading the query's results: for a key that is in the file but
   * whose results cannot be read, it throws what reading them throws.
   *
   * @param key - A key.
   * @returns Whether the file has results under it.
   */
  has(key: string | null): boolean {
    try {
      this.get(key);
    } catch (e) {
      if (e instanceof KeyError) return false;
      throw e;
    }
    return true;
  }

  /**
   * One query's results, read from the file.
   *
   * @param key - Its key.
   * @returns The `QueryResult`.
   * @throws KeyError if there is no such key.
   * @throws ValueError if what is read there has another id than the index took it to have.
   */
  get(key: string | null): QueryResult {
    if (key === this.cached[0]) return this.cached[1]!;
    const offset = this.offsets.get(key);
    if (offset === undefined) throw new KeyError(pyRepr(key));
    // Pass the offset to the proxy
    const record = this.proxy.get(offset);
    const key2 = this.keyFunction ? this.keyFunction(record.id as string) : record.id;
    if (key !== key2) throw new ValueError(`Key did not match (${key === null ? "None" : key} vs ${key2 === null ? "None" : key2})`);
    this.cached = [key, record];
    return record;
  }

  /** @returns Every query's results, each read as it is reached. */
  *values(): Generator<QueryResult> {
    for (const key of this.keys()) yield this.get(key);
  }

  /** @returns Every key with its query's results. */
  *items(): Generator<[string | null, QueryResult]> {
    for (const key of this.keys()) yield [key, this.get(key)];
  }

  /**
   * The bytes of one query's results, as its format's reader would be given them.
   *
   * @param key - Its key.
   * @returns The bytes.
   * @throws KeyError if there is no such key.
   */
  getRaw(key: string | null): Uint8Array {
    const offset = this.offsets.get(key);
    if (offset === undefined) throw new KeyError(pyRepr(key));
    return toBytes(this.proxy.getRaw(offset));
  }

  /** Close the file handle being used to read the data: nothing to do for a file in memory, and kept for Biopython's sake. */
  close(): void {}
}
