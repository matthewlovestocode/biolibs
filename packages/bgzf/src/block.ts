/**
 * One BGZF block: a gzip member with a `BC` extra field saying how long the whole block is, which is what
 * lets a reader go straight to any block without reading the ones before it.
 */
import { RuntimeError, ValueError, crc32, inflateRawPartial, pyBytesRepr, pyPercent } from "@biolibs/core";
import { BytesIO } from "./bytes-io.js";
import { StructError } from "./errors.js";

/** The four bytes every BGZF block starts with: gzip's magic number, DEFLATE, and the extra-field flag. */
export const BGZF_MAGIC = Uint8Array.of(0x1f, 0x8b, 0x08, 0x04);

/** The first sixteen bytes of a block as Biopython writes one; the block's length follows. */
export const BGZF_HEADER = Uint8Array.of(0x1f, 0x8b, 0x08, 0x04, 0, 0, 0, 0, 0, 0xff, 0x06, 0, 0x42, 0x43, 0x02, 0);

/**
 * The 28-byte empty block that ends a BGZF file. samtools warns that a file without it may be cut short.
 *
 * @example
 * ```ts
 * BGZF_EOF.length;   // 28
 * ```
 */
export const BGZF_EOF = Uint8Array.of(
  0x1f, 0x8b, 0x08, 0x04, 0, 0, 0, 0, 0, 0xff, 0x06, 0, 0x42, 0x43, 0x02, 0, 0x1b, 0, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0,
);

/**
 * Read a little-endian unsigned number, as `struct.unpack` does.
 *
 * @param data - The bytes read for it. @param size - How many it needs.
 * @returns The number.
 * @throws {@link StructError} if there are not exactly that many.
 */
function unsigned(data: Uint8Array, size: number): number {
  if (data.length !== size) throw new StructError(`unpack requires a buffer of ${size} bytes`);
  let out = 0;
  for (let i = size - 1; i >= 0; i--) out = out * 256 + data[i]!;
  return out;
}

/** @param a - Some bytes. @param b - Others. @returns Whether they are the same bytes. */
function same(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/**
 * Load the BGZF block a handle stands at: Biopython's `_load_bgzf_block`.
 *
 * @param handle - A handle standing at the start of a block.
 * @returns The block's length in the file and its decompressed data, or `null` at the end of the file.
 * @throws {@link ValueError} if what is there does not start as a block does or its `BC` field is wrong,
 *   {@link StructError} if the file stops inside the block's header or trailer, `ZlibError` for data that
 *   is not DEFLATE, and {@link RuntimeError} if the data's length or checksum is not what the block says.
 */
export function loadBgzfBlock(handle: BytesIO): [number, Uint8Array] | null {
  const magic = handle.read(4);
  if (magic.length === 0) return null;
  if (!same(magic, BGZF_MAGIC)) {
    throw new ValueError(
      `A BGZF block should start with ${pyBytesRepr(BGZF_MAGIC)}, not ${pyBytesRepr(magic)}; handle.tell() now says ${handle.tell()}`,
    );
  }
  // The modification time (4), the extra flags (1) and the system (1) are not looked at.
  const fixed = handle.read(8);
  if (fixed.length !== 8) throw new StructError("unpack requires a buffer of 8 bytes");
  const extraLen = fixed[6]! | (fixed[7]! << 8);

  let blockSize: number | null = null;
  let xLen = 0;
  while (xLen < extraLen) {
    const subfieldId = handle.read(2);
    const subfieldLen = unsigned(handle.read(2), 2);
    const subfieldData = handle.read(subfieldLen);
    xLen += subfieldLen + 4;
    if (subfieldId.length === 2 && subfieldId[0] === 0x42 && subfieldId[1] === 0x43) {
      if (subfieldLen !== 2) throw new ValueError("Wrong BC payload length");
      if (blockSize !== null) throw new ValueError("Two BC subfields?");
      blockSize = unsigned(subfieldData, 2) + 1;
    }
  }
  if (xLen !== extraLen) throw new ValueError(`x_len and extra_len differ ${xLen}, ${extraLen}`);
  if (blockSize === null) throw new ValueError("Missing BC, this isn't a BGZF file!");
  // Now comes the compressed data, CRC, and length of uncompressed data. A block size too small for its
  // own header asks for a negative number of bytes, which a handle answers with everything that is left.
  const deflateSize = blockSize - 1 - extraLen - 19;
  const data = inflateRawPartial(handle.read(deflateSize)).data;
  const expectedCrc = handle.read(4);
  const expectedSize = unsigned(handle.read(4), 4);
  if (expectedSize !== data.length) throw new RuntimeError(pyPercent("Decompressed to %i, not %i", data.length, expectedSize));
  const sum = crc32(data);
  const crc = Uint8Array.of(sum & 0xff, (sum >>> 8) & 0xff, (sum >>> 16) & 0xff, sum >>> 24);
  if (!same(expectedCrc, crc)) throw new RuntimeError(`CRC is ${pyBytesRepr(crc)}, not ${pyBytesRepr(expectedCrc)}`);
  return [blockSize, data];
}
