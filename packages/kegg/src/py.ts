/** The pieces of Python the KEGG parsers lean on: lines of a text file, unpacking, and a few `str` methods. */

import { IndexError, ValueError } from "@biolibs/core";

/**
 * The lines of a text file as Python reads them: `\r\n` and a lone `\r` arrive as `\n`, and every line but
 * possibly the last ends in one.
 *
 * @param text - The file's contents.
 * @returns The lines, in order.
 */
export function* linesOf(text: string): Generator<string> {
  const t = text.replace(/\r\n?/g, "\n");
  let start = 0;
  while (start < t.length) {
    const end = t.indexOf("\n", start);
    const stop = end === -1 ? t.length : end + 1;
    yield t.slice(start, stop);
    start = stop;
  }
}

/**
 * Python's `a, b = parts`: the parts, if there are exactly as many as wanted.
 *
 * @param parts - What is being unpacked.
 * @param n - How many names are on the left.
 * @returns `parts`.
 * @throws {@link ValueError} in Python's words if there are too few or too many.
 */
export function unpack(parts: string[], n: number): string[] {
  if (parts.length < n) throw new ValueError(`not enough values to unpack (expected ${n}, got ${parts.length})`);
  if (parts.length > n) throw new ValueError(`too many values to unpack (expected ${n}, got ${parts.length})`);
  return parts;
}

/** Python's `s.strip(";")`: without semicolons at either end. */
export const stripSemi = (s: string): string => s.replace(/^;+/, "").replace(/;+$/, "");

/** The characters Python's `str.split()` treats as whitespace. */
const WS = " \\t\\n\\r\\x0b\\x0c\\x1c-\\x1f\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";

/**
 * Python's `s.split(None, maxsplit)`: at most `maxsplit + 1` words, the last holding whatever is left with
 * only its leading whitespace removed.
 *
 * @param s - The text.
 * @param maxsplit - How many splits to make.
 * @returns The words; none if the text is empty or blank.
 */
export function splitWords(s: string, maxsplit: number): string[] {
  const out: string[] = [];
  let rest = s.replace(new RegExp(`^[${WS}]+`), "");
  while (rest !== "" && out.length < maxsplit) {
    const m = new RegExp(`^([^${WS}]+)[${WS}]*`).exec(rest)!;
    out.push(m[1]!);
    rest = rest.slice(m[0].length);
  }
  if (rest !== "") out.push(rest);
  return out;
}

/**
 * Python's `list[-1]`.
 *
 * @throws {@link IndexError} ("list index out of range") if the list is empty: a continuation line came
 * before the line it should continue.
 */
export function last<T>(list: T[]): T {
  if (list.length === 0) throw new IndexError("list index out of range");
  return list[list.length - 1]!;
}

/** Python's `str.splitlines()`: the lines of a string, broken at any of Python's line boundaries. */
export function splitlines(s: string): string[] {
  const parts = s.split(/\r\n|[\n\r\x0b\x0c\x1c\x1d\x1e\x85\u2028\u2029]/);
  if (parts[parts.length - 1] === "") parts.pop();
  return parts;
}
