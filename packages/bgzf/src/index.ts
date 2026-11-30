/**
 * @packageDocumentation
 * `@biolibs/bgzf`: BGZF, the blocked gzip that BAM and tabix files are written in, ported from Biopython's
 * `Bio.bgzf`.
 *
 * A BGZF file is a gzip file made of small blocks, each compressed on its own, so a reader can start at any
 * block. A place in the file is a *virtual offset*: where its block starts, and how far into the block's
 * data it is. Biopython works on a file; here the file is its bytes, or a `BytesIO` over them.
 *
 * - `reader.ts`: `BgzfReader` — `read`, `readline`, `seek`, `tell`, iteration by line — and `BgzfReaderOptions`
 * - `writer.ts`: `BgzfWriter` — `write`, `flush`, `tell`, `close`, `getvalue` — and `BgzfWriterOptions`
 * - `open.ts`: `open`, which gives one or the other by mode
 * - `offsets.ts`: `makeVirtualOffset`, `splitVirtualOffset`
 * - `blocks.ts`: `bgzfBlocks`, which lists where each block is, and `BlockSpan`
 * - `block.ts`: `loadBgzfBlock`, and the constants `BGZF_MAGIC`, `BGZF_HEADER`, `BGZF_EOF`
 * - `bytes-io.ts`: `BytesIO`, Python's in-memory file, for when where a handle stands matters
 * - `latin1.ts`: `latin1Decode`, `latin1Encode` — the encoding of text mode
 * - `errors.ts`: `StructError`, `StopIteration`, `UnsupportedOperation`, `UnicodeEncodeError`
 *
 * @example
 * ```ts
 * import { BgzfReader, BgzfWriter } from "@biolibs/bgzf";
 *
 * const writer = new BgzfWriter();
 * writer.write(">seq1\nACGT\n");
 * const second = writer.tell();
 * writer.write(">seq2\nTTGA\n");
 * writer.close();
 *
 * const reader = new BgzfReader(writer.getvalue());
 * reader.seek(second);
 * reader.readline();   // ">seq2\n"
 * ```
 */
export * from "./errors.js";
export * from "./bytes-io.js";
export * from "./latin1.js";
export * from "./offsets.js";
export * from "./block.js";
export * from "./blocks.js";
export * from "./reader.js";
export * from "./writer.js";
export * from "./open.js";
