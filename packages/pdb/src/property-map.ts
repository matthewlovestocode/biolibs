/**
 * Maps from a residue or an atom to a property of it: Biopython's `Bio.PDB.AbstractPropertyMap`.
 *
 * The calculations that produce such a map (half-sphere exposure, coordination number, and upstream the
 * wrappers round DSSP and NACCESS) all answer in three shapes at once — a lookup by `(chain, residue)`, the
 * keys in the order they were found, and a list of `(entity, property)` pairs — so the base class holds all
 * three and the subclasses only say how an identifier is spelled.
 */

import { KeyError, ValueError } from "@biolibs/core";
import { tupleRepr } from "./util.js";

/** An identifier a property map is keyed by: a tuple, such as `["A", [" ", 5, " "]]`. */
export type PropertyId = readonly unknown[];

/**
 * The key a tuple identifier hashes to.
 *
 * Python hashes the tuple itself, where `5` and `5.0` hash alike; JSON gives both the same text, so the two
 * agree. Encoded rather than compared element by element so a `Map` can hold it.
 *
 * One Python distinction cannot survive here: `isinstance(res_id, int)` is false for `5.0`, so upstream
 * leaves a float sequence number alone where this fills it out, there being no float in JavaScript to tell
 * apart from an integer.
 *
 * @param id - The identifier.
 * @returns A string key.
 */
function hashKey(id: PropertyId): string {
  return JSON.stringify(id, (_k, v: unknown) => (v === undefined ? null : v));
}

/**
 * Unpack a tuple into a fixed number of names, as Python's assignment does.
 *
 * @param id - The identifier.
 * @param n - How many elements are expected.
 * @throws ValueError when there are too many or too few, with Python's own message.
 */
function unpack(id: PropertyId, n: number): void {
  if (id.length > n) throw new ValueError(`too many values to unpack (expected ${n}, got ${id.length})`);
  if (id.length < n) throw new ValueError(`not enough values to unpack (expected ${n}, got ${id.length})`);
}

/**
 * An insertion-ordered dictionary keyed by a tuple, as Python's `dict` is.
 *
 * @typeParam V - The property's type.
 */
export class PropertyDict<V> {
  /** The entries, keyed by {@link hashKey}, in insertion order. */
  private readonly byKey = new Map<string, { id: PropertyId; value: V }>();

  /** @param entries - Initial entries, in order. */
  constructor(entries: Iterable<readonly [PropertyId, V]> = []) {
    for (const [id, value] of entries) this.set(id, value);
  }

  /** @param id - The identifier. @param value - Its property. */
  set(id: PropertyId, value: V): void {
    this.byKey.set(hashKey(id), { id, value });
  }

  /** @param id - The identifier. @returns Its property, or `undefined` when there is none. */
  peek(id: PropertyId): V | undefined {
    return this.byKey.get(hashKey(id))?.value;
  }

  /** @param id - The identifier. @returns Whether the map holds it. */
  has(id: PropertyId): boolean {
    return this.byKey.has(hashKey(id));
  }

  /** How many entries the map holds. */
  get size(): number {
    return this.byKey.size;
  }

  /** @returns The identifiers, in insertion order. */
  keys(): PropertyId[] {
    return [...this.byKey.values()].map((e) => e.id);
  }

  /** @returns The entries, in insertion order. */
  entries(): [PropertyId, V][] {
    return [...this.byKey.values()].map((e) => [e.id, e.value]);
  }

  /** @returns An iterator over the entries, in insertion order. */
  [Symbol.iterator](): IterableIterator<[PropertyId, V]> {
    return this.entries()[Symbol.iterator]();
  }
}

/**
 * A map holder of residue properties.
 *
 * @typeParam V - The property's type.
 * @typeParam E - The entity each property belongs to (a `Residue` or an `Atom`).
 */
export class AbstractPropertyMap<V, E> {
  /**
   * @param propertyDict - The lookup by identifier.
   * @param propertyKeys - The identifiers, in the order the properties were calculated.
   * @param propertyList - The `(entity, property)` pairs, in the same order.
   */
  constructor(
    public propertyDict: PropertyDict<V>,
    public propertyKeys: PropertyId[],
    public propertyList: [E, V][],
  ) {}

  /**
   * Spell an identifier the way the map is keyed, which the subclasses override.
   *
   * @param entityId - The identifier as the caller gave it.
   * @returns The identifier to look up.
   */
  protected translateId(entityId: PropertyId): PropertyId {
    return entityId;
  }

  /**
   * Whether the map has a property for this residue (Python's `in`).
   *
   * @param id - The identifier, e.g. `["A", 10]`.
   * @returns Whether there is a property for it.
   */
  contains(id: PropertyId): boolean {
    return this.propertyDict.has(this.translateId(id));
  }

  /**
   * The property of one residue (Python's `map[key]`).
   *
   * @param key - The identifier, e.g. `["A", 10]` or `["A", [" ", 10, " "]]`.
   * @returns The property, which may itself be a tuple.
   * @throws KeyError when the map holds no property for it.
   */
  get(key: PropertyId): V {
    const translated = this.translateId(key);
    if (!this.propertyDict.has(translated)) throw new KeyError(tupleRepr(translated));
    return this.propertyDict.peek(translated) as V;
  }

  /** The number of residues the property is available for (Python's `len`). */
  get length(): number {
    return this.propertyDict.size;
  }

  /** @returns The residues the property was calculated for. */
  keys(): PropertyId[] {
    return this.propertyKeys;
  }

  /**
   * Iterate over the `(entity, property)` pairs — the handy alternative to the lookup.
   *
   * @returns An iterator over the pairs, in the order they were calculated.
   */
  [Symbol.iterator](): IterableIterator<[E, V]> {
    return this.propertyList[Symbol.iterator]();
  }
}

/**
 * A property map keyed by residue, where a bare number stands for a standard residue identifier.
 *
 * @typeParam V - The property's type.
 * @typeParam E - The entity each property belongs to.
 */
export class AbstractResiduePropertyMap<V, E> extends AbstractPropertyMap<V, E> {
  /**
   * @param entId - `[chainId, resId]`, the residue identifier either whole or as its sequence number.
   * @returns The identifier with a bare sequence number filled out to `[" ", resseq, " "]`.
   */
  protected override translateId(entId: PropertyId): PropertyId {
    unpack(entId, 2);
    const [chainId, resId] = entId as [unknown, unknown];
    if (typeof resId === "number" && Number.isInteger(resId)) return [chainId, [" ", resId, " "]];
    return entId;
  }
}

/**
 * A property map keyed by atom, with or without an insertion code.
 *
 * @typeParam V - The property's type.
 * @typeParam E - The entity each property belongs to.
 */
export class AbstractAtomPropertyMap<V, E> extends AbstractPropertyMap<V, E> {
  /**
   * @param entId - `[chainId, resId, atomName]` or `[chainId, resId, atomName, icode]`.
   * @returns The identifier, four long with a bare sequence number filled out; an identifier whose residue
   *   part is already whole is returned exactly as it came, three elements and all — which is upstream's
   *   doing, since it only rewrites the tuple inside the `isinstance` branch.
   */
  protected override translateId(entId: PropertyId): PropertyId {
    if (entId.length !== 4) unpack(entId, 3);
    const [chainId, resId, atomName] = entId as [unknown, unknown, unknown];
    const icode = entId.length === 4 ? entId[3] : null;
    if (typeof resId === "number" && Number.isInteger(resId)) return [chainId, [" ", resId, " "], atomName, icode];
    return entId;
  }
}
