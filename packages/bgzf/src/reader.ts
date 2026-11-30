/** Reading a BGZF file, in order or at random: Biopython's `BgzfReader`. */
import { NotImplementedError, ValueError, pyPercent } from "@biolibs/core";
import { loadBgzfBlock } from "./block.js";
import { BytesIO } from "./bytes-io.js";
import { StopIteration } from "./errors.js";
import { latin1Decode } from "./latin1.js";

/** How a {@link BgzfReader} is set up. */
export interface BgzfReaderOptions {
  /**
   * `"rb"` or `"br"` to get bytes; `"r"` (the default), `"rt"` or `"tr"` to get text, decoded as Latin-1 with
   * line ends left as they are. Case does not matter.
   */
  mode?: string;
  /**
   * How many decompressed blocks to keep, 100 by default and at least 1. Each is up to 64 KiB. A small number
   * is fine for reading a file through once; random access is quicker with more.
   */
  maxCache?: number;
}

/** A block as the cache keeps it: its decompressed data and its length in the file. */
type Cached = [buffer: Uint8Array, rawLength: number];

/**
 * A BGZF file open for reading, whose positions are virtual offsets.
 *
 * `tell()` gives a virtual offset and `seek()` takes one, so a place found on one pass can be returned to
 * without decompressing anything before its block. Reading is by `read(size)`, a line at a time with
 * `readline()`, or by iterating.
 *
 * @example
 * ```ts
 * const writer = new BgzfWriter();
 * writer.write(">seq1\nACGT\n>seq2\nTTGA\n");
 * writer.close();
 *
 * const reader = new BgzfReader(writer.getvalue());
 * reader.readline();            // ">seq1\n"
 * const here = reader.tell();   // 6
 * reader.readline();            // "ACGT\n"
 * reader.seek(here);
 * reader.read(4);               // "ACGT"
 * ```
 */
export class BgzfReader {
  /** How many decompressed blocks are kept. */
  maxCache: number;
  private readonly text: boolean;
  private readonly handle: BytesIO;
  private buffers: Map<number, Cached> | null = new Map();
  private buffer: Uint8Array | null = new Uint8Array(0);
  private blockStartOffset: number | null = null;
  private blockRawLength = 0;
  private withinBlockOffset = 0;

  /**
   * @param source - The file's bytes, or a handle on them; a handle is read from where it stands, which
   *   must be the start of a block.
   * @param options - The mode and the size of the cache.
   * @throws {@link ValueError} for a cache of less than one block or a mode that is not a read mode, and
   *   whatever {@link loadBgzfBlock} throws if the first block is bad.
   */
  constructor(source: Uint8Array | BytesIO, options: BgzfReaderOptions = {}) {
    const { mode = "r", maxCache = 100 } = options;
    if (maxCache < 1) throw new ValueError("Use max_cache with a minimum of 1");
    // Want to reject output modes like w, a, x, +
    if (!["r", "tr", "rt", "rb", "br"].includes(mode.toLowerCase())) {
      throw new ValueError("Must use a read mode like 'r' (default), 'rt', or 'rb' for binary");
    }
    this.text = !mode.toLowerCase().includes("b");
    this.handle = source instanceof BytesIO ? source : new BytesIO(source);
    this.maxCache = maxCache;
    this.loadBlock(this.handle.tell());
  }

  /**
   * Make the block at a file offset the current one, from the cache if it is there.
   *
   * @param startOffset - Where the block starts, or nothing for the block after the current one.
   */
  private loadBlock(startOffset?: number): void {
    if (startOffset === undefined) {
      // If the file is being read sequentially, then the handle should be pointing at the start of the next
      // block. However, if seek has been used, we can't assume that.
      if (this.blockStartOffset === null) throw new TypeError("unsupported operand type(s) for +: 'NoneType' and 'int'");
      startOffset = this.blockStartOffset + this.blockRawLength;
    }
    if (startOffset === this.blockStartOffset) {
      this.withinBlockOffset = 0;
      return;
    }
    const cached = this.buffers!.get(startOffset);
    if (cached !== undefined) {
      [this.buffer, this.blockRawLength] = cached;
      this.withinBlockOffset = 0;
      this.blockStartOffset = startOffset;
      return;
    }
    // Must read the file... first check cache limits. The newest block is the one dropped, as Python's
    // `dict.popitem` drops it.
    while (this.buffers!.size >= this.maxCache) {
      let newest: number | undefined;
      for (const key of this.buffers!.keys()) newest = key;
      this.buffers!.delete(newest!);
    }
    // Now load the block. The start offset is set before the block is known to be good, so a bad block
    // leaves the reader standing at it with the block before still in hand, as in Biopython.
    const handle = this.handle;
    handle.seek(startOffset);
    this.blockStartOffset = handle.tell();
    const block = loadBgzfBlock(handle);
    let blockSize = 0;
    if (block === null) this.buffer = new Uint8Array(0);   // the end of the file
    else [blockSize, this.buffer] = block;
    this.withinBlockOffset = 0;
    this.blockRawLength = blockSize;
    // Finally save the block in our cache,
    this.buffers!.set(this.blockStartOffset, [this.buffer, blockSize]);
  }

  /** @returns The current block's start, which a closed reader does not have. */
  private start(): number {
    if (this.blockStartOffset === null) throw new TypeError("unsupported operand type(s) for <<: 'NoneType' and 'int'");
    return this.blockStartOffset;
  }

  /** @param data - Bytes read. @returns Them, or the text they are in text mode. */
  private give(data: Uint8Array): Uint8Array | string {
    return this.text ? latin1Decode(data) : data;
  }

  /**
   * Say where the reader is, as a virtual offset.
   *
   * At the very end of a block the answer is the start of the next one, so that a place has one name.
   *
   * @returns The virtual offset.
   */
  tell(): number {
    if (0 < this.withinBlockOffset && this.withinBlockOffset === this.buffer!.length) {
      // Special case where we're right at the end of a (non empty) block. For non-maximal blocks could give
      // two possible virtual offsets, but for a maximal block can't use 65536 as the within block offset.
      // Therefore for consistency, use the next block and a within block offset of zero.
      return (this.start() + this.blockRawLength) * 65536;
    }
    return this.start() * 65536 + this.withinBlockOffset;
  }

  /**
   * Go to a virtual offset.
   *
   * @param virtualOffset - Where to, as {@link BgzfReader.tell} or {@link makeVirtualOffset} gave it.
   * @returns The same virtual offset.
   * @throws {@link ValueError} if the offset is further into its block than the block's data goes, and
   *   whatever {@link loadBgzfBlock} throws if no block starts where the offset says one does.
   */
  seek(virtualOffset: number): number {
    const startOffset = Math.floor(virtualOffset / 65536);
    const withinBlock = virtualOffset - startOffset * 65536;
    if (startOffset !== this.blockStartOffset) {
      // Don't need to load the block if already there
      this.loadBlock(startOffset);
      /* v8 ignore next */
      if (startOffset !== this.blockStartOffset) throw new ValueError("start_offset not loaded correctly");
    }
    if (withinBlock > this.buffer!.length) {
      /* v8 ignore next */
      if (!(withinBlock === 0 && this.buffer!.length === 0)) {
        throw new ValueError(pyPercent("Within offset %i but block size only %i", withinBlock, this.buffer!.length));
      }
    }
    this.withinBlockOffset = withinBlock;
    return virtualOffset;
  }

  /**
   * Read some of the decompressed data.
   *
   * @param size - How many bytes (or characters, which is the same thing) at most. There is no reading "the
   *   rest": a size must be given.
   * @returns The data, as bytes or text by the reader's mode; less than asked for only at the end of the file.
   * @throws {@link NotImplementedError} for a negative size.
   */
  read(size = -1): Uint8Array | string {
    if (size < 0) throw new NotImplementedError("Don't be greedy, that could be massive!");

    const parts: Uint8Array[] = [];
    while (size && this.blockRawLength) {
      if (this.withinBlockOffset + size <= this.buffer!.length) {
        // This may leave us right at the end of a block
        // (lazy loading, don't load the next block unless we have too)
        const data = this.buffer!.subarray(this.withinBlockOffset, this.withinBlockOffset + size);
        this.withinBlockOffset += size;
        /* v8 ignore next */
        if (data.length === 0) throw new ValueError("Must be at least 1 byte");
        parts.push(data);
        break;
      } else {
        const data = this.buffer!.subarray(this.withinBlockOffset);
        size -= data.length;
        this.loadBlock();   // will reset offsets
        parts.push(data);
      }
    }
    return this.give(join(parts));
  }

  /**
   * Read a line, up to and including its `\n`.
   *
   * @returns The line, as bytes or text by the reader's mode; without a `\n` if the file ends without one,
   *   and empty at the end of the file.
   */
  readline(): Uint8Array | string {
    const parts: Uint8Array[] = [];
    while (this.blockRawLength) {
      const i = this.buffer!.indexOf(0x0a, this.withinBlockOffset);
      // Three cases to consider,
      if (i === -1) {
        // No newline, need to read in more data
        const data = this.buffer!.subarray(this.withinBlockOffset);
        this.loadBlock();   // will reset offsets
        parts.push(data);
      } else if (i + 1 === this.buffer!.length) {
        // Found new line, but right at end of block (SPECIAL)
        const data = this.buffer!.subarray(this.withinBlockOffset);
        // Must now load the next block to ensure tell() works
        this.loadBlock();   // will reset offsets
        /* v8 ignore next */
        if (data.length === 0) throw new ValueError("Must be at least 1 byte");
        parts.push(data);
        break;
      } else {
        // Found new line, not at end of block (easy case, no IO)
        const data = this.buffer!.subarray(this.withinBlockOffset, i + 1);
        this.withinBlockOffset = i + 1;
        parts.push(data);
        break;
      }
    }
    return this.give(join(parts));
  }

  /**
   * Read the next line, or say there is none: Python's `__next__`.
   *
   * @returns The line, never empty.
   * @throws {@link StopIteration} at the end of the file.
   */
  nextLine(): Uint8Array | string {
    const line = this.readline();
    if (line.length === 0) throw new StopIteration();
    return line;
  }

  /**
   * Iterate over the lines from where the reader is, each as {@link BgzfReader.readline} gives it.
   *
   * @returns The lines, read as they are asked for.
   */
  *[Symbol.iterator](): Generator<Uint8Array | string, void, undefined> {
    for (;;) {
      const line = this.readline();
      if (line.length === 0) return;
      yield line;
    }
  }

  /** Close the file and let go of the cached blocks: also Python's `__exit__`, for a `with` block. */
  close(): void {
    this.handle.close();
    this.buffer = null;
    this.blockStartOffset = null;
    this.buffers = null;
  }

  /** @returns `true`: a BGZF file can be read at random. */
  seekable(): boolean {
    return true;
  }

  /** @returns `false`: this is never a terminal. */
  isatty(): boolean {
    return false;
  }

  /** @throws `UnsupportedOperation` always, the file being in memory. */
  fileno(): number {
    return this.handle.fileno();
  }
}

/** @param parts - Runs of bytes. @returns Them end to end, copied so that no block's buffer is handed out. */
function join(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0]!.slice();
  let length = 0;
  for (const p of parts) length += p.length;
  const out = new Uint8Array(length);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
