/** Writing a BGZF file: Biopython's `BgzfWriter`. */
import { RuntimeError, ValueError, crc32, deflateRaw, pyRepr } from "@biolibs/core";
import { BGZF_EOF, BGZF_HEADER } from "./block.js";
import { BytesIO } from "./bytes-io.js";
import { StructError } from "./errors.js";
import { latin1Encode } from "./latin1.js";
import { makeVirtualOffset } from "./offsets.js";

/** How a {@link BgzfWriter} is set up. */
export interface BgzfWriterOptions {
  /**
   * `"w"` (the default) to start a new file, or `"a"` to add blocks after the bytes given. It is looked at
   * only when the writer makes its own handle; a {@link BytesIO} is written to wherever it stands.
   */
  mode?: string;
  /** zlib's level, 0 (stored) to 9 (smallest), or -1 for zlib's default; 6 by default. */
  compresslevel?: number;
}

/**
 * A BGZF file open for writing.
 *
 * Data is gathered until there is a block's worth (64 KiB), compressed, and written as one block; `flush()`
 * ends the block early, which is how a block boundary is put where an index wants one. `close()` adds the
 * empty block that marks the end of the file. The bytes are those Biopython writes, at every level.
 *
 * @example
 * ```ts
 * const writer = new BgzfWriter();
 * writer.write(">seq1\nACGT\n");
 * writer.tell();                // 11: the block at byte 0, eleven bytes in
 * writer.close();
 * writer.getvalue().length;     // 67: one block of data and the end-of-file block
 * ```
 */
export class BgzfWriter {
  /** zlib's level for the blocks still to be written. */
  compresslevel: number;
  private readonly handle: BytesIO;
  private buffer: Uint8Array = new Uint8Array(0);

  /**
   * @param target - Nothing, for a new file; a file's bytes, which mode `"a"` keeps and adds to; or a handle,
   *   which is written to at its position.
   * @param options - The mode and the compression level.
   * @throws {@link ValueError} for a mode that is neither write nor append, when the writer makes its own handle.
   */
  constructor(target?: Uint8Array | BytesIO, options: BgzfWriterOptions = {}) {
    const { mode = "w", compresslevel = 6 } = options;
    if (target instanceof BytesIO) this.handle = target;
    else {
      const lower = mode.toLowerCase();
      if (!lower.includes("w") && !lower.includes("a")) throw new ValueError(`Must use write or append mode, not ${pyRepr(mode)}`);
      if (lower.includes("a")) {
        this.handle = new BytesIO(target);
        this.handle.seek(target?.length ?? 0);
      } else this.handle = new BytesIO();
    }
    this.compresslevel = compresslevel;
  }

  /**
   * Write data to the file as a single BGZF block.
   *
   * @param block - At most 64 KiB of data.
   * @throws {@link RuntimeError} if it does not compress to under 64 KiB, and {@link StructError} if it does
   *   but the block with its header would not: either way, data this hard to compress has to be flushed in
   *   smaller pieces.
   */
  private writeBlock(block: Uint8Array): void {
    /* v8 ignore next */
    if (block.length > 65536) throw new ValueError(`${block.length} Block length > 65536`);
    const level = this.compresslevel;
    if (!Number.isInteger(level) || level < -1 || level > 9) throw new ValueError("Invalid initialization option");
    const compressed = level === 0 ? stored(block) : deflateRaw(block, level === -1 ? 6 : level);
    if (compressed.length > 65536) throw new RuntimeError("TODO - Didn't compress enough, try less data in this block");
    const bsize = compressed.length + 25;   // includes -1
    if (bsize > 65535) throw new StructError("'H' format requires 0 <= number <= 65535");
    const crc = crc32(block);
    // Fixed 16 bytes: gzip magic bytes (4), mod time (4), gzip flag (1), os (1), extra length which is six (2),
    // sub field which is BC (2), sub field length of two (2). Then the block length as the BC sub field (2),
    // the data, and 8 bytes: crc (4), uncompressed data length (4).
    const data = new Uint8Array(16 + 2 + compressed.length + 8);
    data.set(BGZF_HEADER, 0);
    data[16] = bsize & 0xff;
    data[17] = bsize >>> 8;
    data.set(compressed, 18);
    const tail = new DataView(data.buffer, 18 + compressed.length);
    tail.setUint32(0, crc, true);
    tail.setUint32(4, block.length, true);
    this.handle.write(data);
  }

  /**
   * Add data to the file. Whole blocks are written as they fill; the rest waits.
   *
   * @param data - Bytes, or text, which is written as Latin-1 so that it can be read back a character a byte.
   * @throws `UnicodeEncodeError` for text with a character above U+00FF, and what {@link BgzfWriter.flush}
   *   throws for a full block that will not compress.
   */
  write(data: Uint8Array | string): void {
    const bytes = typeof data === "string" ? latin1Encode(data) : data;
    const joined = new Uint8Array(this.buffer.length + bytes.length);
    joined.set(this.buffer, 0);
    joined.set(bytes, this.buffer.length);
    this.buffer = joined;
    while (this.buffer.length >= 65536) {
      this.writeBlock(this.buffer.subarray(0, 65536));
      this.buffer = this.buffer.slice(65536);
    }
  }

  /**
   * Write what is waiting as a block of its own, now. With nothing waiting, an empty block is written.
   *
   * @throws {@link RuntimeError} or {@link StructError} for data that will not compress into a block, and
   *   {@link ValueError} if the file is closed.
   */
  flush(): void {
    while (this.buffer.length >= 65536) {
      this.writeBlock(this.buffer.subarray(0, 65535));
      this.buffer = this.buffer.slice(65535);
    }
    this.writeBlock(this.buffer);
    this.buffer = new Uint8Array(0);
    this.handle.flush();
  }

  /**
   * Flush, write the 28-byte end-of-file block, and close the file: also Python's `__exit__`, for a `with` block.
   *
   * @throws {@link ValueError} if the file is already closed.
   */
  close(): void {
    if (this.buffer.length > 0) this.flush();
    this.handle.write(BGZF_EOF);
    this.handle.flush();
    this.handle.close();
  }

  /**
   * Say where the next byte written will be, as a virtual offset.
   *
   * @returns The virtual offset: the file's length so far and how much is waiting.
   * @throws {@link ValueError} if the file is closed.
   */
  tell(): number {
    return makeVirtualOffset(this.handle.tell(), this.buffer.length);
  }

  /** @returns `false`: a writer can say where it is but cannot go anywhere else. */
  seekable(): boolean {
    return false;
  }

  /** @returns `false`: this is never a terminal. */
  isatty(): boolean {
    return false;
  }

  /** @throws `UnsupportedOperation` always, the file being in memory. */
  fileno(): number {
    return this.handle.fileno();
  }

  /**
   * The file as written so far, which is complete once the writer is closed. Biopython has no such method:
   * it writes to a file, and this is the file.
   *
   * @returns A copy of the bytes.
   */
  getvalue(): Uint8Array {
    return this.handle.getvalue();
  }
}

/**
 * Wrap a block's data in stored DEFLATE blocks, split where zlib splits them when Biopython hands it the data.
 *
 * Biopython gives zlib the whole block and then asks it to finish. At level 0, zlib passes data straight
 * through as it arrives if there is at least a window of it (32 KiB), in a block that is not marked as the
 * last and holds at most 65531 bytes; finishing then adds a last block with whatever is left, which may be
 * nothing. Less than a window is held back, and comes out as one last block.
 *
 * @param data - At most 64 KiB.
 * @returns The raw DEFLATE data, five bytes longer than the data for each block.
 */
function stored(data: Uint8Array): Uint8Array {
  const first = data.length < 32768 ? 0 : Math.min(data.length, 65531);
  const pieces: [Uint8Array, number][] = first === 0 ? [[data, 1]] : [[data.subarray(0, first), 0], [data.subarray(first), 1]];
  const out = new Uint8Array(data.length + 5 * pieces.length);
  let at = 0;
  for (const [piece, last] of pieces) {
    const len = piece.length;
    out[at++] = last;                 // BFINAL, with BTYPE 00 for a stored block
    out[at++] = len & 0xff;
    out[at++] = len >> 8;
    out[at++] = ~len & 0xff;
    out[at++] = (~len >> 8) & 0xff;
    out.set(piece, at);
    at += len;
  }
  return out;
}
