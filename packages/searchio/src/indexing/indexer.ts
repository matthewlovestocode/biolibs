/**
 * What every format's indexer is: `Bio.SearchIO._index.SearchIndexer`.
 *
 * An indexer finds where each query's results start in a file without reading them, and can hand back the bytes
 * of one query's results — put, where the format needs it, under a copy of the file's head — for the format's
 * reader to read on their own.
 */
import { TextHandle } from "../io/handle.js";
import { StopIteration } from "../io/errors.js";
import type { QueryResult } from "../model/index.js";
import { ByteLines, decode } from "./bytes.js";

/** A query's place in a file: its key, where its results start, and how long they are (which some indexers do not work out, and give as 0). */
export type Entry = [key: string | null, offset: number, length: number];

/**
 * Base class for file format specific random access: `SearchIndexer`.
 *
 * @example
 * ```ts
 * class MyIndexer extends SearchIndexer {
 *   *iterate(): Generator<Entry> { yield ["q1", 0, 10]; }
 *   getRaw(offset: number): string { return ""; }
 *   protected parser(handle: TextHandle): Iterable<QueryResult> { return []; }
 * }
 * ```
 */
export abstract class SearchIndexer {
  /** The file. */
  readonly handle: ByteLines;

  /** @param source - The file's contents. */
  constructor(source: string | Uint8Array) {
    this.handle = new ByteLines(source);
  }

  /** @returns Each query's key and where its results are, in the file's order. */
  abstract iterate(): Generator<Entry>;

  /**
   * The bytes of one query's results, as the format's reader needs them to read that query alone.
   *
   * @param offset - Where the results start.
   * @returns The bytes, as text of one character to a byte.
   */
  abstract getRaw(offset: number): string;

  /**
   * The format's reader, on a handle.
   *
   * @param handle - One query's results.
   * @returns What the reader makes of them.
   */
  protected abstract parser(handle: TextHandle): Iterable<QueryResult>;

  /**
   * One query's results, read from the file.
   *
   * @param offset - Where they start.
   * @returns The `QueryResult`.
   * @throws StopIteration if the reader finds no query's results there.
   */
  get(offset: number): QueryResult {
    for (const qresult of this.parser(new TextHandle(decode(this.getRaw(offset))))) return qresult;
    throw new StopIteration();
  }
}
