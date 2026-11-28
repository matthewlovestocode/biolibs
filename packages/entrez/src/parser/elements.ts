/**
 * What NCBI's XML becomes: the classes of `Bio.Entrez.Parser` that stand for an element.
 *
 * Python gives each of them a built-in type to inherit from — `str`, `int`, `list`, `dict` — and adds the
 * element's `tag` and `attributes`. Here they inherit from `String`, `Number`, `Array` and `Map` for the same
 * reason: a record reads like ordinary data, and still remembers where each piece came from.
 */
import { IndexError, ValueError, pyInt, pyRepr } from "@biolibs/core";
import type { Attributes } from "../expat/index.js";

/** Anything a record can hold. */
export type EntrezElement = NoneElement | IntegerElement | StringElement | ListElement | DictionaryElement | OrderedListElement | ErrorElement;

/** What a {@link DictionaryElement} holds under a key: one element, or a plain list of them for a tag that repeats. */
export type DictionaryValue = EntrezElement | EntrezElement[];

/** An element that others are stored in. */
export type Container = ListElement | DictionaryElement | OrderedListElement;

/** Python's `repr` of an attribute dictionary. */
const reprAttributes = (attributes: Attributes): string => "{" + [...attributes].map(([k, v]) => `${pyRepr(k)}: ${pyRepr(v)}`).join(", ") + "}";

/**
 * Python's `repr` of anything found in a record: an element, or a plain list of elements.
 *
 * @param value - The element or list.
 * @returns What Python prints for it.
 * @example
 * ```ts
 * reprElement(new StringElement("5", "Count", new Map(), "Count"));   // "'5'"
 * ```
 */
export function reprElement(value: DictionaryValue | EntrezElement[][] | null): string {
  if (value === null) return "None";
  if ("repr" in value && typeof value.repr === "function") return value.repr();
  return "[" + (value as (EntrezElement | EntrezElement[])[]).map(reprElement).join(", ") + "]";
}

/**
 * Mirrors `Bio.Entrez.Parser.NoneElement`: an integer item with nothing in it, which Python maps to `None`.
 *
 * @example
 * ```ts
 * new NoneElement("Item", new Map(), "Count").repr();   // "NoneElement(attributes={})"
 * ```
 */
export class NoneElement {
  /** The key the element is stored under; removed once it has been stored. */
  key?: string;

  /**
   * @param tag - The element's tag.
   * @param attributes - Its attributes.
   * @param key - The key to store it under.
   */
  constructor(readonly tag: string, readonly attributes: Attributes, key: string) {
    this.key = key;
  }

  /** @returns Python's `repr`. */
  repr(): string {
    return `NoneElement(attributes=${reprAttributes(this.attributes)})`;
  }

  /**
   * Python's `==`: every `NoneElement` equals every other, and nothing else.
   *
   * @param other - Anything.
   * @returns Whether it is a `NoneElement`.
   */
  equals(other: unknown): boolean {
    return other instanceof NoneElement;
  }
}

/**
 * Mirrors `Bio.Entrez.Parser.IntegerElement`: an integer that knows its tag and attributes.
 *
 * As a `Number` it is exact up to 2^53; {@link IntegerElement.big} is exact always, as a Python `int` is.
 *
 * @example
 * ```ts
 * const n = new IntegerElement("42", "Item", new Map(), "Count");
 * n + 1;       // 43
 * n.repr();    // "IntegerElement(42, attributes={})"
 * ```
 */
export class IntegerElement extends Number {
  /** The key the element is stored under; removed once it has been stored. */
  key?: string;
  /** The exact value. */
  readonly big: bigint;

  /**
   * @param text - The digits, as Python's `int()` reads them.
   * @param tag - The element's tag.
   * @param attributes - Its attributes.
   * @param key - The key to store it under.
   * @throws ValueError if `text` is not an integer.
   */
  constructor(text: string, readonly tag: string, readonly attributes: Attributes, key: string) {
    const value = pyInt(text);
    super(value);
    // `pyInt` has checked the text; the digits are read again here so that a long one keeps every digit.
    const digits = text.trim().replaceAll("_", "");
    this.big = /^[+-]?[0-9]+$/.test(digits) ? BigInt(digits) : BigInt(value);
    this.key = key;
  }

  /** @returns Python's `repr`. */
  repr(): string {
    return `IntegerElement(${this.big}, attributes=${reprAttributes(this.attributes)})`;
  }
}

/**
 * Mirrors `Bio.Entrez.Parser.StringElement`: a string that knows its tag and attributes.
 *
 * It is a `String` object, so it concatenates, compares with `==` and has every string method; where a
 * primitive is needed — `===`, a `switch`, a `Map` key — use `valueOf()` or `String(x)`.
 *
 * @example
 * ```ts
 * const s = new StringElement("Homo sapiens", "ScientificName", new Map(), "ScientificName");
 * s.toUpperCase();   // "HOMO SAPIENS"
 * s.tag;             // "ScientificName"
 * ```
 */
export class StringElement extends String {
  /** The key the element is stored under; removed once it has been stored. */
  key?: string;

  /**
   * @param value - The text.
   * @param tag - The element's tag.
   * @param attributes - Its attributes.
   * @param key - The key to store it under.
   */
  constructor(value: string, readonly tag: string, readonly attributes: Attributes, key: string) {
    super(value);
    this.key = key;
  }

  /** @returns Python's `repr`: the bare string when there are no attributes. */
  repr(): string {
    const text = pyRepr(this.valueOf());
    return this.attributes.size === 0 ? text : `StringElement(${text}, attributes=${reprAttributes(this.attributes)})`;
  }
}

/**
 * Mirrors `Bio.Entrez.Parser.ErrorElement`: an error message NCBI put in the XML, kept rather than raised
 * because the caller asked for errors to be ignored.
 *
 * @example
 * ```ts
 * new ErrorElement("Empty term", "ERROR").repr();   // "ErrorElement('Empty term')"
 * ```
 */
export class ErrorElement extends String {
  /** The key the element is stored under, which is its tag. */
  key?: string;
  /** Always absent: an error has no attributes. It is here so that every element can be asked for them. */
  readonly attributes?: undefined;

  /**
   * @param value - The message.
   * @param tag - The element's tag.
   */
  constructor(value: string, readonly tag: string) {
    super(value);
    this.key = tag;
  }

  /** @returns Python's `repr`. */
  repr(): string {
    return `ErrorElement(${pyRepr(this.valueOf())})`;
  }
}

/**
 * Check that an element may go where it is being put, as `store` does in each container.
 *
 * @param allowed - The tags the DTD allows, or null when it allows anything.
 * @param name - The key or tag being checked.
 * @param key - The key to name in the complaint.
 * @param where - `list` or `dictionary`.
 */
function check(allowed: ReadonlySet<string> | null, name: string, key: string, where: string): void {
  if (allowed !== null && !allowed.has(name)) throw new ValueError(`Unexpected item '${key}' in ${where}`);
}

/**
 * Mirrors `Bio.Entrez.Parser.ListElement`: a list that knows its tag and attributes.
 *
 * @example
 * ```ts
 * const ids = new ListElement("IdList", new Map(), new Set(["Id"]));
 * ids.store(new StringElement("19304878", "Id", new Map(), "Id"));
 * ids.repr();   // "['19304878']"
 * ```
 */
export class ListElement extends Array<EntrezElement> {
  /** Array methods that build a new array build a plain one. */
  static override get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  /** The element's tag. */
  tag!: string;
  /** The key the element is stored under; removed once it has been stored. */
  key?: string;
  /** Its attributes. */
  attributes!: Attributes;
  /** The tags the DTD allows inside it, or null when anything goes. */
  allowedTags!: ReadonlySet<string> | null;
  /** The element this one is inside, while the document is still being read. */
  parent?: Container | null;

  /**
   * @param tag - The element's tag.
   * @param attributes - Its attributes.
   * @param allowedTags - The tags the DTD allows inside it, or null.
   * @param key - The key to store it under; the tag when not given.
   */
  constructor(tag: string, attributes: Attributes, allowedTags: ReadonlySet<string> | null, key: string | null = null) {
    super();
    this.tag = tag;
    this.key = key ?? tag;
    this.attributes = attributes;
    this.allowedTags = allowedTags;
  }

  /** @returns Python's `repr`: the bare list when there are no attributes. */
  repr(): string {
    const text = "[" + Array.from(this, reprElement).join(", ") + "]";
    return this.attributes.size === 0 ? text : `ListElement(${text}, attributes=${reprAttributes(this.attributes)})`;
  }

  /**
   * Append an element, checking its key against the allowed tags.
   *
   * @param value - The element.
   * @throws ValueError if its key is not allowed here.
   */
  store(value: EntrezElement): void {
    const key = value.key!;
    check(this.allowedTags, key, key, "list");
    delete value.key;
    this.push(value);
  }
}

/**
 * Mirrors `Bio.Entrez.Parser.DictionaryElement`: a dictionary that knows its tag and attributes. A tag the DTD
 * lets repeat is held as a list, there from the start and empty until something is stored in it. Those lists
 * come first, in alphabetical order; everything else follows in the order the document gave it.
 *
 * @example
 * ```ts
 * const d = new DictionaryElement("eSearchResult", new Map(), null);
 * d.store(new StringElement("5", "Count", new Map(), "Count"));
 * d.get("Count")?.toString();   // "5"
 * ```
 */
export class DictionaryElement extends Map<string, DictionaryValue> {
  /** The element's tag. */
  readonly tag: string;
  /** The key the element is stored under; removed once it has been stored. */
  key?: string;
  /** Its attributes. */
  readonly attributes: Attributes;
  /** The tags the DTD allows inside it, or null when anything goes. */
  readonly allowedTags: ReadonlySet<string> | null;
  /** The tags that may occur more than once, each of which is kept as a list. */
  readonly repeatedTags: ReadonlySet<string> | null;
  /** The element this one is inside, while the document is still being read. */
  parent?: Container | null;

  /**
   * @param tag - The element's tag.
   * @param attributes - Its attributes.
   * @param allowedTags - The tags the DTD allows inside it, or null.
   * @param repeatedTags - The tags that may repeat, or null.
   * @param key - The key to store it under; the tag when not given.
   */
  constructor(tag: string, attributes: Attributes, allowedTags: ReadonlySet<string> | null, repeatedTags: ReadonlySet<string> | null = null, key: string | null = null) {
    super();
    this.tag = tag;
    this.key = key ?? tag;
    this.attributes = attributes;
    this.allowedTags = allowedTags;
    this.repeatedTags = repeatedTags;
    // Python makes these by walking a frozenset, in whatever order it hashes the names that run. Alphabetical
    // is the one order that is the same every time.
    if (repeatedTags !== null) for (const name of [...repeatedTags].sort()) this.set(name, []);
  }

  /** @returns Python's `repr`: the bare dictionary when there are no attributes. */
  repr(): string {
    const text = "{" + Array.from(this, ([k, v]) => `${pyRepr(k)}: ${reprElement(v)}`).join(", ") + "}";
    return this.attributes.size === 0 ? text : `DictElement(${text}, attributes=${reprAttributes(this.attributes)})`;
  }

  /**
   * Add an element under its key, checking its tag against the allowed tags.
   *
   * @param value - The element.
   * @throws ValueError if its tag is not allowed here.
   */
  store(value: EntrezElement): void {
    const key = value.key!;
    check(this.allowedTags, value.tag, key, "dictionary");
    delete value.key;
    if (this.repeatedTags !== null && this.repeatedTags.size > 0 && this.repeatedTags.has(key)) (this.get(key) as EntrezElement[]).push(value);
    else this.set(key, value);
  }
}

/**
 * Mirrors `Bio.Entrez.Parser.OrderedListElement`: a list of lists, for elements that come round in groups —
 * A, B, C, A, B, C — where each A starts a new group.
 *
 * @example
 * ```ts
 * const groups = new OrderedListElement("Set", new Map(), new Set(["A", "B"]), "A");
 * groups.store(new StringElement("1", "A", new Map(), "A"));
 * groups.store(new StringElement("2", "B", new Map(), "B"));
 * groups.repr();   // "[['1', '2']]"
 * ```
 */
export class OrderedListElement extends Array<EntrezElement[]> {
  /** Array methods that build a new array build a plain one. */
  static override get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  /** The element's tag. */
  tag!: string;
  /** The key the element is stored under; removed once it has been stored. */
  key?: string;
  /** Its attributes. */
  attributes!: Attributes;
  /** The tags the DTD allows inside it, or null when anything goes. */
  allowedTags!: ReadonlySet<string> | null;
  /** The tag that starts a new group. */
  firstTag!: string;
  /** The element this one is inside, while the document is still being read. */
  parent?: Container | null;

  /**
   * @param tag - The element's tag.
   * @param attributes - Its attributes.
   * @param allowedTags - The tags the DTD allows inside it, or null.
   * @param firstTag - The tag that starts a new group.
   * @param key - The key to store it under; the tag when not given.
   */
  constructor(tag: string, attributes: Attributes, allowedTags: ReadonlySet<string> | null, firstTag: string, key: string | null = null) {
    super();
    this.tag = tag;
    this.key = key ?? tag;
    this.attributes = attributes;
    this.allowedTags = allowedTags;
    this.firstTag = firstTag;
  }

  /** @returns Python's `repr`: the bare list of lists when there are no attributes. */
  repr(): string {
    const text = "[" + Array.from(this, reprElement).join(", ") + "]";
    return this.attributes.size === 0 ? text : `OrderedListElement(${text}, attributes=${reprAttributes(this.attributes)})`;
  }

  /**
   * Add an element to the current group, starting a new group if it is the first tag. Unlike the other
   * containers this leaves the element its key.
   *
   * @param value - The element.
   * @throws ValueError if its key is not allowed here.
   * @throws IndexError if no group has been started yet.
   */
  store(value: EntrezElement): void {
    const key = value.key!;
    check(this.allowedTags, key, key, "list");
    if (key === this.firstTag) this.push([]);
    const group = this.at(-1);
    if (group === undefined) throw new IndexError("list index out of range");
    group.push(value);
  }
}
