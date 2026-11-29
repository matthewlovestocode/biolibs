/**
 * A file as bytes, read a line at a time and by position: what the indexers work on.
 *
 * An index is of byte offsets, so the indexers read the file as Biopython's do — in binary, where a line ends at
 * a newline and nowhere else. The bytes are held as text with one character to a byte, which lets the indexers
 * use ordinary string functions and patterns on them.
 */
import { pyDecodeUtf8, ValueError } from "@biolibs/core";

/** How many times the end of a file may be read before an indexer is taken to be going round in circles. */
const PATIENCE = 10000;

/** The white space Python strips from bytes, and splits them at. */
const WS = " \\t\\n\\r\\x0b\\x0c";
const LEFT = new RegExp(`^[${WS}]+`);
const RIGHT = new RegExp(`[${WS}]+$`);
const RUN = new RegExp(`[${WS}]+`);

/** Python's `bytes.strip()`. @param line - Bytes, as text. @returns Them without the ASCII white space at either end. */
export const bstrip = (line: string): string => line.replace(LEFT, "").replace(RIGHT, "");
/** Python's `bytes.lstrip()`. @param line - Bytes, as text. @returns Them without leading ASCII white space. */
export const blstrip = (line: string): string => line.replace(LEFT, "");
/** Python's `bytes.rstrip()`. @param line - Bytes, as text. @returns Them without trailing ASCII white space. */
export const brstrip = (line: string): string => line.replace(RIGHT, "");
/** Python's `bytes.split()`. @param line - Bytes, as text. @returns The runs between ASCII white space. */
export const bsplit = (line: string): string[] => bstrip(line).split(RUN).filter((x) => x !== "");

/**
 * Bytes held as text, one character to a byte.
 *
 * @param bytes - The bytes.
 * @returns The text.
 * @example
 * ```ts
 * latin1(new Uint8Array([65, 233]));   // "Aé"
 * ```
 */
export function latin1(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return out;
}

/**
 * The bytes that text of one character to a byte stands for.
 *
 * @param text - The text.
 * @returns The bytes.
 * @example
 * ```ts
 * toBytes("Aé");   // Uint8Array [65, 233]
 * ```
 */
export function toBytes(text: string): Uint8Array {
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

/**
 * Python's `bytes.decode()`: the text the bytes are UTF-8 for.
 *
 * @param raw - Bytes, as text of one character to a byte.
 * @returns The text.
 * @throws UnicodeDecodeError if they are not UTF-8.
 * @example
 * ```ts
 * decode("AÃ©");   // "Aé"
 * ```
 */
export function decode(raw: string): string {
  return pyDecodeUtf8(toBytes(raw));
}

/**
 * A file opened in binary, as far as the indexers use one: `readline`, `tell` and `seek`.
 *
 * @example
 * ```ts
 * const handle = new ByteLines(new TextEncoder().encode("one\r\ntwo"));
 * handle.readline();   // "one\r\n"
 * handle.tell();       // 5
 * ```
 */
export class ByteLines {
  private readonly text: string;
  private pos = 0;
  private atEnd = 0;

  /** @param source - The file's contents: bytes, or text to be encoded as UTF-8. */
  constructor(source: string | Uint8Array) {
    this.text = latin1(typeof source === "string" ? new TextEncoder().encode(source) : source);
  }

  /**
   * The next line, which ends at a newline and nowhere else.
   *
   * @returns The line with its line end, or an empty string at the end of the file.
   * @throws ValueError once the end of the file has been read ten thousand times: Biopython would read it for ever.
   */
  readline(): string {
    if (this.pos >= this.text.length) {
      if (++this.atEnd > PATIENCE) throw new ValueError("Unexpected end of file: the file stops before it is finished");
      return "";
    }
    const end = this.text.indexOf("\n", this.pos);
    const line = end === -1 ? this.text.slice(this.pos) : this.text.slice(this.pos, end + 1);
    this.pos += line.length;
    return line;
  }

  /** Read through whitespaces, return the first non-whitespace line: `read_forward`. @returns The line, or an empty string at the end. */
  readForward(): string {
    for (;;) {
      const line = this.readline();
      if (!line || bstrip(line)) return line;
    }
  }

  /** @returns How many bytes into the file the next read starts. */
  tell(): number {
    return this.pos;
  }

  /** @param offset - How many bytes into the file to read from next. */
  seek(offset: number): void {
    this.pos = Math.max(0, Math.min(offset, this.text.length));
  }
}
