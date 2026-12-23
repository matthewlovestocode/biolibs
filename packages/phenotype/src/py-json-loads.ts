/**
 * `json.load`, for a PM JSON file.
 *
 * The standard library's JSON is not quite the JSON `JSON.parse` implements: Python reads `NaN`,
 * `Infinity` and `-Infinity` as bare literals, which matters here because the writer puts `NaN` in for a
 * signal a well never recorded and the reader has to take it back. It also tells an integer literal from
 * a float one, which is what lets a file be written out again exactly as it came in.
 */
import { PyFloat, ValueError } from "@biolibs/core";
import type { JsonValue } from "./py-json.js";

/**
 * `json.loads(text)`.
 *
 * @param text - The JSON text.
 * @returns The value.
 * @throws {@link ValueError} for anything Python's parser would reject, including trailing content.
 */
export function pyJsonLoads(text: string): JsonValue {
  const state = { text, i: 0 };
  skipWhitespace(state);
  const value = parseValue(state);
  skipWhitespace(state);
  if (state.i !== text.length) throw new ValueError(`Extra data: char ${state.i}`);
  return value;
}

/** Where the parser is in the text. */
interface Cursor {
  /** The text. */
  text: string;
  /** The next character to read. */
  i: number;
}

/** Advance past the whitespace Python's parser skips. */
function skipWhitespace(c: Cursor): void {
  while (c.i < c.text.length && " \t\n\r".includes(c.text[c.i]!)) c.i += 1;
}

/**
 * One value at the cursor.
 *
 * @param c - The cursor. @returns The value.
 * @throws {@link ValueError} where no value starts there.
 */
function parseValue(c: Cursor): JsonValue {
  const ch = c.text[c.i];
  if (ch === undefined) throw new ValueError(`Expecting value: char ${c.i}`);
  if (ch === "{") return parseObject(c);
  if (ch === "[") return parseArray(c);
  if (ch === '"') return parseString(c);
  for (const [word, value] of [["true", true], ["false", false], ["null", null]] as const) {
    if (c.text.startsWith(word, c.i)) {
      c.i += word.length;
      return value;
    }
  }
  // The three Python writes and reads as bare words; each is a float.
  for (const [word, value] of [
    ["NaN", Number.NaN], ["Infinity", Number.POSITIVE_INFINITY], ["-Infinity", Number.NEGATIVE_INFINITY],
  ] as const) {
    if (c.text.startsWith(word, c.i)) {
      c.i += word.length;
      return new PyFloat(value);
    }
  }
  return parseNumber(c);
}

/**
 * An object at the cursor.
 *
 * @param c - The cursor. @returns The object; a repeated key keeps the last value, as Python does.
 * @throws {@link ValueError} on anything malformed.
 */
function parseObject(c: Cursor): { [key: string]: JsonValue } {
  c.i += 1;
  const out: { [key: string]: JsonValue } = {};
  skipWhitespace(c);
  if (c.text[c.i] === "}") {
    c.i += 1;
    return out;
  }
  for (;;) {
    skipWhitespace(c);
    if (c.text[c.i] !== '"') throw new ValueError(`Expecting property name enclosed in double quotes: char ${c.i}`);
    const key = parseString(c);
    skipWhitespace(c);
    if (c.text[c.i] !== ":") throw new ValueError(`Expecting ':' delimiter: char ${c.i}`);
    c.i += 1;
    skipWhitespace(c);
    out[key] = parseValue(c);
    skipWhitespace(c);
    const ch = c.text[c.i];
    if (ch === ",") {
      c.i += 1;
      continue;
    }
    if (ch === "}") {
      c.i += 1;
      return out;
    }
    throw new ValueError(`Expecting ',' delimiter: char ${c.i}`);
  }
}

/**
 * An array at the cursor.
 *
 * @param c - The cursor. @returns The array.
 * @throws {@link ValueError} on anything malformed.
 */
function parseArray(c: Cursor): JsonValue[] {
  c.i += 1;
  const out: JsonValue[] = [];
  skipWhitespace(c);
  if (c.text[c.i] === "]") {
    c.i += 1;
    return out;
  }
  for (;;) {
    skipWhitespace(c);
    out.push(parseValue(c));
    skipWhitespace(c);
    const ch = c.text[c.i];
    if (ch === ",") {
      c.i += 1;
      continue;
    }
    if (ch === "]") {
      c.i += 1;
      return out;
    }
    throw new ValueError(`Expecting ',' delimiter: char ${c.i}`);
  }
}

/**
 * A string at the cursor.
 *
 * @param c - The cursor. @returns Its value, escapes resolved.
 * @throws {@link ValueError} for an unterminated string or a bad escape.
 */
function parseString(c: Cursor): string {
  c.i += 1;
  let out = "";
  for (;;) {
    const ch = c.text[c.i];
    if (ch === undefined) throw new ValueError("Unterminated string starting at");
    if (ch === '"') {
      c.i += 1;
      return out;
    }
    if (ch === "\\") {
      const esc = c.text[c.i + 1];
      c.i += 2;
      switch (esc) {
        case '"': out += '"'; break;
        case "\\": out += "\\"; break;
        case "/": out += "/"; break;
        case "b": out += "\b"; break;
        case "f": out += "\f"; break;
        case "n": out += "\n"; break;
        case "r": out += "\r"; break;
        case "t": out += "\t"; break;
        case "u": {
          const hex = c.text.slice(c.i, c.i + 4);
          if (!/^[0-9a-fA-F]{4}$/u.test(hex)) throw new ValueError("Invalid \\uXXXX escape");
          out += String.fromCharCode(Number.parseInt(hex, 16));
          c.i += 4;
          break;
        }
        default: throw new ValueError(`Invalid \\escape: char ${c.i - 2}`);
      }
      continue;
    }
    out += ch;
    c.i += 1;
  }
}

/**
 * A number at the cursor, in JSON's own grammar.
 *
 * A literal with a point or an exponent is a float and comes back boxed; a whole number is an integer,
 * as Python's parser decides it.
 *
 * @param c - The cursor. @returns The number, boxed if it is a float.
 * @throws {@link ValueError} where no number starts there.
 */
function parseNumber(c: Cursor): number | PyFloat {
  const m = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/u.exec(c.text.slice(c.i));
  if (m === null) throw new ValueError(`Expecting value: char ${c.i}`);
  c.i += m[0].length;
  const text = m[0];
  return /[.eE]/u.test(text) ? new PyFloat(Number(text)) : Number(text);
}
