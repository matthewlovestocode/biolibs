/** Byte-level helpers for the record indexers: a seekable line reader and ASCII string functions that behave like Python's `bytes`. */

import { BgzfReader } from "@biolibs/bgzf";
import { ValueError, pyBytesRepr } from "@biolibs/core";

/** ASCII whitespace, which is all `bytes.strip()` and `bytes.split()` treat as white. */
const WS = new Set([" ", "\t", "\n", "\r", "\x0b", "\x0c"]);

/**
 * Spot a BGZF file and open it as one: `Bio.File._open_for_random_access`.
 *
 * @param bytes - The file contents.
 * @returns A reader if the file starts as gzip does and is BGZF, or `null` for any other file.
 * @throws ValueError for a gzip file that is not BGZF, which cannot be read from the middle; AssertionError
 *   for one that is nearly BGZF, as Biopython's `assert` gives; and whatever reading the first block throws.
 */
function openBgzf(bytes: Uint8Array): BgzfReader | null {
  if (bytes.length < 2 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) return null;
  try {
    // If it is BGZF, we support that
    return new BgzfReader(bytes, { mode: "rb" });
  } catch (e) {
    // Python's zlib and struct errors are not ValueErrors, and go straight through.
    if (!(e instanceof Error) || e.name !== "ValueError") throw e;
    if (!e.message.includes("BGZF")) throw new AssertionError("");
    // Not a BGZF file after all,
    throw new ValueError("Gzipped files are not suitable for indexing, please use BGZF (blocked gzip format) instead.");
  }
}

/**
 * A seekable in-memory file. A BGZF file is read through a `BgzfReader`: its lines are those of the data inside
 * it, and its offsets are virtual offsets.
 *
 * Otherwise: Lines are *binary strings*: one JavaScript character per byte (Latin-1), so offsets and
 * lengths are byte counts, as in the Python code that reads files in binary mode.
 */
export class ByteHandle {
  private pos = 0;
  /** The whole content as a binary string; empty for a BGZF file, whose content is read a block at a time. */
  readonly data: string;
  /** The reader, when the file is BGZF. */
  readonly bgzf: BgzfReader | null;

  /**
   * @param bytes - The file contents.
   * @throws ValueError for a gzip file that is not BGZF.
   */
  constructor(readonly bytes: Uint8Array) {
    this.bgzf = openBgzf(bytes);
    if (this.bgzf !== null) { this.data = ""; return; }
    let s = "";
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    this.data = s;
  }

  /** @returns The current offset; for a BGZF file, the virtual offset. */
  tell(): number { return this.bgzf !== null ? this.bgzf.tell() : this.pos; }

  /** @param offset - Where to move to; for a BGZF file, a virtual offset. */
  seek(offset: number): void {
    if (this.bgzf !== null) this.bgzf.seek(offset);
    else this.pos = offset;
  }

  /** @returns The next line including its `\n` (or the rest of the file), `""` at the end. */
  readline(): string {
    if (this.bgzf !== null) {
      const line = this.bgzf.readline() as Uint8Array;
      let s = "";
      for (let i = 0; i < line.length; i += 8192) s += String.fromCharCode(...line.subarray(i, i + 8192));
      return s;
    }
    if (this.pos >= this.data.length) return "";
    const nl = this.data.indexOf("\n", this.pos);
    const end = nl === -1 ? this.data.length : nl + 1;
    const line = this.data.slice(this.pos, end);
    this.pos = end;
    return line;
  }

  /** Release the data (a no-op in memory). */
  close(): void { /* nothing to release */ }
}

/** Python `bytes.strip()`. @param s - A binary string. */
export function bstrip(s: string): string {
  let a = 0, b = s.length;
  while (a < b && WS.has(s[a]!)) a++;
  while (b > a && WS.has(s[b - 1]!)) b--;
  return s.slice(a, b);
}

/** Python `bytes.rstrip()`. @param s - A binary string. */
export function brstrip(s: string): string {
  let b = s.length;
  while (b > 0 && WS.has(s[b - 1]!)) b--;
  return s.slice(0, b);
}

/** Python `bytes.split()` on whitespace runs. @param s - A binary string. @returns The tokens (empty for blank input). */
export function bsplit(s: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (const ch of s) {
    if (WS.has(ch)) { if (cur) { out.push(cur); cur = ""; } } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/** `s[0]` of a split that must have a first token. @throws IndexError ("list index out of range") for blank input. */
export function firstToken(s: string): string {
  const t = bsplit(s)[0];
  if (t === undefined) throw Object.assign(new Error("list index out of range"), { name: "IndexError" });
  return t;
}

/** A binary string as bytes. @param s - A binary string. */
export function toBytes(s: string): Uint8Array {
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/**
 * Python `bytes.decode()` (UTF-8, strict).
 *
 * @param s - A binary string.
 * @throws ValueError (Python's UnicodeDecodeError is a ValueError) for invalid UTF-8.
 */
export function decodeUtf8(s: string): string {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(toBytes(s)); } catch { throw new ValueError("invalid UTF-8"); }
}

/** Python `repr(bytes)` of a binary string. @param s - A binary string. */
export function reprBytes(s: string): string {
  return pyBytesRepr(toBytes(s));
}

/** An `AssertionError` as raised by a failed `assert` (the message is optional). */
export class AssertionError extends Error {
  override name = "AssertionError";
}
