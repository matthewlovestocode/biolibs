/**
 * Latin-1, the one text encoding BGZF text mode uses: each character is one byte, so a character can never be
 * split between two blocks.
 */
import { UnicodeEncodeError } from "./errors.js";

/**
 * Turn bytes into text, each byte becoming the character with that code.
 *
 * @param data - The bytes.
 * @returns The text, as long as the data.
 * @example
 * ```ts
 * latin1Decode(Uint8Array.of(99, 97, 102, 233));   // "café"
 * ```
 */
export function latin1Decode(data: Uint8Array): string {
  let out = "";
  for (let i = 0; i < data.length; i += 8192) out += String.fromCharCode(...data.subarray(i, i + 8192));
  return out;
}

/** @param code - A code point. @returns It as Python's `repr` writes one that will not encode. */
function escaped(code: number): string {
  return code > 0xffff ? `\\U${code.toString(16).padStart(8, "0")}` : `\\u${code.toString(16).padStart(4, "0")}`;
}

/**
 * Turn text into bytes, as Python's `str.encode("latin-1")` does.
 *
 * @param text - The text.
 * @returns One byte per character.
 * @throws {@link UnicodeEncodeError} for a character above U+00FF, naming the first run of them as Python does.
 * @example
 * ```ts
 * latin1Encode("café");   // Uint8Array [ 99, 97, 102, 233 ]
 * ```
 */
export function latin1Encode(text: string): Uint8Array {
  const points = Array.from(text, (c) => c.codePointAt(0)!);
  const out = new Uint8Array(points.length);
  for (let i = 0; i < points.length; i++) {
    const code = points[i]!;
    if (code > 0xff) {
      let end = i + 1;
      while (end < points.length && points[end]! > 0xff) end += 1;
      const what = end - i === 1 ? `character '${escaped(code)}' in position ${i}` : `characters in position ${i}-${end - 1}`;
      throw new UnicodeEncodeError(`'latin-1' codec can't encode ${what}: ordinal not in range(256)`);
    }
    out[i] = code;
  }
  return out;
}
