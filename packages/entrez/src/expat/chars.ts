/** Expat's character classes, as far as a DTD needs them: what may start a name, continue one, or not appear at all. */

/** @param c - A character, or undefined past the end. @returns Whether it is a space or a tab (expat's `BT_S`). */
export const isBlank = (c: string | undefined): boolean => c === " " || c === "\t";

/** @param c - A character, or undefined past the end. @returns Whether it is XML white space. */
export const isSpace = (c: string | undefined): boolean => c === " " || c === "\t" || c === "\n" || c === "\r";

/**
 * Whether a character may start a name. A colon may not: with namespaces on, expat treats it as a separator.
 *
 * @param c - A character, or undefined past the end.
 * @returns Whether a name can begin with it.
 */
export function isNameStart(c: string | undefined): boolean {
  if (c === undefined) return false;
  return (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_" || c > "\u007f";
}

/** @param c - A character, or undefined past the end. @returns Whether it is an ASCII letter or underscore, which is all a declaration's keyword may hold. */
export const isAsciiNameStart = (c: string | undefined): boolean => c !== undefined && c <= "\u007f" && isNameStart(c);

/**
 * Whether a character may continue a name, colon aside.
 *
 * @param c - A character, or undefined past the end.
 * @returns Whether it is a name character.
 */
export function isNameChar(c: string | undefined): boolean {
  return isNameStart(c) || (c !== undefined && ((c >= "0" && c <= "9") || c === "." || c === "-"));
}

/**
 * Whether a character is one XML does not allow anywhere: a control character other than tab and the line ends.
 *
 * @param c - A character.
 * @returns Whether expat refuses it outright.
 */
export function isNonXml(c: string): boolean {
  const n = c.charCodeAt(0);
  return (n < 0x20 && n !== 0x9 && n !== 0xa && n !== 0xd) || n === 0xfffe || n === 0xffff;
}
