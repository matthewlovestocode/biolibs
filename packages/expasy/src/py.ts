/** The pieces of Python the four parsers lean on: a text file read by line, and unpacking that can fail. */

import { BioError, ValueError } from "@biolibs/core";

/**
 * A text file open for reading: Python's file object, as far as the parsers use one.
 *
 * Python opens text with universal newlines, so `\r\n` and a lone `\r` both arrive as `\n`. The parsers read
 * a record with a `for` loop over the file and then, in `read`, ask what is left; this keeps the place
 * between the two.
 */
export class TextHandle {
  /** The whole text, with its line ends made `\n`. */
  private readonly text: string;
  /** Where the next line starts. */
  private pos = 0;

  /** @param text - The file's contents. */
  constructor(text: string) {
    this.text = text.replace(/\r\n?/g, "\n");
  }

  /**
   * The next line, with its line end: Python's `readline()`.
   *
   * @returns The line, or `""` at the end of the file.
   */
  readline(): string {
    if (this.pos >= this.text.length) return "";
    const end = this.text.indexOf("\n", this.pos);
    const stop = end === -1 ? this.text.length : end + 1;
    const line = this.text.slice(this.pos, stop);
    this.pos = stop;
    return line;
  }

  /**
   * Everything not yet read: Python's `read()`.
   *
   * @returns The rest of the text, which is then used up.
   */
  read(): string {
    const rest = this.text.slice(this.pos);
    this.pos = this.text.length;
    return rest;
  }

  /** The remaining lines, one at a time; stopping early leaves the rest unread. */
  *[Symbol.iterator](): Generator<string> {
    for (let line = this.readline(); line !== ""; line = this.readline()) yield line;
  }
}

/** Mirrors a bare Python `Exception`, which two of the parsers raise for lines they cannot read. */
export class PyException extends BioError {
  /** @param message - Biopython's text. */
  constructor(message: string) {
    super(message);
    this.name = "Exception";
  }
}

/**
 * Python's `a, b = parts`: the parts, if there are exactly as many as wanted.
 *
 * @param parts - What is being unpacked.
 * @param n - How many names are on the left.
 * @param lazy - Whether Python is unpacking a generator and not a list. It stops reading a generator as soon
 * as there is one value too many, so it cannot say how many there were.
 * @returns `parts`.
 * @throws {@link ValueError} in Python's words if there are too few or too many.
 */
export function unpack(parts: string[], n: number, lazy = false): string[] {
  if (parts.length < n) throw new ValueError(`not enough values to unpack (expected ${n}, got ${parts.length})`);
  if (parts.length > n) throw new ValueError(lazy ? `too many values to unpack (expected ${n})` : `too many values to unpack (expected ${n}, got ${parts.length})`);
  return parts;
}

/** Python's `s.rstrip(";")`: without any semicolons at its end. */
export const rstripSemi = (s: string): string => s.replace(/;+$/, "");

/** Python's `s[i:]`, counting characters where JavaScript counts UTF-16 units. */
export function from(s: string, i: number): string {
  return /[\ud800-\udfff]/.test(s) ? Array.from(s).slice(i).join("") : s.slice(i);
}

/** Python's `s[:i]`, counting characters where JavaScript counts UTF-16 units. */
export function upTo(s: string, i: number): string {
  return /[\ud800-\udfff]/.test(s) ? Array.from(s).slice(0, i).join("") : s.slice(0, i);
}

/**
 * The record a line belongs to, or Python's complaint that there is none.
 *
 * Biopython's parsers start a record at its `ID` line and assume every other line follows one; a file that
 * begins with a different line makes Python reach into `None`.
 *
 * @param record - The record being read, if one has been started.
 * @returns The record.
 * @throws TypeError if no record has been started.
 */
export function started<T>(record: T | null): T {
  if (record === null) throw new TypeError("'NoneType' object is not subscriptable");
  return record;
}
