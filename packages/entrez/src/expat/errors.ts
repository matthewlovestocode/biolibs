/** The error expat raises for input it cannot parse, worded and positioned as Python's `pyexpat` reports it. */
import { BioError } from "@biolibs/core";

/**
 * Mirrors `xml.parsers.expat.ExpatError`: the XML, or a DTD it names, is not well-formed.
 *
 * @example
 * ```ts
 * new ExpatError("syntax error", 3, 14).message;   // "syntax error: line 3, column 14"
 * ```
 */
export class ExpatError extends BioError {
  /** Expat's wording for what went wrong, such as `syntax error` or `mismatched tag`. */
  readonly reason: string;
  /** The line, counting from 1. */
  readonly lineno: number;
  /** The column, counting from 0. */
  readonly offset: number;

  /**
   * @param reason - Expat's wording.
   * @param lineno - The line, from 1.
   * @param offset - The column, from 0.
   */
  constructor(reason: string, lineno: number, offset: number) {
    super(`${reason}: line ${lineno}, column ${offset}`);
    this.name = "ExpatError";
    this.reason = reason;
    this.lineno = lineno;
    this.offset = offset;
  }
}

/**
 * The error for a place in a text, counted as expat counts: a `\r\n` pair and a lone `\r` each end one line.
 *
 * @param reason - Expat's wording.
 * @param text - The text the problem is in.
 * @param index - The character to blame.
 * @returns The error.
 */
export function expatErrorAt(reason: string, text: string, index: number): ExpatError {
  const before = text.slice(0, Math.min(index, text.length)).replace(/\r\n?/g, "\n");
  const line = before.split("\n").length;
  return new ExpatError(reason, line, before.length - (before.lastIndexOf("\n") + 1));
}
