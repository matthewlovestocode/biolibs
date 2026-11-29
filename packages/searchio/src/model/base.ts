/** What the four search objects share: carrying attributes across to a copy, and printing one that may not be there. */
import { AttributeError, IndexError, ValueError, pyPercent, pyStr } from "@biolibs/core";
import type { PySlice } from "@biolibs/seq";

/**
 * Python's `list[index]` and `list[slice]` for an array.
 *
 * @param list - The list. @param slice - The slice.
 * @returns The items the slice names, in the slice's order.
 */
export function sliceList<T>(list: readonly T[], slice: PySlice): T[] {
  const step = slice.step ?? 1;
  if (step === 0) throw new ValueError("slice step cannot be zero");
  const n = list.length;
  const clamp = (v: number | null | undefined, low: number, high: number, fallback: number): number => {
    if (v === null || v === undefined) return fallback;
    const i = v < 0 ? v + n : v;
    return Math.max(low, Math.min(high, i));
  };
  const out: T[] = [];
  if (step > 0) {
    const start = clamp(slice.start, 0, n, 0);
    const stop = clamp(slice.stop, 0, n, n);
    for (let i = start; i < stop; i += step) out.push(list[i]!);
  } else {
    const start = clamp(slice.start, -1, n - 1, n - 1);
    const stop = clamp(slice.stop, -1, n - 1, -1);
    for (let i = start; i > stop; i += step) out.push(list[i]!);
  }
  return out;
}

/**
 * Whether a key is a slice rather than a position.
 *
 * @param key - What was passed.
 * @returns True for a `{ start, stop, step }` object.
 */
export function isSlice(key: unknown): key is PySlice {
  return key !== null && typeof key === "object" && !Array.isArray(key) && ("start" in key || "stop" in key || "step" in key || Object.keys(key).length === 0)
    && Object.getPrototypeOf(key) === Object.prototype;
}

/**
 * Python's `list[index]` for a position: negative counts from the end.
 *
 * @param list - The list. @param index - The position.
 * @returns The item.
 * @throws IndexError when there is no such position.
 */
export function at<T>(list: readonly T[], index: number, message = "list index out of range"): T {
  const i = index < 0 ? index + list.length : index;
  if (!Number.isInteger(index) || i < 0 || i >= list.length) throw new IndexError(message);
  return list[i]!;
}

/**
 * An attribute as text, or `?` when the object does not have it: `Bio.SearchIO._utils.getattr_str`. An HSP from
 * one tool has an e-value and from another does not, and a summary has to print either.
 *
 * @param read - Reads the attribute; it may throw `AttributeError`, or give `undefined`, for one that is absent.
 * @param fmt - A `%` format to put the value through; without one it is printed as Python's `str` would.
 * @returns The text.
 * @example
 * ```ts
 * getattrStr(() => hsp.evalue, "%.2g");   // "1.7e-22", or "?" for an HSP with no e-value
 * ```
 */
export function getattrStr(read: () => unknown, fmt: string | null = null, fallback = "?"): string {
  let value: unknown;
  try {
    value = read();
  } catch (e) {
    if (e instanceof AttributeError) return fallback;
    throw e;
  }
  if (value === undefined) return fallback;
  return fmt === null ? pyStr(value) : pyPercent(fmt, value);
}

/**
 * The base of every search object: `Bio.SearchIO._model._base._BaseSearchObject`.
 *
 * A tool reports things nobody could list in advance — an e-value, a bit score, a count of gaps — so the readers
 * attach them to the objects as plain properties, and the objects carry them along when they are sliced or
 * filtered. Every own property is carried except the ones a class names as belonging to the instance itself.
 */
export abstract class BaseSearchObject {
  /** A property the readers attach, by name. */
  [attribute: string]: unknown;

  /** The own properties that are not carried across to a copy. */
  protected nonStickyAttrs(): readonly string[] {
    return [];
  }

  /**
   * Copy this object's attributes onto another: `_transfer_attrs`.
   *
   * @param obj - The object to copy onto.
   */
  transferAttrs(obj: BaseSearchObject): void {
    const skip = this.nonStickyAttrs();
    for (const attr of Object.keys(this)) if (!skip.includes(attr)) obj[attr] = this[attr];
  }
}

/**
 * Python's ordering of two sort keys: numbers by value, text by code point, lists item by item.
 *
 * @param a - One key. @param b - The other.
 * @returns Negative, zero or positive, as `a` sorts before, with or after `b`.
 * @throws TypeError for two keys Python could not compare.
 */
export function compareKeys(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "string" && typeof b === "string") return a < b ? -1 : a > b ? 1 : 0;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const c = compareKeys(a[i], b[i]);
      if (c !== 0) return c;
    }
    return a.length - b.length;
  }
  const name = (x: unknown) => (x === null || x === undefined ? "NoneType" : typeof x === "number" ? "int" : typeof x === "string" ? "str" : (x as object).constructor.name);
  throw new TypeError(`'<' not supported between instances of '${name(b)}' and '${name(a)}'`);
}

/**
 * Python's `sorted(items, key=key, reverse=reverse)`: stable, and stable in reverse too.
 *
 * @param items - What to sort. @param key - What to sort each item by. @param reverse - Largest first.
 * @returns A new, sorted list.
 */
export function sortedBy<T>(items: readonly T[], key: (item: T) => unknown, reverse = false): T[] {
  const keyed = items.map((item) => ({ item, key: key(item) }));
  keyed.sort((x, y) => (reverse ? compareKeys(y.key, x.key) : compareKeys(x.key, y.key)));
  return keyed.map((x) => x.item);
}

/**
 * Python's `copy.deepcopy`, for the search objects and what they hold: a copy that shares nothing that can be
 * changed. Sequences, which cannot be changed, are shared.
 *
 * @param value - Anything a search object holds.
 * @returns The copy.
 */
export function deepCopy<T>(value: T, seen: Map<object, object> = new Map()): T {
  if (value === null || typeof value !== "object") return value;
  const known = seen.get(value);
  if (known !== undefined) return known as T;
  if (typeof (value as { toBytes?: unknown }).toBytes === "function") return value;
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    seen.set(value, out);
    for (const item of value) out.push(deepCopy(item, seen));
    return out as T;
  }
  if (value instanceof Map) {
    const out = new (value.constructor as MapConstructor)();
    seen.set(value, out);
    for (const [k, v] of value) Map.prototype.set.call(out, deepCopy(k, seen), deepCopy(v, seen));
    return out as T;
  }
  if (value instanceof Set) {
    const out = new Set();
    seen.set(value, out);
    for (const v of value) out.add(deepCopy(v, seen));
    return out as T;
  }
  const out = Object.create(Object.getPrototypeOf(value)) as { [k: string]: unknown };
  seen.set(value, out);
  for (const key of Object.keys(value)) out[key] = deepCopy((value as { [k: string]: unknown })[key], seen);
  return out as T;
}
