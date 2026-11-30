/**
 * The indexers of the formats that are not tables: BLAST's XML, Exonerate's three, FASTA's `-m 10`, HMMER's two
 * reports and Infernal's.
 *
 * In these a query's results are a block with a start to look for, and usually a head of the file that every
 * block needs put back above it before the format's reader can read it alone.
 */
import { AssertionError, AttributeError, IndexError, KeyError, pyBytesRepr, pyRepr, RuntimeError, UnboundLocalError, ValueError } from "@biolibs/core";
import { BlastXmlParser, type BlastXmlParserOptions } from "../blast/index.js";
import { ExonerateCigarParser, ExonerateTextParser, ExonerateVulgarParser } from "../exonerate/index.js";
import { RE_CIGAR } from "../exonerate/cigar.js";
import { RE_VULGAR } from "../exonerate/vulgar.js";
import { FastaM10Parser } from "../fasta/index.js";
import { Hmmer2TextParser, Hmmer3TextParser } from "../hmmer/index.js";
import { InfernalTextParser } from "../infernal/index.js";
import { StopIteration } from "../io/errors.js";
import type { TextHandle } from "../io/handle.js";
import type { QueryResult } from "../model/index.js";
import { blstrip, brstrip, bsplit, bstrip, decode, toBytes } from "./bytes.js";
import { SearchIndexer, type Entry } from "./indexer.js";

/** Python's `assert condition, message`, where the message is bytes. */
function assertBytes(condition: boolean, message?: string): asserts condition {
  if (!condition) throw new AssertionError(message === undefined ? "" : pyBytesRepr(toBytes(message)));
}
const count = (text: string, mark: string): number => text.split(mark).length - 1;
const unbound = (name: string): UnboundLocalError => new UnboundLocalError(`cannot access local variable '${name}' where it is not associated with a value`);
const noGroup = (): AttributeError => new AttributeError("'NoneType' object has no attribute 'group'");
const B = "[ \\t\\n\\r\\x0b\\x0c]";

/**
 * Indexer class for BLAST XML output: `BlastXmlIndexer`.
 *
 * @example
 * ```ts
 * [...new BlastXmlIndexer(xml).iterate()].map(([key]) => key);   // the query ids
 * ```
 */
export class BlastXmlIndexer extends SearchIndexer {
  private static readonly START = "<Iteration>";
  private static readonly END = "</Iteration>";
  private readonly meta: Map<string, unknown>;
  private readonly fallback: Map<string, unknown>;

  /**
   * @param source - The file's contents.
   * @param options - Whether to keep BLAST's own ids — which, as in Biopython, the reading of a query back from the index takes no notice of.
   * @throws ParseError if the head of the file is not well-formed XML.
   */
  constructor(source: string | Uint8Array, options: BlastXmlParserOptions = {}) {
    super(source);
    // The head of the file is read once, as the reader reads it, and given to the reader of each query's block.
    // A BGZF file's head is in its first blocks; a block that cannot be read matters only if the head needs it.
    const { data, error } = this.handle.contents();
    let head: BlastXmlParser;
    try {
      head = new BlastXmlParser(typeof source === "string" ? source : data, options);
    } catch (e) {
      throw error ?? e;
    }
    this.meta = head.meta;
    this.fallback = head.fallback;
  }

  protected parser(handle: TextHandle): Iterable<QueryResult> {
    // Biopython hands the reader's options to the reader of the file's head and not to this one, so a query read
    // back from the index is always read with the defaults. The block has no head of its own: it is given the file's.
    const generator = new BlastXmlParser(handle);
    generator.meta = this.meta;
    generator.fallback = this.fallback;
    return generator;
  }

  private fallbackBytes(key: string): string {
    if (!this.fallback.has(key)) throw new KeyError(pyRepr(key));
    const value = this.fallback.get(key);
    if (typeof value !== "string") throw new AttributeError("'NoneType' object has no attribute 'encode'");
    return String.fromCharCode(...new TextEncoder().encode(value));
  }

  /** @returns Each query's key and where its `Iteration` is. */
  *iterate(): Generator<Entry> {
    const { START: qstartMark, END: qendMark } = BlastXmlIndexer;
    const handle = this.handle;
    handle.seek(0);
    const reDesc = new RegExp(`<Iteration_query-ID>(.*?)</Iteration_query-ID>${B}+?<Iteration_query-def>(.*?)</Iteration_query-def>`);
    for (;;) {
      const startOffset = handle.tell();
      let line = handle.readline();
      if (!line) break;
      if (!line.includes(qstartMark)) continue;
      // The following requirements are to make supporting BGZF compressed BLAST XML files simpler
      // (avoids complex offset manipulations):
      if (count(line, qstartMark) !== 1) throw new AssertionError("XML without line breaks?");
      assertBytes(blstrip(line).startsWith(qstartMark), line);
      let block: string;
      if (line.includes(qendMark)) {
        // Should cope with <Iteration>...</Iteration> on one long line
        block = line;
      } else {
        // Load the rest of this block up to and including </Iteration>
        const parts = [line];
        while (line && !line.includes(qendMark)) {
          line = handle.readline();
          assertBytes(!line.includes(qstartMark), line);
          parts.push(line);
        }
        assertBytes(brstrip(line).endsWith(qendMark), line);
        block = parts.join("");
      }
      const oneOf = (mark: string): void => {
        if (count(block, mark) !== 1) throw new AssertionError("XML without line breaks? " + pyBytesRepr(toBytes(block)));
      };
      oneOf(qstartMark);
      oneOf(qendMark);
      // Now we have a full <Iteration>...</Iteration> block, find the ID
      const regx = reDesc.exec(block);
      let qstartDesc: string;
      let qstartId: string;
      if (regx !== null) {
        qstartDesc = regx[2]!;
        qstartId = regx[1]!;
      } else {
        // use the fallback values
        if (!block.includes("</Iteration_query-def>")) throw new AssertionError("");
        qstartDesc = this.fallbackBytes("description");
        qstartId = this.fallbackBytes("id");
      }
      // BLAST's own ids are not the query's: its id is then the first word of its description
      if (qstartId.startsWith("Query_")) qstartId = qstartDesc.split(" ")[0]!;
      yield [decode(qstartId), startOffset, block.length];
    }
  }

  /**
   * Return the raw record from the file as a bytes string.
   *
   * @param offset - Where the `Iteration` starts.
   * @returns The bytes.
   */
  getRaw(offset: number): string {
    const { START: qstartMark, END: qendMark } = BlastXmlIndexer;
    const handle = this.handle;
    handle.seek(offset);
    let qresultRaw = handle.readline();
    assertBytes(blstrip(qresultRaw).startsWith(qstartMark));
    while (!qresultRaw.includes(qendMark)) qresultRaw += handle.readline();
    // Note this will include any leading and trailing whitespace, in general expecting "    </Iteration>\n"
    assertBytes(brstrip(qresultRaw).endsWith(qendMark));
    assertBytes(count(qresultRaw, qendMark) === 1);
    return qresultRaw;
  }
}

/** Indexer class for Exonerate plain text: what `_BaseExonerateIndexer` is to the three of them. */
abstract class BaseExonerateIndexer extends SearchIndexer {
  /** What a line that starts an alignment starts with. */
  protected abstract readonly queryMark: string;

  /**
   * The query an alignment is of.
   *
   * @param pos - Where the alignment starts.
   * @returns The query's id.
   */
  protected abstract qresultId(pos: number): string;

  /** @returns Each query's key and where its results are. */
  *iterate(): Generator<Entry> {
    const handle = this.handle;
    handle.seek(0);
    let qresultKey: string | null = null;
    let qresultOffset: number | undefined;
    for (;;) {
      const startOffset = handle.tell();
      const line = handle.readline();
      if (line.startsWith(this.queryMark)) {
        if (qresultKey === null) {
          qresultKey = this.idInGenerator(startOffset);
          qresultOffset = startOffset;
        } else {
          const currKey = this.idInGenerator(startOffset);
          if (currKey !== qresultKey) {
            yield [qresultKey, qresultOffset!, startOffset - qresultOffset!];
            qresultKey = currKey;
            qresultOffset = startOffset;
            handle.seek(qresultOffset);
          }
        }
      } else if (!line) {
        if (qresultOffset === undefined) throw unbound("qresult_offset");
        yield [qresultKey, qresultOffset, startOffset - qresultOffset];
        break;
      }
    }
  }

  /** The id, asked for from inside a generator, where Python turns a `StopIteration` into a `RuntimeError`. */
  private idInGenerator(pos: number): string {
    try {
      return this.qresultId(pos);
    } catch (e) {
      if (e instanceof StopIteration) throw new RuntimeError("generator raised StopIteration");
      throw e;
    }
  }
}

/**
 * Indexer class for Exonerate plain text: `ExonerateTextIndexer`.
 *
 * @example
 * ```ts
 * new ExonerateTextIndexer(output).get(0).id;   // the first query
 * ```
 */
export class ExonerateTextIndexer extends BaseExonerateIndexer {
  protected readonly queryMark = "C4 Alignment";

  /** @param source - The file's contents. */
  constructor(source: string | Uint8Array) {
    super(source);
  }

  protected parser(handle: TextHandle): Iterable<QueryResult> {
    return new ExonerateTextParser(handle);
  }

  /** Return the query ID from the nearest "Query:" line. */
  protected qresultId(pos: number): string {
    const handle = this.handle;
    handle.seek(pos);
    let line: string;
    for (;;) {
      line = bstrip(handle.readline());
      if (line.startsWith("Query:")) break;
      if (!line) throw new StopIteration();
    }
    // the id is the second word of the line, and the line has to have two
    const text = decode(line);
    const first = text.indexOf(" ");
    if (first === -1) throw new ValueError("not enough values to unpack (expected 2, got 1)");
    const rest = text.slice(first + 1);
    const second = rest.indexOf(" ");
    return second === -1 ? rest : rest.slice(0, second);
  }

  /**
   * Return the raw string of a QueryResult object from the given offset.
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
      if (!line) break;
      if (line.startsWith(this.queryMark)) {
        const curPos = handle.tell();
        if (qresultKey === null) qresultKey = this.qresultId(curPos);
        else if (this.qresultId(curPos) !== qresultKey) break;
        handle.seek(curPos);
      }
      qresultRaw += line;
    }
    return qresultRaw;
  }
}

/**
 * Indexer class for exonerate vulgar lines: `ExonerateVulgarIndexer`.
 *
 * @example
 * ```ts
 * [...new ExonerateVulgarIndexer(output).iterate()];   // a run of alignments for each query
 * ```
 */
export class ExonerateVulgarIndexer extends BaseExonerateIndexer {
  protected readonly queryMark: string = "vulgar";
  /** The pattern of this indexer's lines. */
  protected readonly pattern: RegExp = RE_VULGAR;

  /** @param source - The file's contents. */
  constructor(source: string | Uint8Array) {
    super(source);
  }

  protected parser(handle: TextHandle): Iterable<QueryResult> {
    return new ExonerateVulgarParser(handle);
  }

  /** Return the query ID of the nearest vulgar line. */
  protected qresultId(pos: number): string {
    const handle = this.handle;
    handle.seek(pos);
    // get line, check if it's a vulgar line, and get query ID
    const line = handle.readline();
    assertBytes(line.startsWith(this.queryMark), line);
    const id = this.pattern.exec(decode(line));
    if (id === null) throw noGroup();
    return id[1]!;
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
      if (!line) break;
      if (line.startsWith(this.queryMark)) {
        const curPos = handle.tell() - line.length;
        if (qresultKey === null) qresultKey = this.qresultId(curPos);
        else if (this.qresultId(curPos) !== qresultKey) break;
      }
      qresultRaw += line;
    }
    return qresultRaw;
  }
}

/**
 * Indexer class for exonerate cigar lines: `ExonerateCigarIndexer`.
 *
 * @example
 * ```ts
 * [...new ExonerateCigarIndexer(output).iterate()];
 * ```
 */
export class ExonerateCigarIndexer extends ExonerateVulgarIndexer {
  protected override readonly queryMark = "cigar";
  protected override readonly pattern = RE_CIGAR;

  /** @param source - The file's contents. */
  constructor(source: string | Uint8Array) {
    super(source);
  }

  protected override parser(handle: TextHandle): Iterable<QueryResult> {
    return new ExonerateCigarParser(handle);
  }
}

/** A line that starts a query in FASTA's output: it has `>>>` in it and not at its start. */
const newFastaQuery = (line: string): boolean => !line.startsWith(">>>") && line.includes(">>>");

/**
 * Indexer class for Bill Pearson's FASTA suite's -m 10 output: `FastaM10Indexer`.
 *
 * @example
 * ```ts
 * new FastaM10Indexer(output).getRaw(offset);   // the file's head, that query's block, and ">>><<<"
 * ```
 */
export class FastaM10Indexer extends SearchIndexer {
  /** @param source - The file's contents. */
  constructor(source: string | Uint8Array) {
    super(source);
  }

  protected parser(handle: TextHandle): Iterable<QueryResult> {
    return new FastaM10Parser(handle);
  }

  /** @returns Each query's key and where its results are. */
  *iterate(): Generator<Entry> {
    const handle = this.handle;
    handle.seek(0);
    let startOffset = handle.tell();
    let qresultKey: string | null = null;
    const reId = new RegExp(`>>>(.+?)${B}+(.*?) *- (\\d+) (?:aa|nt)${B}*$`);
    let line = handle.readline();
    for (;;) {
      const endOffset = handle.tell();
      if (newFastaQuery(line)) {
        const regx = reId.exec(line);
        if (regx === null) throw noGroup();
        qresultKey = decode(regx[1]!);
        // adjust start offset to the beginning of the line
        startOffset = endOffset - line.length;
      }
      // yield whenever we encounter a new query or at the end of the file
      if (qresultKey !== null) {
        if (!line) {
          yield [qresultKey, startOffset, endOffset - startOffset];
          break;
        }
        line = handle.readline();
        if (newFastaQuery(line)) {
          yield [qresultKey, startOffset, endOffset - startOffset];
          startOffset = endOffset;
        }
      } else line = handle.readline();
    }
  }

  /**
   * Return the raw record from the file as a bytes string.
   *
   * @param offset - Where the query's block starts.
   * @returns The head of the file, the block, and a line to end it with.
   */
  getRaw(offset: number): string {
    const handle = this.handle;
    let qresultRaw = "";
    // read header first
    handle.seek(0);
    let line = handle.readline();
    for (;;) {
      qresultRaw += line;
      line = handle.readline();
      if (newFastaQuery(line)) break;
    }
    // and read the qresult raw string
    handle.seek(offset);
    line = handle.readline();
    for (;;) {
      // preserve whitespace, don't use read_forward
      if (!line) break;
      qresultRaw += line;
      line = handle.readline();
      // break when we've reached qresult end
      if (newFastaQuery(line)) break;
    }
    // append mock end marker to qresult_raw, since it's not always present
    return qresultRaw + ">>><<<\n";
  }
}

/** What HMMER's and Infernal's report indexers share: a head of the file, and blocks that each end with `//`. */
abstract class ReportIndexer extends SearchIndexer {
  /** What the line that starts a query's block starts with. */
  protected abstract readonly qresultStart: string;
  /** What the line that ends one starts with. */
  protected readonly qresultEnd = "//";

  /**
   * Return the raw record from the file as a bytes string: the file's head, and the block.
   *
   * @param offset - Where the block starts.
   * @returns The bytes.
   */
  getRaw(offset: number): string {
    const handle = this.handle;
    let qresultRaw = this.preambleBytes();
    handle.seek(offset);
    for (;;) {
      const line = handle.readline();
      qresultRaw += line;
      if (line.startsWith(this.qresultEnd) || !line) break;
    }
    return qresultRaw;
  }

  /** The head of the file: everything before the first query's block. */
  protected preambleBytes(): string {
    const handle = this.handle;
    let preamble = "";
    handle.seek(0);
    for (;;) {
      const line = handle.readline();
      if (line.startsWith(this.qresultStart)) break;
      preamble += line;
    }
    return preamble;
  }
}

/**
 * Indexer for hmmer2-text format: `Hmmer2TextIndexer`.
 *
 * @example
 * ```ts
 * [...new Hmmer2TextIndexer(report).iterate()].map(([key]) => key);
 * ```
 */
export class Hmmer2TextIndexer extends ReportIndexer {
  protected readonly qresultStart = "Query";

  /** @param source - The file's contents. */
  constructor(source: string | Uint8Array) {
    super(source);
  }

  protected parser(handle: TextHandle): Iterable<QueryResult> {
    return new Hmmer2TextParser(handle);
  }

  /** @returns Each query's key and where its block starts. */
  *iterate(): Generator<Entry> {
    const handle = this.handle;
    handle.seek(0);
    let startOffset = handle.tell();
    const regexId = new RegExp(`Query${B}*(?:sequence|HMM)?:${B}*(.*)`);
    // We have to check if the program is hmmsearch: its report has one query, and nothing to end it with
    let line = handle.readForward();
    const isHmmsearch = line.startsWith("hmmsearch");
    let qresultKey: string | undefined;
    for (;;) {
      const endOffset = handle.tell();
      if (line.startsWith(this.qresultStart)) {
        const regx = regexId.exec(line);
        if (regx === null) throw noGroup();
        qresultKey = bstrip(regx[1]!);
        // qresult start offset is the offset of this line (starts with the start mark)
        startOffset = endOffset - line.length;
      } else if (line.startsWith(this.qresultEnd)) {
        if (qresultKey === undefined) throw unbound("qresult_key");
        yield [decode(qresultKey), startOffset, 0];
        startOffset = endOffset;
      } else if (!line) {
        // HACK: since hmmsearch can only have one query result
        if (isHmmsearch) {
          if (qresultKey === undefined) throw unbound("qresult_key");
          yield [decode(qresultKey), startOffset, 0];
        }
        break;
      }
      line = handle.readForward();
    }
  }
}

/**
 * Indexer class for HMMER plain text output: `Hmmer3TextIndexer`.
 *
 * @example
 * ```ts
 * new Hmmer3TextIndexer(report).getRaw(offset);   // the report's head and one query's block
 * ```
 */
export class Hmmer3TextIndexer extends ReportIndexer {
  protected readonly qresultStart = "Query: ";

  /** @param source - The file's contents. */
  constructor(source: string | Uint8Array) {
    super(source);
  }

  protected parser(handle: TextHandle): Iterable<QueryResult> {
    return new Hmmer3TextParser(handle);
  }

  /** @returns Each query's key and where its block starts. */
  *iterate(): Generator<Entry> {
    const handle = this.handle;
    handle.seek(0);
    let startOffset = handle.tell();
    const regexId = new RegExp(`^Query:${B}*(.*)${B}+\\[\\w=(\\d+)\\]`);
    let qresultKey: string | undefined;
    for (;;) {
      const line = handle.readForward();
      const endOffset = handle.tell();
      if (line.startsWith(this.qresultStart)) {
        const regx = regexId.exec(line);
        if (regx === null) throw noGroup();
        qresultKey = bstrip(regx[1]!);
        // qresult start offset is the offset of this line (starts with the start mark)
        startOffset = endOffset - line.length;
      } else if (line.startsWith(this.qresultEnd)) {
        if (qresultKey === undefined) throw unbound("qresult_key");
        yield [decode(qresultKey), startOffset, 0];
        startOffset = endOffset;
      } else if (!line) break;
    }
  }
}

/**
 * Indexer class for Infernal plain text output: `InfernalTextIndexer`.
 *
 * @example
 * ```ts
 * [...new InfernalTextIndexer(report).iterate()].map(([key]) => key);
 * ```
 */
export class InfernalTextIndexer extends ReportIndexer {
  protected readonly qresultStart = "Query:";
  private preamble = "";

  /** @param source - The file's contents. */
  constructor(source: string | Uint8Array) {
    super(source);
  }

  protected parser(handle: TextHandle): Iterable<QueryResult> {
    return new InfernalTextParser(handle);
  }

  /** The head of the file, read the first time it is wanted and kept. */
  protected override preambleBytes(): string {
    if (!this.preamble) this.preamble = super.preambleBytes();
    return this.preamble;
  }

  /** @returns Each query's key and where its block starts. */
  *iterate(): Generator<Entry> {
    const handle = this.handle;
    handle.seek(0);
    let startOffset = handle.tell();
    let qresultKey: string | undefined;
    for (;;) {
      const line = handle.readForward();
      const endOffset = handle.tell();
      if (line.startsWith(this.qresultStart)) {
        const words = bsplit(line);
        if (words.length < 2) throw new IndexError("list index out of range");
        qresultKey = words[1]!;
        // qresult start offset is the offset of this line (starts with the start mark)
        startOffset = endOffset - line.length;
      } else if (line.startsWith(this.qresultEnd)) {
        if (qresultKey === undefined) throw unbound("qresult_key");
        yield [decode(qresultKey), startOffset, 0];
        startOffset = endOffset;
      } else if (!line) break;
    }
  }
}
