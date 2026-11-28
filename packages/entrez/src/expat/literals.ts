/**
 * The literals of a DTD: entity values, attribute defaults and public identifiers. Ports of expat's
 * `entityValueTok`, `attributeValueTok`, `XmlCharRefNumber` and `normalizePublicId`.
 */
import { isBlank, isNameChar, isNameStart, isSpace } from "./chars.js";

/** A piece of a literal. */
export type LitTok = "none" | "dataChars" | "dataNewline" | "trailingCr" | "entityRef" | "charRef" | "paramEntityRef" | "attributeValueS" | "invalid" | "partial";

/** A piece and where the next one starts; for `invalid`, the character to blame. */
export interface LitToken { tok: LitTok; next: number }

const piece = (tok: LitTok, next: number): LitToken => ({ tok, next });
const PARTIAL: LitToken = { tok: "partial", next: -1 };

/** A reference, positioned after its `&`. */
function scanRef(s: string, ptr: number, end: number): LitToken {
  if (ptr >= end) return PARTIAL;
  if (s[ptr] === "#") {
    ptr++;
    if (ptr >= end) return PARTIAL;
    const hex = s[ptr] === "x";
    if (hex) ptr++;
    const digit = hex ? /[0-9a-fA-F]/ : /[0-9]/;
    if (ptr < end && !digit.test(s[ptr]!)) return piece("invalid", ptr);
    for (ptr++; ptr < end; ptr++) {
      if (digit.test(s[ptr]!)) continue;
      return s[ptr] === ";" ? piece("charRef", ptr + 1) : piece("invalid", ptr);
    }
    return PARTIAL;
  }
  if (!isNameStart(s[ptr])) return piece("invalid", ptr);
  for (ptr++; ptr < end; ptr++) {
    if (isNameChar(s[ptr])) continue;
    return s[ptr] === ";" ? piece("entityRef", ptr + 1) : piece("invalid", ptr);
  }
  return PARTIAL;
}

/** A parameter entity reference inside an entity value, positioned after its `%`. A lone `%` is not allowed there. */
function scanParamRef(s: string, ptr: number, end: number): LitToken {
  if (ptr >= end) return PARTIAL;
  if (!isNameStart(s[ptr])) return piece("invalid", ptr);
  for (ptr++; ptr < end; ptr++) {
    if (isNameChar(s[ptr])) continue;
    return s[ptr] === ";" ? piece("paramEntityRef", ptr + 1) : piece("invalid", ptr);
  }
  return PARTIAL;
}

/** A line end at `ptr`, which is one token whether it is `\n`, `\r\n` or a `\r` the text ends on. */
function lineEnd(s: string, ptr: number, end: number): LitToken {
  if (s[ptr] === "\n") return piece("dataNewline", ptr + 1);
  if (ptr + 1 >= end) return piece("trailingCr", ptr + 1);
  return piece("dataNewline", s[ptr + 1] === "\n" ? ptr + 2 : ptr + 1);
}

/**
 * The next piece of an entity's value.
 *
 * @param s - The text. @param ptr - Where to read from. @param end - Where the value ends.
 * @returns The piece.
 */
export function entityValueTok(s: string, ptr: number, end: number): LitToken {
  if (ptr >= end) return piece("none", ptr);
  const c = s[ptr]!;
  if (c === "&") return scanRef(s, ptr + 1, end);
  if (c === "%") return scanParamRef(s, ptr + 1, end);
  if (c === "\n" || c === "\r") return lineEnd(s, ptr, end);
  while (ptr < end && !"&%\n\r".includes(s[ptr]!)) ptr++;
  return piece("dataChars", ptr);
}

/**
 * The next piece of an attribute's value.
 *
 * @param s - The text. @param ptr - Where to read from. @param end - Where the value ends.
 * @returns The piece.
 */
export function attributeValueTok(s: string, ptr: number, end: number): LitToken {
  if (ptr >= end) return piece("none", ptr);
  const c = s[ptr]!;
  if (c === "&") return scanRef(s, ptr + 1, end);
  if (c === "<") return piece("invalid", ptr);
  if (c === "\n" || c === "\r") return lineEnd(s, ptr, end);
  if (isBlank(c)) return piece("attributeValueS", ptr + 1);
  while (ptr < end && !"&<\n\r \t".includes(s[ptr]!)) ptr++;
  // A `<` further in is refused when it is reached, not before.
  return piece("dataChars", ptr);
}

/**
 * The character a numeric reference stands for.
 *
 * @param ref - The reference, `&#` to `;` inclusive.
 * @returns The character, or null when the number is not one XML allows.
 * @example
 * ```ts
 * charRef("&#x41;");   // "A"
 * charRef("&#0;");     // null
 * ```
 */
export function charRef(ref: string): string | null {
  const hex = ref[2] === "x";
  let n = 0;
  for (const d of ref.slice(hex ? 3 : 2, -1)) {
    n = n * (hex ? 16 : 10) + parseInt(d, 16);
    if (n >= 0x110000) return null;
  }
  if (n >= 0xd800 && n <= 0xdfff) return null;
  if (n < 0x20 && n !== 0x9 && n !== 0xa && n !== 0xd) return null;
  if (n === 0xfffe || n === 0xffff) return null;
  return String.fromCodePoint(n);
}

/** The five entities every document has, which a DTD cannot redefine. */
export const PREDEFINED: Readonly<Record<string, string>> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

/**
 * The first character of a public identifier that may not be in one.
 *
 * @param s - The text. @param from - Just after the opening quote. @param to - The closing quote.
 * @returns Its index, or -1 when the identifier is fine.
 */
export function badPublicIdChar(s: string, from: number, to: number): number {
  for (let i = from; i < to; i++) if (!/[-'()+,./:=?;!*#@$_% \r\na-zA-Z0-9]/.test(s[i]!)) return i;
  return -1;
}

/**
 * A public identifier with its white space tidied, as expat stores it.
 *
 * @param id - The identifier as written.
 * @returns It with each run of spaces and line ends as one space, and none at either end.
 */
export function normalizePublicId(id: string): string {
  return id.replace(/[ \r\n]+/g, " ").replace(/^ | $/g, "");
}

/** What a text declaration says, or where it goes wrong. */
export type TextDecl = { version: string | null; encoding: string } | { bad: number };

/**
 * Read the declaration an external entity may begin with: an optional `version`, then an `encoding`, which a
 * text declaration — unlike the one that starts a document — must have. A port of expat's `doParseXmlDecl`.
 *
 * @param s - The text. @param from - Just after `<?xml`. @param to - The `?>` that closes it.
 * @returns The version and encoding, or the index of the character expat blames.
 * @example
 * ```ts
 * parseTextDecl('<?xml encoding="UTF-8"?>', 5, 22);   // { version: null, encoding: "UTF-8" }
 * ```
 */
export function parseTextDecl(s: string, from: number, to: number): TextDecl {
  let ptr = from;
  /** One `name="value"` pair: null when there are no more, a number where one is malformed. */
  const pseudo = (): { name: string; value: string; at: number } | null | number => {
    if (ptr === to) return null;
    if (!isSpace(s[ptr])) return ptr;
    while (ptr < to && isSpace(s[ptr])) ptr++;
    if (ptr === to) return null;
    const nameAt = ptr;
    let nameEnd = ptr;
    for (;;) {
      if (ptr >= to || s[ptr]! > "\u007f") return ptr;
      if (s[ptr] === "=") { nameEnd = ptr; break; }
      if (isSpace(s[ptr])) {
        nameEnd = ptr;
        while (isSpace(s[ptr])) ptr++;
        if (s[ptr] !== "=") return ptr;
        break;
      }
      ptr++;
    }
    if (nameEnd === nameAt) return ptr;
    ptr++;
    while (isSpace(s[ptr])) ptr++;
    const open = s[ptr];
    if (open !== '"' && open !== "'") return ptr;
    const valueAt = ++ptr;
    for (; s[ptr] !== open; ptr++) if (ptr >= to || !/[A-Za-z0-9._-]/.test(s[ptr]!)) return ptr;
    ptr++;
    return { name: s.slice(nameAt, nameEnd), value: s.slice(valueAt, ptr - 1), at: nameAt };
  };
  let item = pseudo();
  if (item === null) return { bad: ptr };
  if (typeof item === "number") return { bad: item };
  let version: string | null = null;
  if (item.name === "version") {
    version = item.value;
    item = pseudo();
    if (item === null) return { bad: ptr };
    if (typeof item === "number") return { bad: item };
  }
  if (item.name !== "encoding") return { bad: item.at };
  if (!/^[A-Za-z]/.test(item.value)) return { bad: item.at + item.name.length + 2 };
  const encoding = item.value;
  const rest = pseudo();
  if (rest === null) return { version, encoding };
  return { bad: typeof rest === "number" ? rest : rest.at };
}
