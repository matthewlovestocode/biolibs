/**
 * The indexers of the formats that are tables, a line to a match: BLAST's tabular output, BLAT's PSL, HMMER's
 * two tables and Infernal's.
 *
 * A query's results are a run of lines with the same query id, so each of these walks the file noting where the
 * id changes. They differ in how a line is cut into columns and which column the id is in — and in what each
 * makes of lines that are not rows.
 */
import { IndexError, UnboundLocalError, ValueError } from "@biolibs/core";
import { BlastTabParser, DEFAULT_FIELDS, type BlastTabOptions } from "../blast/index.js";
import { BlatPslParser, type BlatPslParserOptions } from "../blat/index.js";
import { Hmmer3DomtabParser, Hmmer3TabParser } from "../hmmer/index.js";
import { InfernalTabParser, inferTabularFormat } from "../infernal/index.js";
import { TextHandle } from "../io/handle.js";
import type { QueryResult } from "../model/index.js";
import { bstrip, decode } from "./bytes.js";
import { SearchIndexer, type Entry } from "./indexer.js";

/** Python's `list[i]`. */
function at(cols: readonly string[], i: number): string {
  if (i >= cols.length) throw new IndexError("list index out of range");
  return cols[i]!;
}

/** A line's columns, where they are separated by runs of spaces. */
const spaced = (line: string): string[] => bstrip(line).split(" ").filter((x) => x !== "");
/** A line's columns, where they are separated by tabs. */
const tabbed = (line: string): string[] => bstrip(line).split("\t").filter((x) => x !== "");

/**
 * Indexer class for BLAST+ tab output: `BlastTabIndexer`.
 *
 * @example
 * ```ts
 * [...new BlastTabIndexer("q1\th1\t...\n").iterate()];   // [["q1", 0, 12]], say
 * ```
 */
export class BlastTabIndexer extends SearchIndexer {
  private readonly comments: boolean;
  private readonly fields: readonly string[] | string;
  private readonly keyIdx: number = 0;

  /**
   * @param source - The file's contents.
   * @param options - Whether the file is commented, and its columns.
   * @throws ValueError if the file is not commented and its columns include no query id.
   */
  constructor(source: string | Uint8Array, options: BlastTabOptions = {}) {
    super(source);
    this.comments = options.comments ?? false;
    this.fields = options.fields ?? DEFAULT_FIELDS;
    if (!this.comments) {
      // if the file doesn't have comments, parse the fields into a list of column names;
      // a string is searched as Python searches one: for where in it the name is, and not which column it names
      const where = (name: string): number => (typeof this.fields === "string" ? this.fields.indexOf(name) : this.fields.indexOf(name));
      const found = ["qseqid", "qacc", "qaccver"].map(where).find((idx) => idx !== -1);
      if (found === undefined) throw new ValueError("Custom fields is missing an ID column. One of these must be present: 'qseqid', 'qacc', or 'qaccver'.");
      this.keyIdx = found;
    }
  }

  protected parser(handle: TextHandle): Iterable<QueryResult> {
    return new BlastTabParser(handle, { comments: this.comments, fields: this.fields });
  }

  /** @returns Each query's key and where its results are. */
  *iterate(): Generator<Entry> {
    this.handle.seek(0);
    for (const [key, offset, length] of this.comments ? this.qresultIndexCommented() : this.qresultIndex()) yield [decode(key as string), offset, length];
  }

  /** Indexer for commented BLAST tabular files: a query's results run from one program line to the next. */
  private *qresultIndexCommented(): Generator<Entry> {
    const handle = this.handle;
    handle.seek(0);
    let startOffset = 0;
    // mark of a new query: the first line of the file, whatever it is
    let queryMark: string | null = null;
    // mark of the query's ID
    const qidMark = "# Query: ";
    // mark of the last line
    const endMark = "# BLAST processed";
    let qresultKey: string | undefined;
    for (;;) {
      const endOffset = handle.tell();
      const line = handle.readline();
      if (queryMark === null) {
        queryMark = line;
        startOffset = endOffset;
      } else if (line.startsWith(qidMark)) {
        const words = line.slice(qidMark.length).split(/[ \t\n\r\x0b\x0c]+/).filter((x) => x !== "");
        qresultKey = at(words, 0);
      } else if (line === queryMark || line.startsWith(endMark)) {
        if (qresultKey === undefined) throw new UnboundLocalError("cannot access local variable 'qresult_key' where it is not associated with a value");
        yield [qresultKey, startOffset, endOffset - startOffset];
        startOffset = endOffset;
      } else if (!line) break;
    }
  }

  /** Indexer for noncommented BLAST tabular files. */
  private *qresultIndex(): Generator<Entry> {
    const handle = this.handle;
    handle.seek(0);
    let startOffset = 0;
    let qresultKey: string | null = null;
    for (;;) {
      // get end offset here since we only know a qresult ends after encountering the next one
      const endOffset = handle.tell();
      const line = handle.readline();
      if (qresultKey === null) qresultKey = at(line.split("\t"), this.keyIdx);
      else {
        const cols = line.split("\t");
        const currKey = this.keyIdx < cols.length ? cols[this.keyIdx]! : "";
        if (currKey !== qresultKey) {
          yield [qresultKey, startOffset, endOffset - startOffset];
          qresultKey = currKey;
          startOffset = endOffset;
        }
      }
      // break if we've reached EOF
      if (!line) break;
    }
  }

  /**
   * Return the raw bytes string of a QueryResult object from the given offset.
   *
   * @param offset - Where the results start.
   * @returns The bytes.
   */
  getRaw(offset: number): string {
    return this.comments ? this.getRawQresultCommented(offset) : this.getRawQresult(offset);
  }

  /** Return the raw bytes string of a single QueryResult from a noncommented file. */
  private getRawQresult(offset: number): string {
    const handle = this.handle;
    handle.seek(offset);
    let qresultRaw = "";
    let qresultKey: string | null = null;
    for (;;) {
      const line = handle.readline();
      // get the key if the first line (qresult key)
      if (qresultKey === null) qresultKey = at(line.split("\t"), this.keyIdx);
      else {
        const cols = line.split("\t");
        const currKey = this.keyIdx < cols.length ? cols[this.keyIdx]! : "";
        // only break when qresult is finished (key is different)
        if (currKey !== qresultKey) break;
      }
      // append to the raw string as long as qresult is the same
      qresultRaw += line;
    }
    return qresultRaw;
  }

  /** Return the bytes raw string of a single QueryResult from a commented file. */
  private getRawQresultCommented(offset: number): string {
    const handle = this.handle;
    handle.seek(offset);
    let qresultRaw = "";
    const endMark = "# BLAST processed";
    // query mark is the line marking a new query, something like '# TBLASTN 2.2.25+'
    let queryMark: string | null = null;
    let line = handle.readline();
    while (line) {
      // since query_mark depends on the BLAST search, we need to obtain it first
      if (queryMark === null) queryMark = line;
      // break when we've reached the next qresult or the search ends
      else if (line === queryMark || line.startsWith(endMark)) break;
      qresultRaw += line;
      line = handle.readline();
    }
    return qresultRaw;
  }
}

/**
 * Indexer class for BLAT PSL output: `BlatPslIndexer`.
 *
 * @example
 * ```ts
 * [...new BlatPslIndexer(psl).iterate()].map(([key]) => key);   // the query names
 * ```
 */
export class BlatPslIndexer extends SearchIndexer {
  private readonly pslx: boolean;

  /** @param source - The file's contents. @param options - Whether it is PSLX. */
  constructor(source: string | Uint8Array, options: BlatPslParserOptions = {}) {
    super(source);
    this.pslx = options.pslx ?? false;
  }

  protected parser(handle: TextHandle): Iterable<QueryResult> {
    return new BlatPslParser(handle, { pslx: this.pslx });
  }

  /** @returns Each query's key and where its results are. */
  *iterate(): Generator<Entry> {
    const handle = this.handle;
    handle.seek(0);
    // denotes column location for query identifier
    const queryIdIdx = 9;
    let qresultKey: string | null = null;
    let startOffset = handle.tell();
    let line = handle.readline();
    // read through header: this assumes that the result row match the regex
    while (!/^\d+[ \t\n\r\x0b\x0c]+\d+[ \t\n\r\x0b\x0c]+\d+[ \t\n\r\x0b\x0c]+\d+/.test(bstrip(line))) {
      startOffset = handle.tell();
      line = handle.readline();
      if (!line) return;
    }
    // and index the qresults
    for (;;) {
      const endOffset = handle.tell();
      const cols = tabbed(line);
      if (qresultKey === null) qresultKey = at(cols, queryIdIdx);
      else {
        const currKey = at(cols, queryIdIdx);
        if (currKey !== qresultKey) {
          yield [decode(qresultKey), startOffset, endOffset - startOffset];
          qresultKey = currKey;
          startOffset = endOffset - line.length;
        }
      }
      line = handle.readline();
      if (!line) {
        yield [decode(qresultKey), startOffset, endOffset - startOffset];
        break;
      }
    }
  }

  /**
   * Return raw bytes string of a QueryResult object from the given offset.
   *
   * @param offset - Where the results start.
   * @returns The bytes.
   */
  getRaw(offset: number): string {
    const handle = this.handle;
    handle.seek(offset);
    const queryIdIdx = 9;
    let qresultKey: string | null = null;
    let qresultRaw = "";
    for (;;) {
      const line = handle.readline();
      if (!line) break;
      const cols = tabbed(line);
      if (qresultKey === null) qresultKey = at(cols, queryIdIdx);
      else if (at(cols, queryIdIdx) !== qresultKey) break;
      qresultRaw += line;
    }
    return qresultRaw;
  }
}

/** The walk HMMER's two tables and Infernal's share: rows of space-separated columns, the query id in one of them. */
abstract class SpacedTableIndexer extends SearchIndexer {
  /** Which column the query id is in. */
  protected abstract readonly queryIdIdx: number;
  /** Whether a comment line after the rows ends the table, or is taken for a row. */
  protected abstract readonly commentsEnd: boolean;

  /** @returns Each query's key and where its results are. */
  *iterate(): Generator<Entry> {
    const handle = this.handle;
    handle.seek(0);
    let qresultKey: string | null = null;
    let startOffset = handle.tell();
    let line = "#";
    // read through header
    while (line.startsWith("#")) {
      startOffset = handle.tell();
      line = handle.readline();
    }
    // and index the qresults
    for (;;) {
      const endOffset = handle.tell();
      if (!line) break;
      const cols = spaced(line);
      if (qresultKey === null) qresultKey = at(cols, this.queryIdIdx);
      else {
        const currKey = at(cols, this.queryIdIdx);
        if (currKey !== qresultKey) {
          const adjEnd = endOffset - line.length;
          yield [decode(qresultKey), startOffset, adjEnd - startOffset];
          qresultKey = currKey;
          startOffset = adjEnd;
        }
      }
      line = handle.readline();
      if (!line || (this.commentsEnd && line.startsWith("#"))) {
        yield [decode(qresultKey), startOffset, endOffset - startOffset];
        break;
      }
    }
  }

  /**
   * Return the raw bytes string of a QueryResult object from the given offset.
   *
   * @param offset - Where the results start.
   * @returns The bytes.
   */
  getRaw(offset: number): string {
    const handle = this.handle;
    handle.seek(offset);
    let qresultKey: string | null = null;
    let qresultRaw = "";
    for (;;) {
      const line = handle.readline();
      if (!line || (this.commentsEnd && line.startsWith("#"))) break;
      const cols = spaced(line);
      if (qresultKey === null) qresultKey = at(cols, this.queryIdIdx);
      else if (at(cols, this.queryIdIdx) !== qresultKey) break;
      qresultRaw += line;
    }
    return qresultRaw;
  }
}

/**
 * Indexer class for HMMER table output: `Hmmer3TabIndexer`.
 *
 * @example
 * ```ts
 * new Hmmer3TabIndexer(table).get(0).id;   // the first query
 * ```
 */
export class Hmmer3TabIndexer extends SpacedTableIndexer {
  protected readonly queryIdIdx: number = 2;
  protected readonly commentsEnd = false;

  /** @param source - The file's contents. */
  constructor(source: string | Uint8Array) {
    super(source);
  }

  protected parser(handle: TextHandle): Iterable<QueryResult> {
    return new Hmmer3TabParser(handle);
  }
}

/**
 * Indexer class for HMMER domain table output: `Hmmer3DomtabHmmhitIndexer`, and with `hmmAsHit` false
 * `Hmmer3DomtabHmmqueryIndexer`.
 *
 * @example
 * ```ts
 * new Hmmer3DomtabIndexer(table, true);   // as hmmscan wrote it
 * ```
 */
export class Hmmer3DomtabIndexer extends SpacedTableIndexer {
  protected readonly queryIdIdx = 3;
  protected readonly commentsEnd = false;

  /** @param source - The file's contents. @param hmmAsHit - Whether the profiles are the hits. */
  constructor(source: string | Uint8Array, private readonly hmmAsHit: boolean) {
    super(source);
  }

  protected parser(handle: TextHandle): Iterable<QueryResult> {
    return new Hmmer3DomtabParser(handle, this.hmmAsHit);
  }
}

/**
 * Indexer class for Infernal tabular output: `InfernalTabIndexer`.
 *
 * @example
 * ```ts
 * new InfernalTabIndexer(table);   // the layout is read from the header
 * ```
 */
export class InfernalTabIndexer extends SpacedTableIndexer {
  protected readonly queryIdIdx: number;
  protected readonly commentsEnd = true;
  private readonly fmt: number;

  /**
   * @param source - The file's contents.
   * @throws ValueError if the header does not say which of Infernal's layouts the table is in.
   */
  constructor(source: string | Uint8Array) {
    super(source);
    this.fmt = inferTabularFormat(new TextHandleOfBytes(this.handle));
    this.handle.seek(0);
    this.queryIdIdx = this.fmt === 2 ? 3 : 2;
  }

  protected parser(handle: TextHandle): Iterable<QueryResult> {
    return new InfernalTabParser(handle, { fmt: this.fmt });
  }
}

/** The first lines of a file in binary, decoded, for the one reader that has to look at the header before it indexes. */
class TextHandleOfBytes extends TextHandle {
  constructor(private readonly bytes: { readline(): string }) {
    super("");
  }

  override readline(): string {
    return decode(this.bytes.readline());
  }
}
