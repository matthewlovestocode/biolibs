/**
 * Virtual offsets: one number that names a place in a BGZF file by the block it is in and how far into that
 * block's decompressed data it is. They are what BAM and tabix indexes store.
 */
import { OverflowError, ValueError, pyPercent } from "@biolibs/core";

/** How many places there are within a block: the within-block part is sixteen bits. */
const BLOCK = 65536;

/**
 * Compute a virtual offset from a block's start in the file and an offset within its decompressed data:
 * `blockStartOffset << 16 | withinBlockOffset`.
 *
 * A virtual offset is a 64-bit number, and JavaScript numbers are exact only to 53 bits, so a block that
 * starts 2**37 bytes (128 GiB) or more into a file cannot be named here: Biopython allows up to 2**48.
 *
 * @param blockStartOffset - Where the block starts in the file, from 0.
 * @param withinBlockOffset - How far into the block's decompressed data, from 0 to 65535.
 * @returns The virtual offset.
 * @throws {@link ValueError} for a part out of Biopython's range, and {@link OverflowError} for a block start
 *   that Biopython allows but a JavaScript number cannot hold exactly.
 * @example
 * ```ts
 * makeVirtualOffset(0, 1);         // 1
 * makeVirtualOffset(1, 0);         // 65536
 * makeVirtualOffset(100000, 10);   // 6553600010
 * ```
 */
export function makeVirtualOffset(blockStartOffset: number, withinBlockOffset: number): number {
  if (withinBlockOffset < 0 || withinBlockOffset >= BLOCK) {
    throw new ValueError(pyPercent("Require 0 <= within_block_offset < 2**16, got %i", withinBlockOffset));
  }
  if (blockStartOffset < 0 || blockStartOffset >= 281474976710656) {
    throw new ValueError(pyPercent("Require 0 <= block_start_offset < 2**48, got %i", blockStartOffset));
  }
  if (blockStartOffset >= 2 ** 37) {
    throw new OverflowError(`a block starting at ${blockStartOffset} gives a virtual offset too large for a JavaScript number`);
  }
  return blockStartOffset * BLOCK + withinBlockOffset;
}

/**
 * Divide a virtual offset into where its block starts and how far into the block it is.
 *
 * @param virtualOffset - The virtual offset.
 * @returns The block's start in the file, then the offset within its decompressed data.
 * @example
 * ```ts
 * splitVirtualOffset(6553600010);   // [100000, 10]
 * ```
 */
export function splitVirtualOffset(virtualOffset: number): [number, number] {
  const start = Math.floor(virtualOffset / BLOCK);
  return [start, virtualOffset - start * BLOCK];
}
