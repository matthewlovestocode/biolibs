/**
 * Python's `getattr`, `setattr` and `hasattr` for the search objects, by Python's names.
 *
 * The readers are tables: this column is `ident_num` on the HSP, that element is `seq_len` on the hit. The
 * tables keep Biopython's names, and these three functions are where a name becomes the property the port
 * spells in camel case.
 */
import { AttributeError } from "@biolibs/core";

type Loose = { [name: string]: unknown };

/**
 * A Python attribute name as the port spells it.
 *
 * @param name - The name, in snake case.
 * @returns It in camel case; a leading underscore is kept.
 * @example
 * ```ts
 * camel("bitscore_raw");   // "bitscoreRaw"
 * camel("_id_alt");        // "_idAlt"
 * ```
 */
export function camel(name: string): string {
  return name.replace(/([a-z0-9])_([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
}

/**
 * Python's `setattr(obj, name, value)`.
 *
 * @param obj - A search object. @param name - Python's name for the attribute. @param value - What to set.
 */
export function setAttr(obj: object, name: string, value: unknown): void {
  (obj as Loose)[camel(name)] = value;
}

/**
 * Python's `hasattr(obj, name)`.
 *
 * @param obj - A search object. @param name - Python's name for the attribute.
 * @returns Whether it has a value. A property that throws `AttributeError` when read counts as absent.
 */
export function hasAttr(obj: object, name: string): boolean {
  try {
    return (obj as Loose)[camel(name)] !== undefined;
  } catch (e) {
    if (e instanceof AttributeError) return false;
    throw e;
  }
}

/**
 * Python's `getattr(obj, name)`.
 *
 * @param obj - A search object. @param name - Python's name for the attribute.
 * @returns Its value.
 * @throws AttributeError if the object has no such attribute.
 */
export function getAttr(obj: object, name: string): unknown {
  const value = (obj as Loose)[camel(name)];
  if (value === undefined) throw new AttributeError(`'${obj.constructor.name}' object has no attribute '${name}'`);
  return value;
}
