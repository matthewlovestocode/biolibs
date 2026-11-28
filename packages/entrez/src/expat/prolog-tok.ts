/**
 * Expat's tokenizer for a DTD: a port of `prologTok` and `ignoreSectionTok` from `xmltok_impl.c`.
 *
 * A DTD is read a token at a time, and which token expat finds decides everything after it: a `)` followed by
 * `*` is one token, a name followed by `?` is one token, a `%` followed by a space is a different token from a
 * `%` followed by a name. The grammar in `roles.ts` is written over these tokens, so they are cut exactly where
 * expat cuts them, and an input that is not a token at all is refused at the character expat refuses it at.
 */
import { isAsciiNameStart, isNameChar, isNameStart, isNonXml, isSpace } from "./chars.js";

/** The kinds of token a DTD is made of. */
export type Tok =
  | "none" | "s" | "name" | "nmtoken" | "prefixedName" | "poundName" | "literal" | "paramEntityRef" | "percent"
  | "openParen" | "closeParen" | "closeParenQuestion" | "closeParenAsterisk" | "closeParenPlus" | "or" | "comma"
  | "nameQuestion" | "nameAsterisk" | "namePlus" | "declOpen" | "declClose" | "openBracket" | "closeBracket"
  | "condSectOpen" | "condSectClose" | "comment" | "pi" | "xmlDecl" | "instanceStart" | "ignoreSect"
  /** Not a token: `next` is the character expat blames. */
  | "invalid"
  /** A token the input ends inside. */
  | "partial";

/** A token and where the one after it starts. */
export interface Token { tok: Tok; next: number }

const token = (tok: Tok, next: number): Token => ({ tok, next });
const PARTIAL: Token = { tok: "partial", next: -1 };

/** A quoted literal, positioned after its opening quote. */
function scanLit(open: string, s: string, ptr: number, end: number): Token {
  while (ptr < end) {
    const c = s[ptr]!;
    if (isNonXml(c)) return token("invalid", ptr);
    ptr++;
    if (c !== open) continue;
    if (ptr >= end) return token("literal", ptr);
    const after = s[ptr]!;
    // Only these may follow a literal; anything else run up against the closing quote is not a token.
    return isSpace(after) || after === ">" || after === "%" || after === "[" ? token("literal", ptr) : token("invalid", ptr);
  }
  return PARTIAL;
}

/** A `%`, positioned after it: a parameter entity reference, or a lone percent sign before white space. */
function scanPercent(s: string, ptr: number, end: number): Token {
  if (ptr >= end) return PARTIAL;
  const c = s[ptr]!;
  if (isSpace(c) || c === "%") return token("percent", ptr);
  if (!isNameStart(c)) return token("invalid", ptr);
  for (ptr++; ptr < end; ptr++) {
    if (isNameChar(s[ptr])) continue;
    return s[ptr] === ";" ? token("paramEntityRef", ptr + 1) : token("invalid", ptr);
  }
  return PARTIAL;
}

/** A `#` keyword such as `#PCDATA`, positioned after the `#`. */
function scanPoundName(s: string, ptr: number, end: number): Token {
  if (ptr >= end) return token("poundName", ptr);
  if (!isNameStart(s[ptr])) return token("invalid", ptr);
  for (ptr++; ptr < end; ptr++) {
    const c = s[ptr]!;
    if (isNameChar(c)) continue;
    return isSpace(c) || c === ")" || c === ">" || c === "%" || c === "|" ? token("poundName", ptr) : token("invalid", ptr);
  }
  return token("poundName", ptr);
}

/** A comment, positioned after `<!-`. */
function scanComment(s: string, ptr: number, end: number): Token {
  if (ptr >= end) return PARTIAL;
  if (s[ptr] !== "-") return token("invalid", ptr);
  for (ptr++; ptr < end; ptr++) {
    const c = s[ptr]!;
    if (isNonXml(c)) return token("invalid", ptr);
    if (c !== "-") continue;
    if (++ptr >= end) return PARTIAL;
    if (s[ptr] !== "-") continue;
    if (++ptr >= end) return PARTIAL;
    return s[ptr] === ">" ? token("comment", ptr + 1) : token("invalid", ptr);
  }
  return PARTIAL;
}

/** Whatever `<!` begins, positioned after it: a comment, a conditional section or a declaration's keyword. */
function scanDecl(s: string, ptr: number, end: number): Token {
  if (ptr >= end) return PARTIAL;
  const c = s[ptr]!;
  if (c === "-") return scanComment(s, ptr + 1, end);
  if (c === "[") return token("condSectOpen", ptr + 1);
  if (!isAsciiNameStart(c)) return token("invalid", ptr);
  for (ptr++; ptr < end; ptr++) {
    const d = s[ptr]!;
    if (d === "%") {
      if (ptr + 1 >= end) return PARTIAL;
      // `<!ENTITY% foo` is not a declaration: the percent sign needs a space before it as well as after.
      const after = s[ptr + 1]!;
      return isSpace(after) || after === "%" ? token("invalid", ptr) : token("declOpen", ptr);
    }
    if (isSpace(d)) return token("declOpen", ptr);
    if (!isAsciiNameStart(d)) return token("invalid", ptr);
  }
  return PARTIAL;
}

/** A processing instruction or a text declaration, positioned after `<?`. */
function scanPi(s: string, ptr: number, end: number): Token {
  const start = ptr;
  if (ptr >= end) return PARTIAL;
  if (!isNameStart(s[ptr])) return token("invalid", ptr);
  for (ptr++; ptr < end; ptr++) {
    const c = s[ptr]!;
    if (isNameChar(c)) continue;
    if (!isSpace(c) && c !== "?") return token("invalid", ptr);
    const target = s.slice(start, ptr);
    // `xml` is the declaration; any other casing of it is reserved and so is not a target at all.
    if (target !== "xml" && target.toLowerCase() === "xml") return token("invalid", ptr);
    const tok: Tok = target === "xml" ? "xmlDecl" : "pi";
    if (c === "?") {
      if (ptr + 1 >= end) return PARTIAL;
      return s[ptr + 1] === ">" ? token(tok, ptr + 2) : token("invalid", ptr + 1);
    }
    for (ptr++; ptr < end; ptr++) {
      const d = s[ptr]!;
      if (isNonXml(d)) return token("invalid", ptr);
      if (d !== "?") continue;
      if (ptr + 1 >= end) return PARTIAL;
      if (s[ptr + 1] === ">") return token(tok, ptr + 2);
    }
    return PARTIAL;
  }
  return PARTIAL;
}

/**
 * The next token of a DTD.
 *
 * @param s - The text being read.
 * @param ptr - Where to read from.
 * @param end - Where the text ends; a token may not run past it.
 * @returns The token and where the next one starts. For `invalid`, `next` is the character to blame.
 * @example
 * ```ts
 * prologTok("(a|b)*>", 4, 7);   // { tok: "closeParenAsterisk", next: 6 }
 * ```
 */
export function prologTok(s: string, ptr: number, end: number): Token {
  if (ptr >= end) return token("none", ptr);
  const c = s[ptr]!;
  switch (c) {
    case '"': case "'": return scanLit(c, s, ptr + 1, end);
    case "<": {
      if (ptr + 1 >= end) return PARTIAL;
      const after = s[ptr + 1]!;
      if (after === "!") return scanDecl(s, ptr + 2, end);
      if (after === "?") return scanPi(s, ptr + 2, end);
      return isNameStart(after) ? token("instanceStart", ptr) : token("invalid", ptr + 1);
    }
    case " ": case "\t": case "\r": case "\n":
      while (ptr < end && isSpace(s[ptr])) ptr++;
      return token("s", ptr);
    case "%": return scanPercent(s, ptr + 1, end);
    case ",": return token("comma", ptr + 1);
    case "[": return token("openBracket", ptr + 1);
    case "]":
      if (s[ptr + 1] === "]" && ptr + 1 < end) {
        if (ptr + 2 >= end) return PARTIAL;
        if (s[ptr + 2] === ">") return token("condSectClose", ptr + 3);
      }
      return token("closeBracket", ptr + 1);
    case "(": return token("openParen", ptr + 1);
    case ")": {
      if (ptr + 1 >= end) return token("closeParen", ptr + 1);
      const after = s[ptr + 1]!;
      if (after === "*") return token("closeParenAsterisk", ptr + 2);
      if (after === "?") return token("closeParenQuestion", ptr + 2);
      if (after === "+") return token("closeParenPlus", ptr + 2);
      return isSpace(after) || after === ">" || after === "," || after === "|" || after === ")" ? token("closeParen", ptr + 1) : token("invalid", ptr + 1);
    }
    case "|": return token("or", ptr + 1);
    case ">": return token("declClose", ptr + 1);
    case "#": return scanPoundName(s, ptr + 1, end);
  }
  let tok: Tok;
  if (isNameStart(c)) tok = "name";
  else if (isNameChar(c) || c === ":") tok = "nmtoken";
  else return token("invalid", ptr);
  for (ptr++; ptr < end; ) {
    const d = s[ptr]!;
    if (isNameChar(d)) { ptr++; continue; }
    if (isSpace(d) || d === ">" || d === ")" || d === "," || d === "|" || d === "[" || d === "%") return token(tok, ptr);
    if (d === ":") {
      // One colon makes a prefixed name, provided a name character follows it; a second makes it a mere token.
      ptr++;
      if (tok === "name") {
        if (ptr >= end) return PARTIAL;
        tok = "prefixedName";
        if (isNameChar(s[ptr])) ptr++;
        else tok = "nmtoken";
      } else if (tok === "prefixedName") tok = "nmtoken";
      continue;
    }
    if (d === "+" || d === "*" || d === "?") {
      if (tok === "nmtoken") return token("invalid", ptr);
      return token(d === "+" ? "namePlus" : d === "*" ? "nameAsterisk" : "nameQuestion", ptr + 1);
    }
    return token("invalid", ptr);
  }
  return token(tok, ptr);
}

/**
 * The rest of an ignored conditional section, which may hold further sections of its own.
 *
 * @param s - The text being read.
 * @param ptr - Just after the `[` that opened the section.
 * @param end - Where the text ends.
 * @returns `ignoreSect` and where the section ends, `invalid` at a character XML forbids, or `partial`.
 */
export function ignoreSectionTok(s: string, ptr: number, end: number): Token {
  let level = 0;
  while (ptr < end) {
    const c = s[ptr]!;
    if (isNonXml(c)) return token("invalid", ptr);
    ptr++;
    if (c === "<") {
      if (ptr >= end) return PARTIAL;
      if (s[ptr] !== "!") continue;
      if (++ptr >= end) return PARTIAL;
      if (s[ptr] === "[") { level++; ptr++; }
    } else if (c === "]") {
      if (ptr >= end) return PARTIAL;
      if (s[ptr] !== "]") continue;
      if (++ptr >= end) return PARTIAL;
      if (s[ptr] !== ">") continue;
      ptr++;
      if (level === 0) return token("ignoreSect", ptr);
      level--;
    }
  }
  return PARTIAL;
}
