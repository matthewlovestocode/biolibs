/**
 * Python's `html` module, as far as `Bio.Blast` uses it: `html.unescape` when a BLAST reference is read, and
 * `html.escape` with Biopython's `htmlentityreplace` error handler when one is written.
 *
 * BLAST writes the reference to its own paper with the authors' names spelled in HTML — `Sch&auml;ffer` — and
 * XML then escapes the ampersand. Biopython undoes both on the way in and redoes both on the way out.
 */
import { KeyError } from "@biolibs/core";
import { CODEPOINT2NAME, HTML5, INVALID_CHARREFS, INVALID_CODEPOINTS } from "../data/html-entities.js";

const INVALID = new Set(INVALID_CODEPOINTS);
/** `html._charref`: a numeric reference, or up to 32 characters that might be a name, each with or without its semicolon. */
const CHARREF = /&(#[0-9]+;?|#[xX][0-9a-fA-F]+;?|[^\t\n\f <&#;]{1,32};?)/g;

/** What one reference stands for: `html._replace_charref`. */
function replaceCharref(s: string): string {
  if (s[0] === "#") {
    // numeric charref
    const hex = s[1] === "x" || s[1] === "X";
    const digits = s.slice(hex ? 2 : 1).replace(/;$/, "");
    const num = digits.length > 15 ? Infinity : parseInt(digits, hex ? 16 : 10);
    if (Object.hasOwn(INVALID_CHARREFS, String(num))) return INVALID_CHARREFS[String(num)]!;
    if ((num >= 0xd800 && num <= 0xdfff) || num > 0x10ffff) return "�";
    if (INVALID.has(num)) return "";
    return String.fromCodePoint(num);
  }
  // named charref
  if (Object.hasOwn(HTML5, s)) return HTML5[s]!;
  // find the longest matching name (as defined by the standard)
  for (let x = s.length - 1; x > 1; x--) {
    const head = s.slice(0, x);
    if (Object.hasOwn(HTML5, head)) return HTML5[head]! + s.slice(x);
  }
  return "&" + s;
}

/**
 * Python's `html.unescape`: every named and numeric character reference turned into the character it stands
 * for, by the rules of the HTML 5 standard.
 *
 * @param text - Text with references in it.
 * @returns The text with the references resolved.
 * @example
 * ```ts
 * htmlUnescape("Alejandro A. Sch&auml;ffer");   // "Alejandro A. Schäffer"
 * ```
 */
export function htmlUnescape(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(CHARREF, (_whole, s: string) => replaceCharref(s));
}

/**
 * Python's `html.escape`, quotes included.
 *
 * @param text - Any text.
 * @returns It with `&`, `<`, `>`, `"` and `'` replaced.
 */
export function htmlEscape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#x27;");
}

/**
 * A BLAST reference as Biopython writes it: `html.escape(reference).encode("ASCII", "htmlentityreplace")`. A
 * character outside ASCII becomes `&amp;name;`, its HTML entity with the ampersand escaped again for XML.
 *
 * @param reference - The reference.
 * @returns The text to put in the XML, all of it ASCII.
 * @throws KeyError for a character HTML 4 has no entity for; TypeError where two such characters are adjacent,
 *   which Biopython's handler is handed together and cannot take the code point of.
 * @example
 * ```ts
 * encodeReference("Schäffer & Zhang");   // "Sch&amp;auml;ffer &amp; Zhang"
 * ```
 */
export function encodeReference(reference: string): string {
  return htmlEscape(reference).replace(/[^\u0000-\u007f]+/gu, (run) => {
    const characters = Array.from(run);
    if (characters.length > 1) throw new TypeError(`ord() expected a character, but string of length ${characters.length} found`);
    const codepoint = characters[0]!.codePointAt(0)!;
    if (!Object.hasOwn(CODEPOINT2NAME, String(codepoint))) throw new KeyError(String(codepoint));
    return `&amp;${CODEPOINT2NAME[String(codepoint)]};`;
  });
}
