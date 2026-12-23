/**
 * `json.dumps`, as `Bio.phenotype`'s writer needs it, and the value type both halves share.
 *
 * The standard library's JSON is not quite the JSON `JSON.parse` and `JSON.stringify` implement. Python
 * reads and writes `NaN`, `Infinity` and `-Infinity` as bare literals, which matters here because the
 * writer puts `NaN` in for a signal a well never recorded and the reader has to take it back. It also
 * writes a float with `repr`, so `14.0` stays `14.0` rather than becoming `14`, escapes every character
 * above ASCII, and separates with `", "` and `": "`. All of that is what a file written by this port
 * has to look like.
 */
import { PyFloat, pyFloatRepr } from "@biolibs/core";

/**
 * A value `json.load` can produce.
 *
 * Python tells an integer from a float, and `json.dumps` writes `11` and `11.0` differently, so a float
 * literal is read as a {@link PyFloat} and a whole-number literal as a plain number. Nothing does
 * arithmetic on these: they are metadata on the way through, and keeping the distinction is what lets a
 * file be written back exactly as it came in.
 */
export type JsonValue =
  | null | boolean | number | PyFloat | string | JsonValue[] | { [key: string]: JsonValue };

/**
 * `json.dumps(value)` with the module's own defaults.
 *
 * @param value - The value.
 * @returns The text, without a trailing newline.
 * @throws {@link ValueError} for a value JSON cannot hold, as Python's `TypeError` reports one.
 */
export function pyJsonDumps(value: JsonValue): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  if (value instanceof PyFloat) return dumpNumber(value.value);
  if (typeof value === "string") return dumpString(value);
  if (Array.isArray(value)) return `[${value.map(pyJsonDumps).join(", ")}]`;
  const parts = Object.entries(value).map(([k, v]) => `${dumpString(k)}: ${pyJsonDumps(v)}`);
  return `{${parts.join(", ")}}`;
}

/**
 * A float as Python writes it: `repr`, and the three non-finite values as the bare words it uses.
 *
 * @param x - The number. @returns Its text.
 */
export function dumpNumber(x: number): string {
  if (Number.isNaN(x)) return "NaN";
  if (!Number.isFinite(x)) return x > 0 ? "Infinity" : "-Infinity";
  return pyFloatRepr(x);
}

/**
 * A string as Python writes one: double quotes, the short escapes, and `\uXXXX` for everything above
 * ASCII, since `ensure_ascii` is on by default.
 *
 * @param s - The string. @returns Its text, quotes included.
 */
function dumpString(s: string): string {
  let out = '"';
  for (const ch of s) {
    const code = ch.codePointAt(0)!;
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (ch === "\b") out += "\\b";
    else if (ch === "\f") out += "\\f";
    else if (code < 0x20) out += `\\u${code.toString(16).padStart(4, "0")}`;
    else if (code < 0x7f) out += ch;
    else if (code > 0xffff) {
      // Python writes an astral character as the surrogate pair, as JSON requires.
      const v = code - 0x10000;
      out += `\\u${(0xd800 + (v >> 10)).toString(16)}\\u${(0xdc00 + (v & 0x3ff)).toString(16)}`;
    } else out += `\\u${code.toString(16).padStart(4, "0")}`;
  }
  return `${out}"`;
}
