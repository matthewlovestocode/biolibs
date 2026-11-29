/** What the readers read from and the writers write to: text, a line at a time. */

/**
 * A file opened for reading as text, as far as the readers use one: `readline` and `read`. Line ends are
 * Python's universal newlines — `\r\n` and a lone `\r` both read as `\n`.
 *
 * @example
 * ```ts
 * const handle = new TextHandle("one\ntwo\n");
 * handle.readline();   // "one\n"
 * handle.readline();   // "two\n"
 * handle.readline();   // ""
 * ```
 */
export class TextHandle {
  private readonly text: string;
  private pos = 0;

  /** @param source - The file's contents: text, or bytes to be read as UTF-8. */
  constructor(source: string | Uint8Array) {
    const text = typeof source === "string" ? source : new TextDecoder("utf-8").decode(source);
    this.text = text.replace(/\r\n?/g, "\n");
  }

  /** @returns The next line with its line end, or an empty string at the end of the file. */
  readline(): string {
    if (this.pos >= this.text.length) return "";
    const end = this.text.indexOf("\n", this.pos);
    const line = end === -1 ? this.text.slice(this.pos) : this.text.slice(this.pos, end + 1);
    this.pos += line.length;
    return line;
  }

  /**
   * Read some of what is left.
   *
   * @param size - How many characters at most; everything when not given.
   * @returns The text.
   */
  read(size: number | null = null): string {
    const out = size === null ? this.text.slice(this.pos) : this.text.slice(this.pos, this.pos + size);
    this.pos += out.length;
    return out;
  }
}

/** What a reader is given: a file's contents, or a handle already open on them. */
export type Source = string | Uint8Array | TextHandle;

/** Somewhere to write text. */
export interface WriteTarget {
  /** Take some text. */
  write(text: string): unknown;
}

/**
 * A place to write text that keeps it: Python's `io.StringIO`, for writing.
 *
 * @example
 * ```ts
 * const out = new TextSink();
 * out.write("a");
 * out.getvalue();   // "a"
 * ```
 */
export class TextSink implements WriteTarget {
  private parts: string[] = [];

  /** @param text - Text to add. */
  write(text: string): void {
    this.parts.push(text);
  }

  /** @returns Everything written so far. */
  getvalue(): string {
    return this.parts.join("");
  }
}

/**
 * A handle on a source: the source itself if it is one already.
 *
 * @param source - Contents, or a handle.
 * @returns A handle.
 */
export function asHandle(source: Source): TextHandle {
  return source instanceof TextHandle ? source : new TextHandle(source);
}
