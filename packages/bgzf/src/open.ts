/** Opening a BGZF file for reading, writing or appending: Biopython's `bgzf.open`. */
import { ValueError, pyRepr } from "@biolibs/core";
import { BgzfReader } from "./reader.js";
import { BgzfWriter } from "./writer.js";

/**
 * Open a BGZF file, the way Biopython's `bgzf.open(filename, mode)` does, with the file's bytes in place of
 * its name.
 *
 * In text mode the data is read and written as Latin-1, and `\r` and `\n` are passed as they are. Data in
 * UTF-8 or another multi-byte encoding has to be read in binary mode and decoded by the caller.
 *
 * @param source - The file's bytes. To read, they are needed; to append, they are what is added to; to
 *   write, they are ignored and may be left out.
 * @param mode - A mode with `r` in it reads; one with `w` or `a` writes. `"rb"` by default.
 * @returns A {@link BgzfReader} or a {@link BgzfWriter}.
 * @throws {@link ValueError} for a mode with none of `r`, `w` and `a` in it, or one a reader refuses.
 * @example
 * ```ts
 * const writer = open(undefined, "w") as BgzfWriter;
 * writer.write("ACGT\n");
 * writer.close();
 * (open(writer.getvalue(), "r") as BgzfReader).readline();   // "ACGT\n"
 * ```
 */
export function open(source?: Uint8Array, mode = "rb"): BgzfReader | BgzfWriter {
  const lower = mode.toLowerCase();
  if (lower.includes("r")) return new BgzfReader(source ?? new Uint8Array(0), { mode });
  if (lower.includes("w") || lower.includes("a")) return new BgzfWriter(source, { mode });
  throw new ValueError(`Bad mode ${pyRepr(mode)}`);
}
