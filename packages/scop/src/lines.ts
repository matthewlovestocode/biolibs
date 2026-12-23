/**
 * Reading a file the way Python does when it iterates or indexes one.
 *
 * Biopython's SCOP readers are handed an open file: `for line in handle` keeps each line's terminator,
 * and the index classes record `handle.tell()` as they go. Here a file is its text, so these helpers
 * reproduce both — the lines with their endings, and the byte offset of each line's first character.
 */

/**
 * Split text into lines the way iterating a Python text file does: each line keeps its `\n`, and a
 * file that does not end in one still gives its last line.
 *
 * @param text - The file's text.
 * @returns The lines, terminators included; an empty array for empty text.
 * @example
 * ```ts
 * splitLines("a\nb\n");   // ["a\n", "b\n"]
 * splitLines("a\nb");     // ["a\n", "b"]
 * ```
 */
export function splitLines(text: string): string[] {
  if (text === "") return [];
  // A lookbehind keeps the newline on the line it ends, as Python does.
  const lines = text.split(/(?<=\n)/u);
  // A text ending in "\n" splits with a trailing "" that Python's iteration never yields.
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/**
 * The lines of a file with the byte offset each one starts at, as `tell()` reports it after reading
 * the line before.
 *
 * Python's `tell()` counts bytes, not characters, so the offsets are UTF-8 byte counts; for the ASCII
 * that SCOP files hold the two are the same.
 *
 * @param text - The file's text.
 * @yields `[line, position]` for each line, in order.
 * @example
 * ```ts
 * [...lineOffsets("ab\ncd\n")];   // [["ab\n", 0], ["cd\n", 3]]
 * ```
 */
export function* lineOffsets(text: string): Generator<[string, number]> {
  let position = 0;
  for (const line of splitLines(text)) {
    yield [line, position];
    position += byteLength(line);
  }
}

/** The number of UTF-8 bytes in text, which is what Python's `tell()` counts. @param text - The text. @returns Its byte length. */
export function byteLength(text: string): number {
  // Fast path for the ASCII every SCOP file is made of.
  // eslint-disable-next-line no-control-regex
  if (!/[^\u0000-\u007F]/u.test(text)) return text.length;
  return new TextEncoder().encode(text).length;
}

/**
 * The line that starts at a byte offset, as `seek(position)` then `readline()` gives it.
 *
 * @param text - The file's text. @param position - The byte offset of the line's first character.
 * @returns The line, its terminator included; `""` past the end of the file.
 */
export function lineAt(text: string, position: number): string {
  for (const [line, start] of lineOffsets(text)) {
    if (start === position) return line;
    if (start > position) break;
  }
  return "";
}
