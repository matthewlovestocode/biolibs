/**
 * `Bio.Blast.Records`: the results of one BLAST run, read a record at a time or all at once.
 *
 * It is an iterator — each step reads as much of the file as it takes to finish one more record — and it can
 * also be used as a list, which reads the rest. What describes the run as a whole (`program`, `version`,
 * `reference`, `db`, `param`) is read before the first record and is there from the start; `mbstat`, which a
 * file puts at its end, is there only once every record has been read.
 */
import { AttributeError, IndexError, ValueError, pyRepr } from "@biolibs/core";
import { ExpatError, ExpatParser, StreamModeError } from "@biolibs/entrez";
import type { SeqRecord } from "@biolibs/seqrecord";
import { type RecordsTarget, XMLHandler } from "./handler.js";
import type { Parameters, Record as BlastRecord, Statistics } from "./records.js";

/** How many bytes are read at a time: the default block size from expat. */
const BLOCK = 2048;

/** What BLAST output can be read from: bytes, or anything that hands back bytes. Not text. */
export type BlastSource = Uint8Array | { read(): Uint8Array | string } | string;

/**
 * Mirrors `Bio.Blast.NotXMLError`: the data does not look like XML at all.
 *
 * @example
 * ```ts
 * new NotXMLError("syntax error: line 1, column 0").name;   // "NotXMLError"
 * ```
 */
export class NotXMLError extends ValueError {
  /** What the parser objected to. */
  readonly msg: string;

  /** @param message - What the parser objected to. */
  constructor(message: string) {
    super(`Failed to parse the XML data (${message}). Please make sure that the input data are in XML format.`);
    this.name = "NotXMLError";
    this.msg = message;
  }
}

/**
 * Mirrors `Bio.Blast.CorruptedXMLError`: the data began as XML and then went wrong.
 *
 * @example
 * ```ts
 * new CorruptedXMLError("mismatched tag: line 9, column 4").name;   // "CorruptedXMLError"
 * ```
 */
export class CorruptedXMLError extends ValueError {
  /** What the parser objected to. */
  readonly msg: string;

  /** @param message - What the parser objected to. */
  constructor(message: string) {
    super(`Failed to parse the XML data (${message}). Please make sure that the input data are not corrupted.`);
    this.name = "CorruptedXMLError";
    this.msg = message;
  }
}

/**
 * Stores the BLAST results of a single BLAST run: `Bio.Blast.Records`.
 *
 * @example
 * ```ts
 * const records = parse(bytes);
 * records.program;                    // "blastp"
 * for (const record of records) record.query?.id;
 * records.length;                     // reads whatever is left, and counts
 * ```
 */
export class Records implements RecordsTarget, IterableIterator<BlastRecord> {
  /** Where the results came from: the name given to `parse`, or else what it was given. */
  source?: unknown;
  /** The BLAST program, such as `blastn`. */
  program?: string;
  /** The program's version, such as `BLASTN 2.2.27+`. */
  version?: string;
  /** The paper to cite. */
  reference?: string;
  /** The database that was searched. */
  db?: string;
  /** The query, where the file gives one for the whole run. */
  query?: SeqRecord;
  /** The parameters of the run. */
  param?: Parameters;
  /** Mega BLAST's statistics, once the whole file has been read. */
  mbstat?: Statistics;
  /** Finished records not yet handed out. */
  cache?: BlastRecord[];
  private records: BlastRecord[] = [];
  private loaded = false;
  private index = 0;
  private bytes: Uint8Array | null = null;
  private position = 0;
  private parser?: ExpatParser;
  private handler?: XMLHandler;

  /**
   * @param source - BLAST XML as bytes or a handle, or a list of records to hold as they are.
   * @param name - What to call the source, where Python would have a file name.
   * @throws StreamModeError if the source is, or yields, text.
   */
  constructor(source: BlastSource | BlastRecord[], name: string | null = null) {
    if (Array.isArray(source)) {
      // UserList API requirement
      this.records = source;
      this.loaded = true;
      return;
    }
    this.source = name ?? source;
    const data = source instanceof Uint8Array || typeof source === "string" ? source : source.read();
    if (typeof data === "string") throw new StreamModeError("BLAST output files must be opened in binary mode.");
    this.bytes = data;
    this.readHeader();
  }

  /** The next block of the file, as a count of bytes. */
  private readBlock(): number {
    const bytes = this.bytes!;
    const count = Math.max(0, Math.min(BLOCK, bytes.length - this.position));
    this.position += count;
    return count;
  }

  /** Tell the parser there is no more, turning its complaint into Biopython's. */
  private finish(parser: ExpatParser): void {
    try {
      parser.Parse(0, true);
    } catch (e) {
      if (e instanceof ExpatError && parser.StartElementHandler !== null) throw new ValueError(`premature end of XML file: line ${e.lineno}, column ${e.offset}`);
      throw e;
    }
  }

  /** Read as far as the first iteration, which is everything that describes the run. */
  private readHeader(): void {
    const parser = new ExpatParser();
    parser.setSource(this.bytes!);
    this.position = 0;
    this.parser = parser;
    const handler = new XMLHandler(parser, this);
    this.handler = handler;
    for (;;) {
      const count = this.readBlock();
      if (count === 0) {
        if (handler.parser === undefined) break;
        this.finish(parser);
      }
      try {
        parser.Parse(count, false);
      } catch (e) {
        if (!(e instanceof ExpatError)) throw e;
        try {
          parser.Parse(0, true);
        } catch (again) {
          if (!(again instanceof ExpatError)) throw again;
        }
        // We saw the initial <?xml declaration, so we can be sure that we are parsing XML data. Most likely,
        // the XML file is corrupted. Otherwise the input data is probably not in XML format.
        throw parser.StartElementHandler ? new CorruptedXMLError(e.message) : new NotXMLError(e.message);
      }
      // We have finished reading the header
      if (this.cache !== undefined) break;
    }
    this.index = 0;
  }

  /**
   * Finish with the source: Python's `__exit__`, for a `with` block.
   *
   * @example
   * ```ts
   * records.close();
   * ```
   */
  close(): void {
    try {
      if (this.parser !== undefined) {
        this.parser.Parse(0, true);
        delete this.parser;
      }
    } catch (e) {
      if (!(e instanceof ExpatError)) throw e;
    }
    delete this.cache;
    this.bytes = null;
  }

  /** @returns This: the records are their own iterator. */
  [Symbol.iterator](): this {
    return this;
  }

  /**
   * The next record: Python's `next(records)`.
   *
   * @returns The record, or `done` when there are no more.
   * @throws CorruptedXMLError if the file goes wrong; ValueError if it stops too soon.
   */
  next(): IteratorResult<BlastRecord> {
    const done: IteratorResult<BlastRecord> = { done: true, value: undefined };
    if (this.loaded) {
      const record = this.records[this.index];
      if (record === undefined) return done;
      this.index += 1;
      return { done: false, value: record };
    }
    if (this.cache === undefined) return done;
    // Once the file has been read to its end the parser is gone, and Python trips over its absence here: an
    // exhausted Records does not say it is exhausted a second time.
    if (this.parser === undefined) throw new AttributeError("'Records' object has no attribute '_parser'");
    const parser = this.parser;
    for (;;) {
      const record = this.cache.shift();
      if (record !== undefined) {
        this.index += 1;
        return { done: false, value: record };
      }
      // Read in another block of data from the file.
      const count = this.readBlock();
      if (count === 0) {
        delete this.parser;
        this.finish(parser);
        return done;
      }
      try {
        parser.Parse(count, false);
      } catch (e) {
        if (e instanceof ExpatError) throw new CorruptedXMLError(e.message);
        throw e;
      }
    }
  }

  /**
   * Every record, as a list: Python's `records.data`. The first use reads whatever has not been read — from
   * the start again, if some records were already taken by iterating.
   */
  get data(): BlastRecord[] {
    if (!this.loaded) {
      // Read all records and store them
      const index = this.index;
      if (index > 0) {
        if (this.bytes === null) throw new AttributeError("'Records' object has no attribute '_stream'");
        this.readHeader();
        this.index = 0;
      }
      for (const record of this) this.records.push(record);
      if (this.bytes === null) throw new AttributeError("'Records' object has no attribute '_stream'");
      this.bytes = null;
      this.loaded = true;
      this.index = index;
    }
    return this.records;
  }

  /** How many records there are: Python's `len(records)`, which reads them all. */
  get length(): number {
    return this.data.length;
  }

  /**
   * Python's `records[index]`, which reads them all.
   *
   * @param index - Which record; a negative index counts from the end.
   * @returns The record.
   * @throws IndexError if there is no such record.
   */
  get(index: number): BlastRecord {
    const data = this.data;
    const i = index < 0 ? index + data.length : index;
    if (i < 0 || i >= data.length) throw new IndexError("list index out of range");
    return data[i]!;
  }

  /**
   * Python's `records[start:stop]`: some of the records, as `Records` of their own. A slice of everything keeps
   * what describes the run.
   *
   * @param start - The first record to keep, or null for the beginning.
   * @param stop - Where to stop, or null for the end.
   * @returns The new `Records`.
   */
  getSlice(start: number | null = null, stop: number | null = null): Records {
    const data = this.data;
    const clamp = (v: number | null, fallback: number) => (v === null ? fallback : Math.max(0, Math.min(data.length, v < 0 ? v + data.length : v)));
    const item = new Records(data.slice(clamp(start, 0), clamp(stop, data.length)));
    if (start === null && stop === null) {
      for (const key of ["source", "program", "version", "reference", "db", "query", "param", "mbstat"] as const) {
        if (this[key] !== undefined) (item as unknown as { [k: string]: unknown })[key] = this[key];
      }
      item.records = this.records;
      item.loaded = this.loaded;
      item.index = this.index;
    }
    return item;
  }

  /** @returns Python's `repr`. */
  repr(): string {
    const attribute = (key: "source" | "program" | "version" | "db"): string => {
      if (this[key] === undefined) throw new TypeError(`'Records' object has no attribute '${key}'`);
      return pyRepr(this[key]);
    };
    return `<Bio.Blast.Records source=${attribute("source")} program=${attribute("program")} version=${attribute("version")} db=${attribute("db")}>`;
  }

  /** @returns Python's `str`: the program and database, then every record. */
  toString(): string {
    let text = `Program: ${this.version ?? "None"}\n     db: ${this.db ?? "None"}`;
    // to ensure that the records are read in
    for (const record of this.data) text += "\n\n" + record.toString();
    return text;
  }
}
