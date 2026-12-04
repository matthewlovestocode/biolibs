/** Turning what a caller has — a file's text, or lines already split — into the lines Python would read. */

/** What `parse` and `read` accept: a file's text, or its lines. */
export type MedlineSource = string | Iterable<string>;

/**
 * The lines of a source, each as Python's file iteration would give it.
 *
 * A string is a file's contents. Python opens text files with universal newlines, so `\r\n` and a lone `\r`
 * both arrive as `\n`, and every line but possibly the last ends in one. Anything else is taken to be lines
 * already, as Biopython takes a list of lines, and is passed through untouched: such lines need not end in a
 * newline, and the parser treats one that is empty as data, not as the blank line between records.
 *
 * @param source - A file's text, or an iterable of lines.
 * @returns The lines, in order.
 */
export function* linesOf(source: MedlineSource): Generator<string> {
  if (typeof source !== "string") {
    yield* source;
    return;
  }
  const text = source.replace(/\r\n?/g, "\n");
  let start = 0;
  while (start < text.length) {
    const end = text.indexOf("\n", start);
    const stop = end === -1 ? text.length : end + 1;
    yield text.slice(start, stop);
    start = stop;
  }
}

/**
 * Python's `s[start:stop]`, which counts characters where JavaScript counts UTF-16 units.
 *
 * The two agree unless the text holds a character outside the Basic Multilingual Plane, so the slower path
 * is taken only then.
 *
 * @param s - The text.
 * @param start - First character wanted.
 * @param stop - One past the last character wanted; the end of the text if omitted.
 * @returns The slice.
 */
export function slice(s: string, start: number, stop?: number): string {
  if (!/[\ud800-\udfff]/.test(s)) return s.slice(start, stop);
  return Array.from(s).slice(start, stop).join("");
}
