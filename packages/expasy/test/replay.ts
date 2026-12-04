/**
 * What the replay of a line-parser golden file needs: the edits that turn an example into a case's file, and
 * the form an exception is compared in. The generator's side is reference/golden/textcases.py.
 */

/** An edit to a text's lines, or a cut of the text. */
export type Edit = ["del", number] | ["dup", number] | ["set", number, string] | ["ins", number, string] | ["chr", number, number, string] | ["cut", number];

/** An exception as recorded: its Python class and its text. */
export type Exc = [type: string, msg: string];

/** Python's `s[a:b]` over characters, for the generator's `chr` edit. */
const chars = (s: string): string[] => Array.from(s);

/**
 * A text after edits, applied as `textcases.apply` applies them.
 *
 * @param text - The example.
 * @param edits - The edits, in order.
 * @returns The case's file.
 */
export function apply(text: string, edits: Edit[]): string {
  for (const e of edits) {
    if (e[0] === "cut") { text = chars(text).slice(0, e[1]).join(""); continue; }
    const ls = text.split("\n");
    if (e[0] === "del") ls.splice(e[1], 1);
    else if (e[0] === "dup") ls.splice(e[1], 0, ls[e[1]]!);
    else if (e[0] === "set") ls[e[1]] = e[2];
    else if (e[0] === "ins") ls.splice(e[1], 0, e[2]);
    else { const c = chars(ls[e[1]]!); c.splice(e[2], 1, e[3]); ls[e[1]] = c.join(""); }
    text = ls.join("\n");
  }
  return text;
}

/**
 * An exception in the form it is compared in. Python's `AttributeError` and `TypeError` are both a
 * JavaScript `TypeError`, and what they say is about Python's objects, so only the kind is compared.
 */
export function excOf(e: unknown): Exc {
  const err = e as Error;
  return err.name === "TypeError" || err.name === "AttributeError" ? ["TypeError", ""] : [err.name, err.message];
}

/** A recorded exception in the same form. */
export const wantExc = (e: Exc): Exc => (e[0] === "TypeError" || e[0] === "AttributeError" ? ["TypeError", ""] : e);

/** Run a generator to its end: what it gave, and what it raised if it did. */
export function collect<T>(make: () => Iterable<T>, enc: (v: T) => unknown): { out: unknown[]; exc?: Exc } {
  const out: unknown[] = [];
  try {
    for (const r of make()) out.push(enc(r));
  } catch (e) {
    return { out, exc: excOf(e) };
  }
  return { out };
}

/** Call a function: what it returned, or what it raised. */
export function call<T>(fn: () => T, enc: (v: T) => unknown): { v?: unknown; exc?: Exc } {
  try {
    return { v: enc(fn()) };
  } catch (e) {
    return { exc: excOf(e) };
  }
}

/** A recorded result with its exception, if any, put in the compared form. */
export function want<R extends { exc?: Exc }>(r: R): R {
  return r.exc === undefined ? r : { ...r, exc: wantExc(r.exc) };
}

/** JSON with every object's keys in order, so that two values are the same text when they are the same value. */
export function canon(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) =>
    x !== null && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x as object).filter(([, y]) => y !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : x);
}
