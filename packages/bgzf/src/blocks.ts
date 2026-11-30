/** Listing the blocks of a BGZF file: Biopython's `BgzfBlocks`. */
import { BytesIO } from "./bytes-io.js";
import { loadBgzfBlock } from "./block.js";
import { BgzfReader } from "./reader.js";

/**
 * Where one block is: its start in the file, its length there, where its data starts in the decompressed
 * file, and how long that data is.
 */
export type BlockSpan = [rawStart: number, rawLength: number, dataStart: number, dataLength: number];

/**
 * Walk a BGZF file a block at a time, saying where each block is in the file and in the decompressed data.
 *
 * Every block is decompressed and checked on the way, so this also finds a file that is damaged. The empty
 * block that ends a file is listed too, with a data length of 0.
 *
 * @param source - The file's bytes, or a handle standing at the start of a block (the walk begins there).
 * @returns One {@link BlockSpan} per block, as they are reached.
 * @throws `TypeError` if given a {@link BgzfReader}, and whatever {@link loadBgzfBlock} throws for a bad block.
 * @example
 * ```ts
 * const writer = new BgzfWriter();
 * writer.write("ACGT\n");
 * writer.close();
 * [...bgzfBlocks(writer.getvalue())];   // [[0, 33, 0, 5], [33, 28, 5, 0]]
 * ```
 */
export function* bgzfBlocks(source: Uint8Array | BytesIO): Generator<BlockSpan, void, undefined> {
  if ((source as unknown) instanceof BgzfReader) throw new TypeError("Function BgzfBlocks expects a binary handle");
  const handle = source instanceof BytesIO ? source : new BytesIO(source);
  let dataStart = 0;
  for (;;) {
    const startOffset = handle.tell();
    const block = loadBgzfBlock(handle);
    if (block === null) break;
    const [blockLength, data] = block;
    yield [startOffset, blockLength, dataStart, data.length];
    dataStart += data.length;
  }
}
